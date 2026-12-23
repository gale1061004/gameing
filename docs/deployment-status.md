# RiftForge Render 배포 상태

확인 시각: 2026-12-23 (KST)

## 현재 상태

- Render 워크스페이스: `My Workspace` (`tea-dclmocjl550s73b84i0g`)
- Render 서비스: `riftforge-command-ops`
- 서비스 ID: `srv-dcln7ds0916s739rjm80`
- 공개 URL: https://riftforge-command-ops.onrender.com
- GitHub 저장소: `gale1061004/gameing`
- 배포 브랜치: `riftforge-command-ops`
- 플랜·리전: Free · Singapore
- 자동 배포: 활성화
- 헬스체크 확인: `https://riftforge-command-ops.onrender.com/api/health` → `{"ok":true}`

## 구현된 배포 대상

`render.yaml`에는 다음 Web Service 구성이 준비되어 있습니다.

- Node 런타임
- `pnpm install --frozen-lockfile && pnpm build`
- `node server/index.mjs`
- 헬스체크: `/api/health`
- WebSocket: `/ws`
- 멀티플레이 프로토콜: `riftforge-fps-v2`
- 실시간 상태: `/api/multiplayer/status` → 활성 방·접속자·최대 인원·틱 주기·브로드캐스트 모드

서버 권위형 안전구역, 체력·hitscan 피해, 사망 로그·생존자 목록, 차량 탑승·운전 메시지가 포함되어 있습니다.

## 10인 이상 접속 및 성능 최적화

- 최대 16명 방 설정을 유지하며 12개 실제 WSS 클라이언트 동시 접속을 검증했습니다.
- 12명 부하 테스트 결과 전원 입장, 약 5.8초 동안 총 648개 스냅샷 수신, 이동 동기화 성공을 확인했습니다.
- 서버는 20Hz 게임 틱을 유지하되 상태 변경이 없는 방에는 매 틱 전체 스냅샷을 보내지 않는 dirty-state 브로드캐스트를 사용합니다.
- 안전구역 상태는 1초 heartbeat로 갱신해 유휴 방의 WebSocket 직렬화와 송신량을 줄였습니다.
- Render 지표 확인 시 CPU 약 0.16~0.79%, 메모리 약 22~30MB였으며 오류성 애플리케이션 로그는 확인되지 않았습니다.
- Render 무료 플랜에서 추가 인원이 필요할 경우 먼저 인스턴스·메모리·WebSocket 동시 연결 한계를 모니터링한 뒤 유료 인스턴스와 Redis 기반 외부 룸 상태를 검토합니다.

## 수동 배포 및 운영 절차

1. GitHub `riftforge-command-ops` 브랜치에 push하면 자동 배포가 시작됩니다.
2. 수동으로 확인하려면 [Render Dashboard](https://dashboard.render.com/web/srv-dcln7ds0916s739rjm80)의 **Manual Deploy → Deploy latest commit**을 선택합니다. 현재 자동 배포가 켜져 있으므로 일반적으로 수동 트리거는 필요하지 않습니다.
3. Build Command는 `pnpm install --frozen-lockfile && pnpm build`, Start Command는 `node server/index.mjs`, Health Check Path는 `/api/health`입니다.
4. 배포 후 `https://riftforge-command-ops.onrender.com/api/health`와 `wss://riftforge-command-ops.onrender.com/ws`를 확인합니다. 같은 호스트에서 실행되는 클라이언트는 별도 `VITE_MULTIPLAYER_URL` 없이 `/ws`를 자동 사용합니다.
5. 첫 배포 실패 시 Render Dashboard의 **Events**와 **Logs**에서 `build_ended`, `deploy_ended`, `server_failed` 이벤트를 확인합니다.

현재 Render Web Service 생성과 첫 배포 요청은 완료되었습니다. 초기 deploy가 `build_in_progress`인 동안에도 `/api/health`는 정상 응답하는 것을 확인했습니다.
