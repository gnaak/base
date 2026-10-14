---
name: fullstack
description: 백엔드 + 프론트 풀스택 기능 구현.
---

$ARGUMENTS 기능을 구현하세요:

1. be-researcher 호출 → 백엔드 코드 탐색 (외부 업체 연동이 필요한지도 판단)
2. be-db-modeler 호출 → 모델 작성
3. be-api-builder 호출 → schema/repository/service/router 작성
4. **외부 연동이 필요하면** be-external-api 호출 → 업체 클라이언트·웹훅·설정 키·업체 mock 테스트
5. fe-researcher 호출 → 프론트 코드 탐색
6. fe-ui-builder 호출 → 컴포넌트/컨테이너 작성
7. fe-api-connector 호출 → API 연동 및 타입 정의
8. sec-reviewer 호출 → 이번에 만든·고친 파일만 보안 검토 (❌ 가 있으면 보고에 포함)
9. 바뀐 쪽만 확인 — `uv --directory backend run ruff check .` · `npm --prefix frontend run check:types` · `npm --prefix frontend run lint`
   · 라우터를 새로 만들었으면 `/test {도메인}` (CLAUDE.md 작업 원칙 3)

하위 에이전트는 `run_in_background: false` 로 차례대로 부른다 — 앞 단계 보고를 다음 단계에 넘긴다.
전체 검증(빌드 · E2E · 보안 · 완료 기준)은 배포 전 `/verify` 한 번 — 푸시하면 CI 가 테스트 · E2E 를 돈다.
완료 후 생성된 파일 목록과 API 엔드포인트 목록 보고.
