---
name: feature
description: 백엔드 도메인 기능 구현. 백엔드 작업 요청 시 사용.
---

$ARGUMENTS 기능을 구현하세요:

1. be-researcher 호출 → 관련 코드 탐색 (외부 업체 연동이 필요한지도 판단)
2. be-db-modeler 호출 → 모델 작성
3. be-api-builder 호출 → schema/repository/service/router 작성
4. **외부 연동이 필요하면** be-external-api 호출 → 업체 클라이언트·웹훅·설정 키·업체 mock 테스트
   (결제·알림톡·SMS·지도·AI API 등. be-api-builder 와 같은 도메인을 함께 만든다 — 업체 호출은 `module/infra/{업체}/` 로)

스키마(`XxxIn`/`XxxOut`)와 `response_model`이 빠지면 `/docs`와 검증이 비므로,
be-api-builder 보고에 그 두 가지가 포함됐는지 확인할 것.
외부 연동이 있으면 be-external-api 보고에 **타임아웃(결과 불명) 처리 방식**과 **사람이 할 것(키 발급·웹훅 등록)** 이 있는지 확인할 것.

5. sec-reviewer 호출 → 이번에 만든·고친 파일만 보안 검토 (❌ 가 있으면 보고에 포함)
6. 바뀐 쪽만 확인 — `uv --directory backend run ruff check .` · 라우터를 새로 만들었으면 `/test {도메인}` (CLAUDE.md 작업 원칙 3)

하위 에이전트는 `run_in_background: false` 로 차례대로 부른다 — 앞 단계 보고를 다음 단계에 넘긴다.
전체 검증(타입 · 빌드 · 보안 · 완료 기준)은 배포 전 `/verify` 한 번 — 푸시하면 CI 가 테스트 · E2E 를 돈다.
완료 후 생성된 파일 목록과 API 엔드포인트 목록 보고.
