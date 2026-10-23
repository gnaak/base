# 관리자 계정 — backend

> `backend/CLAUDE.md` 에서 옮겨 왔다 — 이 부분을 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

## 관리자 계정 — `scripts/create_admin.py`

관리자 가입 API 는 일부러 없다. 첫 관리자(운영 포함)는 이 스크립트로. 비밀번호는 명령행 인자로 받지 않는다 (셸 히스토리 · `ps` 에 남는다).

```bash
uv run python -m scripts.create_admin admin@example.com                   # 비밀번호는 프롬프트
uv run python -m scripts.create_admin admin@example.com --password-env X  # 환경변수에서 (CI·E2E)
uv run python -m scripts.create_admin admin@example.com --reset           # 이미 있으면 비밀번호를 바꾼다
sudo -u ubuntu env APP_ENV=prod uv run python -m scripts.create_admin …   # 운영 서버 (/srv/app/current/backend 에서)
```
