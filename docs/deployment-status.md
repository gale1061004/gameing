# RiftForge Render 배포 상태

확인 시각: 2026-12-23 (KST)

## 현재 상태

- Render 워크스페이스: `My Workspace` (`tea-dclmocjl550s73b84i0g`)
- Render 서비스 목록: 없음
- 따라서 현재 계정에는 RiftForge를 빌드·실행 중인 Render Web Service가 없습니다.
- 현재 Git 원격은 Manus Artifact 원격이며 GitHub 저장소 원격은 연결되어 있지 않습니다.
- 이 상태에서는 실제 Render 업로드나 배포 트리거를 완료했다고 주장할 수 없습니다.

## 구현된 배포 대상

`render.yaml`에는 다음 Web Service 구성이 준비되어 있습니다.

- Node 런타임
- `pnpm install --frozen-lockfile && pnpm build`
- `node server/index.mjs`
- 헬스체크: `/api/health`
- WebSocket: `/ws`
- 멀티플레이 프로토콜: `riftforge-fps-v2`

서버 권위형 안전구역, 체력·hitscan 피해, 사망 로그·생존자 목록, 차량 탑승·운전 메시지가 포함되어 있습니다.

## 실제 Render 게시 순서

1. GitHub에서 새 저장소를 만들고 `/home/ubuntu/riftforge`의 전체 파일을 업로드합니다.
2. Render Dashboard에서 **New → Web Service**를 선택하고 해당 GitHub 저장소를 연결합니다.
3. Blueprint를 사용하는 경우 저장소 루트의 `render.yaml`을 선택합니다. 수동 설정이라면 Build Command는 `pnpm install --frozen-lockfile && pnpm build`, Start Command는 `node server/index.mjs`로 입력합니다.
4. 배포가 끝나면 `https://<render-host>/api/health`와 `wss://<render-host>/ws`를 확인합니다. 같은 호스트에서 실행되는 클라이언트는 별도 `VITE_MULTIPLAYER_URL` 없이 `/ws`를 자동 사용합니다.
5. Render 서비스가 생성된 뒤에는 서비스 ID를 기준으로 최근 deploy, 로그, health, 두 클라이언트 방 입장과 위치 동기화를 확인합니다.

GitHub 저장소 URL이나 연결 권한이 제공되기 전에는 이 환경에서 GitHub 업로드와 Render 서비스 생성을 가장하지 않습니다.
