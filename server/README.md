# Iron Rift authoritative server

이 디렉터리는 `prototype/multiplayer`의 첫 온라인 단계에 사용하는 독립 Node.js `ws` 서버입니다. 서버는 방 코드, 최대 16개 플레이어 좌석, 관전자, phase, revision, 매치 타이머, pose relay, room-scoped 텍스트 채팅, WebRTC voice signaling, heartbeat, 재접속 유예와 입력 검증을 소유합니다. 게임 클라이언트의 이동·렌더링은 즉시 로컬 처리하며, 현재 서버는 아직 차량 물리·루팅·사격·피해 판정을 authoritative하게 수행하지 않습니다.

## Local run

```bash
pnpm install
pnpm --dir server install --frozen-lockfile
PORT=8787 pnpm --dir server start
curl http://127.0.0.1:8787/healthz
```

브라우저 클라이언트는 `public/multiplayer/bootstrap.json`을 읽고 `ws://127.0.0.1:8787/ws`에 연결합니다. 방 생성은 room query 없이 접속하면 서버가 새 코드를 발급하는 방식이고, 입장은 `?room=ABC123`으로 수행합니다. 방 코드는 초대 식별자일 뿐 인증 수단이 아닙니다.

## Protocol guarantees

모든 메시지는 `iron-rift-mp-v1` build marker를 사용하고 8 KiB payload, JSON shape, 방 membership, 현재 좌석 권한, 증가하는 pose sequence, 좌표·속도 bounds, 채팅 길이·간격, voice signaling 대상과 초당 메시지 수를 검사합니다. 서버는 15초 WebSocket heartbeat를 보내며, 끊긴 좌석은 60초 동안 resume token으로 복구할 수 있고, 만료된 방은 메모리에서 정리됩니다. 서버 재시작 시 방과 토큰은 영속화되지 않으므로 클라이언트는 복구 가능한 오류를 표시합니다.

## Tests

```bash
pnpm test:server
```

테스트는 독립 WebSocket 클라이언트 두 개로 방 생성, 입장, 상태 동기화, pose relay, room-scoped chat, voice signaling, 방 격리, 퇴장과 resume token 재접속을 검사합니다. localhost 테스트는 공개 인터넷 WSS 배포나 두 브라우저의 실제 음성 연결 검증을 의미하지 않습니다. 공개 배포 전에는 Render Web Service에 설치하고 `wss://` upgrade, 실제 client Origin allowlist, healthz와 두 브라우저 검증을 추가해야 합니다.
