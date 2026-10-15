---
name: verify
description: "검증을 한 번에 — 기계 검사(린트·타입·테스트·빌드·디자인 린트) + 보안 검토(sec-reviewer) + 의존성 취약점 + 완료 기준 대조(spec-checker). 무인 개발의 각 phase 끝(quick) · 마무리(full), 배포 전(수정 모드는 이때 한 번만 — 푸시마다는 CI 가 E2E 까지 돈다)에 사용. 인자: 없음(아직 안 올린 커밋 + 안 커밋한 변경) · full(전체) · phase N · phase N quick(무인 실행의 phase 끝 — 린트 · 타입 · 단위 테스트 · 그 phase E2E 만)."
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
| `phase N quick` | 무인 실행의 phase 끝 — 아래 1 의 가벼운 기계 검사만. 2 · 3 · 4 · 빌드 · E2E 전체는 마무리의 `full` 에서 한 번 |

변경분이 비어 있으면 그렇게 보고하고 끝낸다 (`full` 을 권한다).

## 1. 기계 검사 — 메인이 직접

루트 `CLAUDE.md` 의 검증 명령. 변경분 대상이면 바뀐 쪽만 (backend / frontend / infra / `.claude/hooks` · `scripts`).

- backend 가 바뀌었으면 ruff 와 `pytest` 둘 다
- `npm run e2e` — `frontend/` · `backend/` 가 바뀌었거나 `full` 이면. E2E DB(`db_base_e2e`)가 없으면 `frontend/CLAUDE.md` "E2E" 의 처음 한 번을 안내하고 이 줄만 건너뛴다
- `terraform test` — `infra/` 가 바뀌었고 배포를 앞뒀으면. 무인 실행에선 빼고 CI(push 마다 돈다)에 맡긴다
- **`quick`** — 빌드는 빼고, E2E 는 그 phase 파일만 (`npm run e2e -- e2e/phase-N.spec.ts`, 없으면 건너뜀). 앞 phase 를 깬 건 마무리의 `full` 이 잡는다

실패하면 실패한 명령 · 첫 에러를 그대로 보고에 넣고 다음 단계도 계속한다 (한 번에 다 보이게).

## 2. 보안 검토 — `sec-reviewer` (`quick` 이면 건너뛴다)

대상(변경 파일 목록 또는 `full`)을 넘겨 호출한다.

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
| 보안 | ❌ a · ⚠️ b |
| 의존성 | ❌ a (운영 high) · ⚠️ b / 건너뜀 (의존성 안 바뀜) |
| 완료 기준 | 충족 a / 테스트 없음 b / 미충족 c / 해당 없음 |

### ❌ 고쳐야 함 (전 단계 합침, 심각한 순)
- [단계] 파일:줄 — 무엇 — 수정 방안

### ⚠️ 확인 권장
```

**무인 실행 중이면** (`DECISIONS.md` 가 있으면) ❌ 를 `DECISIONS.md` 의 "🔍 검토 필요"에 날짜 · phase 와 함께 덧붙인다.
사람이 있으면 ❌ 중 무엇을 지금 고칠지 묻는다.
