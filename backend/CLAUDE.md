# Backend — CLAUDE.md

## 의존성 관리 — uv

```bash
uv sync                    # .venv 생성 + lock 대로 설치 (파이썬 3.12 도 받아온다)
uv add httpx               # 추가 → pyproject.toml + uv.lock 동시 갱신. 개발용은 uv add --dev
uv remove httpx
uv lock --upgrade          # 전체 업그레이드 — 그 뒤 반드시 테스트
uv export --no-dev --no-emit-project > requirements.txt   # pip 만 되는 환경이 필요할 때
```

- `pyproject.toml` = 의존성 선언 + ruff · pytest 설정. **의존성은 손으로 고치지 말고 `uv add`** — lock 이 어긋나 CI(backend 잡)의 `uv sync --locked` 가 실패한다
- `uv.lock` 은 **커밋한다**, 손으로 고치지 않는다. 서버 · CI 의 나머지 단계는 lock 을 `--frozen` 으로 그대로 쓴다 (어긋남 검사는 `--locked` 한 곳뿐). `.python-version` = `3.12`
- 그룹 셋 — 기본(운영) / `dev`(pytest · fakeredis · ruff — 운영 설치에 없다) / `prod`(gunicorn, systemd 배포 전용)

## 폴더 구조

```
app/
├── main.py
├── core/
│   ├── config/settings.py          # 환경변수 (local_/prod_ 접두사로 환경별 분리)
│   ├── database/ (base.py, redis.py)
│   ├── exception/handler.py        # 전역 예외 핸들러
│   ├── logging/                    # 로깅 설정·컨텍스트 (request_id 연동)
│   ├── middleware/ (cors.py, register.py, request_id.py, security.py)
│   ├── provider/
│   │   ├── http/ (service.py: ServiceProvider·Auth · deps.py: Provider 3종)
│   │   └── web_socket/ (동일 구성)
│   └── utils/                      # response(success/fail) · error_code · rate_limit
│                                   #   pagination · upload · http_client
└── module/
    ├── __init__.py                  # 모델 import + setup_routers()
    ├── auth/ user/ admin/ upload/ web_socket/
    └── infra/ (google/ kakao/ redis/)
```

## 도메인 모듈 — 5파일 세트

`module/[domain]/` 에 `[domain].py`(SQLAlchemy 모델) · `[domain]_schema.py`(Pydantic `XxxIn` / `XxxOut`) ·
`[domain]_repository.py`(DB 쿼리만, 비즈니스 로직 없음) · `[domain]_service.py`(비즈니스 로직) · `[domain]_router.py`(HTTP 엔드포인트).

새 모듈은 `module/__init__.py` 두 곳 — 모델 import(`from app.module.x.x import XModel`, Base.metadata 등록용) +
`setup_routers()` 에 `app.include_router(x_router.router, prefix="/api/x")`. `alembic/env.py` 는 `import app.module` 로 전부 감지하니 **고치지 않는다.**

**infra 모듈 — service 만 (모델 · 라우터 없음)**

| 모듈 | 역할 |
| --- | --- |
| `infra/google/` `infra/kakao/` | OAuth 호출 |
| `infra/redis/` | Redis 전용 repository |

## 라우터 패턴

**데코레이터는 없다.** DI 와 인증은 파라미터 타입 하나로 끝난다.

```python
from app.core.provider.http.deps import Provider, UserProvider, AdminProvider
from app.core.utils.response import success, fail

@router.get("/me", response_model=BaseResponse[UserOut])
async def get_me(p: UserProvider):
    return success(await p.user_service.get_me(p.auth.user_id))
```

| 타입 | 의미 |
| --- | --- |
| `Provider` | 비로그인. `p.auth` 는 `None` |
| `UserProvider` | user 토큰 필수 |
| `AdminProvider` | admin 토큰 필수 |

- 로그인 정보는 **`p.auth`** — `p.auth.user_id`(`int`, access_token 의 `sub`) · `p.auth.auth_type`(`"user"` | `"admin"`). `p.request.user_id` 아님
- **path · query · body 는 그냥 파라미터로 선언한다** — `async def get_item(item_id: int, body: ItemIn, p: UserProvider)`.
  `p.request.path_params[...]` · `await p.request.json()` 을 쓰면 검증 · `/docs` 가 사라지고 잘못된 입력이 422 가 아니라 500 이 된다
- ⚠️ Provider 계열은 기본값이 없어 **기본값 있는 파라미터보다 앞**에 둔다 — `async def list_items(p: UserProvider, page: int = 1)`. 어기면 `SyntaxError`

**응답**

- `success(data)` → `BaseResponse` **모델**을 반환 (JSONResponse 아님). 상태코드는 `@router.post("/x", status_code=201)` — `success()` 에는 인자가 없다
- **`response_model=BaseResponse[XxxOut]` 을 건다** — FastAPI 가 실제 응답을 그 스키마로 강제해 없는 필드는 잘려 나간다 (`password` 유출을 타입이 막는다).
  `XxxOut` 에 `model_config = ConfigDict(from_attributes=True)` 를 붙여 모델을 그대로 넘긴다
- **`JSONResponse` 를 직접 반환하지 않는다** — FastAPI 가 손대지 않아 `response_model` 과 실제 응답이 달라도 아무도 못 잡는다
- `datetime` · `Decimal` · `UUID` · `Enum` 은 그 타입 그대로 담는다 — **`.isoformat()` 을 손으로 부르지 않는다**
- 쿠키 · 헤더를 심으려면 **`response: Response` 를 파라미터로 주입**받는다 (`auth_router.login` 참고) — FastAPI 가 최종 응답에 합친다

**에러는 반드시 `fail("msg", ErrorCode.X, 400)`** — HTTPException 을 **raise** 한다 (return 아님). 전역 핸들러가 `{success:false, message, errorCode}` 로 바꾼다.

- 맨 `HTTPException` 을 던지면 `errorCode` 가 `"HTTP_ERROR"` 로 뭉개져 프론트가 분기할 수 없다
- `message` 는 사람이 읽는 문장, `errorCode` 는 `core/utils/error_code.py` 의 `ErrorCode` 상수. 새로 더하면 프론트 `src/types/errorCode.ts` 도 (1:1)
- 요청 스키마 검증 실패는 전역 핸들러가 `422` + `errorCode: "VALIDATION_ERROR"` 로 바꾼다 (메시지 `"email: Field required"`)

**관리 대상은 CRUD 세트** — 목록 · 등록 · 수정을 만들면 `DELETE /{id}` 도 만든다 (화면은 `RowActions` 의 쓰레기통, `DESIGN-admin.md` 0장 "표").
- 다른 기록이 가리키고 있으면 지우지 않는다 — 연쇄 삭제 대신 `409` + 무엇이 쓰는지 사람이 읽는 `message` (`ErrorCode.XXX_IN_USE`)
- 지난 기록에 남아야 하는 것(돈 · 주문 · 발송에 쓰인 것)은 삭제 대신 "사용 안 함"으로 숨긴다 — 목록 응답에 그 상태를 실어 화면이 쓰레기통을 흐리게 한다

### WebSocket

`web_socket/deps.py` 의 `WSProvider` / `UserWSProvider` / `AdminWSProvider`.

```python
@router.websocket("/")
async def stt_ws(websocket: WebSocket, p: UserWSProvider):   # 기본은 로그인 필수
    await p.web_socket_service.init_state(websocket, p.auth)
```

`web_socket_service.init_state()` 가 연결을 받기 전에 셋을 막는다 — 소켓을 새로 만들면 같은 관문을 둔다:

- **Origin** — CORS 오리진 목록에 없는 브라우저 Origin 은 거부 (`origin_allowed`). 다른 사이트가 쿠키 소켓을 여는 것(CSWSH) 방지
- **방 권한** — `can_join(room_id, auth)`. 기본은 `lobby` 와 자기 방 `user:{id}` 만. **프로젝트마다 "이 사용자가 이 방 참여자인가"로 바꾼다** —
  쿼리의 room_id 를 그대로 믿으면 남의 방 메시지를 보고 보낸다
- **메시지** — 4000자 · 10초에 20개 상한, 본문은 로그에 남기지 않는다. nginx 는 IP 당 동시 연결 10개 (`limit_conn ws_conn`)

> `deps.py`(http · web_socket)의 `provider()` 는 `AuthToken` 을 **함수 안에서** import 한다 — 최상단으로 올리면 순환 import 로 깨진다. 그대로 둘 것.

## ServiceProvider — lazy-load 프로퍼티

새 서비스는 `core/provider/http/service.py` **두 군데**만 고친다 (`deps.py` 는 그대로):

```python
class ServiceProvider:
    def __init__(self, request: Request, db):
        ...
        self._my_service = None          # 1) 캐시 슬롯

    @property                            # 2) 프로퍼티
    def my_service(self):
        if not self._my_service:
            from app.module.my_domain.my_service import MyService   # import 는 반드시 안에서 (순환 import 방지)
            self._my_service = MyService(self.my_repo)
        return self._my_service
```

repository 프로퍼티는 `_repo` 접미사.

## 모델 · Repository

- 새 모델은 `class Order(Base, TimestampMixin)` (`core/database/base.py`) — `created_at` · `updated_at` · `deleted_at` 이 붙는다. 이 셋을 직접 선언하지 않는다 (믹스인과 중복)
- `deleted_at` 은 **자동으로 걸러지지 않는다** — 조회에 `.where(Model.deleted_at.is_(None))` 을 넣는다
  (전역 필터를 두면 통계 · 복구처럼 지운 것까지 봐야 하는 쿼리가 막힌다)
- 시간은 `now_kst()` (tz-aware, Asia/Seoul), 컬럼은 `DateTime(timezone=True)` 로 통일 (MySQL 은 오프셋을 저장하지 않아 실제로는 KST 벽시계 값)
- repository 는 `AsyncSession` 을 주입받아 쿼리만 한다 — 본보기 `module/user/user_repository.py`
- **bytes 를 DB 에 넣지 못한다** — aiomysql 0.3 + PyMySQL 1.2 는 `bytes` 인자를 `TypeError: 'str' object is not callable` 로 500 낸다.
  작은 이진 값은 base64 문자열(`Text`), 큰 파일은 업로드 폴더(`core/utils/upload.py`)로
- 비밀번호 해싱은 `auth_service.py` 의 `hash_password()` / `verify_password()` (argon2)

## 목록 응답 — `core/utils/pagination.py`

목록은 전부 `Page[T]` 로 감싼다 — 프론트 `component/admin/ui/pagination.tsx` 와 1:1. 라우터는 `response_model=BaseResponse[Page[XxxOut]]` +
`page: int = 1, size: int = 20`, 서비스는 `rows, total = await paginate(db, stmt, page, size)` → `Page.of([XxxOut.model_validate(r) for r in rows], total, page, size)`
(본보기는 `pagination.py` 맨 위). `size` 는 `MAX_PAGE_SIZE`(100)로 잘린다 · 개수 쿼리는 정렬을 떼고 센다(`stmt.order_by(None)`) · 0건이면 `total_pages` 는 **1** (빈 1페이지가 화면과 맞는다).

## 외부 호출 — `core/utils/http_client.py`

외부 HTTP 는 `request_json()` 으로 — **`httpx.AsyncClient` 를 직접 만들지 않는다.** 타임아웃 · 아웃바운드 로깅 · 에러→`fail()` 변환 · 쿠키 격리가
여기 있다 (공유 클라이언트는 lifespan 이 열고 닫는다).

- **연결 실패와 타임아웃은 다르다.** 연결 실패(요청이 안 나감)는 502 `UPSTREAM_UNREACHABLE`, 응답 대기 중 끊김 · 타임아웃은
  504 `UPSTREAM_TIMEOUT` — **업체가 처리했는지 모른다.** 결제 · 발송처럼 돈이나 부작용이 있는 호출은 실패로 처리하지 말고
  "결과 불명"으로 두고 업체에 결과를 조회한다 (실패로 보고 다시 결제하면 이중결제)
- `retries=N` 은 처리되지 않은 게 확실할 때(연결 실패, 업체의 429 · 503)만 다시 보낸다. 타임아웃은 절대 다시 보내지 않아 결제에 줘도 안전하다.
  429 는 `Retry-After` 를 따르되 최대 10초
- `upstream_errors=True` 면 업체의 4xx · 5xx 를 `UpstreamError(status_code, body)` 로 받는다 (결제 거절 사유처럼 본문이 필요할 때).
  **body 를 클라이언트에 그대로 내보내지 않는다**
- 테스트는 업체만 바꿔 끼운다 — `http_client._client` 에 `hc._build_client(httpx.MockTransport(handler))` (`tests/test_http_client.py`).
  서비스 함수를 통째로 mock 하지 않는다 — 재시도 · 에러 변환 · 로그를 안 타서 아무것도 검증하지 않는다

## 요청 빈도 제한 — `core/utils/rate_limit.py`

세 층, 전부 Redis 카운터 (워커를 늘려도 한도가 곱해지지 않는다).

```python
from app.core.utils.rate_limit import LOGIN_LIMIT, rate_limit

X_LIMIT = rate_limit("이름", limit=N, window=60)   # 새 묶음

@router.post("/login", dependencies=[LOGIN_LIMIT], response_model=...)
```

| 층 | 키 | 기본값 | 막는 것 |
| -- | -- | ------ | ------- |
| IP × 엔드포인트 (`rate_limit()`) | IP + 묶음 이름 | 로그인 10/분 · 가입 5/분 · refresh 60/분 | 한 IP의 폭주 |
| 계정 × 실패 (`check_login_attempts()`) | **user/admin** + 이메일 | 5회/10분 | **IP를 바꿔가며 한 계정을 두드리는 공격** — nginx · Cloudflare 가 구조적으로 못 해서 앱에서만 막는다 |
| 사용자 × 묶음 (`check_user_limit()`) | 로그인한 user_id + 묶음 이름 | 부르는 쪽이 정한다 | 돈이 나가는 호출(LLM · 문자)을 한 계정이 몰아 쓰기 — 서비스에서 `await` 로 부른다 |

- 계정 실패는 `auth_service.login()` 이 비밀번호 검사 **전에** 확인한다 (잠긴 계정에 argon2 비용을 쓰지 않는다)
- user 와 admin 은 **따로 센다** — 같이 세면 누구나 관리자 이메일로 사용자 로그인을 5번 틀려 관리자를 잠근다. 잠금 로그의 이메일은 가린다(`m***@example.com`)
- 없는 계정 · 비밀번호 없는 OAuth 계정에도 argon2 를 한 번 돌린다(`dummy_verify`) — 응답 시간 차로 이메일 존재가 드러나지 않게

**어디에 걸 것인가** — 정상 사용 빈도가 엔드포인트마다 달라 전부 걸지 않는다.

| 성격 | 걸까 |
| ---- | ---- |
| 로그인·OAuth·비번 재설정 | ✅ 필수 — 시도만으로 정답 여부를 알 수 있다 |
| 회원가입·문의·신고 | ✅ 스팸 |
| 외부 API/LLM 호출, 파일 업로드 | ✅ 돈·자원 |
| 인증이 걸린 일반 읽기/쓰기 | ❌ 로그인이 이미 관문. 폭주는 앞단(nginx) 몫 |
| 헬스체크 | ❌ LB가 계속 때린다 |

- **미들웨어가 아니라 의존성이다** — 미들웨어면 경로 문자열을 적어야 해서 라우터 prefix 를 바꾸면 제한이 **조용히** 풀린다
- 429 는 `fail()` 로 나간다 — `TOO_MANY_REQUESTS` + `Retry-After`, 전역 핸들러를 타서 CORS 헤더도 실린다
- preflight(`OPTIONS`)는 세지 않는다 (세면 cross-origin 클라이언트의 실질 한도가 절반)
- **Redis 가 죽으면 통과(fail-open)** — 모든 로그인이 막히는 쪽이 더 나쁘다
- ⚠️ `X-Forwarded-For` · `CF-Connecting-IP` 는 **직접 연결된 상대가 공인 IP 가 아닐 때만** 믿는다 — 앱 포트가 밖에 열려 있으면
  헤더 위조로 한도를 우회한다. nginx 가 같은 호스트(peer=127.0.0.1)면 자연히 통과

## 인증 / 쿠키 — `module/auth/auth_token.py`

쿠키 4종 · 수명 · `SessionOut` ↔ `UserInfo` 1:1 은 루트 "인증 계약".

- `create_jwt_token(user, response, type)` — 4종을 한 번에 심고 **`SessionOut` 을 반환**한다. `{p}user_info` 쿠키와 **같은 객체**라
  라우터는 이걸 응답 `data` 에 그대로 싣는다 (`test_응답_data와_user_info_쿠키가_같은_내용이다` 가 고정)
- `delete_token(response, type)` — 4종을 한 번에 지운다. **쿠키 하나만 지우면 프론트가 상태를 잘못 판단한다**
- `revoke_current_session(request, type)` — 로그아웃. 쿠키 삭제만으로는 토큰이 만료까지 산다
- `verify_refresh_by_type(request, type)` — refresh 검증, `(user_id, auth_type)` 반환
- 인증 실패는 전부 `fail()` — `ACCESS_TOKEN_MISSING` · `ACCESS_TOKEN_EXPIRED` · `INVALID_TOKEN_TYPE` · `REFRESH_TOKEN_MISSING` 같은 상수
- JWT payload 의 `user` 가 요청한 `auth_type` 과 다르면 401 — user 토큰으로 admin API 불가
- `last_login_at` 은 **user 만** 갱신 (`tb_admins` 에 컬럼이 없다). 일반 로그인은 `auth_service.login()`, OAuth 는 `user_repo.get_or_create_oauth_user()`
- `jwt_secret` 이 32자 미만(빈 값 포함)이면 기동 거부 — 빈 키면 누구나 관리자 토큰을 만든다
- 비밀번호는 가입 8~128자, 로그인 최대 128자 (거대한 입력으로 argon2 CPU 를 태우지 못하게)

**OAuth 계정 연결** — 계정을 **이메일로** 찾으므로 둘을 막는다 (`tests/test_oauth_router.py`):

- 업체가 검증하지 않은 이메일은 거부 (403 `OAUTH_EMAIL_UNVERIFIED`) — Google `verified_email`, Kakao `is_email_verified` && `is_email_valid`.
  아니면 공격자가 업체 계정 이메일을 피해자 주소로 바꿔 피해자 계정에 들어온다
- **비밀번호로 가입한 계정에는 OAuth 를 자동으로 붙이지 않는다** (409 `OAUTH_ACCOUNT_CONFLICT`) — 이메일 가입은 이메일을 검증하지 않아,
  공격자가 피해자 이메일로 먼저 가입해 두면 피해자의 OAuth 로그인이 그 계정에 붙는다. 이메일 가입에 인증 절차를 붙이면 풀 수 있다
- 로그인 CSRF 는 프론트의 OAuth `state` 가 막는다 (`frontend/src/hooks/auth/oauthState.ts`)

**환경별 쿠키 속성** — 전부 `settings` 에서 온다. `auth_token.py` 에 하드코딩하지 않는다.
`secure` 는 local `False` · prod `True`, `samesite` 는 `.env` 의 `cookie_samesite`(기본 `lax`), `domain` 은 `.env` 의 `{env}_domain` 에서 유도.

- **`SameSite=Lax` 가 곧 CSRF 방어다** — 브라우저가 cross-site 요청에 쿠키를 붙이지 않는다. 모르는 값을 적으면 `Lax` 로 떨어지고 기동 로그에 경고
- `none` 은 그 방어를 **끈다** — 프론트 · 백엔드가 다른 사이트일 때만. ⚠️ 켜면 CSRF 토큰이나 Origin 검증을 따로 붙인다 —
  Starlette `request.json()` 은 Content-Type 을 보지 않아 `text/plain` 이면 preflight 없이 통과한다 (CORS 로는 못 막는다)
- ⚠️ 서비스 도메인과 맞지 않는 `domain` 이 나가면 브라우저가 쿠키를 **전부 거부**한다 — 로그인은 200 인데 로그인 화면이 무한 반복된다

## 세션 무효화 — `module/auth/auth_revoke.py`

JWT 는 발급하면 만료까지 스스로 유효해서, 로그아웃 · 비번 변경 · 정지는 Redis 상태로 반영한다.

| 수단 | 범위 | 언제 |
| --- | --- | --- |
| 거부 목록 (`deny_token`, jti) | 그 세션 하나 | 로그아웃 — 다른 기기는 살아있어야 한다 |
| 버전 카운터 (`revoke_all_sessions`) | 그 계정의 **모든** 세션 | 비밀번호 변경, 계정 정지, "모든 기기에서 로그아웃" |

```python
from app.module.auth.auth_revoke import revoke_all_sessions
await revoke_all_sessions(user.id, "user")   # 비밀번호 변경 후 등
```

- 확인은 **refresh 때만** — 매 요청 확인을 넣지 않는다 (요청마다 Redis 왕복). 지연은 access 수명으로 묶는다
- **Redis 가 죽으면 거부(fail-closed)** — 레이트리밋(fail-open)과 반대, 여기는 보안이 우선. 단 **토큰 발급 때의 버전 조회는 fail-open**
  (보안 검사가 아니라 도장 찍기라 로그인을 막을 이유가 없다)
- `active=False` 검사는 **`create_jwt_token()` 한 곳** — 세션을 발급하는 유일한 지점이라 새 로그인 경로도 자동으로 걸린다

### 로테이션 + 재사용 탐지

refresh 를 쓰면 옛 토큰이 죽고(`rotate_refresh()`), 죽은 토큰이 또 오면 그 계정의 모든 세션을 끊는다 (`SESSION_REUSE_DETECTED`).

- ⚠️ **유예(`ROTATION_GRACE_SECONDS`, 10초)가 핵심이다.** 탭마다 refresh 를 시도하는데(프론트 `pendingRefresh` 맵은 탭 *안에서만* 중복을 막는다)
  유예가 없으면 정상 동작이 재사용으로 오판돼 통째로 로그아웃된다. 대가는 유예 동안 훔친 토큰도 한 번 더 통한다는 것
- `rotate_token()` 은 **유예 마커를 거부 목록보다 먼저 쓴다** — 반대면 두 마커 사이에 들어온 동시 요청이 재사용으로 오판된다
- 거부 사유를 구분한다 — 재사용 탐지는 로테이션(`rotated`)된 토큰에만. 로그아웃(`logout`)된 토큰이 다시 오는 건 흔해서 전체 세션까지 끊지 않는다

## 도메인 설정 — `{local|prod}_domain` 하나로 관리

CORS 허용 오리진과 쿠키 도메인은 **같은 값에서 유도된다.** `.env` 에는 도메인만 적는다.

```bash
local_domain=localhost:3000,127.0.0.1:3000
prod_domain=gnaak.com
```

- **스킴을 쓰지 않는다** — local→`http`, prod→`https` 가 붙는다
- **포트는 CORS 에만 반영된다** — 쿠키는 포트를 구분하지 않는다 (로컬 `:3000` / `:8000` 이 CORS 는 필요하지만 쿠키는 공유되는 이유)
- **앞에 점**(`.gnaak.com`)이면 그 도메인과 **모든 서브도메인**에 공유. 점이 없으면 host-only — 범위가 제일 좁아 안전하고 대부분 이게 맞다
- `localhost` · IP 에는 domain 속성을 붙이지 않는다 (브라우저가 거부하거나 무시한다)
- 프론트와 백엔드가 **등록 도메인을 공유해야 한다** — 프론트 JS 가 `user_info` 쿠키를 읽는 구조라 완전히 다른 도메인(Vercel + 별도 API 도메인 등)에서는 못 읽는다

| 배포 형태 | `prod_domain` | 결과 |
| --- | --- | --- |
| 같은 호스트 (`gnaak.com` + `gnaak.com/api`) | `gnaak.com` | cors `https://gnaak.com`, 쿠키 host-only |
| 서브도메인 분리 (`gnaak.com` + `api.gnaak.com`) | `.gnaak.com,api.gnaak.com` | cors 2개, 쿠키 `gnaak.com` (서브도메인 공유) |

**환경 판정** — `settings.env` 는 `APP_ENV` 환경변수로 정한다 (`prod`/`production` → prod, `local`/`development` → local).
없으면 호스트명(`ip-` · `ec2-`)으로 추측하고, 그것도 아니면 local.
**`.env` 에 적어도 먹지 않는다** (`os.getenv` 로 읽는데 pydantic-settings 는 `.env` 를 `os.environ` 에 넣지 않는다) — 실제 환경변수로 준다
(`fastapi.service` 의 `Environment=`). 기동 시 `settings.describe()` 가 인식된 env 와 근거를, `settings.config_warnings()` 가 위험한 조합
(추측으로 잡힌 prod · 빈 CORS 등)을 로그에 남긴다.

## 파일 업로드 — `core/utils/upload.py`

```python
url = await save_upload(file, "image", allowed=IMAGE_EXTENSIONS)   # → "/media/image/<uuid>.png"
```

반드시 지킨다:

1. **확장자 화이트리스트** — 블랙리스트는 빠뜨린 게 곧 구멍이다
   - **내용이 확장자와 맞는지도 본다** (`_SIGNATURES` — 파일 앞부분). 이름만 `.png` 로 바꾼 HTML 을 막는다.
     허용 확장자를 늘리면 `_SIGNATURES` 에도 넣는다 (없으면 그 형식은 전부 거부). 빈 파일도 거부
   - `/media` 는 **공개**다 — 신분증 · 영업신고증처럼 남이 보면 안 되는 파일은 다른 경로 + 인증된 다운로드로
2. **용량은 스트리밍으로 센다** — `await file.read()` 로 통째로 읽지 않는다. 한도를 넘은 **그 시점에** 끊고 반쯤 쓰인 파일을 지운다
3. **파일명을 UUID 로 새로 만든다** — 클라이언트 이름을 쓰면 `../../` 경로 조작과 충돌이 생긴다. `subdir` 도 **호출부가 상수로** 넘긴다
4. ⚠️ `max_bytes` 기본값을 `= MAX_UPLOAD_BYTES` 로 쓰지 않는다 — 기본 인자는 import 때 한 번 평가돼 상수를 바꿔도 반영되지 않는다. `None` 으로 받고 호출 시점에 읽는다

## 마이그레이션 — 리비전은 로컬에서만 만든다

- **로컬**: 모델을 바꾸면 `sh migrate.sh "메시지"` (리비전 생성 + 로컬 DB 적용). 생성된 `alembic/versions/*.py` 는 **반드시 커밋** — 서버가 이 파일로 upgrade 한다
- **서버**: 배포 때 `sh migrate_server.sh` (= `alembic upgrade head`) 만. **autogenerate 금지** — 환경마다 히스토리가 갈라진다
- 다른 방식으로 스키마를 만든 서버 DB 에 처음 도입하면, 스키마가 모델과 같은지 확인하고 `alembic stamp head` 1회 (안 하면 upgrade 가 처음부터 다시 돈다)
- CI(e2e 잡)가 빈 DB 에 `alembic upgrade head` → `alembic check` 를 돌린다 — pytest 는 `create_all` 이라 리비전이 깨져도 모른다. 모델만 바꾸고 리비전을 안 만들면 여기서 실패한다

### 되돌릴 수 있게 — expand / contract

배포 확인이 실패하면 서버는 **이전 릴리스로 되돌아가지만 DB 는 되돌리지 않는다** (`infra/server/deploy.sh` · `rollback.sh`).
그래서 마이그레이션은 **이전 코드가 새 스키마 위에서도 돌게** 만든다:

| 하고 싶은 것 | 이번 릴리스 (expand) | 다음 릴리스 이후 (contract) |
| --- | --- | --- |
| 컬럼 추가 | `nullable=True` 또는 `server_default` — 이전 코드의 INSERT 가 그 컬럼을 모른다 | 필요하면 NOT NULL 로 |
| 컬럼 삭제 | 코드에서 안 쓰게만 한다 (컬럼은 둔다) | 그다음 릴리스에서 drop |
| 이름 변경 | 새 컬럼 추가 + 둘 다 쓰기 + 데이터 옮기기 | 옛 컬럼 drop |
| 타입 좁히기 · NOT NULL 추가 | 데이터부터 정리 | 제약 추가 |

- **마이그레이션이 든 커밋은 `git revert` 하지 않는다 — forward-fix.** revert 하면 리비전 파일이 사라져 DB 의 `alembic_version` 이
  저장소에 없는 리비전을 가리키고, 다음 배포의 `alembic upgrade` 가 멈춘다
- 한 리비전에 expand 와 contract 를 같이 넣지 않는다 — 롤백할 곳이 없어진다

## 관리자 계정 — `scripts/create_admin.py`

관리자 가입 API 는 일부러 없다. 첫 관리자(운영 포함)는 이 스크립트로. 비밀번호는 명령행 인자로 받지 않는다 (셸 히스토리 · `ps` 에 남는다).

```bash
uv run python -m scripts.create_admin admin@example.com                   # 비밀번호는 프롬프트
uv run python -m scripts.create_admin admin@example.com --password-env X  # 환경변수에서 (CI·E2E)
uv run python -m scripts.create_admin admin@example.com --reset           # 이미 있으면 비밀번호를 바꾼다
sudo -u ubuntu env APP_ENV=prod uv run python -m scripts.create_admin …   # 운영 서버 (/srv/app/current/backend 에서)
```

## 로깅 — `core/logging/config.py`

형식 `[시각] [레벨] [req:요청ID] [모듈] 메시지` (요청 ID 는 미들웨어가 발급해 contextvar 로 전파). `backend/logs/` 에 채널별로 쌓인다 —
장애는 `tail -f backend/logs/error.log` 하나면 된다.
`app.log`(전부) · `access.log`(2xx · 3xx, latency 포함 — uvicorn 기본 액세스 로그는 꺼져 있다) · `error.log`(4xx · 5xx 요청 + `ERROR` 이상) ·
`<이름>.log`(`EXTRA_LOG_CHANNELS` — `app.log` 에도 같이 남는다).

- 자정 로테이션 · 14일 보관. `QueueHandler` → 리스너 스레드가 파일을 쓴다 (이벤트 루프를 막지 않는다)
- 채널은 **로거가 아니라 핸들러의 필터**가 가른다 — 로거에 핸들러를 직접 붙이지 않는다 (쓰기가 루프 스레드로 돌아온다)
- 액세스 분기는 미들웨어가 실은 `extra={"status_code": …}` 를 본다 (메시지를 파싱하지 않는다)
- `/api/health` · `/media/*` 는 액세스 로그에서 뺀다. 쿼리의 `code` · `token` 같은 값은 `***`
- `--workers N` 이면 로테이션이 충돌한다 — 그땐 파일 대신 stdout 수집으로

**영역별 파일 추가** — `EXTRA_LOG_CHANNELS` 에 한 줄. 키가 파일 이름이 된다.

```python
EXTRA_LOG_CHANNELS: dict[str, str] = {
    "payment": "app.module.infra.payment",   # → logs/payment.log
}
```

- 값은 **로거 이름의 앞부분**이다 — `get_logger(__name__)` 이면 로거 이름 = 모듈 경로라 패키지를 적으면 그 아래가 전부 들어온다.
  경로와 무관하게 묶으려면 `get_logger("pg.toss")` + `"pg.toss"`
- 점 경계로만 맞춘다 — `app.module.infra.payment` 는 `payment_v2` 를 잡지 않는다
- **오타는 에러 없이 빈 파일이 된다** — 0바이트면 앞부분을 의심할 것
- 채널마다 파일 핸들이 하나씩 열린다 — 수십 개가 필요하면 stdout + 외부 수집기(Loki 등)

## 테스트 — 라우터 하나 끝나면 바로

```bash
uv run ruff check . --fix                      # 자동 수정. ruff format 은 선택 — CI 는 강제하지 않는다
uv run pytest tests/test_user_router.py -v     # 한 파일
```

- ruff `B008`(FastAPI `Depends` 기본값)은 **끈 게 맞다** — 프레임워크 관용구라 켜면 라우터 전체가 경고다.
  `app/module/__init__.py` 의 미사용 import 도 per-file-ignore — Base.metadata 등록이라는 목적이 있다
- **사전 준비 1회**: `CREATE DATABASE db_base_test;` — `.env` 의 `test_mysql_db` 와 같은 이름

| 픽스처 · 도우미 (`tests/conftest.py`) | 용도 |
|------|------|
| `client` | httpx AsyncClient — 테스트 DB · fakeredis 가 물려 있다 |
| `db` | AsyncSession. 끝나면 롤백 |
| `make_user` / `make_admin` | 데이터 팩토리 — `await make_user(email=..., name=...)` |
| `auth_header(user_id, auth_type="user", **kw)` | 로그인 상태 Cookie 헤더 |
| `cookie_header(**cookies)` | 임의 쿠키 조립 |
| `make_token(user_id, auth_type, token_type=, expires_in=, secret=)` | 만료 · refresh · 서명 불일치 같은 엣지 케이스용 JWT |

- 테스트는 **전용 DB 만** 쓴다 — 접속은 `local_*`, DB 이름만 `test_mysql_db` (`settings.test_database_url`). 테이블을 drop 하므로
  `APP_ENV=prod` 셸에서 돌려도 운영 DB 에 붙지 않게 되어 있다
- 테스트 하나 = 트랜잭션 하나, 끝나면 롤백. 앱 코드가 `commit()` 을 불러도 SAVEPOINT 로 잡혀(`join_transaction_mode="create_savepoint"`) 남지 않는다.
  Redis 는 fakeredis — 실제 Redis 없이 돈다
- **인증은 목킹하지 않는다** — `auth_header(user_id)` 가 진짜 JWT 를 발급해 `auth_token.py` 의 검증 경로를 그대로 탄다
- 요청은 `client.get(url, headers=auth_header(id))`. **`cookies=` 인자는 쓰지 않는다** — httpx 에서 deprecated 고 테스트 간에 쿠키가 샌다
- 새 라우터 테스트는 `tests/test_user_router.py` 를 본보기로, 정상 경로 하나로 끝내지 말고 엣지 케이스를 붙인다 (목록은 `.claude/agents/verify/be-test-writer.md`)
- 본보기: `test_user_router.py`(인증 엣지 · 응답 규약 · 민감 필드) · `test_auth_router.py`(422 · 쿠키) ·
  `test_rate_limit.py`(429 · 프록시 헤더 · fail-open) · `test_auth_revoke.py`(로테이션 · 재사용 탐지) · `test_settings_cookie.py`(SameSite · 기동 경고)

## 주기 작업

템플릿에 없다 — `.claude/skills/modules/references/scheduler.md` 레시피로 넣는다 (앱 안 APScheduler + Redis 잠금).
**트리거에 `timezone="Asia/Seoul"` 필수** — 서버는 UTC.

## 기타

- Redis 연결은 `core/database/redis.py` 의 `get_redis()` 하나를 공유한다 (`RedisService` 도) — 클라이언트를 따로 만들지 않는다 (password 를 빠뜨리기 쉽다).
  `local_redis_host=memory`(fakeredis)는 같은 코드 경로를 타고 재시작하면 비워진다 — 운영 기동 거부는 끊은 세션 목록이 사라지면 끊은 세션이 되살아나서다
- 무인증 헬스체크 `GET /api/health` 는 도메인이 아니라 `main.py` 에 직접 선언. 경로 상수는 `middleware/request_id.py` 의 `HEALTH_PATH` (액세스 로그 제외와 공유)
- 보안 헤더는 `middleware/security.py`. HSTS 는 prod 에서만 붙는다
