# 요청 빈도 제한 — backend

> `backend/CLAUDE.md` 에서 옮겨 왔다 — 이 부분을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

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
