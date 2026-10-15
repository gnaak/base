# 롤백 · 마이그레이션 호환

원문: `infra/README.md` "롤백"(명령) · "서버 안 구조", `infra/server/{deploy,rollback,lib}.sh`, `backend/CLAUDE.md` "되돌릴 수 있게 — expand / contract".

## 어떻게 되돌리나 — 고르기

| 상황 | 할 일 |
| --- | --- |
| 배포가 확인(헬스 · `근거: APP_ENV` · nginx 경유)에 실패했다 | **이미 자동으로 이전 릴리스로 돌아가 있다.** CI 는 빨갛다. 원인을 고쳐 다시 푸시 |
| 배포는 성공했는데 나중에 문제가 보인다 · 급하다 | `rollback.sh` — 서버에 남은 릴리스(최근 3개)로 current 만 바꾼다. 수 초 |
| 코드로 되돌리고 싶다 | `git revert` → 푸시. **단 마이그레이션이 든 커밋은 revert 하지 않는다 → forward-fix** |
| 그 사이 Parameter Store 값을 바꿨다 (비번 교체 등) | 롤백한 릴리스의 `.env` 는 그 배포 때 것이라 옛 값이다 → 롤백 대신 이전 커밋을 다시 배포 |

## rollback.sh — 사람이 요청했을 때만

명령은 `infra/README.md` "롤백" (SSM `send-command` 또는 Session Manager 에서 `sudo bash /srv/app/current/infra/server/rollback.sh`).
먼저 `--list` 로 무엇으로 돌아갈지 보여 주고 확인받는다. 바로 전이 아니라 골라서 가려면 `rollback.sh <릴리스 폴더 이름>` (예: `20261003-111138-bbbbbbbbbbbb`).
`instance_id` 는 `./infra/tf.ps1 output` 또는 GitHub Variables.

## 되돌리기 전에 확인할 것

1. **그 사이 마이그레이션이 있었나** — `git log <돌아갈 릴리스의 sha>..<지금 sha> -- backend/alembic/versions/`.
   있었다면 이전 코드가 **새 스키마 위에서** 돈다. expand 만 한 마이그레이션(컬럼 추가 · nullable)이면 괜찮고,
   컬럼 삭제 · 이름 변경 · NOT NULL 추가가 있었다면 이전 코드가 깨진다 → 롤백 말고 forward-fix
2. **돌아갈 릴리스가 남아 있나** — 최근 3개만 있다 (`--list`). 더 오래된 건 이전 커밋을 다시 배포
3. **다음 main 푸시가 다시 최신을 배포한다** — 롤백은 고칠 때까지 버티는 용도다. 사람에게 그렇게 말해 둔다

## 마이그레이션 리뷰 — 이전 코드와 맞나

판정 기준은 `backend/CLAUDE.md` "expand / contract" 표. 요약: `add_column` 은 `nullable=True` 또는 `server_default` 가 있어야 ✅.
기본값 없는 NOT NULL 추가 · `drop_column` / `drop_table` · `alter_column` 으로 이름 변경 · 타입 좁히기 · `nullable=False` 는 ❌ — 다음 릴리스로 미루거나 새 컬럼 + 이중 쓰기.

예전 구조 서버(`/srv/app` 에 바로 풀던 것)는 첫 릴리스 배포가 한 번 자동 전환한다 (`infra/README.md` "서버 안 구조"). 그 배포가 실패하면
예전 구조 그대로 되돌린다. 그 뒤로 `rollback.sh` 는 릴리스끼리만 오간다.
