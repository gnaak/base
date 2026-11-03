<h1 align="center">Base</h1>

<p align="center"><b>말하면 만들어지는 웹앱 — Claude Code 직원들이 일하는 사무실</b></p>

만들고 싶은 걸 말하면 내 PC 의 Claude Code 직원(에이전트)들이 기획 → 화면 · API · 테스트 → 검증까지 이어서 만든다.
그 모습을 도트 **사무실**로 보며 일을 맡기고 결재한다. 여럿이 쓰면 **건물** 하나에 각자의 사무실이 모인다.

| 층 | 무엇 |
| --- | --- |
| **템플릿** | FastAPI + React 풀스택. 로그인 · 세션 · 관리자 화면 · 배포처럼 매번 다시 만드는 건 이미 들어 있다 — 무인 개발은 도메인 기능부터 |
| **직원** | `.claude/` 의 에이전트 · 스킬 · 훅. `/start` → `/plan` → `/autopilot` 이 사람 없이 이어서 만들고, 사람이 정할 것만 `DECISIONS.md` 에 모은다 |
| **사무실** | 직원들이 일하는 모습 · 진행 상황 · 결재 · 질문 · 현황표를 보는 화면 (`tools/office`). 이 PC 의 Claude Code 로그인으로 일한다 |
| **건물** | 사무실 서버를 올려 여럿이 쓴다 — 가입과 여왕개미(건물 주인) 승인, 내 PC 연결, 층별 안내, 회원 관리 |

## 1. 시작하기

### 건물로 — 팀 · 처음 쓰는 사람 (개발 도구가 없어도 된다)

1. 건물 주소에 들어가 **가입하기** — 아이디 · 비밀번호 · 캐릭터(남/여 · 이름). 여왕개미(건물 주인)가 승인하면 출입 게이트 안 사무실에 들어간다
2. **출입 게이트에서 E** (또는 설정 톱니의 **내 PC 연결**) → 나온 한 줄을 복사해 Windows 는 **PowerShell**, Mac 은 **터미널**에 붙여 넣는다.
   git · Node.js · Claude Code 설치 → 템플릿 받기 → 건물에 붙이기까지 한 번에 (처음 PC 는 5~10분, 창은 닫지 않는다)
3. 진행은 건물 화면의 **내 PC 연결** 창에도 단계마다 뜬다 — "입주 완료!" 면 건물 화면이 내 PC 사무실로 바뀐다. 막히면 그 자리에 이유가 나온다
4. **대표 책상**에 만들 것을 말한다 (처음이면 `/start`) — 일은 내 PC 의 Claude Code 가 내 Claude 계정으로 한다

### 혼자 — 내 PC 에서만

1. VS Code + Claude Code 설치 — [`docs/guides/00-claude-code.html`](docs/guides/00-claude-code.html)
2. 템플릿을 받아 VS Code 로 연다 — [`01-get-template.html`](docs/guides/01-get-template.html)
3. Claude 패널에 만들고 싶은 걸 말한다 — 처음 연 폴더면 `/start` 로 이어진다 (사무실은 원할 때 `node scripts/office.mjs --open`)

로컬 기본값은 묻지 않고 정한다.

| | 기본값 |
| --- | --- |
| MySQL | 이미 떠 있으면 거기에 프로젝트 이름으로 DB 3개(개발 · pytest · E2E). 없으면 MySQL 8.4 를 윈도우 서비스로 설치한다 (확인 창 "예" 한 번) |
| Redis | 이미 떠 있으면 빈 번호. 없으면 메모리 Redis (로컬 전용 · 운영 서버는 진짜 Redis) |
| 계정 | 관리자 `admin` / `1234` · 테스트 고객 `test` / `1234` — 키 없이 소셜 로그인 버튼을 누르면 이걸로 (운영에서는 만들지 않는다) |
| 시크릿 | `jwt_secret` · `hash_key` 새로 생성 — 화면에 찍지 않는다 |

### 손으로 — 개발자

필요한 것: [uv](https://docs.astral.sh/uv/)(파이썬은 uv 가 받는다) · Node 20+ · MySQL 8 (Windows 는 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-mysql.ps1`)

```bash
cp backend/.env.example backend/.env       # 키마다 주석이 있다
cp frontend/.env.example frontend/.env
uv --directory backend run python -m scripts.prepare_local check     # MySQL · Redis 접속 확인
uv --directory backend run python -m scripts.prepare_local databases db_example db_base_test db_base_e2e   # .env 의 이름과 같게
uv --directory backend run python -m scripts.prepare_local secrets   # jwt_secret · hash_key
uv --directory backend run alembic upgrade head
uv --directory backend run python -m scripts.prepare_local admin     # admin / 1234
npm --prefix frontend ci       # install 은 npm 10.9 에서 --prefix 를 무시한다
node scripts/dev.mjs --open    # 백엔드 + 프론트 · 끄기: node scripts/dev.mjs stop
node scripts/office.mjs --open # 사무실 · 끄기: node scripts/office.mjs stop
```

- 프론트 · 백엔드 호스트를 섞지 말 것 (`localhost` ↔ `127.0.0.1`) — 쿠키가 안 실려 "로그인은 200인데 세션 없음"
- 첫 실행에 `migrate.sh` 를 쓰지 말 것 — 리비전을 **새로 만드는** 스크립트다
- 기동 로그 첫 줄 `설정: env=local … cookie(…)` 에서 인식된 환경을 확인한다. OAuth 키를 비워 두면 소셜 로그인만 꺼진다

## 2. 진행 방식

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/flow-dark.svg">
  <img alt="말하기 → /start(준비 30분) → /plan(기획 1–2시간) → /autopilot(phase 마다 30분) → 아침 확인" src="docs/img/flow-light.svg" width="900">
</picture>

**사람이 하는 건 처음과 끝뿐이다.** 가운데 셋은 묻지 않고 이어진다.

| 단계 | 하는 일 | 사람 |
| --- | --- | --- |
| **말하기** | 대표 책상(또는 Claude 패널)에 만들 것을 말한다 — 한 줄, 고객과 나눈 대화, 계약서 파일(docx · hwpx · pdf) 무엇이든 | ✋ |
| **`/start`** | 대화로 범위를 정한다 → 도구 설치 → DB · 시크릿 · 이름 · git → 테스트 통과 확인 | 설치 확인 창 "예" 정도 |
| **`/plan`** | 리서치 5종(경쟁 · UX · 디자인 · 외부 연동 · 규제, 출처 URL 필수) → PRD → 페이지 맵 → 화면 테마 후보 → phase 계획(`PROJECT.md`) | — |
| **`/autopilot`** | phase 1 부터 끝까지: 구현 → 테스트 → 커밋. 막히면 ❌ 로 적고 다음 phase. 마무리에 E2E · 보안 검토 · 완료 기준 대조 | — |
| **아침 확인** | `DECISIONS.md` 를 읽고, 화면을 보고, 결정을 바꾼다 | ✋ |

| 사람 없이 도는 동안 | |
| --- | --- |
| 결정은 멈추지 않고 기록 | 되돌리기 쉬운 것(디자인 등)은 기본값으로. 돈 · 법 · 범위는 **안전한 쪽 기본값 + 설정값**으로 만들고 `DECISIONS.md` 에 — 아침에 바꾸는 건 코드가 아니라 값 하나 |
| 넘지 않는 선 | push · 배포 · 실제 결제 키는 훅이 막는다. 로컬 `main` 커밋과 로컬 DB 까지. 시작 지점 태그(`before-autopilot-…`)로 통째로 되돌릴 수 있다 |
| 근거로 진행 | ✅ 라고 적어도 커밋과 검증 줄이 없으면 다음으로 안 넘어간다. 진전 없이 3번 멈추면 그 phase 는 ❌ |
| 잠자기 · 사용 한도 | 끝날 때까지 PC 가 잠들지 않는다. 사용 한도에 걸리면 풀린 뒤 알아서 이어 간다 |

**아침에 볼 것** — ① `DECISIONS.md` 맨 위 "🌙 무인 실행 결과"(phase 별 ✅ / ❌ · 🔴 사람이 정할 결정) ② 화면 `node scripts/dev.mjs --open`
(관리자 `/admin` 은 `admin` / `1234`) ③ 고칠 게 있으면 그냥 말한다 — 다음 프로젝트에도 쓸 취향이면 `DESIGN*.md` 0장에 쌓인다 ④ 마음에 들면 push · merge 를 요청한다

| 손으로 부를 때 | 언제 |
| --- | --- |
| `/feature` `/design` `/fullstack` `/fix` | 기능 하나 · 화면 하나 · 버그 하나 |
| `/test {도메인}` | 라우터 하나를 끝낸 뒤 엣지 케이스까지 |
| `/verify` | 푸시 전 · autopilot 마무리 · 배포 전 — 검증 명령 + E2E + 보안 + 의존성 + 완료 기준 대조 |
| `/autopilot status` · `stop` | 무인 실행 상태 보기 · 끄기 |
| `/setup` · `/seo_check` | 새 프로젝트로 가져올 때 바꿀 것 훑기 · 푸시 전 SEO |

## 3. 사무실과 건물

**사무실** — 직원 = `.claude/agents/` 의 에이전트. 일을 받으면 자리에서 키보드를 치고, 끝나면 대표 자리로 보고하러 온다.
오른쪽 **대표 책상**에서 일을 맡기고 결재 · 질문에 답한다. 오른쪽 위 **진행 상황**은 직원들이 무엇을 생각하고 하는지, **현황표 · 데이터**는 직원별 일한 기록 · 고친 파일 · 사용량.
방향키로 걷고 E 로 말 걸기 · 앉기. 이 PC 의 Claude Code 로그인을 그대로 쓴다 — `ANTHROPIC_API_KEY` 가 잡혀 있으면 그쪽으로 과금되니 비워 둔다.

**건물** — 사무실 서버를 건물 모드로 올리면 여럿이 쓴다. 건물에는 Claude 가 없다 — 화면만 보여 주고, 일은 각자 PC 의 Claude Code 가 한다.

| | |
| --- | --- |
| 로그인 · 승인 | 아이디 · 비밀번호로 가입 → 여왕개미 승인. 같은 아이디로 다른 PC · 휴대폰에서도. 로비 · 밖은 같이 걷고 로비 채팅, 사무실 안은 각자 것 |
| 내 PC 연결 | 설치 한 줄 → 진행이 건물 화면에 단계마다. PC 에 한 번 붙이면 그 PC 에서 켜는 프로젝트 사무실이 다 붙는다 (위쪽 **내 프로젝트 칩**) |
| 층별 안내 | 로비 안내판 — 누구의 어떤 프로젝트가 몇 단계까지 했는지 · 일하는 중인지. 내 줄에서 들어가기 · 지우기 |
| 프로젝트 지우기 | 개발 서버를 끄고 폴더와 MySQL DB 까지 (건물 설치로 받은 폴더만 — 배포한 서버 · GitHub 저장소는 그대로) |
| 여왕개미 | 건물 주인 (다들 자기 사무실에선 대표). 왼쪽 위 **승인 대기** 패널 · **회원 관리**(접속 · PC 수 · 비번 초기화 · 내보내기). 내보낸 PC 에서 건물로 받은 폴더는 Claude 를 쓰는 순간 `.claude` 가 지워진다 |
| 알림 | 설정 톱니의 **알림 켜기** — 다른 탭을 볼 때 결재 · 질문 · 끝난 일 · (여왕개미) 새 가입 요청 |

건물 띄우기 · 환경 변수 · 템플릿 압축본 올리기 · 결재 판정은 [`tools/office/README.md`](tools/office/README.md).

## 4. 들어 있는 것

| | 포함 | 없음 |
| --- | --- | --- |
| 인증 | 로그인 · refresh 로테이션 + 재사용 탐지 · 세션 무효화 · Google · Kakao OAuth · user / admin 이중 세션 | 회원가입 화면 · 비밀번호 재설정 · 이메일 인증 |
| 백엔드 | 계층 구조 · DI · 응답 규약 · 에러코드 · 로깅 · Alembic · 페이지네이션 · 업로드 · 레이트리밋 | 도메인 로직 |
| 프론트 | 디자인 토큰(라이트 · 다크) · 관리자 UI 킷 · 고객 UI 킷(`/dev/ui` 미리보기) · 라우트 가드 | 도메인 화면 |
| 모듈 | 넣기: 스케줄러 · AI(Claude · OpenAI · Gemini) / 빼기: OAuth · WebSocket · 업로드 — `/plan` 이 골라 phase 에 넣는다 | |
| 테스트 | pytest · vitest · Playwright E2E · CI 마이그레이션 검사 | 부하 테스트 |
| 인프라 | nginx · systemd · GitHub Actions · Terraform 자동 배포 + 롤백 | 컨테이너 배포 · SSR |
| 사무실 | 직원 화면 · 결재 · 질문 · 현황표 · 건물 모드(가입 · 승인 · 내 PC 연결 · 설치 진행 · 회원 관리 · 알림) | |

| 계층 | 기술 |
| --- | --- |
| Frontend | React 19 · TypeScript · Vite 6 · TanStack Query v5 · Tailwind CSS v3 · React Router v7 |
| Backend | FastAPI · SQLAlchemy 2.0 (async) · Pydantic v2 · MySQL 8 · Redis 7 |
| 인증 | PyJWT · HttpOnly 쿠키 · Argon2 · OAuth |
| 사무실 | Node · Claude Agent SDK · 캔버스 도트 (빌드 없음) |
| 도구 | uv · ruff · GitHub Actions · Terraform |

**설계에서 지킨 것** — `router → service → repository` 를 타입으로 고정한다(`p: UserProvider` 하나에 DI 와 인증) ·
설정 실수는 기동 시점에 잡는다(DB · Redis 연결 fail-fast) · 인증 계약은 타입으로 맞춘다(백엔드 `SessionOut` ↔ 프론트 `UserInfo` 1:1)

## 5. 구조

```
backend/        FastAPI — app/core(설정 · DB · 인증 · 로깅) · app/module(도메인마다 router → service → repository) · scripts(prepare_local …)
frontend/       React — container(페이지) · component(admin · client UI 킷) · hooks · context
tools/office/   사무실 — server.mjs(직원 · 결재 · 건물 모드) · public(도트 화면) · install.ps1 · install.sh(건물 설치 한 줄)
scripts/        dev.mjs(개발 서버) · office.mjs(사무실 켜기 · 건물 연결) · teams.mjs(팀즈 알림)
.claude/        agents(plan · dev · verify · ops) · skills · commands · hooks — 새 프로젝트에서는 git 밖 (/start 가 뺀다)
deploy/         nginx · systemd (자동 배포가 자리표시만 바꿔 깐다)
infra/          Terraform · deploy.sh · rollback.sh
docs/guides/    처음 쓰는 사람용 안내 페이지
```

## 6. 더 자세히

| 무엇 | 어디 |
| --- | --- |
| 인증 계약 · 무한 새로고침 · 작업 원칙 · 검증 명령 · 커밋 규칙 · 배포 주의 | [`CLAUDE.md`](CLAUDE.md) |
| 라우터 패턴 · 응답 규약 · 마이그레이션 · 테스트 | [`backend/CLAUDE.md`](backend/CLAUDE.md) |
| 인증 · 세션 무효화 · 레이트리밋 · 도메인 · 업로드 · 관리자 계정 · 로깅 · WebSocket (건드릴 때만) | [`backend/docs/`](backend/docs/) |
| useAPI · 인증 상태 · 라우트 가드 · E2E | [`frontend/CLAUDE.md`](frontend/CLAUDE.md) |
| OAuth state · 동의 시트 (건드릴 때만) | [`frontend/docs/auth.md`](frontend/docs/auth.md) |
| 사람이 정한 취향 · 토큰 · UI 킷 규칙 | [`DESIGN.md`](DESIGN.md)(공통) · [`DESIGN-tokens.md`](DESIGN-tokens.md)(토큰 표) · [`DESIGN-admin.md`](DESIGN-admin.md) · [`DESIGN-client.md`](DESIGN-client.md) · [`DESIGN-app.md`](DESIGN-app.md) · [`DESIGN-web.md`](DESIGN-web.md) |
| 사무실 · 건물 모드 · 결재 · 설치 한 줄 | [`tools/office/README.md`](tools/office/README.md) |
| 에이전트 · 스킬 · 훅 (받은 폴더 잠금 · 건물 확인 포함) | [`.claude/README.md`](.claude/README.md) |
| 자동 배포 (Terraform · CI · 롤백) / 손 배포 | [`infra/README.md`](infra/README.md) / [`deploy/README.md`](deploy/README.md) |
| 지금 상태 · 남은 것 / 바꾼 이유 · 함정 | [`need.md`](need.md) / [`CHANGELOG.md`](CHANGELOG.md) |
| API 전체 | `http://localhost:8000/docs` |

## 7. 배포

**만든 앱** — 무인 실행은 배포하지 않는다. 결과를 확인한 뒤 Claude 에게 **"배포해줘"** 라고 하면 준비부터 진행한다 —
AWS 키 · 도메인 · 앞단 고르기처럼 사람이 할 일에서만 멈추고, 이미 된 단계는 건너뛴다. 한 번 연결하면 main 에 푸시할 때마다
테스트 → 빌드 → 서버 배포 → 헬스체크, 실패하면 이전 릴리스로 자동 복귀한다. 앞단은 Cloudflare(기본, 무료) 또는 AWS ALB.
키는 내 PC 의 `infra/.env` 에만 있고 운영 `.env` 는 SSM 에서 만들어진다.

**건물** — 사무실 서버를 `OFFICE_HUB=1` 로 nginx 뒤에 띄운다 (Docker 없이 systemd). 템플릿 압축본(`git archive`)을 건물에 올려 두면
설치 한 줄이 그걸 받아 간다 — base 를 고치면 다시 올린다. 서버 위치 · 올리는 순서는 [`tools/office/README.md`](tools/office/README.md) "건물 서버에 올리기".

## 8. 트러블슈팅

| 증상 | 확인 |
| --- | --- |
| 설치 줄을 붙여 넣었는데 안 붙어요 | 건물 화면의 **내 PC 연결** 창에 막힌 단계와 이유가 뜬다. 같은 폴더 이름으로 새 줄을 다시 붙여 넣으면 받다 끊긴 폴더는 새로 받는다 |
| 새로 만든 직원이 내 사무실에 안 보여요 | 사무실 안은 PC 폴더 것으로 그린다 — 설정 톱니의 **사무실 새 단장** (예전 PC 는 '내 PC 연결' 의 새 줄을 한 번 더 붙여 넣기) |
| 내 PC 사무실이 꺼져 있다고 나와요 | 그 프로젝트 폴더에서 `node scripts/office.mjs` — 켜면 15초 안에 건물에 붙는다. PC 를 켤 때마다 저절로 켜지게: 그 폴더에서 `node scripts/office.mjs autostart` (설치 줄로 붙인 폴더는 이미 켜져 있다) |
| 로그인은 200인데 세션이 안 잡힘 (만든 앱) | 쿠키가 저장됐는지 → 호스트 섞임(`localhost` ↔ `127.0.0.1`) → `{env}_domain` → `APP_ENV` |
| 무한 새로고침 · 401 반복 (만든 앱) | `user_info` 쿠키가 남았는지 — [`CLAUDE.md`](CLAUDE.md) "무한 새로고침 주의" |
| 기동 즉시 종료 | DB · Redis 연결 실패 — 로그에 원인이 찍힌다 |
| 갑자기 429 | 로그인 한도 — 만든 앱은 IP 10회/분 · 계정 5회 실패/10분, 건물은 아이디마다 10분에 5번 |
| 526 · 52x · 배포 실패 | [`infra/README.md`](infra/README.md) · Claude 에게 "배포 실패" (deploy 스킬) |
| 무인 실행이 멈춤 | `/autopilot status` — 다시 `/autopilot` 이면 이어서 돈다 |
| "[잠긴 폴더]" · "[막힌 폴더]" | 받은 폴더 잠금(오늘 비밀번호) · 여왕개미가 내보낸 PC — [`.claude/README.md`](.claude/README.md) "훅" |

시크릿은 `.env` 에만 두고 저장소에 올리지 않는다.
