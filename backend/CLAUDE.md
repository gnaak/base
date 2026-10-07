# Backend — CLAUDE.md

FastAPI + SQLAlchemy 2.0 (async) + MySQL(aiomysql) + Redis + Alembic

## 의존성 관리 — uv

패키지·파이썬 버전·가상환경을 전부 [uv](https://docs.astral.sh/uv/)가 맡는다.
**`pip` 과 `python -m venv` 는 쓰지 않는다.**

```bash
uv sync                    # .venv 생성 + lock 대로 설치 (파이썬 3.12도 없으면 받아온다)
uv run pytest              # .venv 를 활성화하지 않고 바로 실행
uv add httpx               # 패키지 추가 → pyproject.toml + uv.lock 동시 갱신
uv remove httpx
uv lock --upgrade          # 전체 업그레이드 (그 뒤 반드시 테스트)
```

| 파일 | 역할 |
|------|------|
| `pyproject.toml` | 의존성 **선언** + ruff·pytest 설정. 사람이 고치는 건 여기뿐 |
| `uv.lock` | 해석 결과(정확한 버전·해시). **커밋한다.** 손으로 고치지 않는다 |
| `.python-version` | `3.12`. uv 가 이 버전을 찾거나 받아온다 |

- **`uv add` 를 쓰고 `pyproject.toml` 을 직접 손으로 고치지 말 것.** 직접 고치면
  lock 이 어긋나고, CI(backend 잡)의 `uv sync --locked` 가 거기서 실패한다
- 그룹은 셋이다 — 기본(운영) / `dev`(pytest·fakeredis·ruff) / `prod`(gunicorn, systemd 배포 전용).
  개발자용은 `uv add --dev pkg`, 운영용은 `uv add pkg`
- 서버와 CI 의 나머지 단계는 CI 가 검사를 마친 lock 을 `--frozen` 으로 그대로 쓴다. lock 을 다시 풀지 않으니
  **배포 때 조용히 버전이 올라가는 일이 없다** (`--frozen` 은 어긋남을 검사하지 않는다 — 검사는 `--locked` 한 곳)
- pip 만 되는 환경이 필요하면: `uv export --no-dev --no-emit-project > requirements.txt`

> 예전엔 `requirements.txt` freeze 였다. freeze 는 "내 윈도우에서 풀린 결과"라
> 리눅스 서버에서 같은 트리가 나온다는 보장이 없었고, 파이썬 버전은 아예 관리 대상이
> 아니었다. `uv.lock` 은 플랫폼별 해시까지 들고 있어서 재현성이 더 높다.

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

```
module/[domain]/
├── [domain].py             # SQLAlchemy 모델
├── [domain]_schema.py      # 요청·응답 스키마 (Pydantic). `XxxIn` / `XxxOut`
├── [domain]_repository.py  # DB 쿼리만 (비즈니스 로직 없음)
├── [domain]_service.py     # 비즈니스 로직
└── [domain]_router.py      # HTTP 엔드포인트
```

새 모듈 추가 시 `module/__init__.py`에서:

1. 모델 import (`from app.module.x.x import XModel`) — Base.metadata 등록용
2. `setup_routers()`에 라우터 등록 (`app.include_router(x_router.router, prefix="/api/x")`)

> `alembic/env.py`는 `import app.module` 한 줄로 모든 모델 자동 감지. **별도 수정 불필요.**

## 마이그레이션 — 리비전은 로컬에서만 만든다

- **로컬**: 모델 변경 후 `sh migrate.sh "메시지"` — 리비전 생성 + 로컬 DB 적용.
  생성된 `alembic/versions/*.py`는 **반드시 커밋**한다 (서버가 이 파일로 upgrade한다)
- **서버**: 배포 시 `sh migrate_server.sh` (= `alembic upgrade head`)만 실행.
  **autogenerate 금지** — 환경마다 히스토리가 갈라진다
- 기존에 다른 방식으로 스키마를 만든 서버 DB에 처음 도입할 때는, 스키마가 모델과 일치하는지
  확인한 뒤 `alembic stamp head`를 1회 실행해 기준점을 맞춘다 (안 하면 upgrade가 처음부터 다시 돈다)
- **CI(e2e 잡)가 빈 DB 에 `alembic upgrade head` → `alembic check` 를 돌린다.** pytest 는 `create_all` 로 테이블을 만들어서
  리비전이 깨져도 모른다 — 여기서 잡는다. 모델을 바꾸고 리비전을 안 만들었으면 `alembic check` 가 실패한다

### 되돌릴 수 있게 — expand / contract

배포가 확인에 실패하면 서버는 **이전 릴리스로 되돌아가지만 DB 는 되돌리지 않는다** (`infra/server/deploy.sh`,
`rollback.sh`). 그래서 마이그레이션은 **이전 코드가 새 스키마 위에서도 돌게** 만든다:

| 하고 싶은 것 | 이번 릴리스 (expand) | 다음 릴리스 이후 (contract) |
| --- | --- | --- |
| 컬럼 추가 | `nullable=True` 또는 `server_default` 를 준다 — 이전 코드의 INSERT 가 그 컬럼을 모른다 | 필요하면 NOT NULL 로 |
| 컬럼 삭제 | 코드에서 안 쓰게만 한다 (컬럼은 둔다) | 그다음 릴리스에서 drop |
| 이름 변경 | 새 컬럼 추가 + 둘 다 쓰기 + 데이터 옮기기 | 옛 컬럼 drop |
| 타입 좁히기 · NOT NULL 추가 | 데이터부터 정리 | 제약 추가 |

- **마이그레이션이 든 커밋은 `git revert` 하지 않는다 — forward-fix.** revert 하면 리비전 파일이 사라져서
  DB 의 `alembic_version` 이 저장소에 없는 리비전을 가리키고, 다음 배포의 `alembic upgrade` 가 멈춘다
- 하나의 리비전에 expand 와 contract 를 같이 넣지 않는다 — 롤백할 곳이 없어진다

## 관리자 계정 — `scripts/create_admin.py`

관리자 가입 API 는 일부러 없다. 첫 관리자(운영 포함)는 이 스크립트로 만든다:

```bash
uv run python -m scripts.create_admin admin@example.com                   # 비밀번호는 프롬프트
uv run python -m scripts.create_admin admin@example.com --password-env X  # 환경변수에서 (CI·E2E)
uv run python -m scripts.create_admin admin@example.com --reset           # 이미 있으면 비밀번호를 바꾼다
sudo -u ubuntu env APP_ENV=prod uv run python -m scripts.create_admin …   # 운영 서버 (/srv/app/current/backend 에서)
```

비밀번호는 명령행 인자로 받지 않는다 (셸 히스토리·`ps` 에 남는다).

## infra 모듈 — service만 (모델·라우터 없음)

| 모듈                           | 역할                               |
| ------------------------------ | ---------------------------------- |
| `infra/google/` `infra/kakao/` | OAuth 호출                         |
| `infra/redis/`                 | Redis 전용 repository              |

## 라우터 패턴

**데코레이터는 없다.** DI와 인증은 파라미터 타입 하나로 끝난다.

```python
from app.core.provider.http.deps import Provider, UserProvider, AdminProvider
from app.core.utils.response import success, fail
from app.module.example.example_schema import ExampleIn

@router.post("/example")
async def example(body: ExampleIn, p: Provider):        # 로그인 불필요
    return success(await p.example_service.do_something(body))

@router.get("/me")
async def get_me(p: UserProvider):                      # user 로그인 필요
    return success(await p.user_service.get_me(p.auth.user_id))

@router.delete("/group/{group_id}/member/{member_id}")
async def remove(group_id: int, member_id: int, p: AdminProvider):   # 관리자 전용
    await p.group_service.remove_member(group_id, member_id)
    return success(message="removed")
```

| 타입             | 의미                                     |
| ---------------- | ---------------------------------------- |
| `Provider`       | 비로그인. `p.auth`는 `None`              |
| `UserProvider`   | user 토큰 필수                           |
| `AdminProvider`  | admin 토큰 필수                          |

**로그인 정보는 `p.auth`에서 읽는다** (`p.request.user_id` 아님 — 그건 예전 방식):

| 값               | 내용                         |
| ---------------- | ---------------------------- |
| `p.auth.user_id` | `int` — access_token의 `sub` |
| `p.auth.auth_type` | `"user"` \| `"admin"`      |

**path/query/body는 그냥 파라미터로 선언한다.** FastAPI가 파싱·검증·문서화를 전부 한다 —
`p.request.path_params[...]`나 `await p.request.json()`을 쓰지 말 것. 쓰면 검증이 사라지고
잘못된 입력이 422가 아니라 500으로 나간다.

```python
# ❌ 예전 방식 — 검증 없음, /docs에 안 나옴, int() 실패 시 500
async def get_item(p: UserProvider):
    item_id = int(p.request.path_params["item_id"])
    body = await p.request.json()

# ✅
async def get_item(item_id: int, body: ItemIn, p: UserProvider):
```

> ⚠️ `Provider` 계열은 기본값이 없으므로 **기본값 있는 파라미터보다 앞**에 온다.
> `async def list_items(p: UserProvider, page: int = 1)` — 순서를 어기면 `SyntaxError`로 바로 터진다.

**응답 헬퍼**

- `success(data)` → `BaseResponse` **모델**을 반환 (JSONResponse 아님)
- `fail("msg", "ERROR_CODE", 400)` → HTTPException을 **raise** (return 아님). 전역 핸들러가 `{success:false, message, errorCode}`로 변환

**응답도 스키마로 고정한다.** 라우터에 `response_model=BaseResponse[XxxOut]`을 걸면
`/docs`에 뜨는 것에 더해 **FastAPI가 실제 응답을 그 스키마로 강제한다** — 스키마에 없는 필드는
잘려 나간다. `password` 유출을 사람이 아니라 타입이 막는 구조다.

```python
@router.get("/me", response_model=BaseResponse[UserOut])
async def get_me(p: UserProvider):
    return success(await p.user_service.get_me(p.auth.user_id))
```

```python
class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)   # 모델을 그대로 넘길 수 있게
    id: int
    created_at: datetime | None = None                # datetime을 그냥 담는다
```

- **`JSONResponse`를 직접 반환하지 말 것.** 반환하면 FastAPI가 손을 대지 않고 그대로 내보내서,
  선언한 `response_model`과 실제 응답이 달라도 아무도 잡지 못한다
- `datetime`·`Decimal`·`UUID`·`Enum`은 FastAPI가 알아서 직렬화한다. **손으로 `.isoformat()`을 부르지 말 것**
- 상태코드는 `@router.post("/x", status_code=201)` — `success()`에는 인자가 없다
- 쿠키·헤더를 심어야 하면 **`response: Response`를 파라미터로 주입받는다** (`auth_router.login` 참고).
  거기 심은 것을 FastAPI가 최종 응답에 합쳐준다

**에러를 낼 땐 반드시 `fail()`을 쓸 것.** 맨 `HTTPException`을 던지면 `errorCode`가
`"HTTP_ERROR"`로 뭉개져서 프론트가 에러 종류로 분기할 수 없다.
`message`는 사람이 읽는 문장, `errorCode`는 프론트가 비교하는 상수로 나눈다.
- 요청 스키마 검증 실패는 전역 핸들러가 `422` + `errorCode: "VALIDATION_ERROR"`로 변환한다.
  메시지는 `"email: Field required"` 형태

WebSocket은 `web_socket/deps.py`의 `WSProvider` / `UserWSProvider` / `AdminWSProvider` 사용:

```python
@router.websocket("/")
async def stt_ws(websocket: WebSocket, p: UserWSProvider):   # 기본은 로그인 필수
    await p.web_socket_service.init_state(websocket, p.auth)
```

`web_socket_service.init_state()` 가 연결을 받기 전에 세 가지를 막는다 — 소켓을 새로 만들면 같은 관문을 둘 것:
- **Origin** — CORS 오리진 목록에 없는 브라우저 Origin 은 거부 (`origin_allowed`). 쿠키 소켓을 다른 사이트가 여는 것(CSWSH) 방지
- **방 권한** — `can_join(room_id, auth)`. 기본은 `lobby` 와 자기 방 `user:{id}` 만. **프로젝트마다 "이 사용자가 이 방 참여자인가"로 바꾼다** —
  쿼리의 room_id 를 그대로 믿으면 남의 방 메시지를 보고 보낸다
- **메시지** — 4000자·10초에 20개 상한, 본문은 로그에 남기지 않는다. nginx 는 IP 당 동시 연결 10개 (`limit_conn ws_conn`)

> `deps.py`의 `provider()`는 `AuthToken`을 **함수 안에서** import한다.
> `app/module/__init__.py`가 라우터를 통해 이 모듈을 끌어오기 때문에, 최상단에 두면
> 이 모듈을 `app.module`보다 먼저 import했을 때 순환 import로 깨진다. 그대로 둘 것.

## 요청 빈도 제한 — `core/utils/rate_limit.py`

세 층이다. 전부 Redis에 카운터를 둔다(워커를 늘려도 한도가 곱해지지 않는다).

```python
from app.core.utils.rate_limit import LOGIN_LIMIT

@router.post("/login", dependencies=[LOGIN_LIMIT], response_model=...)
```

| 층 | 키 | 기본값 | 막는 것 |
| -- | -- | ------ | ------- |
| IP × 엔드포인트 (`rate_limit()`) | IP + 묶음 이름 | 로그인 10/분 · 가입 5/분 · refresh 60/분 | 한 IP의 폭주 |
| 계정 × 실패 (`check_login_attempts()`) | **user/admin** + 이메일 | 5회/10분 | **IP를 바꿔가며 한 계정을 두드리는 공격** |
| 사용자 × 묶음 (`check_user_limit()`) | 로그인한 user_id + 묶음 이름 | 부르는 쪽이 정한다 | 돈이 나가는 호출(LLM · 문자)을 한 계정이 몰아 쓰기 — 서비스에서 `await` 로 부른다 |

계정 실패 카운터는 user 와 admin 을 따로 센다 — 같이 세면 누구나 관리자 이메일로 사용자 로그인을 5번 틀려
관리자를 10분씩 잠글 수 있다. 잠금 로그의 이메일은 가려서(`m***@example.com`) 남긴다.
없는 계정·비밀번호 없는 OAuth 계정에도 argon2 를 한 번 돌린다(`dummy_verify`) — 응답 시간 차로 이메일 존재가 드러나지 않게.

두 번째가 핵심이다 — nginx·Cloudflare가 **구조적으로 못 하는 것**이라 앱에서만 막을 수 있다.
`auth_service.login()`이 비밀번호를 검사하기 **전에** 확인한다 (잠긴 계정에 argon2 비용을 쓰지 않는다).

**어디에 걸 것인가** — 전부 거는 게 아니다. 정상 사용 빈도가 엔드포인트마다 달라 한도를 하나로 못 잡는다.

| 성격 | 걸까 |
| ---- | ---- |
| 로그인·OAuth·비번 재설정 | ✅ 필수 — 시도만으로 정답 여부를 알 수 있다 |
| 회원가입·문의·신고 | ✅ 스팸 |
| 외부 API/LLM 호출, 파일 업로드 | ✅ 돈·자원 |
| 인증이 걸린 일반 읽기/쓰기 | ❌ 로그인이 이미 관문. 폭주는 앞단(nginx) 몫 |
| 헬스체크 | ❌ LB가 계속 때린다 |

- **미들웨어가 아니라 의존성이다.** 미들웨어로 하면 규칙에 경로 문자열을 적어야 하는데,
  라우터 prefix를 바꾸면 제한이 **조용히** 풀린다
- 429는 `fail()`로 나가므로 `errorCode: "TOO_MANY_REQUESTS"` + `Retry-After` 헤더가 붙고,
  전역 핸들러를 타서 CORS 헤더도 정상적으로 실린다
- preflight(`OPTIONS`)는 세지 않는다 — 안 그러면 cross-origin 클라이언트의 실질 한도가 절반이 된다
- **Redis가 죽으면 통과시킨다(fail-open).** 제한이 잠시 풀리는 것보다 모든 로그인이 막히는 쪽이 나쁘다
- ⚠️ `X-Forwarded-For`·`CF-Connecting-IP`는 **직접 연결된 상대가 공인 IP가 아닐 때만** 믿는다.
  앱 포트가 외부에 그대로 열려 있으면 헤더를 위조해 한도를 우회할 수 있기 때문이다.
  nginx를 같은 호스트에 두면(peer=127.0.0.1) 자연히 통과한다

## 인증 / 쿠키

`module/auth/auth_token.py`가 전담. 접두사는 `user_` 또는 `admin_`이고, 두 세션은 완전히 독립적이다.

| 쿠키               | httponly | 수명      | 용도                                  |
| ------------------ | -------- | --------- | ------------------------------------- |
| `{p}access_token`  | ✅       | access    | API 인증                              |
| `{p}refresh_token` | ✅       | refresh   | 세션 갱신                             |
| `{p}user_info`     | ❌       | access    | 프론트가 읽는 세션 정보 (base64 JSON) |
| `{p}refresh_exp`   | ❌       | refresh   | "refresh 세션이 살아있다"는 마커      |

수명은 `.env`의 `access_token_minutes`(기본 30) / `refresh_token_hours`(기본 168=7일)에서 온다.
**`access_token_minutes`는 무효화가 적용되기까지의 최대 지연**이기도 하다 (아래 참고).

- `create_jwt_token(user, response, type)` — 4종을 한 번에 심고 **`SessionOut`을 반환한다**.
  `{p}user_info` 쿠키에 담기는 것과 **같은 객체**라, 라우터가 이걸 응답 `data`에 그대로 실으면
  쿠키와 응답이 어긋날 수가 없다 (`test_응답_data와_user_info_쿠키가_같은_내용이다`가 고정)
- `delete_token(response, type)` — 4종을 한 번에 지운다. **쿠키 하나만 지우면 프론트가 상태를 잘못 판단한다**
- `revoke_current_session(request, type)` — 로그아웃. 쿠키 삭제만으로는 토큰이 만료까지 살아있다
- `verify_refresh_by_type(request, type)` — refresh 검증. `(user_id, auth_type)` 반환
- 인증 실패는 전부 `fail()`로 나가므로 `errorCode`에 `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`,
  `INVALID_TOKEN_TYPE`, `REFRESH_TOKEN_MISSING` 같은 상수가 실린다
- `last_login_at`은 **user만** 갱신한다 (`tb_admins`에는 컬럼이 없다).
  일반 로그인은 `auth_service.login()`, OAuth는 `user_repo.get_or_create_oauth_user()`가 처리
- JWT payload의 `user` 필드가 요청한 `auth_type`과 다르면 401 — user 토큰으로 admin API 접근 불가
- `jwt_secret` 은 32자 미만(빈 값 포함)이면 기동을 거부한다 — 빈 키면 누구나 관리자 토큰을 만든다
- 비밀번호는 가입 8~128자, 로그인은 최대 128자 (거대한 입력으로 argon2 CPU 를 태우지 못하게)

**OAuth 계정 연결** — 계정을 **이메일로** 찾으므로 두 가지를 막는다 (`tests/test_oauth_router.py`):
- 업체가 검증하지 않은 이메일은 거부 — Google `verified_email`, Kakao `is_email_verified` && `is_email_valid`.
  아니면 공격자가 업체 계정 이메일을 피해자 주소로 바꿔 피해자 계정에 들어온다 (403 `OAUTH_EMAIL_UNVERIFIED`)
- **비밀번호로 가입한 계정에는 OAuth 를 자동으로 붙이지 않는다** (409 `OAUTH_ACCOUNT_CONFLICT`). 이메일 가입은 이메일을
  검증하지 않아서, 공격자가 피해자 이메일로 먼저 가입해 두면 피해자의 OAuth 로그인이 공격자 비밀번호가 걸린 계정에 붙는다.
  이메일 가입에 인증 절차를 붙이면 이 제한을 풀 수 있다
- 로그인 CSRF 는 프론트의 OAuth `state` 가 막는다 (`frontend/src/hooks/auth/oauthState.ts`)

**`user_info` 쿠키에 실리는 `SessionOut`(`auth_schema.py`) 필드를 바꾸면 프론트 `types/user.ts`의 `UserInfo`도 같이 고칠 것.** 1:1로 맞춰져 있다.

## 세션 무효화 — `module/auth/auth_revoke.py`

JWT는 stateless라 발급하고 나면 만료 전까지 스스로 유효하다. "로그아웃했다",
"비밀번호를 바꿨다", "계정을 정지시켰다"를 토큰만으로는 반영할 수 없어서 Redis에 상태를 둔다.

| 수단                             | 범위                  | 언제                                          |
| -------------------------------- | --------------------- | --------------------------------------------- |
| 거부 목록 (`deny_token`, jti)    | 그 세션 하나          | 로그아웃 — 다른 기기는 살아있어야 한다        |
| 버전 카운터 (`revoke_all_sessions`) | 그 계정의 **모든** 세션 | 비밀번호 변경, 계정 정지, "모든 기기에서 로그아웃" |

```python
from app.module.auth.auth_revoke import revoke_all_sessions

await revoke_all_sessions(user.id, "user")   # 비밀번호 변경 후 등
```

- **확인 시점은 refresh 뿐이다.** 매 요청마다 확인하면 Redis 왕복이 요청마다 생긴다.
  대신 access 토큰을 짧게 가져가 지연을 그 값으로 묶는다 — **무효화 지연 = `access_token_minutes`**
- **Redis가 죽으면 거부한다(fail-closed).** 레이트리밋이 fail-open인 것과 반대다 —
  거기는 가용성, 여기는 보안이 우선이다. 단 **토큰 발급 시의 버전 조회는 fail-open**이다
  (그건 보안 검사가 아니라 도장 찍기라, 못 찍었다고 로그인을 막을 이유가 없다)
- `active=False` 검사는 **`create_jwt_token()` 한 곳**에 있다. 세션을 발급하는 유일한 지점이라
  로그인·OAuth·refresh가 전부 여기를 지난다. 새 로그인 경로를 추가해도 자동으로 걸린다

### 로테이션 + 재사용 탐지

refresh를 쓸 때마다 **옛 토큰이 죽는다**(`rotate_refresh()`). 그래서 훔친 토큰은
정상 사용자가 한 번만 갱신해도 무력화된다. 덕분에 `refresh_token_hours`를 며칠 단위로
잡아도 된다 (기본 168 = 7일).

**죽은 토큰이 또 오면 유출로 보고 그 계정의 모든 세션을 끊는다** (`SESSION_REUSE_DETECTED`).
공격자가 정상 사용자보다 먼저 갱신해 간 경우를 잡는 장치다.

- ⚠️ **유예(`ROTATION_GRACE_SECONDS`, 10초)가 핵심이다.** 탭을 여러 개 열어두면 각자
  refresh를 시도하는데(프론트 `pendingRefresh` 맵은 탭 *안에서만* 중복을 막는다),
  유예가 없으면 이 정상 동작이 재사용으로 오판돼 사용자가 통째로 로그아웃된다.
  대가는 유예 시간 동안 훔친 토큰도 한 번 더 통한다는 것
- `rotate_token()`은 **유예 마커를 거부 목록보다 먼저 쓴다.** 순서가 반대면 두 마커
  사이의 짧은 순간에 들어온 동시 요청이 재사용으로 오판된다
- 거부 사유를 구분한다 — 로그아웃(`logout`)된 토큰이 다시 오는 건 흔한 일이라
  전체 세션까지 끊지 않는다. 재사용 탐지는 로테이션(`rotated`)된 토큰에만 적용된다

**환경별 쿠키 속성** — 전부 `settings`에서 온다. `auth_token.py`에 하드코딩된 값은 없다.

|            | local                            | prod   |
| ---------- | -------------------------------- | ------ |
| `secure`   | `False`                          | `True` |
| `samesite` | `.env`의 `cookie_samesite` (기본 `lax`) | 〃 |
| `domain`   | `.env`의 `{env}_domain`에서 유도 | 〃     |

**`SameSite=Lax`가 곧 CSRF 방어다.** 브라우저가 cross-site 요청에 쿠키를 붙이지 않으므로,
악성 사이트가 사용자의 브라우저를 시켜 이 API를 호출해도 인증이 안 된다.

`none`은 그 방어를 **끄는** 값이다. 프론트·백엔드가 다른 사이트일 때만 쓴다
(Vercel + 별도 API 도메인, 서드파티 iframe 임베드 등). 이 템플릿은 프론트 JS가
`user_info` 쿠키를 읽어야 해서 원래 same-site를 전제하므로 대부분 `lax`로 충분하다.
모르는 값을 적으면 조용히 뚫리지 않도록 `Lax`로 떨어지고 기동 로그에 경고가 뜬다.

> ⚠️ `none`으로 여는 순간 CSRF 토큰이나 Origin 검증을 따로 붙여야 한다.
> `Starlette`의 `request.json()`은 Content-Type을 확인하지 않으므로,
> `text/plain`으로 보내면 preflight 없이 통과한다 — CORS만으로는 못 막는다.

> ⚠️ 실제 서비스 도메인과 맞지 않는 `domain` 값이 나가면 브라우저가 쿠키를 **전부 거부한다.**
> 로그인은 200이 뜨는데 세션이 안 잡혀서 로그인 화면이 무한 반복되는 증상이 난다.

## 도메인 설정 — `{local|prod}_domain` 하나로 관리

CORS 허용 오리진과 쿠키 도메인은 **같은 값에서 유도된다.** `.env`에는 도메인만 적는다.

```bash
local_domain=localhost:3000,127.0.0.1:3000
prod_domain=gnaak.com
```

- **스킴을 쓰지 않는다.** env에 따라 자동으로 붙는다 (local→`http`, prod→`https`)
- **포트는 CORS에만 반영된다.** 쿠키는 포트를 구분하지 않기 때문 —
  로컬에서 프론트 `:3000` / 백엔드 `:8000`이 CORS는 필요하지만 쿠키는 그냥 공유되는 이유가 이것
- **앞에 점을 찍으면**(`.gnaak.com`) 쿠키를 그 도메인과 **모든 서브도메인**에 공유한다.
  점이 없으면 host-only — 범위가 제일 좁아 안전하고, 대부분 이게 맞다
- `localhost`와 IP에는 domain 속성을 붙이지 않는다 (브라우저가 거부하거나 무시한다)

| 배포 형태                                       | `prod_domain`              | 결과                                         |
| ----------------------------------------------- | -------------------------- | -------------------------------------------- |
| 같은 호스트 (`gnaak.com` + `gnaak.com/api`)     | `gnaak.com`                | cors `https://gnaak.com`, 쿠키 host-only     |
| 서브도메인 분리 (`gnaak.com` + `api.gnaak.com`) | `.gnaak.com,api.gnaak.com` | cors 2개, 쿠키 `gnaak.com` (서브도메인 공유) |

> 프론트와 백엔드가 **등록 도메인을 공유해야 한다.** 이 템플릿의 인증은 프론트 JS가 `user_info`
> 쿠키를 직접 읽는 구조라, 완전히 다른 도메인(예: Vercel + 별도 API 도메인)에서는 읽을 수가 없다.

**환경 판정** — `settings.env`는 `APP_ENV` 환경변수로 정해진다 (`prod`/`production` → prod,
`local`/`development` → local). 없으면 호스트명(`ip-`, `ec2-`)으로 추측하고, 그것도 아니면 local.
**`.env` 에 적어도 먹지 않는다** — `os.getenv` 로 읽는데 pydantic-settings 는 `.env` 를 `os.environ` 에
넣지 않는다. 실제 환경변수로 준다 (`fastapi.service` 의 `Environment=`). 기동 시 `settings.describe()`가 인식된 env와 판단 근거를 로그로 남기고,
`settings.config_warnings()`가 위험한 조합(추측으로 잡힌 prod, 빈 CORS 등)을 경고한다.

## ServiceProvider — lazy-load 프로퍼티

새 서비스를 붙일 때 `core/provider/http/service.py`에서 **두 군데**를 고쳐야 한다
(`deps.py`는 건드릴 필요 없다):

```python
class ServiceProvider:
    def __init__(self, request: Request, db):
        ...
        self._my_service = None          # 1) __init__에 캐시 슬롯 추가

    @property                            # 2) 프로퍼티 추가
    def my_service(self):
        if not self._my_service:
            from app.module.my_domain.my_service import MyService
            self._my_service = MyService(self.my_repo)
        return self._my_service
```

import은 반드시 프로퍼티 **안에서** (순환 import 방지). repository 네이밍은 `_repo` 접미사.

## Repository 패턴

```python
class ExampleRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def find_by_id(self, id: int) -> Example | None:
        result = await self.db.execute(select(Example).where(Example.id == id))
        return result.scalar_one_or_none()
```

**bytes 를 DB 에 넣지 못한다** — aiomysql 0.3 + PyMySQL 1.2 조합은 `bytes` 를 SQL 인자로 바꾸지 못해 `TypeError: 'str' object is not callable` 로 500 이 난다
(PyMySQL 이 `escape_bytes_prefixed` 를 지웠다). 이미지 같은 작은 이진 값은 base64 문자열(`Text`)로 두고, 큰 파일은 업로드 폴더(`core/utils/upload.py`)로.

## 테스트 — 라우터 하나 끝나면 바로

의존성·ruff·pytest 설정이 전부 `pyproject.toml` 하나에 있다 ([의존성 관리](#의존성-관리--uv) 참고).
dev 그룹(pytest·pytest-asyncio·fakeredis·ruff)은 운영 이미지에 들어가지 않는다.

린터는 **ruff** 하나다.

```bash
uv run ruff check .          # 검사 (CI가 이걸 돌린다)
uv run ruff check . --fix    # 자동 수정
uv run ruff format .         # 포매팅 — 선택. CI는 강제하지 않는다
```

`B008`(FastAPI의 `Depends` 기본값)은 **끄는 게 맞다.** 프레임워크 관용구라
켜면 라우터 전체가 경고로 뜬다. `app/module/__init__.py`의 미사용 import도
per-file-ignore 대상이다 — 그 import가 Base.metadata 등록이라는 목적을 갖고 있다.

```bash
uv run pytest                                  # 전체
uv run pytest tests/test_user_router.py -v     # 한 파일
```

| 픽스처 · 도우미 (`tests/conftest.py`) | 용도 |
|------|------|
| `client` | httpx AsyncClient — 테스트 DB · fakeredis 가 물려 있다 |
| `db` | AsyncSession. 끝나면 롤백 |
| `make_user` / `make_admin` | 데이터 팩토리 |
| `auth_header(id, auth_type="user", **kw)` | 로그인 상태 Cookie 헤더 |
| `cookie_header(**cookies)` | 임의 쿠키 조립 |
| `make_token(...)` | 만료 · refresh · 서명 불일치 같은 엣지 케이스용 JWT |

본보기: `test_user_router.py`(인증 엣지 · 응답 규약 · 민감 필드) · `test_auth_router.py`(422 · 쿠키) ·
`test_rate_limit.py`(429 · 프록시 헤더 · fail-open) · `test_auth_revoke.py`(로테이션 · 재사용 탐지) ·
`test_settings_cookie.py`(SameSite · 기동 경고)

**사전 준비 1회**: `CREATE DATABASE db_base_test;` — `.env`의 `test_mysql_db`와 같은 이름.

- 테스트는 **전용 DB만** 쓴다. 접속 정보는 `local_*`을 쓰되 DB 이름만 `test_mysql_db`로 바꾼다
  (`settings.test_database_url`). `APP_ENV=prod` 셸에서 pytest를 돌려도 운영 DB에 붙지 않는다 —
  테이블을 drop 하므로 이 보호가 필요하다
- 테스트 하나당 트랜잭션 하나. 끝나면 롤백된다. 앱 코드가 `commit()`을 불러도
  SAVEPOINT로 잡히므로 (`join_transaction_mode="create_savepoint"`) 데이터가 남지 않는다
- Redis는 fakeredis로 대체된다. 실제 Redis가 없어도 테스트는 돈다
- **인증은 목킹하지 않는다.** `auth_header(user_id)`가 진짜 JWT를 발급해
  `auth_token.py`의 검증 경로를 그대로 탄다
- 요청은 `client.get(url, headers=auth_header(id))`. `cookies=` 인자는 쓰지 말 것 —
  httpx에서 deprecated고 테스트 간에 쿠키가 샌다
- 새 라우터 테스트는 `tests/test_user_router.py`를 본보기로. 정상 경로 하나로 끝내지 말고
  인증·입력·상태·응답규약 엣지 케이스를 붙인다 (`.claude/agents/verify/be-test-writer.md`에 목록)
- 테스트가 앱 버그를 잡으면 **테스트를 느슨하게 고치지 말고 앱을 고친다**

## 목록 응답 — `core/utils/pagination.py`

목록은 전부 `Page[T]` 로 감싼다. 프론트 `component/admin/ui/pagination.tsx` 와 1:1이다.

```python
@router.get("/users", response_model=BaseResponse[Page[UserOut]])
async def list_users(p: AdminProvider, page: int = 1, size: int = 20):
    return success(await p.user_service.list_users(page, size))

# service
rows, total = await paginate(self.user_repo.db, stmt, page, size)
return Page.of([UserOut.model_validate(r) for r in rows], total, page, size)
```

- `size` 는 `MAX_PAGE_SIZE`(100)로 잘린다 — `size=100000` 으로 DB를 긁는 것을 막는다
- 개수 쿼리는 정렬을 떼고 센다 (`stmt.order_by(None)`) — 안 그러면 MySQL이 헛정렬을 한다
- 0건일 때 `total_pages` 는 0이 아니라 **1**이다 (빈 1페이지가 화면과 맞는다)

## 파일 업로드 — `core/utils/upload.py`

```python
url = await save_upload(file, "image", allowed=IMAGE_EXTENSIONS)   # → "/media/image/<uuid>.png"
```

네 가지를 반드시 지킨다.

1. **확장자 화이트리스트** — 블랙리스트는 빠뜨린 게 곧 구멍이다
   - **내용이 확장자와 맞는지도 본다** (`_SIGNATURES` — 파일 앞부분). 이름만 `.png` 로 바꾼 HTML 을 막는다.
     허용 확장자를 늘리면 `_SIGNATURES` 에도 넣는다 (없으면 그 형식은 전부 거부된다). 빈 파일도 거부
   - `/media` 는 **공개**다 — 신분증·영업신고증처럼 남이 보면 안 되는 파일은 다른 경로 + 인증된 다운로드로
2. **용량은 스트리밍으로 센다** — `await file.read()` 로 통째로 읽으면 큰 파일이 메모리를 먹는다.
   한도를 넘은 **그 시점에** 끊고 반쯤 쓰인 파일을 지운다
3. **파일명을 UUID로 새로 만든다** — 클라이언트 이름을 쓰면 `../../` 경로 조작과 충돌이 생긴다.
   `subdir` 도 **호출부가 상수로** 넘긴다 (클라이언트가 정하게 하면 같은 문제)

> ⚠️ `max_bytes` 기본값을 `= MAX_UPLOAD_BYTES` 로 쓰지 않는다. 기본 인자는 import 시점에
> 한 번 평가돼서 상수를 나중에 바꿔도 반영되지 않는다 — `None` 으로 받고 호출 시점에 읽는다.

## 에러코드 — `core/utils/error_code.py`

`fail()` 의 두 번째 인자는 `ErrorCode` 상수를 쓴다. 문자열 리터럴을 흩뿌리면 오타가 조용히 통과한다.
**프론트 `src/types/errorCode.ts` 와 1:1** 이므로 한쪽에 추가하면 반대쪽도 고칠 것.

## 로깅 — `core/logging/config.py`

형식 `[시각] [레벨] [req:요청ID] [모듈] 메시지`. 요청 ID 는 미들웨어가 발급해 contextvar 로 전파한다.
`backend/logs/` 에 채널별로 쌓인다 — 장애를 볼 땐 `tail -f backend/logs/error.log` 하나면 된다.

| 파일 | 내용 |
|------|------|
| `app.log` | 전부 |
| `access.log` | 2xx · 3xx 요청 (latency 포함. uvicorn 기본 액세스 로그는 꺼져 있다) |
| `error.log` | 4xx · 5xx 요청 + `ERROR` 이상 |
| `<이름>.log` | `EXTRA_LOG_CHANNELS` 에 더한 영역 (아래) — `app.log` 에도 같이 |

- 자정 로테이션 · 14일 보관. `QueueHandler` → 리스너 스레드가 파일을 쓴다 (이벤트 루프를 막지 않는다)
- 채널은 **로거가 아니라 핸들러의 필터**가 가른다. 로거에 핸들러를 직접 붙이지 말 것 — 쓰기가 루프 스레드로 돌아온다
- 액세스 분기는 미들웨어가 `extra={"status_code": …}` 로 실은 값을 본다 (메시지를 파싱하지 않는다)
- `/api/health` · `/media/*` 는 액세스 로그에서 뺀다. 쿼리의 `code` · `token` 같은 값은 `***`
- `--workers N` 이면 로테이션이 충돌한다 — 그땐 파일 대신 stdout 수집으로

**영역별 파일 추가** — `EXTRA_LOG_CHANNELS` 에 한 줄. 키가 파일 이름이 된다.

```python
EXTRA_LOG_CHANNELS: dict[str, str] = {
    "payment": "app.module.infra.payment",   # → logs/payment.log
}
```

- 값은 **로거 이름의 앞부분**이다. `get_logger(__name__)` 이면 로거 이름 = 모듈 경로라, 패키지
  (`app.module.infra.payment`)를 적으면 그 아래 파일이 전부 들어온다. 경로와 무관하게 묶으려면 `get_logger("pg.toss")` + `"pg.toss"`
- 점 경계로만 맞춘다 — `app.module.infra.payment` 는 `payment_v2` 를 잡지 않는다
- 전용 파일에 남는 로그는 `app.log` 에도 남는다 (복사지 이동이 아니다)
- **오타는 에러 없이 빈 파일이 된다.** 0바이트면 앞부분을 의심할 것
- 채널마다 파일 핸들이 하나씩 열린다. 수십 개가 필요하면 stdout + 외부 수집기(Loki 등)

## 기타

- 새 모델은 `class Order(Base, TimestampMixin)` — `created_at`/`updated_at`/`deleted_at` 이 붙는다.
  `deleted_at` 은 **자동으로 걸러주지 않는다**. 조회에서 `.where(Model.deleted_at.is_(None))` 을 넣을 것
  (전역 필터를 두면 통계·복구처럼 지운 것까지 봐야 하는 쿼리가 막힌다)
- 시간은 `core/database/base.py`의 `now_kst()` 사용 (tz-aware, Asia/Seoul).
  시간 컬럼은 `DateTime(timezone=True)`로 통일한다 (MySQL은 오프셋을 저장하지 않으므로 실제로는 KST 벽시계 값)
- 비밀번호 해싱은 `auth_service.py`의 `hash_password()` / `verify_password()` (argon2)
- CORS 허용 오리진은 `.env`의 `{local|prod}_domain`에서 유도된다 (위 "도메인 설정" 참고)
- Redis 연결은 `core/database/redis.py`의 `get_redis()` 하나를 공유한다.
  `RedisService`도 이걸 쓴다 — 클라이언트를 따로 만들지 말 것 (password를 빠뜨리기 쉽다)
  - `local_redis_host=memory` 면 메모리 Redis(fakeredis) — Redis 를 설치하지 않은 PC 용. 같은 코드 경로를 타고
    재시작하면 비워진다. **운영에서는 기동을 거부한다** (끊은 세션 목록이 사라지면 끊은 세션이 되살아난다).
    fakeredis 는 dev 의존성이라 운영 설치에는 없다
- 외부 HTTP 호출은 `core/utils/http_client.py`의 `request_json()`을 쓴다 —
  `httpx.AsyncClient`를 직접 만들지 말 것. 타임아웃·아웃바운드 로깅·에러→`fail()` 변환·쿠키 격리가
  전부 여기에 있다 (공유 클라이언트는 lifespan이 열고 닫는다)
  - **연결 실패와 타임아웃은 다르다.** 연결 실패(요청이 안 나감)는 502 `UPSTREAM_UNREACHABLE`,
    응답 대기 중 끊김·타임아웃은 504 `UPSTREAM_TIMEOUT` — **업체가 처리했는지 모른다.**
    결제·발송처럼 돈이나 부작용이 있는 호출이면 실패로 처리하지 말고 "결과 불명"으로 두고 업체에 결과를 조회한다.
    실패로 보고 다시 결제하면 이중결제가 난다
  - `retries=N` 은 요청이 처리되지 않은 게 확실한 경우(연결 실패, 업체의 429·503)만 다시 보낸다.
    타임아웃은 절대 다시 보내지 않으므로 결제에 줘도 안전하다. 429 는 `Retry-After` 를 따르되 최대 10초
  - `upstream_errors=True` 면 업체의 4xx·5xx 를 `UpstreamError(status_code, body)` 로 받는다 —
    결제 거절 사유처럼 업체 본문을 읽어야 할 때. body 를 클라이언트에 그대로 내보내지 말 것
  - 테스트는 `hc._build_client(httpx.MockTransport(handler))` 로 업체만 바꿔 끼운다 (`tests/test_http_client.py`)
- 주기 작업(매일 정리 · 마감 시각 처리)은 템플릿에 없다 — `.claude/skills/modules/references/scheduler.md` 레시피로 넣는다
  (앱 안 APScheduler + Redis 잠금. **트리거에 `timezone="Asia/Seoul"` 필수** — 서버는 UTC)
- 무인증 헬스체크는 `GET /api/health` — 도메인이 아니라서 `main.py`에 직접 선언되어 있다.
  경로 상수는 `middleware/request_id.py`의 `HEALTH_PATH` (액세스 로그 제외 대상과 공유)
- 보안 헤더는 `middleware/security.py`. HSTS는 prod에서만 붙는다
