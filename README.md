# RiftForge: Command Ops

Three.js와 Rapier 기반의 브라우저 3D 전술 FPS 프로토타입입니다. `/`에서 대형 지상 전술 맵, 1인칭 카메라, 조준점, 절차적 라이플, 마우스·게임패드 발사, 적 드론 레이 명중을 사용할 수 있습니다. Render Node 서버의 `/ws` WebSocket 방에 접속하면 PUBLIC 방에서 다른 플레이어의 팀 아바타와 위치 스냅샷을 실시간으로 수신합니다.

## 개발 실행

```bash
pnpm install
pnpm dev
# http://localhost:5173
```

## 검증 명령

```bash
pnpm typecheck
pnpm build
pnpm test
pnpm smoke
```

현재 검증 결과: TypeScript 검사 통과, production build 통과, 11개 테스트 파일과 78개 테스트 통과.

## 주요 구조

- `src/studio/studio.ts`: 맵·캐릭터·차량 AI 프롬프트, 로컬 fallback 레시피, Three.js 미리보기, 관리자 UI
- `src/net/realtime.ts`: WebSocket 방 입장, 위치 전송, 스냅샷 보간
- `server/index.mjs`: Render 정적 서버, AI 프록시, 관리자 세션·명령 API, `/ws` 연결
- `server/multiplayer.mjs`: 방 생성·입장·퇴장·heartbeat·위치 제한·스냅샷 브로드캐스트
- `server/rbac.mjs`: 관리자 명령과 권한 정의
- `public/assets/riftforge/`: 통합된 캐릭터·산업 차량 GLB 에셋
- `render.yaml`: Render Blueprint 배포 설정
- `docs/render-deploy.md`: GitHub + Render 배포 절차
- `docs/admin-security.md`: 관리자 인증·권한 경계 문서
- `docs/command-ops.md`: 상점·꾸미기·무료 AI·멀티플레이 범위

## 배포

GitHub 저장소에 커밋한 뒤 Render에서 Blueprint로 `render.yaml`을 적용하거나, Web Service에 다음 명령을 입력합니다.

- Build: `pnpm install --frozen-lockfile && pnpm build`
- Start: `node server/index.mjs`
- Health check: `/api/health`

실제 토큰과 AI 키는 GitHub에 저장하지 말고 Render 환경변수로 설정하세요. 자세한 내용은 [`docs/render-deploy.md`](docs/render-deploy.md)를 참고하세요.

## 기능 범위

현재 무료 AI 허브는 API 키 없이 브라우저에서 맵·캐릭터·차량 레시피를 만드는 결정론적 로컬 generator입니다. 실제 자연어 LLM이나 text-to-GLB 모델은 무료 무제한으로 제공할 수 없으므로 선택적 Render AI proxy로 분리했습니다. WebSocket은 방과 위치 동기화까지 구현했으며, 완성형 배틀로얄을 위해서는 서버 권위형 체력·무기 피해·탈락·안전구역·차량 운전·재접속을 추가해야 합니다.
