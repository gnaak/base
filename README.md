<h1 align="center">Base 템플릿</h1>

<p align="center"><b>아이디어 한 줄에서 돌아가는 웹앱까지</b></p>

FastAPI + React 풀스택 템플릿에 **Claude Code 무인 파이프라인**을 얹은 것.
만들고 싶은 걸 말하고 자러 가면, 아침에는 기획서 · 화면 · API · 테스트가 브랜치에 커밋돼 있고 사람이 정할 것만 `DECISIONS.md` 에 모여 있다.

로그인 · 세션 · 관리자 화면 · 배포처럼 매번 다시 만드는 건 템플릿에 이미 들어 있다. 무인 개발은 도메인 기능부터 시작한다.

## 1. 진행 방식

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/flow-dark.svg">
  <img alt="말하기 → /start(준비 30분) → /plan(기획 1–2시간) → /autopilot(phase 마다 30분) → 아침 확인" src="docs/img/flow-light.svg" width="900">
</picture>

**사람이 하는 건 처음과 끝뿐이다.** 셋은 묻지 않고 이어진다.

| 단계 | 하는 일 | 사람 |
| --- | --- | --- |
| **말하기** | Claude 패널에 만들 것을 말한다 — 한 줄, 고객과 나눈 대화, 계약서 파일(docx · hwpx · pdf) 무엇이든 | ✋ |
| **`/start`** | 대화로 범위를 정한다 → 도구 설치(uv · Node · 필요하면 MySQL) → DB · 시크릿 · 이름 · git → 테스트 통과 확인 | 설치 확인 창 "예" 정도 |
| **`/plan`** | 리서치 5종(경쟁 · UX · 디자인 · 외부 연동 · 규제, 출처 URL 필수) → PRD → 페이지 맵 → 고객 화면 테마 후보 → phase 계획(`PROJECT.md`) | — |
| **`/autopilot`** | phase 1 부터 끝까지: 구현 → E2E → 테스트 → `/verify` → 커밋. 막히면 ❌ 로 적고 다음 phase. 끝나면 전체 보안 검토 | — |
| **아침 확인** | `DECISIONS.md` 를 읽고, 화면을 보고, 결정을 바꾼다 | ✋ |

### 사람 없이 도는 동안 지켜 주는 것

| 장치 | |
| --- | --- |
| 결정은 멈추지 않고 기록 | 되돌리기 쉬운 것(디자인 등)은 기본값으로. 돈 · 법 · 범위는 **안전한 쪽 기본값 + 설정값**으로 구현하고 `DECISIONS.md` 에 올린다 — 아침에 바꾸는 건 코드가 아니라 값 하나 |
| 넘지 않는 선 | push · 배포 · 실제 결제 키 — 훅이 막는다. 작업은 로컬 `main` 커밋과 로컬 DB 까지만. 시작 지점에 태그(`before-autopilot-…`)가 남아 통째로 되돌릴 수 있다 |
| 근거로 진행 | ✅ 라고 적어도 커밋과 검증 줄이 없으면 다음으로 안 넘어간다. 진전 없이 3번 멈추면 그 phase 는 ❌ |
| 잠자기 · 사용 한도 | `/start` 부터 끝날 때까지 PC 가 잠들지 않는다. 5시간 사용 한도에 걸리면 풀린 뒤 알아서 이어 간다 |
| 화면 띄우기 | 프론트 작업이 시작되면 빈 포트(3000 · 8000, 쓰이고 있으면 +1)로 서버를 띄우고 브라우저를 연다 |

### 아침에 볼 것

1. **`DECISIONS.md` 맨 위 "🌙 무인 실행 결과"** — phase 별 ✅ / ❌, 최종 검증, 🔴 사람이 정할 결정. 휴대폰용 페이지 링크도 있다
2. **화면** — `node scripts/dev.mjs --open`. 관리자는 `/admin` 에서 **`admin` / `1234`**, 고객 화면은 소셜 로그인 버튼 — OAuth 키가 없으면 테스트 고객으로 들어간다 (로컬 전용)
3. **테마** — 고객 화면은 후보 테마가 전부 들어 있다. 고객 레이아웃의 `data-theme` 값만 바꿔 보며 고른다
4. **고칠 게 있으면** 그냥 말한다. "표는 가운데 정렬" 처럼 다음 프로젝트에도 적용할 취향이면 [`DESIGN.md`](DESIGN.md) 0장 "사람이 정한 취향" 에 쌓인다
5. **마음에 들면** push · merge 를 요청한다 (무인 실행은 하지 않는다)

### 손으로 부를 때

| 커맨드 | 언제 |
| --- | --- |
| `/feature` `/design` `/fullstack` `/fix` | 기능 하나 · 화면 하나 · 버그 하나 |
| `/test {도메인}` | 라우터 하나를 끝낸 뒤 엣지 케이스까지 |
| `/verify` | autopilot 마무리 · 배포 전 — 검증 명령 + 보안 + 의존성 + 완료 기준 대조 (푸시마다는 CI 가 E2E 까지) |
| `/autopilot status` · `stop` | 무인 실행 상태 보기 · 끄기 |
| `/setup` · `/seo_check` | 하나씩 확인하며 고칠 때 · 배포 설정 / 푸시 전 SEO |

## 2. 시작하기

### Claude Code 로 — 개발 도구가 없어도 된다

1. VS Code + Claude Code 설치 — [`docs/guides/00-claude-code.html`](docs/guides/00-claude-code.html)
2. GitHub 의 **Use this template** 로 받아 VS Code 로 연다 — [`01-get-template.html`](docs/guides/01-get-template.html)
3. Claude 패널에 만들고 싶은 걸 말한다 — 처음 연 폴더면 `/start` 로 이어진다

로컬 기본값은 묻지 않고 정한다.

| | 기본값 |
| --- | --- |
| MySQL | 이미 떠 있으면 거기에 프로젝트 이름으로 DB 3개(개발 · pytest · E2E). 없으면 MySQL 8.4 를 윈도우 서비스로 설치한다 (확인 창 "예" 한 번). 이미 있던 MySQL 의 비밀번호가 다르면 메모장으로 적게 한다 |
| Redis | 이미 떠 있으면 빈 번호. 없으면 메모리 Redis (로컬 전용 · 운영 서버는 진짜 Redis) |
| 계정 | 관리자 `admin` / `1234` · 테스트 고객 `test` / `1234` — 키 없이 소셜 로그인 버튼을 누르면 이걸로 (운영에서는 만들지 않는다) |
| 시크릿 | `jwt_secret` · `hash_key` 새로 생성 — 화면에 찍지 않는다 |

### 손으로

필요한 것: [uv](https://docs.astral.sh/uv/)(파이썬은 uv 가 받는다) · Node 20+ · MySQL 8 (없으면 `/start` 가 설치한다. 손으로는 Windows 에서 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-mysql.ps1`)

```bash
cp backend/.env.example backend/.env       # 키마다 주석이 있다
cp frontend/.env.example frontend/.env
uv --directory backend run python -m scripts.prepare_local check     # MySQL · Redis 접속 확인
uv --directory backend run python -m scripts.prepare_local databases db_example db_base_test db_base_e2e   # DB 3개 (개발 · pytest · E2E) — .env 의 이름과 같게
uv --directory backend run python -m scripts.prepare_local secrets   # jwt_secret · hash_key
uv --directory backend run alembic upgrade head
uv --directory backend run python -m scripts.prepare_local admin     # admin / 1234
npm --prefix frontend ci       # install 은 npm 10.9 에서 --prefix 를 무시하고 루트 package.json 을 찾다 실패한다
node scripts/dev.mjs --open    # 백엔드 + 프론트 한 번에 · 끄기: node scripts/dev.mjs stop
```

- 프론트 · 백엔드 호스트를 섞지 말 것 (`localhost` ↔ `127.0.0.1`) — 쿠키가 안 실려 "로그인은 200인데 세션 없음"
- 첫 실행에 `migrate.sh` 를 쓰지 말 것 — 리비전을 **새로 만드는** 스크립트다
- Redis 없이: `backend/.env` 에 `local_redis_host=memory`
- 기동 로그 첫 줄 `설정: env=local … cookie(…)` 에서 인식된 환경을 확인한다
- OAuth 키를 비워 두면 소셜 로그인만 꺼지고 서버는 뜬다

## 3. 들어 있는 것

| | 포함 | 없음 |
| --- | --- | --- |
| 인증 | 로그인 · refresh 로테이션 + 재사용 탐지 · 세션 무효화 · Google · Kakao OAuth · user / admin 이중 세션 | 회원가입 화면 · 비밀번호 재설정 · 이메일 인증 |
| 백엔드 | 계층 구조 · DI · 응답 규약 · 에러코드 · 로깅 · Alembic · 페이지네이션 · 업로드 · 레이트리밋 | 도메인 로직 |
| 프론트 | 디자인 토큰(라이트 · 다크) · 관리자 UI 킷 · **고객 UI 킷**(`/dev/ui` 미리보기) · 라우트 가드 | 도메인 화면 |
| 모듈 | 넣기: 스케줄러 · AI(Claude · OpenAI · Gemini) / 빼기: OAuth · WebSocket · 업로드 — `/plan` 이 골라 phase 에 넣는다 | |
| 테스트 | pytest · vitest · Playwright E2E · CI 마이그레이션 검사 | 부하 테스트 |
| 인프라 | nginx · systemd · GitHub Actions · Terraform 자동 배포 + 롤백 | 컨테이너 배포 · SSR |

| 계층 | 기술 |
| --- | --- |
| Frontend | React 19 · TypeScript · Vite 6 · TanStack Query v5 · Tailwind CSS v3 · React Router v7 |
| Backend | FastAPI · SQLAlchemy 2.0 (async) · Pydantic v2 · MySQL 8 · Redis 7 |
| 인증 | PyJWT · HttpOnly 쿠키 · Argon2 · OAuth |
| 도구 | uv · ruff · GitHub Actions · Terraform |

**설계에서 지킨 것**

- `router → service → repository` 를 타입으로 고정한다 — `p: UserProvider` 하나에 DI 와 인증
- 설정 실수는 기동 시점에 잡는다 — DB · Redis 연결 fail-fast, 쿠키가 조용히 깨지는 조합은 경고
- 인증 계약은 타입으로 맞춘다 — 백엔드 `SessionOut` ↔ 프론트 `UserInfo` 1:1

## 4. 구조

```
backend/      FastAPI — app/core(설정 · DB · 인증 · 로깅) · app/module(도메인마다 router → service → repository)
frontend/     React — container(페이지) · component(admin · client UI 킷) · hooks · context
deploy/       nginx · systemd (자동 배포가 자리표시만 바꿔 깐다)
infra/        Terraform · deploy.sh · rollback.sh
docs/guides/  처음 쓰는 사람용 안내 페이지
scripts/      dev.mjs — 개발 서버를 빈 포트로
tools/office/ 사무실 — 직원(에이전트)이 일하는 모습을 도트 사무실로 보고 일을 맡긴다 (cd tools/office && npm install && npm start)
.claude/      commands · agents(plan · dev · verify) · hooks · skills(security · deploy · modules · seo) — 새 프로젝트에서는 git 밖(`/start` 가 뺀다)
```

## 5. 더 자세히

| 무엇 | 어디 |
| --- | --- |
| 인증 계약 · 무한 새로고침 · 작업 원칙 · phase 양식 · 검증 명령 · 배포 주의 | [`CLAUDE.md`](CLAUDE.md) |
| 라우터 패턴 · 응답 규약 · 레이트리밋 · 세션 무효화 · 마이그레이션 · 테스트 | [`backend/CLAUDE.md`](backend/CLAUDE.md) |
| useAPI · 인증 상태 · 라우트 가드 · E2E | [`frontend/CLAUDE.md`](frontend/CLAUDE.md) |
| 사람이 정한 취향 · 토큰 · UI 킷 규칙 | [`DESIGN.md`](DESIGN.md) |
| API 전체 | `http://localhost:8000/docs` |
| 자동 배포 (Terraform · CI · 롤백) / 손 배포 | [`infra/README.md`](infra/README.md) / [`deploy/README.md`](deploy/README.md) |
| 지금 상태 · 남은 것 / 바꾼 이유 · 함정 | [`need.md`](need.md) / [`CHANGELOG.md`](CHANGELOG.md) |

## 6. 배포

무인 실행은 배포하지 않는다. 결과를 확인한 뒤 Claude 에게 **"배포해줘"** 라고 하면 준비부터 진행한다 —
AWS 키 · 도메인 · 앞단 고르기처럼 사람이 할 일에서만 멈추고, 이미 된 단계는 건너뛴다 ([`infra/README.md`](infra/README.md) 순서). 한 번 연결하면
main 에 푸시할 때마다 테스트 → 빌드 → 서버 배포 → 헬스체크, 실패하면 이전 릴리스로 자동 복귀한다.
앞단은 Cloudflare(기본, 무료) 또는 AWS ALB. 키는 내 PC 의 `infra/.env` 에만 있고 운영 `.env` 는 SSM 에서 만들어진다.

## 7. 트러블슈팅

| 증상 | 확인 |
| --- | --- |
| 로그인은 200인데 세션이 안 잡힘 | 쿠키가 저장됐는지 → 호스트 섞임(`localhost` ↔ `127.0.0.1`) → `{env}_domain` → `APP_ENV` |
| 무한 새로고침 · 401 반복 | `user_info` 쿠키가 남았는지 — [`CLAUDE.md`](CLAUDE.md) "무한 새로고침 주의" |
| 기동 즉시 종료 | DB · Redis 연결 실패 — 로그에 원인이 찍힌다 |
| 갑자기 429 | 로그인 한도 — IP 10회/분 · 계정 5회 실패/10분 |
| CORS 차단 | `{env}_domain` 에 포트까지 (스킴은 뺀다) |
| 526 · 52x · 배포 실패 | [`infra/README.md`](infra/README.md) · Claude 에게 "배포 실패" (deploy 스킬) |
| 무인 실행이 멈춤 | `/autopilot status` — 다시 `/autopilot` 이면 이어서 돈다 |

시크릿은 `.env` 에만 두고 저장소에 올리지 않는다.
