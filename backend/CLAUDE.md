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

## 건드릴 때만 읽는 것 — `backend/docs/`

이 파일은 백엔드 개미가 일할 때마다 통째로 실린다 — 그 부분을 건드릴 때만 필요한 것은 따로 뒀다.

| 건드리는 것 | 읽을 문서 |
| --- | --- |
| 로그인 · 쿠키 · 토큰 · 세션 끊기 (`module/auth/`) | `backend/docs/auth.md` |
| 요청 빈도 제한 (`core/utils/rate_limit.py`) — 로그인 · 외부 호출 · 비싼 엔드포인트 | `backend/docs/rate_limit.md` |
| 도메인 · CORS · 쿠키 도메인 (`{local|prod}_domain`) | `backend/docs/domain.md` |
| 파일 업로드 (`core/utils/upload.py`) | `backend/docs/upload.md` |
| 관리자 계정 (`scripts/create_admin.py`) | `backend/docs/admin_account.md` |
| 로깅 (`core/logging/config.py`) | `backend/docs/logging.md` |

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
