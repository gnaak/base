---
name: verify
description: "검증을 한 번에 — 린트 · 타입 · 테스트 · 빌드 · E2E + 사고 체크리스트 + 보안 검토 + 의존성 취약점 + 완료 기준 대조. 푸시 전 · 배포 전 · 무인 개발 마무리(full). 인자: 없음(안 올린 변경) · full · phase N · phase N quick(린트 · 타입 · 단위 테스트만)."
allowed-tools: Bash PowerShell Skill WebSearch WebFetch Read Write Edit Glob Grep
---

$ARGUMENTS

코드를 **고치지 않는다** — 찾아서 보고만 한다. 고치는 건 사람이 고르거나 다음 단계가 한다.

## 0. 대상

| 인자 | 대상 |
| --- | --- |
| (없음) | 푸시될 것 — `git diff --name-only @{u}...HEAD`(upstream 이 없으면 `main...HEAD`) + 커밋 안 된 변경(`git status --short`) |
| `full` | 저장소 전체 |
| `phase N` | 변경분 + PROJECT.md 의 phase N 완료 기준 대조 |
| `phase N quick` | 빠르게 — 린트 · 타입 · 단위 테스트(ruff · pytest · vitest)만. 2 · 3 · 4 · 빌드 · E2E 는 `full` 에서 (무인 개발은 이 스킬 없이 같은 명령을 직접 돈다) |

변경분이 비어 있으면 그렇게 보고하고 끝낸다 (`full` 을 권한다).

## 1. 기계 검사 — 메인이 직접 (독립인 것은 병렬로)

루트 `CLAUDE.md` 의 검증 명령. 변경분 대상이면 바뀐 쪽만 (backend / frontend / infra / `.claude/hooks` · `scripts`).

**backend 검사와 frontend 검사는 서로 독립이라 한 메시지에서 병렬로 돌린다** — Bash 를 따로따로(+2 · 4 의 에이전트도 같은 메시지에) 띄우고 결과를 모아 보고한다. 묶음:

- backend (바뀌었으면): `cd backend && uv run ruff check . && uv run pytest` — Bash 하나
- frontend 빠른 것: `cd frontend && npm run check:types && npm run lint && npm test && npm run build` — Bash 하나
- **E2E**: `cd frontend && npm run e2e` — 제일 긴 것(5분)이라 **따로 한 Bash 로 같이 띄워** 위 검사 · 에이전트와 겹친다. `frontend/` · `backend/` 가 바뀌었거나 `full` 이면. 전용 포트(3100/8100) · `db_base_e2e` 라 보던 개발 서버와 안 부딪힌다. DB 가 없으면 `frontend/e2e/README.md` 의 처음 한 번을 안내하고 이 줄만 건너뛴다 (E2E 자체는 로그인 빈도 제한 때문에 `workers: 1` — 내부는 한 줄로 돈다)
- `terraform test` — `infra/` 가 바뀌었고 배포를 앞뒀으면. 무인 실행에선 빼고 CI(push 마다 돈다)에 맡긴다
- **`quick`** — 빌드 · E2E 는 빼고 린트 · 타입 · 단위 테스트만(backend · frontend 병렬). 화면 흐름 · 앞 phase 를 깬 건 마무리의 `full` 이 잡는다

실패하면 실패한 명령 · 첫 에러를 그대로 보고에 넣고 다음 단계도 계속한다 (한 번에 다 보이게). 한 묶음이 실패해도 다른 병렬 묶음은 끝까지 돌린다.

### 1-2. 사고 체크리스트 — 메인이 직접 (`quick` 이면 건너뛴다)

기계 검사를 띄운 뒤 기다리는 동안 한다. `references/incidents.md` 에서 **"언제" 가 변경분과 맞는 항목만** 골라 그 "확인" 을 Grep · Read 로 본다 —
변경분 대상이면 파일 목록 · `git diff`, 무인 실행 마무리의 `full` 이면 이번 run 의 변경분(`before-autopilot-{run id}..HEAD`), 그 밖의 `full` 은 전부.
어긴 곳은 ❌ 에 `[사고 R3] 파일:줄 — 무엇` 으로. 맞는 항목이 없으면 "해당 없음"

## 2. 보안 검토 — `sec-reviewer` (`quick` 이면 건너뛴다)

대상(변경 파일 목록 또는 `full`)을 넘겨 호출한다. `full` 은 **둘로 나눠 한 메시지에서 병렬** — `backend/app` 하나 · `frontend/src` + `deploy` 하나
(한 에이전트가 전부 읽으면 문맥이 20만을 넘는다). 무인 실행 마무리의 `full` 이면 대상은 이번 run 의 변경분
(`git diff --name-only before-autopilot-{run id}..HEAD`)과 그 호출부 — 템플릿에서 온 코드는 템플릿에서 검토한다

## 3. 의존성 취약점 — 메인이 직접 (네트워크 필요 · `quick` 이면 건너뛴다)

`.claude/skills/security/references/deps.md` 의 명령. `pyproject.toml` · `uv.lock` · `package.json` · `package-lock.json` 이 바뀌었거나 `full` 일 때만.

## 4. 완료 기준 대조 — `spec-checker` (PROJECT.md 가 있을 때만 · `quick` 이면 건너뛴다)

기계 검사를 돌리는 동안 같이 부른다 (sec-reviewer 와 한 메시지에서 병렬).
`phase N` 을 받았거나 `PROGRESS.md` 에 🔄 진행중 phase 가 있으면 그 phase 로. `full` 이면 ✅ · ❌ 로 끝난 phase 전부를 **한 번 호출에** 목록으로 넘긴다.

## 5. 보고

```
## 검증: [대상] — 통과 / 문제 있음

| 단계 | 결과 |
| --- | --- |
| 기계 검사 | ✅ / ❌ ruff 2건 · pytest 1 실패 … |
| 사고 체크리스트 | 해당 R1 · R9 — ✅ / ❌ a / 해당 없음 |
| 보안 | ❌ a · ⚠️ b |
| 의존성 | ❌ a (운영 high) · ⚠️ b / 건너뜀 (의존성 안 바뀜) |
| 완료 기준 | 충족 a / 테스트 없음 b / 미충족 c / 해당 없음 |

### ❌ 고쳐야 함 (전 단계 합침, 심각한 순)
- [단계] 파일:줄 — 무엇 — 수정 방안

### ⚠️ 확인 권장
```

**무인 실행 중이면** (`DECISIONS.md` 가 있으면) ❌ 를 `DECISIONS.md` 의 "🔍 검토 필요"에 날짜 · phase 와 함께 덧붙인다.
사람이 있으면 ❌ 를 쉬운 말로 한 줄씩 보여 주고 하나만 묻는다 — AskUserQuestion [전부 고치기 (추천) / 나중에]. 어느 것을 고칠지 고르게 하지 않는다 (비개발자가 판단할 수 없다).
