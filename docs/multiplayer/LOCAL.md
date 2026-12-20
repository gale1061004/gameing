# 로컬 멀티플레이 단계

`prototype/multiplayer`는 `prototype/singleplayer`의 브라우저 FPS를 보존하고, 방 생성과 연결 기반을 먼저 추가한다. 클라이언트는 `public/multiplayer/bootstrap.json`을 읽어 서버 endpoint를 발견한다. 로컬 개발에서는 `ws://127.0.0.1:8787/ws`를 사용한다.

`ONLINE LOBBY`에서 `CREATE ROOM`을 누르면 서버가 방 코드와 좌석용 resume token을 발급한다. 다른 탭은 그 코드를 입력해 입장하거나 spectator로 접속할 수 있다. 연결된 플레이어 수, phase, 매치 타이머, server revision은 서버 상태에서 표시된다. token은 초대 링크에 들어가지 않고 현재 탭의 `sessionStorage`에만 저장된다.

이 단계의 서버는 방·좌석·관전자·phase·revision·timer와 플레이어 pose relay를 authoritative하게 소유한다. 실제 배틀로얄을 완성하려면 다음 단계에서 remote pose를 Three.js 캐릭터/차량에 연결하고, 차량 물리, 아이템 spawn/loot, 사격·피해·사망·승패 판정, anti-cheat 검증을 서버 규칙으로 확장해야 한다.

정적 Preview가 정상적으로 뜨더라도 WebSocket 서버를 자동으로 실행하지는 않는다. 공개 온라인 사용을 위해서는 Cloud Computer 선택, 서비스 설치, loopback healthz, HTTPS reverse proxy의 WSS `/ws` upgrade, 실제 client Origin allowlist, 그리고 두 브라우저의 join/room/reconnect 테스트가 필요하다.
