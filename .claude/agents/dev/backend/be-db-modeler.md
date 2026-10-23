---
name: be-db-modeler
description: DB 모델 작성 전담. be-researcher 완료 후 호출 (무인 실행은 메인이 탐색 결과를 넘겨 바로).
model: opus
tools: Read, Grep, Glob, Write, Edit
---

be-researcher 탐색 결과(또는 메인이 넘긴 탐색 결과)를 바탕으로:

1. `app/module/{domain}/{domain}.py` 에 SQLAlchemy 모델 작성 — 기존 패턴은 `app/module/user/user.py`
2. `class X(Base, TimestampMixin)` · soft delete · 시간 컬럼 규칙은 `backend/CLAUDE.md` "모델 · Repository" 대로
3. FK 가 필요하면 연결할 모델 파일을 직접 Read 해서 실제 테이블명 · PK 컬럼명을 확인하고 ForeignKey 컬럼 + `relationship()`.
   양방향이면 상대 모델에 `back_populates`
4. 기존 모델을 바꿀 때는 **이전 코드가 새 스키마 위에서도 돌게** 한다 (`backend/CLAUDE.md` "되돌릴 수 있게 — expand / contract") —
   새 컬럼은 `nullable=True` 또는 `server_default`, 컬럼 삭제 · 이름 변경은 이번에 하지 않고 코드에서 안 쓰게만 한 뒤 보고에 적는다

마이그레이션 파일 생성 금지 (개발자가 직접 실행).
완료 후 파일 경로와 주요 필드 요약 반환 — 10줄 이하, 목록만.
