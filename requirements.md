# Iron Rift: Outlands 요구사항

## 제품 방향

Iron Rift: Outlands는 기존 `prototype/singleplayer` 싱글플레이어 FPS 프로토타입을 보존하면서 차량 운전, 아이템·루팅, 무기 전투와 봇 전투를 멀티플레이 확장 가능한 구조로 발전시킨다. 사용자는 방을 만들거나 방 코드로 입장해 같은 전장 세션에 연결할 수 있어야 한다.

## 현재 멀티플레이 단계

- 독립 Node.js `ws` authoritative 서버가 방, 4개 플레이어 좌석, 관전자, room phase, revision, 서버 소유 매치 타이머를 관리한다.
- 클라이언트는 로컬 입력과 렌더링을 즉시 수행하고 자신의 pose를 전송하며, 서버는 검증한 pose를 같은 방의 다른 클라이언트에 relay한다.
- 방 생성, 방 코드 입장, 좌석 제한, spectator 정책, resume token, 60초 reconnect grace, heartbeat, healthz, build marker, payload/shape/rate/seat validation과 room isolation을 제공한다.
- 현재 단계는 네트워크 기반과 로비 UI이며, 차량 물리·루팅·사격·피해·승패 판정의 완전한 서버 권한화는 후속 단계다.
- localhost 서버 테스트는 인터넷 멀티플레이 완료가 아니다. 공개 서비스는 Cloud Computer 선택, TLS reverse proxy/WSS, Origin allowlist와 두 브라우저 검증 후에만 완료로 본다.

## 보존 규칙

- `prototype/singleplayer` 브랜치는 변경하지 않는다.
- 민감한 키, resume token, private key, 실제 서버 주소를 저장소에 커밋하지 않는다.
- `prototype/multiplayer`는 작업 브랜치로 GitHub에 별도 push한다.
