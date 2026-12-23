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

서버 권위형 안전구역, 체력·hitscan 피해, 사망 로그·생존자 목록, 차량 탑승·운전 메시지가 포함되어 있습니다.

## 수동 배포 및 운영 절차

1. GitHub `riftforge-command-ops` 브랜치에 push하면 자동 배포가 시작됩니다.
2. 수동으로 확인하려면 [Render Dashboard](https://dashboard.render.com/web/srv-dcln7ds0916s739rjm80)의 **Manual Deploy → Deploy latest commit**을 선택합니다. 현재 자동 배포가 켜져 있으므로 일반적으로 수동 트리거는 필요하지 않습니다.
3. Build Command는 `pnpm install --frozen-lockfile && pnpm build`, Start Command는 `node server/index.mjs`, Health Check Path는 `/api/health`입니다.
4. 배포 후 `https://riftforge-command-ops.onrender.com/api/health`와 `wss://riftforge-command-ops.onrender.com/ws`를 확인합니다. 같은 호스트에서 실행되는 클라이언트는 별도 `VITE_MULTIPLAYER_URL` 없이 `/ws`를 자동 사용합니다.
5. 첫 배포 실패 시 Render Dashboard의 **Events**와 **Logs**에서 `build_ended`, `deploy_ended`, `server_failed` 이벤트를 확인합니다.

현재 Render Web Service 생성과 첫 배포 요청은 완료되었습니다. 초기 deploy가 `build_in_progress`인 동안에도 `/api/health`는 정상 응답하는 것을 확인했습니다.
