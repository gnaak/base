---
name: setup
description: 템플릿을 새 프로젝트로 가져왔을 때 바꿔야 할 것들을 훑고 고친다. clone 직후 1회.
allowed-tools: Bash PowerShell Skill WebSearch WebFetch Read Write Edit Glob Grep
---

$ARGUMENTS

이 템플릿을 새 프로젝트로 가져왔을 때 **반드시 바꿔야 하는 것들**을 점검하고 고친다.

> 처음 쓰는 사람은 **`/start`** 가 먼저다 — 아이디어 대화 · 도구 설치 · ①~④ 의 로컬 항목을 기본값으로 한 번에 하고 `/plan` 으로 넘어간다.
> `/setup` 은 항목을 하나씩 확인하며 고치고 싶을 때, 그리고 ⑤ 배포 설정을 할 때 쓴다.
`$ARGUMENTS` 에 프로젝트명·도메인이 있으면 활용하고, 없으면 물어본다.

먼저 상태를 훑어서 **무엇이 아직 템플릿 기본값인지** 표로 보여주고, 항목별로 승인받아 고친다.
한 번에 다 하지 말고 ①시크릿 → ②도메인 → ③브랜딩 → ④정리 순서로 끊어서 진행한다.

---

## ① 시크릿 — 안 바꾸면 보안 사고

| 확인 | 어떻게 |
| ---- | ------ |
| `backend/.env` 존재 | 없으면 `cp backend/.env.example backend/.env` |
| `frontend/.env` 존재 | 없으면 `cp frontend/.env.example frontend/.env` |
| `jwt_secret` · `hash_key` | **비어 있거나 다른 프로젝트 값이면 반드시 새로 생성** |

```bash
# 비우고 → 새로 채운다. 값은 출력하지 않는다 (Bash 에서 — PowerShell 5.1 은 빈 인자 "" 를 빼먹는다)
uv --directory backend run python -m scripts.prepare_local set jwt_secret ""
uv --directory backend run python -m scripts.prepare_local set hash_key ""
uv --directory backend run python -m scripts.prepare_local secrets
```

`.env` 를 읽어서(cat · Read) 값을 확인하지 않는다 — 비밀값이 대화 기록에 남는다.
다른 프로젝트 값인지 모르면 위처럼 새로 만든다 (로컬 세션만 끊긴다). 이미 새 값이면 마지막 줄만.

> **왜 중요한가** — `jwt_secret` 을 그대로 두면 **다른 프로젝트에서 발급한 토큰이 이 서비스에서도
> 통과한다.** `backend/tests/test_user_router.py` 의 `test_서명이_다르면_401` 이 이걸 고정하고 있다.

`.env` 가 `.gitignore` 에 걸려 있는지도 확인한다 (`git check-ignore -v backend/.env`).

## ② 도메인 · 환경

| 파일 | 키 | 할 일 |
| ---- | -- | ---- |
| `backend/.env` | `prod_domain` | 운영 도메인. **CORS 오리진과 쿠키 도메인이 여기서 유도된다** |
| `backend/.env` | `local_mysql_db` | 프로젝트별 DB 이름. **실제로 있는 DB 인지 확인** — 없으면 서버가 기동 때 죽는다 (없으면 만들지 물어본다) |
| `backend/.env` | `test_mysql_db` | `db_base_test` → 프로젝트명으로. local/prod 와 **절대 같으면 안 된다** |
| `frontend/e2e/env.ts` | `E2E_MYSQL_DB` 기본값 | `db_base_e2e` → 프로젝트명으로 (한 MySQL 에 여러 프로젝트가 있으면 겹친다). local·test 와도 다르게 |
| `backend/.env` | `local_redis_password` | **실제 Redis 와 맞출 것** — Redis 에 비밀번호가 없는데 값을 넣으면 `AUTH` 에러로 기동이 막힌다 |
| `backend/.env` | `redis_db` | 한 Redis 를 다른 프로젝트와 같이 쓰면 프로젝트마다 다른 번호 (0~14. 15 는 E2E) |
| `backend/.env` | `access_token_minutes` · `refresh_token_hours` | 서비스 성격에 맞게 (기본 30분 / 7일) |
| `backend/.env` | `cookie_samesite` | 프론트·백엔드가 같은 사이트면 `lax` 유지 |
| `frontend/.env` | `VITE_APP_PUBLIC_BASE_URL` | 백엔드 오리진 |
| `frontend/.env.production` | 전부 | 자동 배포면 손대지 않는다 — CI 가 SSM 에서 만든다. 손 배포면 example 을 복사해 운영 값으로. **비어 있으면 빌드가 빈 값으로 굳는다** |
| MySQL | DB 3개 (개발·pytest·E2E) | `PP databases db_{slug} db_{slug}_test db_{slug}_e2e` — 이름은 `.env` · `frontend/e2e/env.ts` 와 같게. `PP` = `uv --directory backend run python -m scripts.prepare_local` |

`{env}_domain` 규칙: 스킴 없이, CORS 때문에 포트까지, 서브도메인 공유가 필요할 때만 앞에 점.

**OAuth 를 쓴다면** — 키 발급 안내 `docs/guides/06-kakao-login.html` · `07-google-login.html` 을 브라우저로 연다
(카카오는 2025-12 콘솔 개편 · 이메일 필수 동의에 개인 개발자 비즈 앱 전환이 필요하다 — 안내에 있다).
키는 **대화로 받지 않는다** — `PP line kakao_client_id` 등으로 줄 번호를 얻어 `backend/.env` · `frontend/.env` 를 메모장으로 열어 사람이 적게 한다.
`{local,prod}_{google,kakao}_redirect_uri` 는 콘솔에 등록한 값과 **정확히** 일치해야 한다. 안 쓰면 키를 비워둬도 서버는 정상 기동하고,
아예 빼려면 `.claude/skills/modules/references/remove-oauth.md`.

## ③ 브랜딩 · 샘플 코드

| 위치 | 템플릿 기본값 | 할 일 |
| ---- | ------------- | ---- |
| `frontend/index.html` | `<title>BASE</title>` | 프로젝트명으로 |
| `frontend/index.html` | `google-site-verification` | **다른 프로젝트의 값이다. 지우거나 교체** |
| `frontend/index.html` | favicon `/image.png` | 파일을 교체 (`og:image` · 관리자 로그인 로고도 같은 파일). `/plan` 을 거쳤으면 phase 1 이 앱 아이콘으로 덮었다 |
| `frontend/src/container/admin/layout.tsx` | `adminMenu` 샘플 | 실제 메뉴로 |
| `CLAUDE.md` | 템플릿 설명 | 프로젝트 설명으로 (템플릿 `README.md` 는 `/start` 의 git 끊기가 지운다 — 남아 있으면 지우거나 프로젝트 것으로) |

> `google-site-verification` 은 특히 챙길 것 — 남의 서치 콘솔 확인 토큰이 박혀 있으면
> 내 사이트를 내가 소유 확인하지 못한다.

## ④ 정리 · 결정

- **`backend/alembic/versions/`** — `User`·`Admin` 테이블을 그대로 쓸지 결정한다.
  새로 시작하려면 리비전을 지우고 `sh migrate.sh "init"` 으로 다시 만든다
- **`need.md` · `CHANGELOG.md`** — 템플릿 개선 기록이다. `/start` 의 git 끊기(`scripts/fresh-git.mjs`)가 지운다 — 남아 있으면 지운다
- **`.claude/`** — 내 스킬 · 에이전트다. 같은 스크립트가 `.gitignore` 에 넣고 git 에서만 뺀다 (`git ls-files .claude` 가 비어 있어야 한다)
- **`PROJECT.md` · `PROGRESS.md` · `DECISIONS.md`** — 템플릿에 없다. 이 커맨드가 끝나면 **`/plan {아이디어}`** 로 만든다
  (기획이 이미 있으면 `CLAUDE.md` 의 phase 양식대로 직접 써도 된다)
- **`frontend/src/assets/`** · `public/image.png` — 샘플 이미지 교체
- **git 기록 끊기** — `node scripts/fresh-git.mjs` (`/start` 가 했으면 건너뛴다. `rm -rf .git` 은 쓰지 않는다)

## ⑤ 배포 설정

**자동 배포(`infra/`)는 여기서 하지 않는다** — 사람이 "배포해줘" 라고 하면 deploy 스킬이 처음부터 진행한다. 여기서는 짚어만 준다.
**자동 배포(`infra/`)를 쓸 거면** `deploy/` 의 `CHANGE` 는 건드리지 않는다 — `deploy.sh` 가 배포마다
자리표시를 바꿔 깐다. 대신 `infra/README.md` 의 "1회 준비" 를 안내한다:
`infra/.env`(AWS 키·CF 토큰) · `infra/terraform.tfvars`(`project`·`aws_account_id`·`domain`·`github_repo`·`edge`).
**앞단(`edge`)을 먼저 물어본다** — `cloudflare`(기본, 무료) / `aws`(Route 53 + ALB, 월 2~3만 원, CF 토큰 불필요).
이때 위 ② 의 `prod_*` · `frontend/.env.production` 은 채울 필요가 없다 (SSM 에서 온다).

**손으로 배포한다면** `CHANGE` 표시를 채운다. 상세는 `deploy/README.md`.

| 파일 | 바꿀 것 |
| ---- | ------ |
| `deploy/site.conf` | 도메인, `root`(frontend/dist), `/media` alias, 인증서 경로 |
| `deploy/fastapi.service` | `User`·`WorkingDirectory`·`PATH`·`ReadWritePaths` |
| `deploy/nginx.conf` | 보통 그대로. `user` 만 배포판에 맞게 |

**TLS 를 누가 끝내는지 먼저 물어본다** — Cloudflare / AWS ALB / EC2 직접(certbot).
답에 따라 `site.conf` 의 443 블록을 남길지 지울지가 갈린다.

> ⚠️ **어느 형태든 HTTP→HTTPS 리다이렉트가 있어야 한다.** 없으면 평문으로 들어온
> 사용자에게 `Secure` 쿠키가 저장되지 않아 "로그인은 200인데 세션이 안 잡힘" 이 난다.
> 앞단(Cloudflare·ALB)이 TLS 를 끝내면 nginx 는 이걸 모르므로 **앞단에서** 켜야 한다.

`fastapi.service` 의 `Environment="APP_ENV=prod"` 가 있는지 반드시 확인한다 —
없으면 호스트명 추측으로 떨어져 쿠키가 통째로 어긋난다.

## ⑥ 동작 확인

승인받고 아래를 순서대로 돌려서 **실제로 뜨는지** 확인한다.

MySQL 이 없으면(`check` 가 접속 안 됨) Windows 는 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-mysql.ps1` 로 설치한다.

```bash
uv --directory backend run python -m scripts.prepare_local check      # MySQL · Redis 접속 확인
uv --directory backend run python -m scripts.prepare_local databases db_{slug} db_{slug}_test db_{slug}_e2e
cd backend && uv sync && uv run alembic upgrade head   # migrate.sh 는 리비전 생성용 — 첫 실행에 쓰지 않는다
cd backend && uv run pytest
cd frontend && npm install && npm run check:types && npm test
```

서버를 띄웠다면 기동 로그의 `설정: env=... | cookie(...)` 줄을 읽고 보고한다 —
여기서 `env` 가 의도와 다르면 쿠키가 통째로 어긋난다.

---

## 보고 형식

```
| 항목 | 상태 | 조치 |
|---|---|---|
| jwt_secret | ❌ 비어 있음 | 새로 생성 필요 |
| prod_domain | ❌ 비어 있음 | 운영 도메인 입력 필요 |
| index.html title | ⚠️ "BASE" | 프로젝트명으로 |
| adminMenu | ⚠️ 샘플 | 실제 메뉴로 |
```

## 하지 말 것

- **`.env` 값을 임의로 채우지 말 것.** 도메인·DB 이름은 물어본다. 시크릿만 생성해도 되는지
  확인하고 진행한다
- `.env` 를 커밋하지 말 것
- 기존 프로젝트에서 이 커맨드를 돌리지 말 것 — **clone 직후 1회용**이다.
  이미 운영 중인 값을 템플릿 기본값으로 되돌릴 수 있다
