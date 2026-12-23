# 관리자 전용 구조

## 주소와 인증

관리자 화면은 `/admin`으로 진입하지만 주소만으로 권한이 생기지 않습니다. 클라이언트는 관리자 토큰을 현재 브라우저 탭의 `sessionStorage`에만 보관하고, Render 서버의 `x-admin-token` 헤더로 전송합니다. 서버는 `ADMIN_ACCESS_TOKEN`과 상수 시간 비교를 수행한 뒤 명령별 권한을 다시 확인합니다.

`ADMIN_PERMISSIONS`에는 `admin:fly`, `admin:grant`, `admin:spawn`, `admin:nameplate`, `admin:voice`, `admin:ai`를 쉼표로 지정할 수 있습니다. `admin:all`은 모든 명령을 허용합니다. 실제 운영에서는 길고 무작위인 토큰을 Render Secret 환경변수로만 저장하세요.

## 명령 경계

현재 `/api/admin/command`는 권한 확인과 이벤트 기록까지 구현되어 있습니다. 비행, 게임 내 지급, 오브젝트 생성, 닉네임 표시, 음성 토글은 권위형 실시간 게임 서버가 연결되면 이 이벤트를 서버 상태 변경으로 연결해야 합니다. 클라이언트는 권한이 있는 것처럼 보이게 할 수 있지만 서버 검증 없이는 실제 상태를 변경하지 못합니다.

## AI 생성 경계

`/api/ai/generate`는 기본적으로 `admin:ai` 권한이 필요합니다. Render에 `AI_API_KEY`를 지정하면 OpenAI 호환 Chat Completions API로 설계 레시피를 받고, 키가 없으면 안전한 로컬 레시피로 폴백합니다. 실제 키는 Vite 번들, GitHub, 브라우저 코드에 넣지 않습니다.

이번 단계의 생성 결과는 텍스트 프롬프트에서 맵·캐릭터·차량의 3D 미리보기 레시피를 만드는 구조입니다. 나중에 레시피 결과를 서버 측 text-to-3D/GLB 공급자에 연결해 저장 가능한 모델로 확장할 수 있습니다.
