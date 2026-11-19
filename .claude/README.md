# .claude — 에이전트 · 스킬 · 훅을 고칠 때

## 구성

| 위치 | 내용 |
| --- | --- |
| `skills/` · `commands/` | `/start` → `/plan` → `/autopilot` (또는 `/feature` · `/design` · `/fullstack` · `/fix` · `/test`) → `/verify` · `/seo_check`. `deploy` · `modules` · `security` · `seo` · `morning-report`(autopilot 마무리가 부른다) · `screen-spec`(다 만든 앱 → 화면 기획서) |
| `agents/` | `plan/`(리서치 · PRD · 페이지 맵 · 디자인 · 화면 기획서의 화면) · `dev/backend/`(탐색 · 모델 · API · 외부 연동) · `dev/frontend/`(탐색 · 작성) · `verify/`(테스트 작성 · 보안 검토 · 완료 기준 대조) · `ops/`(탐색 `Explore` · 로그 보기 · 청소) |
| `hooks/` · `settings.json` | 아래 "훅" |

## 에이전트 파일 규칙

- 폴더는 사람이 보기 위한 정리일 뿐 — Claude 는 `description` 만 보고 고른다
- 도구 제한은 **`tools:`** 필드다. `allowed-tools:`(커맨드 · 스킬용)를 쓰면 조용히 무시되고 모든 도구가 열린다.
  탐색 전담은 `Read, Grep, Glob` 만 — "터미널 금지"를 적는 것보다 도구를 빼는 게 확실하다
- 모델은 **판단 · 설계 · 검토 = `opus`**(DB 모델링 · 외부 연동 · PRD · 리뷰어 · 보안), **탐색 · 구현 · 테스트 작성 · 정리(페이지 맵 · 디자인 토큰) = `sonnet`**.
  haiku 는 쓰지 않는다 — 탐색이 틀리면 뒤 단계가 전부 틀린다.
  내장 `Explore` 는 세션 모델(메인이 Opus 면 Opus)로 돈다 — `ops/explore.md` 가 같은 이름으로 덮어 `sonnet` 으로 돌린다.
  무인 개발을 단계마다 잇는 실장 세션도 `sonnet` (사무실 `server.mjs` 의 `/autopilot 이어서` · 게이트의 자동 재개 `--model`) — 가장 많은 턴을 도는 자리다
- 생각하는 양은 **`effort:`** — 탐색 · 구현 · 정리는 `medium`, 검토 · 판단은 기본값.
  구현 에이전트는 `Bash` 를 갖되 자기 결과 확인(린트 · 그 도메인 테스트)에만 쓴다
- 에이전트 파일은 고친 뒤 **반영까지 몇 분** 걸릴 수 있다 (커맨드는 바로). 도구 제한은 "지금 가진 도구 목록만 답하라"로 확인한다
- **에이전트 · 스킬 문서는 짧게** — 루트 `CLAUDE.md` 는 모든 에이전트에 매번 실린다. 거기 있는 규칙을 다시 적지 않고,
  특정 작업에만 필요한 것은 그 스킬로 둔다. 사연 · 코드를 보면 아는 설명은 쓰지 않는다

## 훅

- **SessionStart**(`session-start.sh`) — 막 받은 템플릿이면 첫 메시지부터 `/start`.
  `settings.local.json` 이 없으면 `settings.json` 의 허용 목록으로 만든다 — 신뢰 전 폴더는 `settings.json` 의 허용도 스킬의 `allowed-tools` 도
  안 먹어 셸 명령마다 확인 창이 뜨는데, git 에 안 올라가는 local 파일의 허용은 먹는다 (VS Code 확장은 신뢰 창을 띄우지 않는다)
- **Stop · PreToolUse**(`autopilot-gate.mjs`) — `/autopilot` 이 켜진 동안만: 남은 phase 지시 · 진전 없으면 ❌ · push · merge · 배포 차단 ·
  확인 창에서 멈출 호출(`.claude/` 아래 편집 · 백그라운드 셸) 거부 · 검사 설정(CI · 린트 · Playwright · vite · tsconfig) 편집 거부(모듈 줄이 있는 phase 는 허용) ·
  마무리 전 ❌ phase 다시 열기(한 번) · phase 팀즈 카드. 하위 에이전트가 일하는 동안의 Stop 은 막지도 세지도 않는다
  (세션 기록의 `async_launched` 중 완료 알림이 없는 것, 30분까지 — 알림이 세션을 다시 깨운다). Node 가 없으면 조용히 넘어간다
- **PostToolUse**(`scripts/teams.mjs commits`) — 셸 호출이 끝날 때마다 이 PC 에서 새로 만든 커밋(reflog 의 commit)을 팀즈 카드로. autopilot 이 아니어도 간다.
  pull · rebase 로 들어온 커밋은 보내지 않고, 처음 부르면 기준만 잡는다. 주소(`backend/.env` 의 `teams_webhook_url`)는 PC 마다 — git 에 없다
- **StopFailure** — 사용 한도 · API 오류로 멈춘 시각을 적고, (Windows) 풀리는 시각에 작업 스케줄러로 보이지 않는 Claude 를 띄워 `/autopilot 이어서`
- **잠자기 막기**(`autopilot-gate.mjs awake on/off`) — `/start` · `/plan` 이 켜고, autopilot 이 끝나거나 훅이 6시간 안 오면 풀린다
- **받은 폴더 잠금**(`lock.mjs` · `lock.sh`, PreToolUse `*` + SessionStart) — 주인 PC 가 아니면 날마다 첫 세션에 그날 비밀번호를 물을 때까지
  모든 도구를 막는다 (비밀번호 묻기와 `node .claude/hooks/lock.mjs try <비밀번호>`, 사무실 띄우기 `node scripts/office.mjs --open` 만 연다 —
  사무실 게이트도 같은 비밀번호를 묻는다 — 게이트는 틀려도 지우지 않고 10분에 5번까지만). 연 세션은 날이 바뀌어도 열려 있다 (밤새 도는 autopilot).
  3번 틀리면 그 폴더의 `.claude` 와 `CLAUDE.md`(루트 · frontend · backend)를 지운다 — `CLAUDE.md` 는 화면 · 안내에 알리지 않는다. 주인 = `~/.base/local.env` 의 `lock_seed` 가 `lock.json` 의 끝값과 맞는 PC —
  다른 PC 에서도 주인이려면 그 줄을 옮긴다. 비밀번호는 해시 체인이라 폴더의 값으로 오늘 · 내일 것을 못 만든다.
  Node 가 없으면 확인할 수 없어 막는다. 파일을 직접 고치는 개발자는 못 막는다 — "모르는 사람이 Claude 로 쓰는 것" 까지.
  **건물 설치 줄로 받은 폴더**(`.claude/autopilot/from-hub`)는 lock.json 이 없는 대신 **건물 확인** — 10분에 한 번 건물에 PC 열쇠(`~/.base/hub.json`)를 물어
  여왕개미(건물 주인)가 내보낸 PC(`revoked`)면 3번 틀린 것과 같이 지우고 막는다. 건물에 닿지 않거나 모르는 열쇠면 막지 않는다
- 위험 명령은 `settings.json` 의 deny

## 규칙을 더할 때

프로젝트에서 나온 지적 · 사고를 템플릿 규칙으로 올릴 때.

- **올리는 기준 — 셋 다 맞을 때만**: ① 두 곳 이상(두 프로젝트, 또는 한 프로젝트에서 두 번)에서 나왔다 ② 바뀐 파일 · 변경분으로 알아볼 수 있다 ③ 사람이 규칙으로 하자고 했다.
  한 번 나온 것은 그 프로젝트에 두고 기다린다
- **실패 하나에 규칙 하나를 붙이지 않는다** — 그 실패를 낳은 문서 절을 고친다. 실패한 출력 · 대화 문장을 규칙에 그대로 옮기지 않는다 (그 경우에만 맞는 규칙이 쌓인다)
- **놓을 곳은 기계가 잡는 쪽부터**: 린트 · 테스트 · 훅 → 부품 기본값 → 사고 체크리스트(`skills/verify/references/incidents.md` — 언제 · 확인 · 어기면) →
  그 작업의 스킬 · `docs/` → 루트 `CLAUDE.md` (모든 세션에 실려서 마지막)
- **더할 때 뺄 것도 본다** — 같은 문서에서 이제 린트 · 부품이 막는 것, 코드를 보면 아는 것을 함께 뺀다. 문서는 내버려 두면 길어지기만 한다

## 비용

비용은 대부분 "문맥 크기 × 요청 수" 다. 자동 정리(`autoCompactWindow`)는 기본값(1M 끝까지)으로 둔다 — 정리 직후에도 문맥이 11만쯤이라
20만으로 당기면 3~5분마다 정리돼 흐름이 끊긴다. 대신 메인 세션 비용이 두 배쯤 된다.
비용이 먼저면 `settings.json`(새 폴더는 `settings.local.json` 도)에 `"autoCompactWindow": 400000` — 17분에 한 번쯤.

## 사람이 부르는 말

루트 `CLAUDE.md` 에서 옮겨 왔다 (모든 세션 · 개미에 실리는 파일이라 줄였다).

- **받은 폴더 잠금** — 주인 PC 가 아니면 날마다 첫 세션에 비밀번호를 물어야 열린다 (3번 틀리면 `.claude` 삭제). 사람이 "오늘 비밀번호" 하면
  `node .claude/hooks/lock.mjs today` (그날 것은 `today 2026-10-19`, 며칠 치는 `list 7`) 의 결과를 그대로 보여 준다 (`.claude/README.md` "훅")
- **사람이 "○○ 한테 보내" 라고 할 때만** 팀즈로 보낸다 — `node scripts/teams.mjs list` 로 받는 사람(이름 · 별명, 예: `planner · 기획자`)을 보고
  `node scripts/teams.mjs to <이름> "<제목>" "<내용>"`. 스스로 · 훅에서 보내지 않는다. 글 · 링크만 간다 (파일은 첨부 안 됨 — 링크로).
  보낸 뒤 보낸 글을 그대로 보여 준다. 받는 사람 주소는 이 PC 의 `~/.base/local.env` 에 `<이름>_webhook_url` · `<이름>_webhook_label` 로 — `backend/.env` 에 두면 백엔드가 모르는 키라 기동을 거부한다
