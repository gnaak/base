# autopilot — 시작 (처음 한 번)

> `SKILL.md` 에서 옮겨 왔다 — phase 마다 새 대화가 읽는 본문을 줄이려고. 처음 시작할 때만 읽는다.

## 1. 시작 전 — 안 맞으면 밤새 한 칸도 못 간다

사람이 불렀으면 짧게 확인시키고 시작한다. `/plan` 이 이어 불렀으면(사람이 없다) 스스로 확인하고, 안 되는 것은 `DECISIONS.md` ⛔ 에 적고 할 수 있는 만큼 간다.

- 권한 창이 뜨면 거기서 멈춘다 — 편집 자동 승인(`acceptEdits` — Shift+Tab · VS Code 모드 선택)과 `Bash` · `PowerShell` · `Skill` 허용(`.claude/settings.json`, 폴더 신뢰 필요)
- 다른 Stop 훅(`/goal` · `ralph-loop` · `security-guidance` 등)과 같이 켜지 않는다 — 지시가 섞인다
- 외부 mod · 플러그인은 끈다 — PreToolUse 훅이 막은 명령도 승인할 수 있다
- `node` 가 PATH 에 있다 (게이트가 Node 다)
- 로컬 MySQL · Redis 가 떠 있고 `backend/.env` 가 맞다 (`/setup` ②). E2E 는 `db_base_e2e`(프로젝트 이름) DB

## 2. 시작

1. `PROJECT.md` 가 없으면 멈추고 `/plan` 을 먼저 하라고 보고한다
2. 브랜치는 지금 것(보통 `main`) 그대로 — 게이트가 시작 지점에 태그 `before-autopilot-{run id}` 를 남긴다
3. **작업 트리를 깨끗하게** — `/plan` 산출물(`PRD/` · `PROJECT.md` · `PROGRESS.md` · `DECISIONS.md`)이 커밋 안 됐으면 `[기획] /plan 산출물` 로 커밋.
   그 밖의 변경이 있으면 멈추고 보고한다 (남의 작업일 수 있다)
4. **기준선** — 루트 `CLAUDE.md` 의 검증 명령을 한 번 (`/start` 는 테스트를 여기에 맡긴다). 설정 문제(DB 이름 · Redis 번호)면 고치고 다시 (최대 2번).
   코드가 이미 깨져 있으면 고치지 말고 `DECISIONS.md` ⛔ 에 "시작 전부터 깨져 있음" — phase 가 깬 것과 구분한다
5. `node .claude/hooks/autopilot-gate.mjs start` — 출력의 **run id** 를 기억한다 (마무리에 쓴다). 거부되면 이유를 고치고 다시
6. **화면 띄우기** — `node scripts/dev.mjs --open` 을 **포그라운드로** (스스로 띄우고 2분 안에 끝난다).
   실패해도 멈추지 않는다 (출력의 로그 끝을 `DECISIONS.md` 🔍 에). **끝나도 끄지 않는다** — 아침에 바로 본다
7. "이제부터 사람 없이 끝까지 돕니다. 화면은 {출력의 주소} 에서 볼 수 있어요. 멈추려면 `/autopilot stop`" 이라고 알린다.
   **사무실이면 여기서 턴을 끝낸다** — 이 대화는 `/start` · `/plan` 이 쌓여 무거워서, 게이트가 1단계부터 새 대화(`/autopilot 이어서`)로 넘긴다.
   VS Code 면 바로 `SKILL.md` 3 (phase 하나)
