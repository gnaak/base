"""운영 500 → 팀즈 알림 (core/utils/teams.py · exception/handler.py).

운영에서만, 주소가 있을 때만, 같은 에러는 10분에 한 번. 알림이 실패해도 응답은 그대로 500 이다.
"""

import json

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

import app.core.utils.teams as teams
from app.core.config.settings import settings

URL = "https://example.webhook.office.com/workflows/abc?sig=secret"


@pytest.fixture
def sent(monkeypatch, fake_redis):
    """팀즈 대신 받은 요청을 모은다. 운영 · 주소 있음이 기본."""
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(202)

    monkeypatch.setattr(teams, "_transport", httpx.MockTransport(handler))
    monkeypatch.setattr(settings, "env", "prod")
    monkeypatch.setattr(settings.raw, "teams_webhook_url", URL)
    return calls


def _boom() -> None:
    raise KeyError("private@example.com")


def _exc() -> KeyError:
    try:
        _boom()
    except KeyError as e:
        return e
    raise AssertionError


def _texts(request: httpx.Request) -> list[str]:
    card = json.loads(request.content)["attachments"][0]["content"]
    return [block["text"] for block in card["body"]]


async def test_운영이면_예외_종류_위치_request_id_를_보낸다(sent):
    await teams.notify_error("/api/users/{user_id}", "GET", _exc(), "req-1")

    assert len(sent) == 1
    assert str(sent[0].url) == URL
    text = "\n".join(_texts(sent[0]))
    assert "GET /api/users/{user_id}" in text
    assert "KeyError" in text
    assert "test_teams.py" in text and "_boom" in text
    assert "req-1" in text


async def test_예외_메시지는_싣지_않는다(sent):
    await teams.notify_error("/x", "GET", _exc(), "req-1")

    assert "private@example.com" not in sent[0].content.decode()


async def test_같은_에러는_한_번만_다른_라우트는_따로(sent):
    for _ in range(3):
        await teams.notify_error("/a", "GET", _exc(), "req")
    await teams.notify_error("/b", "GET", _exc(), "req")
    await teams.notify_error("/a", "GET", ValueError("x"), "req")

    assert len(sent) == 3


async def test_10분이_지나면_다시_보낸다(sent, fake_redis):
    await teams.notify_error("/a", "GET", _exc(), "req")
    for key in await fake_redis.keys("teams:error:*"):
        await fake_redis.delete(key)  # 만료된 것과 같다
    await teams.notify_error("/a", "GET", _exc(), "req")

    assert len(sent) == 2
    assert teams.DEDUPE_SECONDS == 600


async def test_운영이_아니면_안_보낸다(sent, monkeypatch):
    monkeypatch.setattr(settings, "env", "local")
    await teams.notify_error("/a", "GET", _exc(), "req")

    assert sent == []


async def test_주소가_없으면_안_보낸다(sent, monkeypatch):
    monkeypatch.setattr(settings.raw, "teams_webhook_url", None)
    await teams.notify_error("/a", "GET", _exc(), "req")

    assert sent == []


async def test_팀즈가_실패해도_예외가_새지_않는다(sent, monkeypatch):
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    monkeypatch.setattr(teams, "_transport", httpx.MockTransport(down))
    await teams.notify_error("/a", "GET", _exc(), "req")  # 던지지 않으면 통과


async def test_500_응답_뒤에_라우트_틀로_알린다(sent, app):
    async def broken(item_id: int):
        raise RuntimeError("db down")

    app.add_api_route("/api/test-broken/{item_id}", broken)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        res = await c.get("/api/test-broken/7")

    assert res.status_code == 500
    assert res.json()["errorCode"] == "INTERNAL_ERROR"
    assert len(sent) == 1
    text = "\n".join(_texts(sent[0]))
    assert "GET /api/test-broken/{item_id}" in text
    assert "RuntimeError" in text
    assert res.headers["x-request-id"] in text
