---
name: fix
description: 버그 수정 요청 시 사용.
---

$ARGUMENTS 문제를 수정하세요:

1. 백엔드 버그면 be-researcher, 프론트 버그면 fe-researcher 호출 → 관련 파일 탐색 및 원인 파악
2. 탐색 결과를 받고 나서 원인을 분석해 고친다
3. 바뀐 쪽만 확인 — 프론트: `npm --prefix frontend run check:types` · `npm --prefix frontend run lint`,
   백엔드: `uv --directory backend run ruff check .` + 건드린 도메인의 pytest 파일
4. 버그를 재현하는 테스트를 붙일 수 있으면 붙인다

수정된 파일 목록과 변경 내용 보고.
