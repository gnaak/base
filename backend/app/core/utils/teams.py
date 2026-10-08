# app/core/utils/teams.py
"""팀즈 알림 — 운영에서 처리 못 한 에러(500)를 팀즈 채팅 · 채널로 보낸다.

- 주소는 `teams_webhook_url`(운영은 SSM `/<project>/backend/teams_webhook_url`).
  비어 있거나 운영이 아니면 아무것도 안 한다
- 같은 라우트 · 같은 예외는 `DEDUPE_SECONDS` 에 한 번만 — 장애 한 번에 채널이 도배되지 않게 (Redis 키로 센다)
- 예외 메시지 · 요청 본문은 싣지 않는다 (개인정보가 들어 있을 수 있다).
  예외 종류 · 위치 · request id 만 보내고, 자세한 건 서버 로그에서 request id 로 찾는다
- 공용 http 클라이언트(`http_client.py`)를 쓰지 않는다 — 그 클라이언트는 요청 URL 을 로그에 남기는데,
  웹후크 주소에는 서명(`sig=`)이 들어 있어 로그에 남으면 누구나 채널에 글을 쓸 수 있다
- 실패해도 조용히 넘어간다 — 알림 때문에 응답이 늦거나 깨지면 안 된다
"""

import traceback

import httpx

from app.core.config.settings import settings
from app.core.database.redis import get_redis
from app.core.logging.logger import get_logger

logger = get_logger(__name__)

DEDUPE_SECONDS = 600
TIMEOUT_SECONDS = 5.0

# 테스트가 httpx.MockTransport 를 끼운다
_transport: httpx.AsyncBaseTransport | None = None


def _where(exc: BaseException) -> str:
    """예외가 난 곳 — app/ 안의 마지막 프레임 (없으면 맨 마지막 프레임)."""
    frames = traceback.extract_tb(exc.__traceback__)
    if not frames:
        return "알 수 없음"
    ours = [f for f in frames if "app" in f.filename.replace("\\", "/").split("/")]
    frame = (ours or frames)[-1]
    path = frame.filename.replace("\\", "/")
    path = path[path.rfind("/app/") + 1:] if "/app/" in path else path.rsplit("/", 1)[-1]
    return f"{path}:{frame.lineno} ({frame.name})"


def error_card(route: str, method: str, exc: BaseException, request_id: str) -> dict:
    lines = [
        f"{method} {route}",
        f"{type(exc).__name__} · {_where(exc)}",
        f"request id: {request_id} — 서버 로그에서 이 값으로 찾는다",
        f"같은 에러는 {DEDUPE_SECONDS // 60}분 동안 다시 안 보낸다",
    ]
    def block(text: str, **extra: str | bool) -> dict:
        return {"type": "TextBlock", "text": text, "wrap": True, **extra}

    body = [
        block("🔥 서버 에러 (500)", weight="Bolder", size="Medium"),
        block(settings.raw.prod_domain or "운영", isSubtle=True, spacing="None"),
        *(block(line, spacing="Small") for line in lines),
    ]
    return {
        "type": "message",
        "attachments": [
            {
                "contentType": "application/vnd.microsoft.card.adaptive",
                "content": {
                    "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
                    "type": "AdaptiveCard",
                    "version": "1.4",
                    "msteams": {"width": "Full"},
                    "body": body,
                },
            }
        ],
    }


async def notify_error(route: str, method: str, exc: BaseException, request_id: str) -> None:
    url = settings.raw.teams_webhook_url
    if not url or settings.env != "prod":
        return
    try:
        key = f"teams:error:{method}:{route}:{type(exc).__name__}"
        if not await get_redis().set(key, "1", ex=DEDUPE_SECONDS, nx=True):
            return
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=_transport) as client:
            resp = await client.post(url, json=error_card(route, method, exc, request_id))
        if resp.is_error:
            logger.warning("팀즈 알림 실패: %d", resp.status_code)
    except Exception as e:  # noqa: BLE001 — 알림 실패가 응답을 깨면 안 된다
        logger.warning("팀즈 알림 실패: %s", type(e).__name__)
