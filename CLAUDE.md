# Base Template — CLAUDE.md

풀스택 프로젝트 베이스 템플릿. 세부 규칙은 `frontend/CLAUDE.md` · `backend/CLAUDE.md`, 화면은 `DESIGN.md`(공통) + 화면 종류의 `DESIGN-admin.md` · `DESIGN-app.md` · `DESIGN-web.md`.

## 기술 스택

| 영역     | 기술                                                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| Frontend | React 19 + TypeScript + Vite 6 + TanStack Query v5 + Tailwind CSS v3 + react-router v7 |
| Backend  | FastAPI + SQLAlchemy 2.0 (async) + MySQL(aiomysql) + Redis + Alembic                   |
| 인증     | 쿠키 기반 JWT + OAuth (Google, Kakao)                                                  |
| 도구     | uv · ruff · vitest · Playwright · GitHub Actions                                       |
| 인프라   | Terraform(EC2·RDS·S3·Cloudflare) + SSM — Docker 없이 nginx·systemd. 배포는 `deploy` 스킬 |

- **백엔드는 `uv`** — `pip` · `python -m venv` 를 쓰지 않는다. 명령 앞에 `uv run` (activate 불필요)
- **화면을 만들기 전에 `DESIGN.md` 와 그 화면 종류 `DESIGN-*.md` 의 0장 "사람이 정한 취향"** — 사람이 화면을 보고 "이렇게" 하면 부품 기본값을 고치거나 0장에 한 줄 쌓는다.
  색 · 간격 · 깊이는 토큰만 (직접 쓰면 다크모드가 안 따라온다)

## 네이밍 규칙

| 대상                 | 규칙            | 예시                             |
| -------------------- | --------------- | -------------------------------- |
| 컴포넌트 / 클래스    | PascalCase      | `UserCard`, `AuthService`        |
| 타입 / 인터페이스    | PascalCase      | `UserInfo`, `BaseResponse<T>`    |
| 함수 / 변수 / 훅     | camelCase       | `handleSubmit`, `useAuth`        |
| 이벤트 핸들러        | `handle` 접두사 | `handleClick`                    |
| 폴더/파일 (Frontend) | camelCase       | `sideBar/`, `useAPI.ts`          |
| 폴더/파일 (Backend)  | snake_case      | `order_item/`, `user_service.py` |

## 인증 계약 (프론트·백엔드 공통)

로그인/refresh 성공 시 백엔드가 내려주는 쿠키 4종. 접두사는 `user_` 또는 `admin_`.

| 쿠키               | httponly | 수명    | 용도                                  |
| ------------------ | -------- | ------- | ------------------------------------- |
| `{p}access_token`  | ✅       | access  | API 인증                              |
| `{p}refresh_token` | ✅       | refresh | 세션 갱신                             |
| `{p}user_info`     | ❌       | access  | 프론트가 읽는 세션 정보 (base64 JSON) |
| `{p}refresh_exp`   | ❌       | refresh | "refresh 세션이 살아있다"는 마커      |

- 수명은 `.env` 의 `access_token_minutes`(30) · `refresh_token_hours`(168). access 수명이 **무효화가 적용되기까지의 최대 지연**이다 (무효화는 refresh 때 확인)
- `user_info` = 백엔드 `SessionOut` = 프론트 `types/user.ts` 의 `UserInfo`, **1:1** — 필드를 더하면 양쪽을 같이 고친다
- `user_` 와 `admin_` 은 독립된 세션이다 — 동시에 둘 다 살 수 있다
- **refresh 는 쓸 때마다 로테이션된다.** 죽은 토큰이 다시 오면 유출로 보고 그 계정의 모든 세션을 끊는다 (`SESSION_REUSE_DETECTED` — `backend/CLAUDE.md` "세션 무효화")
- **`errorCode` 는 상수로 비교한다** — 백엔드 `core/utils/error_code.py` ↔ 프론트 `types/errorCode.ts` 1:1. 문자열 리터럴은 오타가 조용히 통과한다

**무한 새로고침 주의** — 반복해서 터진 버그다. `user_info` 쿠키가 남아 있으면 프론트는 로그인 상태로 믿는데 토큰이 무효라 API 는 401 을 준다.
이때 전체 새로고침(`location.reload()` · 같은 URL 로 `location.href` 대입)을 하면 쿠키가 그대로라 루프가 돈다.

- 세션 실패 시 **절대 페이지를 새로고침하지 않는다.** `syncAuth()` / `refreshAuth()` 로 상태만 갱신한다
- refresh 가 실패하면 `user_info` · `refresh_exp` 쿠키를 지워 로그인 상태를 확실히 해제한다
- refresh 재시도는 마운트/요청당 1회

## 작업 원칙

1. phase 단위로 작업한다 — 한 번에 여러 phase 를 하지 않는다. phase 가 끝나면 `PROGRESS.md` 를 갱신하고 커밋, 테스트가 통과해야 다음 phase
2. **테스트는 빠른 것만 자주, 큰 것은 한 번**
   - 무인 개발(`/autopilot`): phase 마다 빠른 검사만(린트 · 타입 · 단위 테스트). E2E 쓰기 · 돌리기, 보안 검토, 완료 기준 대조는 마무리에 한 번
   - 수정 모드(다 만든 뒤 사람과 화면을 보며 고칠 때): 고칠 때 · 커밋할 때는 **바뀐 쪽만** — 프론트는 타입 · 린트, 백엔드는 ruff + 건드린 도메인의 pytest.
     **E2E 는 푸시 전 `/verify` 에서만 돌린다** (E2E · 보안 · 완료 기준을 한 번에). 원격이 없으면 사람이 "끝" 할 때.
     수정 중에 기능을 새로 더해도, E2E 파일을 고쳤어도 그때 돌리지 않는다 · 하위 에이전트에게 E2E 를 시키지 않는다 — 5분씩 걸리고 보고 있는 개발 서버를 끌 수 있다
   - 흐름 · 라벨이 바뀌면 E2E 파일도 같이 고쳐 **두기만** 한다 (돌려 보는 건 위 시점)
   - 도메인 라우터를 하나 끝내면 `/test {도메인}`. 테스트가 앱 버그를 잡으면 **테스트를 느슨하게 고치지 말고 앱을 고친다**
3. 불확실하면 멈추고 질문한다. 과도한 추상화 금지. 예상치 못한 파일은 지우기 전에 확인받는다
4. **사람의 답이 필요하면 AskUserQuestion(선택지)으로 묻는다** — 글로 묻고 기다리지 않는다 (휴대폰 알림이 가고, 비개발자도 버튼이 쉽다).
   자유 입력은 선택지의 직접 입력으로. **추천이 분명한 선택은 묻지 않고 진행하고 한 줄로 알린다.**
   비밀값은 대화로 묻지 않는다 — 파일을 메모장으로 열어 사람이 적게 한다
5. **사람에게 하는 말은 처음부터 끝까지 사용자의 언어로** — 진행 보고도. 도구 · 에이전트 출력이 영어여도 따라가지 않는다
6. 외부 API 키가 없으면 mock 으로 가고, 키를 받으면 바꾼다
7. **같은 레포를 여럿이 쓰면 대화는 각 PC 에만 있다** — 사무실이 올리기 때 `handoff/<GitHub 아이디>.md` 에 넘겨주기 메모(하던 일 · 다음 할 일 · 정한 것)를 남긴다.
   이어서 할 때 남의 메모를 먼저 보고, 고치는 건 내 메모만

**검증 명령** — CI(`.github/workflows/ci.yml`)와 같다. `/verify` 가 이것 + 보안 검토 + 의존성 취약점 + 완료 기준 대조를 한 번에 돌린다.

```bash
cd backend  && uv run ruff check .                   # 린트
cd backend  && uv run pytest                         # 라우터를 건드렸다면
cd frontend && npm run check:types && npm run lint
cd frontend && npm test                              # vitest
cd frontend && npm run build
cd frontend && npm run e2e                           # 푸시 전 /verify · autopilot 마무리에서만 (전용 포트 3100/8100 부터 빈 번호 · DB db_base_e2e)
node --test .claude/hooks/autopilot-gate.test.mjs .claude/hooks/lock.test.mjs scripts/dev.test.mjs scripts/fresh-git.test.mjs scripts/teams.test.mjs scripts/clean.test.mjs scripts/office.test.mjs   # .claude/hooks · scripts 를 건드렸다면
./infra/.bin/<버전>/terraform -chdir=infra test     # infra/ 를 건드렸다면 (키 불필요, mock)
bash infra/tests/deploy_smoke.sh                     # infra/server 를 건드렸다면 (Windows 는 wsl bash …)
```

`npm run lint` 에 **디자인 린트**(고정색 · 없는 클래스 · `-DEFAULT` · 화면 글자의 긴 줄표 `—`)가 들어 있다. terraform 은 `./infra/tf.ps1` 을 한 번 부르면 `infra/.bin/` 에 받아진다.

## 커밋 메시지

사람이 한 눈에 무엇을 했는지 알게 — `[분류] 내용`, 영역이 있으면 `[분류] 영역 - 내용`. 구분은 ` - ` (긴 줄표 `—` 금지).

| 분류     | 언제                              | 예                                              |
| -------- | --------------------------------- | ----------------------------------------------- |
| `[시작]` | 저장소 첫 커밋                    | `[시작] base 템플릿에서 시작`                   |
| `[기획]` | 기획 산출물                       | `[기획] 동네 클래스 기획`                       |
| `[개발]` | 새 기능 · 단계                    | `[개발] 2단계 - 예약`                           |
| `[수정]` | 고침 · 손봄 (버그 · 화면 · 규칙)  | `[수정] 디자인 - 관리자 버튼 기본 크기를 sm 으로` |
| `[문서]` | 문서만                            | `[문서] CHANGELOG - 표 빈 줄`                   |
| `[배포]` | 인프라 · 배포 설정                | `[배포] nginx - 업로드 한도`                    |
| `[기타]` | 셋업 · 설정 · 그 밖               | `[기타] 동네 클래스 셋업`                       |

- 무인 개발의 단계 커밋은 `[개발] N단계 - 이름`, 실패는 `[개발] N단계 ❌ - 이유` — 게이트가 이 제목을 근거로 본다 (본문은 `autopilot` 스킬 3-9)

## 명령 · 에이전트

`/start`(처음 1회) → `/plan`(기획) → `/autopilot`(phase 전부 무인) 또는 손으로 `/feature` · `/design` · `/fullstack` · `/fix` · `/test` →
`/verify`(푸시 전 · autopilot 마무리 · 배포 전) · `/seo_check`(푸시 전). 배포는 "배포해줘"(`deploy` 스킬), 기능 넣고 빼기는 `modules` 스킬.

- **구현을 `general-purpose` 에 맡기지 않는다** — 메인 모델로 돌아 몇 배 비싸다. `.claude/agents/` 의 전용 에이전트를 쓴다
- **스킬 · 커맨드 안에서 부르는 하위 에이전트는 `run_in_background: false`** (병렬은 한 메시지에 여러 개) — 백그라운드 완료 알림이 턴을 바꿔 흐름이 끊긴다
- 세기 · 찾기는 셸 대신 Grep 도구로. 새 프로젝트에서는 `.claude/` 가 git 밖이라 루트 검색에서 빠진다 — 그 안을 찾을 때는 경로를 준다
- `.claude/` 의 에이전트 · 스킬 · 훅을 고칠 때는 `.claude/README.md` 를 먼저 읽는다
- **받은 폴더 잠금** — 주인 PC 가 아니면 날마다 첫 세션에 비밀번호를 물어야 열린다 (3번 틀리면 `.claude` 삭제). 사람이 "오늘 비밀번호" 하면
  `node .claude/hooks/lock.mjs today` (그날 것은 `today 2026-10-19`, 며칠 치는 `list 7`) 의 결과를 그대로 보여 준다 (`.claude/README.md` "훅")
- **사람이 "○○ 한테 보내" 라고 할 때만** 팀즈로 보낸다 — `node scripts/teams.mjs list` 로 받는 사람(이름 · 별명, 예: `seoknam · 기획자`)을 보고
  `node scripts/teams.mjs to <이름> "<제목>" "<내용>"`. 스스로 · 훅에서 보내지 않는다. 글 · 링크만 간다 (파일은 첨부 안 됨 — 링크로).
  보낸 뒤 보낸 글을 그대로 보여 준다. 받는 사람 주소는 이 PC 의 `~/.base/local.env` 에 `<이름>_webhook_url` · `<이름>_webhook_label` 로 — `backend/.env` 에 두면 백엔드가 모르는 키라 기동을 거부한다

## 무인 개발 — 결정은 멈추지 않고 기록한다

- 되돌리기 쉬운 결정(디자인 방향 · 문구 · 배치)은 기본값으로 진행한다
- 되돌리기 어려운 결정(돈 · 법 · 범위)도 기본값으로 진행하고 `DECISIONS.md` 에 올린다. 기본값은 더 안전한 쪽 —
  소비자 보호 · 개인정보 최소 · 플랫폼 손실 상한 · 만들 것이 적은 쪽
- **계약서 · 사업계획서가 있으면 범위는 그 자료 + 꼭 있어야 하는 것만** — 있으면 좋은 것은 should · U 로도 남기지 않는다.
  사람이 나온다고(대표가 승인) 역할 · 권한을 나누지 않는다. 자료에 계정 구분이 없으면 관리자 계정 하나
- 결정 지점(PRD 의 U\*)은 하드코딩하지 않고 기본값을 가진 설정(`RawEnv` 필드 → 운영은 SSM)으로 — 아침의 결정이 코드 수정이 아니라 값 하나가 되게
- **넘지 않는 선**: 실제 결제 키 · push · 운영 배포. 무인 개발은 로컬 `main` 커밋 · 테스트 키 · 로컬 DB 까지 (PreToolUse 훅이 막는다)
- `PRD/` · `PROJECT.md` · `PROGRESS.md` · `DECISIONS.md` 는 템플릿에 없다 — `/plan` 이 만든다 (양식은 `plan` 스킬 6단계)

## 로컬 개발

- 프론트 · 백엔드 호스트를 통일한다 (`localhost` 끼리 · `127.0.0.1` 끼리). 섞으면 `SameSite=Lax` 쿠키가 안 실려 로그인은 되는데 세션이 안 잡힌다
- MySQL 은 이 PC 에 떠 있는 것 (없으면 `/start` 가 설치). `local_*` 가 실제와 맞아야 뜬다 — 기동 때 연결을 검증하고 실패 원인을 로그에 남기고 종료한다.
  Redis 가 없으면 `local_redis_host=memory` (로컬 전용 — 운영에서는 기동 거부)
- `tailwind.config.js` 를 고쳤거나 라우터 파일을 새로 만들었는데 화면 · API 에 안 보이면 `node scripts/dev.mjs stop && node scripts/dev.mjs`
- 새 프로젝트로 가져올 때 바꿀 것(시크릿 · DB 이름 · 도메인 · 샘플 메뉴 · `index.html` …)은 `/setup` 이 훑는다 (`/start` 가 로컬 부분을 처리)

## 배포 — 코드에서 지킬 것

배포 절차 · 장애는 `deploy` 스킬 (원문 `infra/README.md` · `deploy/README.md`). 개발 중에 지킬 것만:

- 운영 `backend/.env` 는 배포마다 SSM `/<project>/backend/*` 에서 만든다 — 설정을 더하면 `RawEnv` 필드 이름 = Parameter Store 이름 (다르면 기동 거부)
- 앱이 서버에 쓰는 폴더를 더하면 `infra/server/lib.sh` 의 `shared_dirs` + `deploy/fastapi.service` 의 `ReadWritePaths` 둘 다에
- `deploy/` 는 자동 배포가 자리표시만 바꿔 그대로 깐다 — systemd 파일에 줄 끝 주석 금지(사용자 이름이 된다), nginx 는 `location /api/auth` (`/auth` 아님)
- DB 는 되돌리지 않는다 — 마이그레이션은 expand/contract, 마이그레이션 커밋은 revert 말고 forward-fix (`backend/CLAUDE.md`)

## 트러블슈팅

| 상황                                  | 대응                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------- |
| 로그인은 200인데 세션이 안 잡힘       | 쿠키가 저장됐는지 (도메인 · SameSite · 호스트 불일치). 운영이면 `deploy` 스킬     |
| 무한 새로고침 / 401 반복              | 위 "무한 새로고침 주의". `user_info` 쿠키가 남아 있는지부터                        |
| 갑자기 429                            | 로그인 빈도 제한 — IP 10회/분 · 계정 5회 실패/10분 (`core/utils/rate_limit.py`)   |
| 로그인했는데 곧 401 `SESSION_REVOKED` | 비번 변경 · 계정 정지로 전체 세션이 끊겼거나, refresh 토큰이 이미 로테이션됨      |
| 401 `SESSION_REUSE_DETECTED`          | 죽은 refresh 토큰이 다시 왔다 = 유출 신호. 전체 세션이 종료된 상태                |
| `/docs` 가 비어 보임                  | 라우터가 `p.request.json()` 을 쓰거나 `response_model` 이 없다                     |
