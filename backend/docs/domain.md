# 도메인 설정 — backend

> `backend/CLAUDE.md` 에서 옮겨 왔다 — 이 부분을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

## 도메인 설정 — `{local|prod}_domain` 하나로 관리

CORS 허용 오리진과 쿠키 도메인은 **같은 값에서 유도된다.** `.env` 에는 도메인만 적는다.

```bash
local_domain=localhost:3000,127.0.0.1:3000
prod_domain=example.com
```

- **스킴을 쓰지 않는다** — local→`http`, prod→`https` 가 붙는다
- **포트는 CORS 에만 반영된다** — 쿠키는 포트를 구분하지 않는다 (로컬 `:3000` / `:8000` 이 CORS 는 필요하지만 쿠키는 공유되는 이유)
- **앞에 점**(`.example.com`)이면 그 도메인과 **모든 서브도메인**에 공유. 점이 없으면 host-only — 범위가 제일 좁아 안전하고 대부분 이게 맞다
- `localhost` · IP 에는 domain 속성을 붙이지 않는다 (브라우저가 거부하거나 무시한다)
- 프론트와 백엔드가 **등록 도메인을 공유해야 한다** — 프론트 JS 가 `user_info` 쿠키를 읽는 구조라 완전히 다른 도메인(Vercel + 별도 API 도메인 등)에서는 못 읽는다

| 배포 형태 | `prod_domain` | 결과 |
| --- | --- | --- |
| 같은 호스트 (`example.com` + `example.com/api`) | `example.com` | cors `https://example.com`, 쿠키 host-only |
| 서브도메인 분리 (`example.com` + `api.example.com`) | `.example.com,api.example.com` | cors 2개, 쿠키 `example.com` (서브도메인 공유) |

**환경 판정** — `settings.env` 는 `APP_ENV` 환경변수로 정한다 (`prod`/`production` → prod, `local`/`development` → local).
없으면 호스트명(`ip-` · `ec2-`)으로 추측하고, 그것도 아니면 local.
**`.env` 에 적어도 먹지 않는다** (`os.getenv` 로 읽는데 pydantic-settings 는 `.env` 를 `os.environ` 에 넣지 않는다) — 실제 환경변수로 준다
(`fastapi.service` 의 `Environment=`). 기동 시 `settings.describe()` 가 인식된 env 와 근거를, `settings.config_warnings()` 가 위험한 조합
(추측으로 잡힌 prod · 빈 CORS 등)을 로그에 남긴다.
