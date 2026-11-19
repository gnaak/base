# 사고 체크리스트 — 바뀐 파일로 골라 확인한다

`/verify` 의 1-2 가 읽는다. 변경분의 파일 목록 · diff 에 **"언제" 가 맞는 항목만** 확인한다 (보통 몇 개). `full` 은 전부.
항목마다 언제(바뀐 파일 · diff 에 생긴 글자) · 확인(Grep · Read 로 볼 것) · 어기면(생기는 일).
더하고 빼는 기준은 `.claude/README.md` "규칙을 더할 때".

## R1 무한 새로고침

- 언제: `frontend/src/hooks/**` · `frontend/src/context/**` 가 바뀜, 또는 프론트 diff 에 `location.reload` · `location.href =` 가 생김
- 확인: 세션 실패 경로가 새로고침하지 않는다 (`syncAuth()` · `refreshAuth()` 로 상태만) · refresh 가 실패하면 `user_info` · `refresh_exp` 쿠키를 지운다 · refresh 는 마운트 · 요청당 1회
- 어기면: `user_info` 쿠키가 남고 토큰이 무효인 채로 새로고침해서 끝없이 돈다

## R2 세션 정보 1:1

- 언제: 백엔드 `SessionOut` 또는 `frontend/src/types/user.ts` 가 바뀜
- 확인: 두 쪽 필드가 같다
- 어기면: 한쪽에만 있는 필드를 화면이 `undefined` 로 그린다

## R3 errorCode 1:1

- 언제: `backend/app/core/utils/error_code.py` · `frontend/src/types/errorCode.ts` 가 바뀜, 또는 diff 에 새 `ErrorCode.` 상수 · `errorCode ===` 문자열 비교가 생김
- 확인: 두 파일 목록이 같다 · 프론트 분기는 `ERROR_CODE` 상수로
- 어기면: 오타가 조용히 통과해 그 분기를 영영 안 탄다

## R4 호스트 섞임

- 언제: `frontend/.env*` · `frontend/vite.config.ts` · `backend/.env.example` · `backend/app/core/config/settings.py` 의 주소 · 도메인이 바뀜
- 확인: `localhost` 와 `127.0.0.1` 을 섞지 않는다
- 어기면: 로그인은 200 인데 `SameSite=Lax` 쿠키가 안 실려 세션이 안 잡힌다

## R5 설정 이름 = SSM 이름

- 언제: `backend/app/core/config/settings.py` 의 `RawEnv` 필드가 늘거나 이름이 바뀜
- 확인: 그 필드가 `backend/.env.example` 에 있다 · 운영 값이 필요하면 SSM `/<project>/backend/<필드 이름>` 을 같은 이름으로 만들라고 보고한다 (무인이면 `DECISIONS.md` 🧑)
- 어기면: 이름이 다르면 운영 서버가 기동을 거부한다

## R6 서버에 쓰는 폴더

- 언제: 앱이 파일을 쓰는 새 폴더(업로드 · 내보내기 · 캐시)가 생김, 또는 `infra/server/lib.sh` · `deploy/fastapi.service` 가 바뀜
- 확인: `lib.sh` 의 `shared_dirs` 와 `fastapi.service` 의 `ReadWritePaths` **둘 다**에 있다
- 어기면: 운영에서 쓰기가 거부되거나 배포마다 파일이 사라진다

## R7 배포 설정 파일

- 언제: `deploy/**` 가 바뀜, 또는 백엔드 업로드 한도(`MAX_UPLOAD_BYTES`)가 바뀜
- 확인: systemd 파일에 줄 끝 주석이 없다 · `After=network-online.target` 이 있다 · nginx 는 `location /api/auth` (`/auth` 아님) ·
  `X-Forwarded-For` 를 넘긴다 · `client_max_body_size` 가 `MAX_UPLOAD_BYTES` 보다 크다 · `add_header` 가 있는 새 location 에 보안 헤더 다섯 줄도 있다 · `index.html` 은 `no-store`
- 어기면: 주석이 값(사용자 이름 등)이 된다 · 재부팅 뒤 앱이 죽어 있다 · 로그인 한도가 안 걸린다 · 전 방문자가 한 한도에 묶인다 · 업로드가 nginx HTML 을 받는다 · 배포해도 옛 화면

## R8 마이그레이션

- 언제: `backend/app/module/*/` 의 모델 파일 · `backend/alembic/versions/**` 가 바뀜
- 확인: 모델을 바꿨으면 리비전이 같이 있다 · 새 컬럼은 `nullable=True` 또는 `server_default` · 한 리비전에 expand 와 contract(drop · 이름 변경)를 같이 넣지 않는다 · 마이그레이션 커밋을 revert 하지 않았다
- 어기면: CI 의 `alembic check` 가 실패한다 · 배포가 실패해 되돌아간 이전 코드가 새 스키마에서 깨진다

## R9 라우터 응답 규약

- 언제: `backend/app/module/**/*_router.py` 가 바뀜
- 확인: `response_model=BaseResponse[...]` 이 있다 · `JSONResponse` 직접 반환 · `p.request.json()` · `path_params` 가 없다 · 에러는 `fail(...)` 을 raise 한다 (맨 `HTTPException` 아님)
- 어기면: `/docs` 가 빈다 · 잘못된 입력이 422 가 아니라 500 · 민감 필드가 응답에 샌다 · `errorCode` 가 `HTTP_ERROR` 로 뭉개진다

## R10 외부 호출 결과 불명

- 언제: diff 에 `request_json(` · `httpx` 가 생김, 또는 `backend/app/module/infra/**` 가 바뀜
- 확인: `httpx.AsyncClient` 를 직접 만들지 않는다 · 결제 · 발송의 504(`UPSTREAM_TIMEOUT`)를 실패로 보고 다시 보내지 않는다 (업체에 결과 조회) · 업체 본문을 응답에 그대로 내보내지 않는다
- 어기면: 이중결제 · 이중 발송

## R11 주기 작업 시간대

- 언제: `backend/app/module/jobs.py` 가 바뀜, 또는 diff 에 `CronTrigger` · `add_job` 이 생김
- 확인: 트리거마다 `timezone=KST`
- 어기면: 서버 시간(UTC)으로 돌아 9시간 어긋난다

## R12 지운 기록 거르기

- 언제: `*_repository.py` 가 바뀜
- 확인: 목록 · 조회 쿼리에 `deleted_at.is_(None)` 이 있다 (지운 것까지 봐야 하는 통계 · 복구 쿼리는 예외)
- 어기면: 지운 기록이 목록에 나온다

## R13 DB 에 bytes

- 언제: 모델 diff 에 `LargeBinary` · `bytes` 가 생김
- 확인: 작은 이진 값은 base64 문자열(`Text`), 큰 파일은 업로드 폴더
- 어기면: aiomysql 이 `TypeError` 로 500

## R14 모달 portal

- 언제: 새 모달 · 팝오버 · 드로어 컴포넌트가 생김
- 확인: `createPortal(…, document.body)` 로 그린다
- 어기면: sticky · transform 부모 안에 갇혀 뒤 요소가 덮고 버튼이 안 눌린다
