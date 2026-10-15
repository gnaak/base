---
name: test
description: 백엔드 라우터 테스트 작성 후 실행. 라우터 구현이 끝났을 때 사용.
allowed-tools: Bash PowerShell Skill WebSearch WebFetch Read Write Edit Glob Grep
---

$ARGUMENTS 도메인의 라우터 테스트를 작성하고 돌리세요. 하위 에이전트는 차례대로 — 탐색 결과를 넘겨 준다.

1. be-researcher → 대상 라우터 · 서비스 · 리포지토리 · 모델 파악
2. be-test-writer → `backend/tests/test_{도메인}_router.py` 작성
3. 실행: `cd backend && uv run ruff check . && uv run pytest tests/test_{도메인}_router.py -v`
4. 결과 처리:
   - **전부 통과** → 통과한 케이스 목록 보고하고 종료
   - **테스트가 잘못됨** → be-test-writer 를 다시 불러 수정. 최대 2회
   - **앱 코드 버그** → 고치지 말고 멈춘다. 실패한 테스트, 기대값과 실제값, 원인으로 보이는 파일 · 라인을 보고하고 **고칠지 물어본다**

**무인 실행 중이면** (`/autopilot` — `.claude/autopilot/state.json` 이 켜져 있으면) 묻지 않는다.
앱 코드를 고치고 다시 돌린다 (최대 3번). 그래도 안 되면 `DECISIONS.md` ⛔ 에 실패한 테스트와 원인을 적고 보고한다.

완료 후 보고:
- 작성한 파일과 테스트 개수
- 통과/실패 내역
- 덮지 못한 케이스와 이유
- 발견한 앱 코드 문제 (있다면)
