# WebSocket — backend

> `backend/CLAUDE.md` 에서 옮겨 왔다 — 소켓을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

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
