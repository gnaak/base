# 브라우저 E2E (Playwright) — frontend

> `frontend/CLAUDE.md` 에서 옮겨 왔다 — 이 부분을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

## 테스트 — 브라우저 E2E (Playwright, `e2e/`)

```bash
npx playwright install chromium   # 처음 한 번 (+ DB: uv --directory ../backend run python -m scripts.prepare_local databases db_base_e2e — /start 를 거쳤으면 이미 있다)
npm run e2e       # 마이그레이션 · 관리자 생성(globalSetup) → 백엔드 8100 · 프론트 3100 (쓰이고 있으면 +1) → 테스트
```

| 변수 | 기본값 (`e2e/env.ts`) | |
|---|---|---|
| `E2E_MYSQL_DB` | `db_base_e2e` | 백엔드 `LOCAL_MYSQL_DB` 로 넘어간다 (`.env` 는 그대로) |
| `E2E_REDIS_DB` | `15` | 한 Redis 를 여러 프로젝트가 써도 키가 안 섞이게 |
| `E2E_WEB_PORT` / `E2E_API_PORT` | `3100` / `8100` 부터 빈 번호 | 떠 있는 서버를 재사용하지 않는다 (다른 프로젝트 서버를 테스트하지 않게) — 여러 프로젝트 E2E 가 같이 돌아도 된다 |

- **CI 에서는 돌리지 않는다** — 브라우저 설치 · 실행이 가장 오래 걸려 Actions 요금이 컸다. 푸시 전 `/verify` · 무인 개발 마무리에서 로컬로 돈다.
  빈 DB 에 마이그레이션 적용 · `alembic check`(모델 · 리비전 어긋남)는 CI 의 backend 잡이 본다
- vitest(jsdom)로 안 보이는 것을 본다 — 페이지 **재로드**, 쿠키가 실제로 지워지는지, 모달 버튼이 실제로 눌리는지(가려지면 클릭 실패), 다크모드 · 모바일 드로어
- 본보기 `e2e/session.spec.ts` — 죽은 세션 쿠키로 들어가도 **재로드 0번**. `load` 이벤트와 window 표식으로 센다
  (`framenavigated` 는 라우트 이동도 세서 루프 판정에 쓰면 안 된다)
- 로그인 한도(IP 10회/분) 때문에 workers 1 로 돈다 — 로그인 횟수를 늘릴 땐 이 한도를 생각할 것
- 선택자는 역할 · 이름(`getByRole("button", { name: "로그아웃" })`). 글자 없는 버튼엔 `aria-label`
- **가끔만 실패하는 테스트**는 다시 돌려 넘기지 않는다 — `retries` 를 올리거나 `waitForTimeout` 같은 고정 대기 · `skip` 을 넣지 않는다 (그러면 "다시 돌리면 된다" 가 습관이 된다).
  원인(요소 · 응답을 `expect(…).toBeVisible()` · `waitForResponse` 로 기다리지 않음, 테스트끼리 같은 데이터를 씀)을 찾아 고친다.
  못 찾으면 그 테스트를 지우고 이유를 남긴다 (무인이면 `DECISIONS.md` 🔍, 아니면 커밋 본문)
