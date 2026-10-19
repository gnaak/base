# need.md — 할 일

✅ 끝 · 🔌 연결만 (실제로 돌려 보기 전) · ⬜ 아직. 끝난 것의 이유는 [`CHANGELOG.md`](CHANGELOG.md), 예전 판의 긴 설명은 `git log -p need.md`.

## 지금

| 무엇 | 상태 | 메모 |
| --- | --- | --- |
| `/start` 처음부터 끝까지 | 🔌 진행 중 | 새 폴더 · 새 VS Code 창에서. 문제 나오면 바로 고친다 |
| 로컬 메모리 Redis | ✅ | `local_redis_host=memory` — 로컬은 Redis 설치 없이, 운영은 기동 거부 · `/start` 는 Redis 가 없으면 이걸로 |
| 모듈 레시피 | ✅ | 넣기 스케줄러 · AI(Claude · OpenAI · Gemini) / 빼기 OAuth · WebSocket · 업로드 → `/plan` 이 고른다. 빼기 3개 · 스케줄러는 별도 작업 폴더에서 그대로 따라 해 검사 통과 |
| AI 레시피 실제 적용 | 🔌 | `assets/ai/` 를 막 받은 템플릿에 복사하는 한 바퀴 — 다음 커밋 뒤 시험 |
| 레시피 assets 는 CI 밖 | ⬜ | 템플릿 공통 코드(rate_limit · useAPI · settings)를 바꾸면 레시피 시험을 다시 (CI 가 assets 를 안 돌린다) |

## 남은 것

| 무엇 | 상태 | 메모 |
| --- | --- | --- |
| 사무실 사이트 모드 | ⬜ | **각자 PC 연결로 정함** — 서버는 화면 · 로그인 · 중계만, 각자 PC 의 연결 프로그램이 자기 Claude 구독으로 Claude Code 를 돌려 바깥으로 붙는다 (코드는 PC 에, 화면엔 내 직원만). 사이트 "내 PC 연결" → 한 줄 명령(일회용 코드 → 기기 토큰). `tools/office/server.mjs` 를 중계(서버) · 실행(PC) 둘로 나눈다. 서버에서 Claude 를 돌리는 쪽(회사 API 키 · 사람별 격리)은 안 한다 |
| autopilot-gate `resume` 테스트가 가끔 실패 | ⬜ | Windows 에서 묶어 돌리면 두 번에 한 번꼴로 `EPERM` — 띄운 프로세스가 아직 임시 폴더를 잡고 있을 때 지운다. 지우기를 재시도하거나 프로세스가 끝난 뒤 지운다 |
| 잠금 시계 되돌리기 | ⬜ | 날짜를 PC 시계로만 봐서, 비밀번호를 한 번 받은 사람이 시계를 그날로 돌리면 다음 날도 열린다 — `.lock-state.json` 에 본 날짜 중 가장 늦은 날을 적고 그보다 이르면 잠근다 |
| 고객용 UI 킷 | ✅ | `c16cd4e` — 관리자 킷 바탕 · 모양 토큰 · 린트 · `/dev/ui`. 다음: 실제 프로젝트에서 phase 1 이 킷 + 테마 토큰만으로 끝나는지 |
| `/autopilot` 실제 한 바퀴 | ✅ 거의 | 시험 프로젝트(phase 6개): must phase 1–4 전부 ✅ · ❌ 0 (16:14 → 18:32, phase 30분 안팎), should 5 도중 사람이 끔(디자인 · 사용량). 그 뒤 빠른 길(`43dc878`)로 바꿈 — 다음 실행에서 시간 재기 |
| `/autopilot` 이전 메모 | — | 시험 프로젝트(phase 6개)에서 도는 중 — `.claude/` 편집 확인 창 · 백그라운드 에이전트 중 "진전 없음" 이 보였다 (고침, 그 프로젝트엔 일부만) |
| 밤새 돌리기 | 🔌 | 잠자기 막기(Windows 실제 확인 · macOS · Linux 는 명령만) · 한도 자동 재개(`autoContinueAtUsageLimit` — VS Code 확장도 따르는지 시험 필요) |
| 배포 롤백 실제 서버 | 🔌 | AWS 를 붙인 뒤 첫 배포에서 |
| 하위 에이전트 권한 | ⬜ | 신뢰 전 폴더면 `/plan` 리서치의 웹 검색에서 물을 수 있다 (커맨드 `allowed-tools` 가 안 넘어간다) |
| 안내 페이지 사진 31장 | ⬜ | `docs/guides/img/README.md` 의 이름대로 넣기 (43장 중 12장 들어감) |
| sec-reviewer 반증 단계 | ⬜ | 찾은 것을 다른 에이전트가 반박해 오탐 거르기 (공식 claude-security 방식) |
| eval | ⬜ | sec-reviewer 부터 — 구멍을 심은 작은 예제(IDOR · 인증 빠짐 · 웹훅 서명 등) + 멀쩡한 예제로 잡은 수 · 헛짚은 수를 잰다. 한 번에 50만 토큰 안팎이라 CI 가 아니라 에이전트 · 스킬 문서를 고쳤을 때만 손으로. 반증 단계를 넣을 때 같이 |
| `nginx -t` | ⬜ | 로컬에서는 돌리지 않는다 — `deploy/` 를 고친 뒤에는 첫 배포 로그로 확인 (keepalive map `0dd969b` 까지) |
| 나중에 | ⬜ | fe-test-writer · 화면 스크린샷 확인(MCP 없이 Playwright 로 주요 화면 몇 장 — MCP 는 클릭마다 화면 구조를 통째로 받아 토큰이 많아 안 쓴다) · 배포 승인 게이트 · 모니터링 · 알림 |
| npm dev 의존성 8 (high 6 · moderate 2) · eslint 경고 1 | ⬜ | 운영 번들 0 · vitest 4.1.11 로 critical 2 해결(5 는 Node 22.12+ 라 CI Node 20 을 같이 올릴 때). 남은 건 tailwind 4 이전이 필요하다 — postcss-selector-parser · eslint-plugin-tailwindcss(braces · micromatch — tailwind 3 용은 3.18.3 이 마지막, 4.x 는 tailwind 4 전용). eslint 경고는 `googleCallback` 1회 실행 의도 |

## 확인 순서

**1. 기계 검사** — CI 와 같다 (로컬 MySQL · Redis 켜고)

```bash
cd backend  && uv run ruff check . && uv run pytest -q          # 172
cd frontend && npm run check:types && npm run lint && npm test  # vitest 61
cd frontend && npm run build && npm run e2e                     # E2E 10
node --test .claude/hooks/autopilot-gate.test.mjs scripts/dev.test.mjs scripts/fresh-git.test.mjs   # 40 + 2 + 5
wsl bash infra/tests/deploy_smoke.sh                            # 16 (Windows 는 WSL — Git Bash 는 심볼릭 링크 불가 · WSL2 는 BIOS 가상화가 켜져 있어야)
./infra/.bin/1.16.4/terraform -chdir=infra test                 # 4
```

**2. `/start`** — 바탕화면에 새로 받아 새 창으로 열고 "안녕"

| 볼 것 | 정상 |
| --- | --- |
| 첫 답 | "처음이시네요 — …" (시작 훅) |
| 확인 창 | 처음 "Use skill /start?" 한 번 → 2번 누르면 끝까지 없음 |
| git | 커밋 하나 · 원격 없음 |
| 질문 | 전부 선택지 · 요약은 질문 본문에 |
| 자료 | 계약서 · 대화 → `PRD/sources/` (git 제외) · 고정 조건 |
| 비밀번호 | 메모장으로 열고 적게 · 대화로 안 물음 |
| MySQL | 이미 있으면 같이 씀 (DB 3개만) · 없으면 8.4 를 윈도우 서비스로 설치 (확인 창 "예" 한 번) |
| Redis | 이미 있으면 같이 씀 · 없으면 메모리 (설치 안 함) |
| 끝 | pytest · E2E 통과 → `/plan` |

**3. `/autopilot`** — 장난감 `PROJECT.md` 로 한 바퀴 (옆 폴더)

```markdown
## phase 1: 공지
**완료 기준**: - [ ] F1-1 관리자는 공지를 만든다 (201) - [ ] F1-2 로그인 없이 목록을 본다 - [ ] F1-3 일반 사용자는 못 만든다 (403)
## phase 2: 공지 화면
**완료 기준**: - [ ] F2-1 첫 화면에 최신 공지 3개
```

`PROGRESS.md`(`## phase 1: 공지` · `## phase 2: 공지 화면`, `- 상태: ⬜ 대기`) · `DECISIONS.md`(`## ⛔ 막힌 곳`)도 두고 커밋 → `/autopilot`.

| 볼 것 | 정상 |
| --- | --- |
| 턴을 끝내려 할 때 | `[autopilot run … · phase-1 …]` 지시로 계속 |
| phase 마다 | 커밋 제목 `[개발] N단계 - 이름` · `- 검증:` 줄 |
| 끝 | `e2e/phase-N.spec.ts` 이름이 `F1-…` · `DECISIONS.md` 맨 위 `🌙 무인 실행 결과` · 휴대폰 페이지 · `status` 꺼짐 |
| `git push` 시키면 | PreToolUse 가 막음 |

**4. 배포 롤백** — 1 의 스모크 16개 = 정상 배포 · 확인 실패 복귀 · nginx · 마이그레이션 실패 · 3개 정리 · `rollback.sh` · 예전 구조 전환

## 지난 기록

| 묶음 | 내용 | 상태 |
| --- | --- | --- |
| A — 없으면 안 됨 (2026-09 감사) | 스키마 · 검증 에러 · 직렬화 · CSRF · 레이트리밋 · 세션 무효화 | ✅ |
| B — 있으면 좋음 | compose · CI · ruff · uv · vitest · 페이지네이션 · 업로드 · TimestampMixin · 에러코드 · 실행 스크립트 | ✅ |
| C — 정리 | 죽은 코드 · 가드 중복 · 미사용 의존성 | ✅ |
| D1–7 — zero-to-one | 에이전트 · `/plan` · 프론트 · 외부 API · 검증 · 보안 · E2E | ✅ |
| D8 — 무인 실행 | `/autopilot` · 게이트 | 🔌 |
| D9 — 배포 롤백 | 릴리스 폴더 · 자동 복귀 | 🔌 |
| D10 — 배포 스킬 | `skills/deploy/` | ✅ |
| D11 — `/start` | 처음 쓰는 사람의 입구 | 🔌 |

원칙 몇 가지 — 주제 지식은 스킬, 에이전트는 역할 · 권한 · 시점이 다를 때만 나눈다 · 사람이 안 볼 때 지켜 줄 장치부터 만든다 ·
무인으로 넘지 않는 선은 실제 결제 키 · 운영 배포 · main merge.
