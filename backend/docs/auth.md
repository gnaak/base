# 인증 · 쿠키 · 세션 무효화 — backend

> `backend/CLAUDE.md` 에서 옮겨 왔다 — 이 부분을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

## 인증 / 쿠키 — `module/auth/auth_token.py`

`SessionOut` ↔ `UserInfo` 1:1 · 로테이션 · `errorCode` 상수는 루트 `CLAUDE.md` "인증 계약". 쿠키 4종 (접두사 `{p}` = `user_` · `admin_`):

| 쿠키               | httponly | 수명    | 용도                                  |
| ------------------ | -------- | ------- | ------------------------------------- |
| `{p}access_token`  | ✅       | access  | API 인증                              |
| `{p}refresh_token` | ✅       | refresh | 세션 갱신                             |
| `{p}user_info`     | ❌       | access  | 프론트가 읽는 세션 정보 (base64 JSON) |
| `{p}refresh_exp`   | ❌       | refresh | "refresh 세션이 살아있다"는 마커      |

수명은 `.env` 의 `access_token_minutes`(30) · `refresh_token_hours`(168).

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
