# Render Node.js WebSocket 배포

Iron Rift authoritative 서버는 Render의 Node.js Web Service로 배포할 수 있다. Render는 WebSocket inbound 연결을 지원하므로 `ws` 서버를 `wss://` 공개 endpoint로 제공한다.

## Render 서비스 생성

1. Render Dashboard에서 **New → Web Service**를 선택한다.
2. GitHub 저장소 `gale1061004/gameing`을 연결한다.
3. 브랜치로 `prototype/multiplayer`를 선택한다.
4. Blueprint를 사용하는 경우 저장소의 `render.yaml`을 선택한다. 수동 설정이라면 다음 값을 사용한다.

| 항목 | 값 |
| --- | --- |
| Runtime | Node |
| Root Directory | `server` |
| Build Command | `corepack enable && pnpm install --frozen-lockfile` |
| Start Command | `pnpm start` |
| Health Check Path | `/healthz` |

Render가 서비스 URL을 발급하면 다음 주소가 서버 endpoint가 된다.

```text
wss://<render-service>.onrender.com/ws
```

## 클라이언트 연결

`public/multiplayer/bootstrap.json`의 `signalingUrl`을 발급받은 주소로 바꾼다.

```json
{
  "version": 1,
  "build": "iron-rift-mp-v1",
  "signalingUrl": "wss://<render-service>.onrender.com/ws",
  "iceTransportPolicy": "all"
}
```

그 다음 클라이언트를 build·publish하고 공개 게임 URL에서 `CREATE ROOM`과 `JOIN ROOM`을 각각 다른 브라우저에서 테스트한다.

## 확인 명령

```bash
curl https://<render-service>.onrender.com/healthz
```

정상 응답에는 `ok: true`와 `marker: "iron-rift-mp-v1"`가 포함되어야 한다. WebSocket은 반드시 `wss://`로 연결한다.

Render Free Web Service는 15분 동안 HTTP 요청이나 WebSocket 메시지가 없으면 sleep 상태가 될 수 있고, 다시 접속할 때 약 1분의 cold start가 발생할 수 있다. 실제 상시 게임 서버로 운영하려면 sleep이 없는 유료 Web Service를 사용한다.
