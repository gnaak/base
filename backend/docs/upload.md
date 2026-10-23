# 파일 업로드 — backend

> `backend/CLAUDE.md` 에서 옮겨 왔다 — 이 부분을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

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
