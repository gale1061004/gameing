# Iron Rift: Outlands 아키텍처

## 제품 미학

기존 Outlands의 주황색 Rift 에너지와 절단면 패널을 유지한다. HUD와 로비는 전술 콘솔처럼 보이는 비대칭 chamfered panel, 고대비 amber/cyan 상태색, 짧고 명령형인 라벨을 사용한다. 상호작용은 방 생성과 입장 결과를 즉시 상태로 보여주고, 연결 불가·재접속·방 격리를 모호하게 숨기지 않는다.

## 런타임 구조

- **클라이언트**: Vite + TypeScript + Three.js/Rapier. `src/net/protocol.ts`는 build marker, bounded JSON shape, room/player pose 타입과 파서를 공유한다. `src/net/connection.ts`는 bootstrap discovery, WebSocket lifecycle, idle timeout과 retry를 담당한다. `src/net/session.ts`는 room, seat, spectator, resume token, heartbeat ping, pose cadence를 담당한다.
- **게임**: 기존 `src/game/game.ts`의 즉각적인 FPS 입력·이동·차량·루팅·전투를 유지한다. 현재 세션은 로컬 플레이어 pose를 20Hz로 네트워크 계층에 전달하며, 후속 단계에서 remote pose를 Three.js 아바타와 차량 상태에 연결한다.
- **로비 UI**: `src/ui/multiplayer.ts`는 타이틀 화면의 ONLINE LOBBY 진입점과 방 생성·입장·초대 링크·연결 상태·좌석 상태를 제공한다. 기존 싱글플레이 메뉴와 HUD는 별도 흐름으로 보존한다.
- **서버**: `server/authoritative_server.mjs`는 Node.js `ws` 단독 서비스다. 서버가 방·좌석·phase·revision·매치 타이머·pose relay를 소유한다. 좌표 bounds, rate, payload, room membership, seat authority와 heartbeat를 검사한다. 메모리 상태이므로 재시작 시 방과 token은 사라진다.

## 메시지 흐름

1. 클라이언트가 `public/multiplayer/bootstrap.json`에서 build marker와 endpoint를 읽는다.
2. room 없이 연결하면 서버가 새 room code와 좌석용 resume token을 발급하고, room query로 연결하면 기존 방에 입장한다.
3. `welcome` 뒤 `room` 상태가 서버 revision과 phase/timer를 전달한다. 두 좌석이 연결되면 countdown 후 live로 전환한다.
4. 클라이언트는 자기 pose만 `pose`로 보내고 서버는 검증 후 `snapshot`으로 같은 방에 relay한다. stale sequence와 다른 좌석의 mutation은 무시한다.
5. 연결 손실 시 tab-scoped `sessionStorage`의 resume token으로 60초 내 재접속을 시도한다. 만료·서버 재시작·공개 endpoint 미설정은 unavailable 상태로 표시한다.

## 배포 경계

현재 구현은 local-only다. 공개 배포 시 Cloud Computer를 별도로 선택하고, 서버를 loopback service로 실행한 뒤 기존 HTTPS reverse proxy의 `/ws` upgrade와 `/healthz`를 연결하고 실제 published origin만 Origin allowlist에 넣어야 한다. static Web publication만으로 WebSocket 서버가 시작되지는 않는다.
