---
name: autopilot
description: "PROJECT.md 의 phase 를 사람 없이 끝까지 돈다 — phase 마다 구현 → 테스트 → 빠른 검사 → 커밋, 막히면 ❌ 로 적고 다음 phase, 마무리에 E2E · /verify full · DECISIONS.md 요약 + 아침 보고 페이지(파일). /plan 이 끝나면 자동으로 이어진다 (손으로도 부를 수 있다). 인자: 없음(시작·이어서) · status · stop."
allowed-tools: Bash PowerShell Skill Artifact WebSearch WebFetch Read Write Edit Glob Grep
---

$ARGUMENTS

`PROJECT.md` 의 phase 를 끝까지 **사람을 기다리지 않고** 개발한다.

Stop 훅(`.claude/hooks/autopilot-gate.mjs`)이 남은 phase 가 있으면 멈추지 못하게 하고 다음 지시를 준다. **근거로** 본다 —
✅ 라고 적어도 그 phase 의 커밋(제목 `[개발] N단계 - 이름`)과 `PROGRESS.md` 의 `- 검증:` 줄이 없으면 넘어가지 않는다.
상한: 진전 없이 3번 연속 멈춤 · phase 당 40턴 · 마무리 10턴 · 전체 400턴 — phase 상한에 걸리면 게이트가 그 phase 를 ❌ 로 적고 다음을 지시한다.
**사무실에서는 phase 커밋마다 대화가 끝나고 새 대화로 이어진다** (게이트가 멈추게 두고 사무실이 `/autopilot 이어서` 를 부른다) —
한 대화로 끝까지 가면 phase 가 갈수록 대화가 부풀어 토큰이 몇 배가 된다. 그래서 진행 상황은 늘 파일(`PROGRESS.md` · `DECISIONS.md` · 커밋)에 둔다

## 0. 인자

| 인자 | 할 일 |
| --- | --- |
| `stop` | `node .claude/hooks/autopilot-gate.mjs off` → 결과를 보고하고 끝 |
| `status` | `node .claude/hooks/autopilot-gate.mjs status` → 그대로 보여 주고 끝 |
| (없음) | 1 부터. 이미 켜져 있으면 같은 run 을 이어서 |
| `이어서 …` | 사무실이 phase 커밋마다 새 대화로 부르고, 사용 한도 뒤 자동 재개도 부른다. 게이트가 켜져 있으면 2 를 건너뛰고 3 부터 (남은 phase 가 없으면 6 마무리) — 커밋 안 된 변경은 멈춘 phase 의 것이니 이어서 끝낸다 |

사용 한도로 멈추면 (Windows) StopFailure 훅이 풀리는 시각에 보이지 않는 창으로 `/autopilot 이어서` 를 띄운다 (하루 10번까지).
사람이 손으로 `/autopilot` 하기 전에 `status` 를 본다 — 이어 가는 창이 "(살아 있음)" 이면 또 부르지 않는다 (둘이 같은 저장소를 고친다).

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
7. "이제부터 사람 없이 끝까지 돕니다. 화면은 {출력의 주소} 에서 볼 수 있어요. 멈추려면 `/autopilot stop`" 이라고 알리고 바로 phase 를 시작한다

## 3. phase 하나

`PROGRESS.md` 에서 ✅ · ❌ 가 아닌 첫 phase (phase 0 "준비"는 사람이 할 일이라 건너뛴다).

1. `PROGRESS.md` 그 phase 를 `- 상태: 🔄 진행중` · `node scripts/dev.mjs` 포그라운드로 (떠 있으면 주소만 — PC 를 껐다 켰거나 이어 가는 창이면 화면이 꺼져 있다)
2. **읽기** — `PROJECT.md` 의 그 phase(목표 · 기능 · 페이지 · 설정값 · 모듈 · 완료 기준 · 개발에서 다룰 것),
   `PRD/02_PRD.md` 의 그 F-ID, `PRD/03_PAGE.md` 의 그 P-ID, phase 1 이면 `PRD/04_DESIGN.md`
3. **구현** — 2 에서 읽었으니 **탐색 에이전트(be-researcher · fe-researcher)를 부르지 않는다**:
   a. **메인이 정한다** — 바꿀 파일과 **API 모양**(경로 · 요청/응답 스키마 · 에러코드 · 권한)을 몇 줄로. 기존 코드는 Grep · Read 로 짚는다
   b. 모델이 바뀌면 `be-db-modeler` → `cd backend && sh migrate.sh "{설명}"` 로 리비전을 만들고 읽어 본다.
      `DECISIONS.md` 🔍 에 "생성된 마이그레이션: {파일}" 한 줄 (사람이 운영 적용 전에 본다)
   c. **한 메시지에서 병렬로** — `be-api-builder`(외부 연동이면 `be-external-api` 도) · `fe-ui-builder`(a 의 API 모양을 넘겨 연결까지)
   d. **한 메시지에서 병렬로** — `be-test-writer`(라우터마다 · 테스트 이름이나 docstring 에 완료 기준 ID) · `fe-api-connector`(c 의 결과가
      API 모양과 어긋난 곳만 — 없으면 부르지 않는다)
   e. 백엔드만 · 화면만인 phase 는 그쪽만. 프롬프트에 a 의 결정과 해당 F-ID · P-ID 문장을 그대로 넣는다.
      한 에이전트에 phase 전체를 몰지 않는다 — 오래 살수록 매 요청 다시 읽는 문맥이 커진다
   - **모듈** 줄(`+scheduler` · `−websocket`)이 있으면 **기능보다 먼저** `.claude/skills/modules/references/` 의 그 레시피를 끝까지 —
     빼기는 확인 grep 이 0건이어야 끝. 운영 Parameter Store 에서 지울 키는 `DECISIONS.md` 🧑 에. `.claude/` 아래는 고치지 않는다 (modules 원칙 6)
4. **E2E 는 여기서 쓰지 않는다** — 마무리(6-2)에서 phase 전부를 한 번에. phase 에서는 빠른 검사만
5. **테스트가 앱 버그를 잡으면** (3d) 묻지 말고 앱을 고친다 (최대 3번). 그래도 안 되면 ⛔ 에
6. **`/verify phase {N} quick`**(린트 · 타입 · 단위 테스트) → ❌ 를 고치고 다시 (최대 2라운드). 빌드 · E2E · 보안 · 의존성 · 완료 기준 대조는 마무리의 `/verify full` 에서 한 번
7. **판정**
   - ✅ — quick 이 초록. ID 붙은 테스트가 없는 완료 기준은 ✅ 로 가되 `DECISIONS.md` 🔍 에 남긴다
   - ❌ — 2라운드 뒤에도 빨간 기계 검사가 남았다:
     ① `git stash push -u -m "autopilot phase {N}" -- . ":(exclude)PROGRESS.md" ":(exclude)DECISIONS.md"` 로 이 phase 의 변경을 치운다 (지우지 않는다 — 사람이 본다)
     ② `PROGRESS.md` 를 `- 상태: ❌ 실패 — {이유 한 줄}` ③ `DECISIONS.md` ⛔ 에 무엇이 막혔고 stash 이름이 무엇인지
     ④ `[개발] {N}단계 ❌ - {이유}` 로 커밋 (본문은 9 의 체크리스트). 깨진 코드를 커밋해 다음 phase 가 그 위에 쌓이게 하지 않는다
8. **✅ 기록** — `PROGRESS.md` 의 그 phase:
   ```
   - 상태: ✅ 완료
   - 완료 시각: YYYY-MM-DD HH:MM   ← `date '+%Y-%m-%d %H:%M'` 의 출력 그대로 (짐작해 적지 않는다)
   - 수행 내용: (한두 줄)
   - 검증: /verify phase N quick — 기계 ✅ · 완료 기준 테스트 있음 5 / 없음 1
   ```
9. **커밋** — `[개발] {N}단계 - {이름}`. **제목이 이 모양이어야 한다** (게이트의 근거). 본문은 완료 기준 체크리스트 — 그대로 팀즈 카드가 된다 (`scripts/teams.mjs`):
   ```
   [개발] 2단계 - 예약

   [v] F2-1 고객은 빈 시간대만 고를 수 있다
   [v] F2-2 예약하면 확인 메일이 간다
   [ ] F2-3 노쇼 3회면 예약이 막힌다 (E2E 는 마무리)

   다음: 3단계 결제
   ```
   완료 기준은 PROJECT.md 의 문장을 ID 째로. 그 ID 로 `backend/tests/` 를 Grep 해서 통과한 테스트가 있으면 `[v]`,
   없으면 `[ ]` 뒤 괄호에 사유 — 화면으로만 확인되는 기준은 `(E2E 는 마무리)`, 그 밖은 `(테스트 없음)`. 마지막 phase 면 `다음: 마무리`
10. **여기서 턴을 끝낸다** — 사무실이면 새 대화로 다음 phase 가 이어지고, VS Code 면 게이트가 다음 phase 를 지시한다

## 4. 결정이 필요할 때 — 묻지 않는다

루트 `CLAUDE.md` "무인 개발" 대로 하고, 기록할 곳은:

- 돈 · 법 · 범위(PRD 의 U\* 포함) → 더 안전한 기본값 + 설정값(`RawEnv` 필드 + 기본값 + `backend/.env.example`) + `DECISIONS.md` 🔴
- must 를 늘려야 하는 발견 → 늘리지 않는다. 🔴 "범위 결정 필요"
- 사람이 할 일(키 발급 · 심사 · 실제 결제 키 · 배포) → 테스트 키 · mock(`be-external-api`)으로 진행 + `DECISIONS.md` 🧑
- 되돌리기 쉬운 것(이름 · 배치 · 문구 · 구현 방식)은 기록하지 않아도 된다. 코드로 답이 나오는 것은 코드를 읽고 정한다 — 결정 목록을 늘리지 않는다

## 5. 넘지 않는 선 — 루트 `CLAUDE.md` 에 더해

- push · merge · PR · `main` 전환 · `terraform apply` · 배포 스크립트 · AWS 배포 명령은 PreToolUse 훅이 막는다 — 우회하지 말고 🧑 에
- 운영 `.env` 값을 쓰지 않는다. `--no-verify` 로 훅을 건너뛰지 않는다
- 사람이 만든 파일을 지우지 않는다 — 치워야 하면 stash

## 6. 마무리 — phase 가 전부 ✅ 또는 ❌

1. 커밋 안 된 변경을 정리한다 (phase 의 것이면 커밋, 아니면 stash)
2. **E2E** — ✅ phase 마다 `03_PAGE.md` 의 그 phase 페이지 흐름을 `frontend/e2e/phase-{N}.spec.ts` 로 쓴다.
   - **테스트 이름은 완료 기준 ID 로 시작** — `test("F3-2 남의 주문은 볼 수 없다", …)`. spec-checker 가 이 ID 로 찾는다
   - 로그인은 `e2e/helpers.ts` 의 `loginNewUser` · `loginAdmin`. 화면이 없는 phase 는 건너뛴다
   - 사람 대신 화면을 눌러 본다 — 버튼이 실제로 눌리는지(다른 요소가 가리지 않는지)까지
   - 다 쓰면 `[개발] E2E - 단계별 화면 흐름` 으로 커밋
3. **`/verify full`** — 빌드 · E2E · 보안 · 의존성 · 완료 기준 대조(phase 전부)는 여기서 한 번. 인프라 테스트(terraform · 배포 스모크)는 빼고 — push 하면 CI 가 돈다.
   보안 검토 대상은 이번 run 의 변경분(`before-autopilot-{run id}..HEAD` — verify 2).
   ❌ 는 고치고 다시 (최대 2라운드) — E2E 가 앱 버그를 잡았으면 앱을 고친다 (`[수정] {N}단계 - {요약}`), 보안은 `[수정] 보안 - {요약}`.
   그래도 남으면 `DECISIONS.md` 🔍 에 파일:줄과 함께
4. `DECISIONS.md` 맨 위(제목 바로 아래)에 이번 run 의 절을 넣고 "마지막 갱신" 줄을 고친다:
   ```markdown
   ## 🌙 무인 실행 결과 — run {run id}
   - 되돌릴 자리: before-autopilot-{run id} · {시작} → {끝}
   - phase: ✅ 1, 2, 4 · ❌ 3 (이유는 ⛔)
   - 최종 검증: /verify full — 기계 ✅ · 보안 ❌0 ⚠️2 · 완료 기준 충족 18 / 테스트 없음 2 / 미충족 1 · E2E 14
   - 페이지: .morning-report/report.html (사무실 서류함 "아침 보고")
   - 앱 보기: http://localhost:{포트} · 로그인 test / 1234 (꺼져 있으면 "화면 띄워줘")
   - 아침에 할 것: 🔴 2개 결정 — 가장 급한 것 하나를 한 줄로. "결정할게" 하면 하나씩 버튼으로 물어요
   ```
5. **아침 브리핑 페이지** — `morning-report` 스킬대로 (파일로 만든다). 못 만들었으면 `- 페이지: 없음 — {이유}` (빈칸이면 게이트가 끝내지 않는다)
6. `[문서] 무인 실행 결과 - run {run id}` 로 커밋
7. 알림 도구(PushNotification)가 있으면 "무인 실행 끝 — ✅ a · ❌ b · 결정 c개" 한 줄
8. 멈춘다 — 게이트가 요약(run id · 최종 검증 · 페이지 줄)과 깨끗한 작업 트리를 확인하고 autopilot 을 끈다

## 7. 사람이 돌아왔을 때

첫 보고는 `DECISIONS.md` 요약 그대로 — phase 결과, 🔴 결정, ❌ 이유와 stash 이름, 아침 보고 · 앱 보기.
push · merge 는 사람이 결과를 확인한 뒤 따로 요청한다.

**결정은 버튼으로 받는다** — 사람이 "결정할게" 하거나 🔴 를 물으면, 🔴 중 수고가 "다시 개발" 인 것부터 AskUserQuestion 으로 한 번에 4개까지:
질문 = 쉬운 말 한두 문장(지금 어떻게 돼 있고 바꾸면 무엇이 달라지는지), 선택지 = [지금대로 (추천) / 다른 길 — 그 내용 / 나중에].
답을 받으면 "다른 길" 은 값 하나면 바꾸고 다시 개발이면 `/fix` · `/feature` 로 고칠 일로 적고, 그 항목을 `DECISIONS.md` 의 `## ✅ 정함` 절로 옮긴다 (날짜 · 고른 것 한 줄).
"나중에" 는 그대로 둔다
