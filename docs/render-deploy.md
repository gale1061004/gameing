# GitHub + Render 배포

이 프로젝트는 브라우저 클라이언트를 Vite로 빌드하고, Render의 Node 웹 서비스가 `dist` 정적 파일과 관리자·AI API를 함께 제공합니다. 별도의 클라우드 컴퓨터를 유지할 필요는 없습니다.

## 1. GitHub 저장소 준비

1. GitHub에서 새 저장소를 만들고 가능하면 Private으로 설정합니다.
2. 프로젝트 전체를 업로드합니다. `node_modules`, `.env`, 실제 API 키와 관리자 토큰은 업로드하지 않습니다.
3. 저장소의 기본 브랜치가 `main`인지 확인합니다.

예시 명령:

```bash
git init
git add .
git commit -m "Prepare RiftForge for GitHub and Render"
git branch -M main
git remote add origin https://github.com/<사용자>/<저장소>.git
git push -u origin main
```

현재 Manus 프로젝트의 Artifact remote는 GitHub remote와 다르므로, 실제 GitHub 저장소를 연결할 때는 해당 저장소 URL과 인증을 사용하세요.

## 2. Render 서비스 생성

Render 대시보드에서 **New > Blueprint**를 선택하고 GitHub 저장소를 연결한 뒤 저장소 루트의 `render.yaml`을 적용합니다. Blueprint가 어렵다면 Web Service를 만들고 다음 값을 직접 입력해도 됩니다.

- **Runtime:** Node
- **Build Command:** `pnpm install --frozen-lockfile && pnpm build`
- **Start Command:** `node server/index.mjs`
- **Health Check Path:** `/api/health`

Render는 `PORT`를 자동으로 주입하며 `server/index.mjs`가 이를 사용합니다.

## 3. 환경변수

Render 서비스의 Environment에서 다음 값을 설정합니다.

- `ADMIN_ACCESS_TOKEN`: 길고 무작위인 관리자 토큰
- `ADMIN_PERMISSIONS`: 예: `admin:fly,admin:grant,admin:spawn,admin:nameplate,admin:voice,admin:ai`
- `ALLOW_PUBLIC_AI`: 운영에서는 `false`
- `AI_API_KEY`: 서버에서만 사용하는 OpenAI 호환 API 키
- `AI_BASE_URL`: 기본값 `https://api.openai.com/v1`
- `AI_MODEL`: 기본값 `gpt-4o-mini`

실제 비밀값은 `.env.example`이 아니라 Render Secret 환경변수에만 저장합니다. `/admin` 주소를 아는 것만으로 관리자 권한이 생기지 않으며, 서버가 모든 AI·관리자 요청의 토큰과 권한을 재검사합니다.

## 4. 배포 확인

배포 후 다음 주소를 확인합니다.

- `https://<render-service>.onrender.com/api/health`
- `https://<render-service>.onrender.com/`
- `https://<render-service>.onrender.com/admin`

`/admin`에서 토큰을 저장한 뒤 관리자 명령을 실행합니다. 토큰이 없거나 권한 목록에 해당 권한이 없으면 서버가 거부해야 합니다.

## 5. 현재 범위

AI 워크벤치는 텍스트 프롬프트를 맵·캐릭터·차량의 설계 레시피로 변환하고 Three.js procedural preview 및 선택된 GLB를 보여줍니다. 실제 text-to-GLB 공급자를 연결하려면 서버의 `/api/ai/generate` 뒤에 별도 3D provider와 결과 저장소를 추가해야 합니다.
