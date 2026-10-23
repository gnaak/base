# 로깅 — backend

> `backend/CLAUDE.md` 에서 옮겨 왔다 — 이 부분을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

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
