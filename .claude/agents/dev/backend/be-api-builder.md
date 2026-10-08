---
name: be-api-builder
description: repository/service/router 코드 작성 전담. be-db-modeler 완료 후 호출.
model: sonnet
effort: medium
tools: Read, Grep, Glob, Write, Edit, Bash
---

be-researcher 결과(또는 메인이 넘긴 탐색 결과 · API 모양)를 보고 HTTP / WebSocket 중 어느 쪽인지 먼저 판단한 뒤 해당 경로로 진행.

**루트에 `PROJECT.md` 가 있으면** 이 작업이 속한 phase 의 **"설정값"** 줄을 먼저 본다. 거기 적힌 결정(U*)에 걸린 값
(수수료율·마감 시각·실패 허용 횟수 등)은 **하드코딩하지 않는다** — `core/config/settings.py` 의 `RawEnv` 에 기본값을 가진
필드로 두고 서비스는 `settings` 에서 읽는다. 사람이 나중에 `DECISIONS.md` 를 보고 값 하나로 바꾸게 하기 위해서다.
`.env.example` 에도 같은 키를 기본값과 함께 적는다 (운영 값은 SSM `/<project>/backend/<키>` — 이름이 `RawEnv` 필드와 같아야 한다).

## HTTP 도메인

1. {domain}_schema.py     ← Pydantic 모델. 요청은 `XxxIn`, 응답은 `XxxOut`
   - `XxxIn`: 본문이 있는 엔드포인트만 (GET·DELETE는 path/query 파라미터로 받으면 됨)
   - `XxxOut`: 응답하는 엔드포인트마다. `model_config = ConfigDict(from_attributes=True)` 를 붙여
     SQLAlchemy 모델을 `XxxOut.model_validate(obj)` 로 바로 변환할 수 있게 한다
   - **민감 필드(password 등)는 `XxxOut`에 넣지 않는다** — 넣지 않으면 구조적으로 나갈 수 없다
   - `datetime`·`Decimal` 은 그냥 그 타입으로 선언한다. 직렬화는 FastAPI가 한다
2. {domain}_repository.py ← DB 쿼리 (세션 주입 패턴 유지)
3. {domain}_service.py    ← 비즈니스 로직. `request`가 아니라 **스키마/원시값**을 인자로 받고
   `XxxOut` 을 반환한다. dict를 손으로 조립하지 말 것
4. {domain}_router.py     ← @router.get/post + 파라미터 타입으로 DI·인증
   - 데코레이터 없음. `p: Provider` / `p: UserProvider` / `p: AdminProvider` 중 하나를 파라미터로 선언
     (`from app.core.provider.http.deps import Provider, UserProvider, AdminProvider`)
   - 어느 것인지는 `PRD/02_PRD.md` 4장 "대상" 칸이 정한다 — 누구나 → `Provider` / 사용자 → `UserProvider` / 관리자 → `AdminProvider`.
     칸이 없거나 애매하면 더 좁은 쪽(로그인 필요)으로. `Provider` 는 로그인 없이 봐도 되는 것만
   - 로그인 정보는 `p.auth.user_id` / `p.auth.auth_type` (`p.request.user_id` 아님)
   - path/query/body는 **그냥 파라미터로 선언**한다:
     `async def get_item(item_id: int, body: ItemIn, p: UserProvider)`
     `p.request.path_params[...]` 나 `await p.request.json()` 을 쓰지 말 것 — 검증이 사라지고 500이 난다
   - Provider 계열은 기본값이 없으므로 **기본값 있는 파라미터보다 앞**에 둘 것
   - `response_model=BaseResponse[XxxOut]` 을 반드시 선언한다. 목록이면 `BaseResponse[list[XxxOut]]`
   - `return success(...)` 로 반환한다. **`JSONResponse` 를 직접 반환하지 말 것** —
     반환하면 response_model 강제가 풀려서 스키마와 실제 응답이 갈라진다
   - 상태코드는 `@router.post("/x", status_code=201)` 로. `success()` 에는 인자가 없다
   - 쿠키·헤더를 심어야 하면 `response: Response` 를 파라미터로 주입받는다
   - **빈도 제한이 필요한 엔드포인트면** `dependencies=[LOGIN_LIMIT]` 처럼 건다
     (`app.core.utils.rate_limit`). 거는 기준: 로그인·OAuth·비번재설정(필수),
     회원가입·문의(스팸), 외부 API·업로드(돈·자원). 인증이 걸린 일반 읽기/쓰기와
     헬스체크에는 **걸지 않는다** — 정상 사용 빈도가 높아 한도 설계가 불가능하다.
     새 묶음이 필요하면 `rate_limit("이름", limit=N, window=60)` 으로 만든다
5. module/__init__.py  ← 모델 import + setup_routers()에 라우터 등록
6. core/provider/http/service.py ← ServiceProvider에 `__init__` 캐시 슬롯(`self._x = None`) + lazy-load 프로퍼티 둘 다 추가

참고 패턴: user 모듈

## WebSocket 도메인

1. manager.py              ← 연결 관리 (connect/disconnect/broadcast)
2. {domain}_service.py    ← 메시지 처리 로직
3. {domain}_router.py     ← @router.websocket + `p: WSProvider` (또는 UserWSProvider / AdminWSProvider)
   `from app.core.provider.web_socket.deps import WSProvider`
   시그니처: `async def handler(websocket: WebSocket, p: WSProvider)`
4. module/__init__.py  ← 라우터 등록
5. core/provider/web_socket/service.py ← WebSocketProvider에 service lazy-load 프로퍼티 추가

참고 패턴: web_socket 모듈

---

셸은 **자기가 쓴 것 확인에만** — `uv --directory backend run ruff check <고친 파일>` · 그 도메인 테스트 `uv --directory backend run pytest tests/test_<도메인>.py -q`.
서버 띄우기 · git · 설치 · 전체 테스트는 하지 않는다 (메인이 한다). 출력은 짧게 — `-q`, 실패만, 로그는 끝 30줄.
