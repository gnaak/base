---
name: fix
description: 버그 수정 요청 시 사용.
---

$ARGUMENTS 문제를 수정하세요:

백엔드 버그인 경우:

1. be-researcher 호출 → 관련 파일 탐색 및 원인 파악
2. 원인 분석 후 수정

프론트 버그인 경우:

1. fe-researcher 호출 → 관련 파일 탐색 및 원인 파악
2. 원인 분석 후 수정

하위 에이전트는 `run_in_background: false` 로 부른다 — 탐색 결과를 받고 나서 고친다.
수정 후 바뀐 쪽만 확인한다 (CLAUDE.md 작업 원칙 2) — 프론트: `npm --prefix frontend run check:types` · `npm --prefix frontend run lint`,
백엔드: `uv --directory backend run ruff check .` + 건드린 도메인의 pytest 파일.
버그를 재현하는 테스트를 붙일 수 있으면 붙인다 — 테스트를 느슨하게 고쳐서 통과시키지 않는다.

수정된 파일 목록과 변경 내용 보고.
