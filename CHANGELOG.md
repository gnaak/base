# CHANGELOG

무엇을 왜 바꿨는지 한 줄씩. 자세한 내용은 커밋 메시지 — `git show <커밋>`. 할 일 · 남은 것은 [`need.md`](need.md).

## 변경 (2026, 최신순)

| 날짜 | 커밋 | 영역 | 바뀐 것 | 왜 |
| --- | --- | --- | --- | --- |
| 10-15 | `0091a89` | 디자인 | 관리자 `Table` 이 `rowCount` 보다 데이터가 적어도 빈 줄을 깔지 않는다 — 있는 줄만. `rowCount` 는 데이터가 없을 때 · 불러오는 중의 높이로만 | 3줄짜리 표 아래에 선만 있는 빈 줄이 깔리고, 마지막 데이터 줄 아래엔 선이 없어 사이가 떠 보였다 (danzari "브랜드 문구") |
| 10-15 | `92a0fae` | 디자인 | 관리자 `InputBox` · `SelectBox` · `Calendar` 기본을 sm(32px · 글자 14px)으로, `ComboBox` 높이 32px. 관리자 로그인 폼만 md | 버튼을 sm 으로 바꾸자 기본 md(40px) 입력칸 옆에서 8px 낮아졌다. sm 글자가 12px 라 기본으로 쓰기엔 작아 14px 로 |
| 10-15 | `95b1913` | 기획 | 범위는 계약서 · 사업계획서 + 꼭 있어야 하는 것(없으면 자료의 과업을 못 쓰거나 법을 어기는 것)만 — 있으면 좋은 것은 should · U 로도 안 올린다. 자료에 계정 구분이 없으면 관리자 계정 하나 · 역할 없음. `/start` 고정 조건 · prd-writer · prd-reviewer 블로커 · CLAUDE.md | 사업계획서에 없는 대표 · 매니저 · 직원 역할과 역할별 열람 제한이 must 로 들어갔다 — 회사 소개의 "직원 3명" 과 "대표가 승인" 을 권한 체계로 읽고, "더 안전한 쪽" 기본값이 제한을 키웠다 (danzari) |
| 10-15 | `53cbfa8` | 디자인 | 관리자 `Button` 기본을 sm 으로 (`full` 이면 md — 고객 킷과 같다). `DESIGN.md` 0장: `size` 는 적지 않는다 · 강조는 `variant="main"` | 기본이 md 라 크기를 안 적은 버튼과 `size="sm"` 을 적은 버튼이 한 화면에 섞였다 (danzari — sm 66 · md 14) |
| 10-14 | `87955b7` | 비용 | 수정 모드는 푸시해도 로컬 E2E · `/verify` 없음(CI 가 E2E 까지 돌고 통과해야 배포) · `/verify` 는 배포 전 한 번(deploy 스킬 8단계). autopilot 은 phase E2E 유지, 완료 기준 대조(spec-checker)는 마무리에 phase 전부 한 번 | 토큰을 많이 먹었다 — CI 와 같은 검사를 로컬에서 또 돌렸고, 읽는 에이전트(보안 · 완료 기준)를 phase · 푸시마다 불렀다 |
| 10-15 | `0033f1e` | 디자인 | 로고를 Claude Design 캔버스(Design 타입 Artifact)에 올려 `DECISIONS.md` 에 링크하던 규칙 삭제. 로고 파일(SVG · PNG · favicon)을 넣는 규칙은 그대로 | 무인 실행 중 캔버스 창이 떠 흐름이 끊겼고, 올린 직후 "없는 아티팩트" 로 돌아와 죽은 링크만 남았다 (pogni) |
| 10-15 | `58b1fe8` | 디자인 | 관리자 레이아웃 내용 상자를 `flex-col` 로 — 페이지 맨 바깥 `flex-1` + `EmptyState fill` 이 남는 칸의 세로 가운데로 (관리자 404 도). `DESIGN.md` 에 규칙 둘: 관리자 빈 상태만 남으면 세로 가운데(`py-24` 금지) · 폼 로그인은 로고 · 폼을 한 덩어리로 세로 가운데 | 데이터가 없거나 불러오기에 실패한 화면이 `py-24` 로 위에 붙어 있었고(collective_one "오늘"), 폼 로그인도 위에 붙어 PC 에서 아래가 텅 비었다(pogni) |
| 10-15 | `b3cd5b6` | autopilot | phase 팀즈 카드를 셸 호출 직전(PreToolUse)에도 보낸다 · `off` 로 끌 때 못 보낸 것도 | phase 여럿을 한 턴에 끝내 Stop 훅이 끝까지 안 불렸다 — 세 프로젝트 모두 phase 4~5개를 커밋하고도 카드가 0장 |
| 10-15 | `e2f2571` | 비용 | 자동 정리 `autoCompactWindow` 20만 제한을 풀고 기본값(1M 끝까지)으로 · `session-start.sh` 는 허용 목록만 옮긴다 | 정리 직후에도 문맥이 11만쯤(지침 · 요약 · 다시 실린 스킬)이라 3~5분마다, 하루 40번 가까이 정리돼 흐름이 끊겼다. 메인 세션 비용은 두 배쯤 — 비용이 먼저면 40만(CLAUDE.md) |
| 10-14 | `37ba392` | /start | 화면 패키지 설치를 `npm --prefix frontend ci` 로 (`README.md` 같이) · 홈 폴더 설정 파일(`~/.npmrc` 등)도 읽지 않는다 | npm 10.9 의 `install` 은 `--prefix` 를 무시하고 루트 `package.json` 을 찾다 실패한다 — 세 프로젝트 모두 여기서 막혀 PC 설정을 의심하고 `~/.npmrc`(토큰) 를 열려다 확인 창이 떴다 |
| 10-12 | `f9be868` | 문서 | `README.md` 머리를 가운데 정렬 — 제목 "Base 템플릿" · 부제목 "아이디어 한 줄에서 돌아가는 웹앱까지" | 다른 저장소(youtube) README 와 같은 모양으로, 제목은 짧게 |
| 10-11 | `2378631` | 문서 | 수정 모드 테스트 — 고칠 때 · 커밋할 때는 바뀐 쪽만, 푸시 직전에 `/verify` 한 번(E2E · 보안 검토). `/verify` 인자 없음의 대상을 `@{u}...HEAD`(안 올린 커밋)로 | 사람이 화면을 보며 고치는 단계라 커밋마다 E2E 는 느리기만 했다. 대상이 `main...HEAD` 라 main 에서 바로 고치면 변경분이 비어 아무것도 안 봤다 |
| 10-11 | `253cfc0` | 디자인 | 빈 화면은 아이콘 + 한 줄을 가운데 — 관리자 `EmptyState` 신설 · `Table` 이 빈 데이터를 `rowCount` 높이 가운데에 · 빈 칸 `-`. 고객 레이아웃 `min-h-svh-safe` + 내용 칸 `flex-1`, `PageContainer fill` · 404 가운데. 디자인 린트가 화면 글자의 긴 줄표(`—` · `–` · `ㅡ`) 금지 | 데이터가 없으면 글자 한 줄이 위에 붙어 비어 보였고, 고객 화면은 내용 칸이 `h-full` 이라 화면 높이까지 안 늘어나 `fill` 을 줘도 가운데로 못 갔다 ("공연장 정보가 없습니다" · kpop-trip). 줄표는 `-` 로 통일 |
| 10-10 | `aaad131` | 셋업 | `backend/pyproject.toml` 의 `name` 을 `base-backend` → `backend` (`uv.lock` 같이) | 이 이름이 venv 를 만들 때 프롬프트로 박혀 모든 프로젝트가 터미널에 `(base-backend)` 로 떴다 (kpop-trip · skin-trip). 프로젝트마다 바꾸는 대신 상관없는 이름으로 |
| 10-09 | `8b88e0f` | 말투 | CLAUDE.md "사업 코치 모드" — 사업 · 부업 · 가격 · 고객 얻기 질문은 Hormozi 식(반말 · 숫자 요구 · Value Equation · 병목 하나 · 오늘 할 것 3개 · "그래서 지금 당장 ___ 해.") · 개발 · 기획 작업 중에는 안 씀 | 부업 상담에서 써 보니 좋았음 · 매번 붙여넣지 않게. 가진 것을 짐작해서 틀린 두 번(크몽 가입 · 관리자 페이지)을 규칙으로 |
| 10-09 | `7354c88` | 디자인 | phase 1 이 `frontend/public/image.png` 를 앱 아이콘 PNG 로 덮는다 (DESIGN.md 0장 "로고" · `/plan` · `/setup`) | 탭 아이콘 · `og:image` · 관리자 로그인 로고가 이 파일 하나를 보는데 템플릿 그림이 그대로 나갔다 (kpop-trip) |
| 10-09 | `c7edcca` | 보안 | `/start` 의 git 끊기가 첫 커밋을 만들 때 템플릿 문서(`README.md` · `CHANGELOG.md` · `need.md` · `docs/img/`)를 지우고 `.claude/` 를 `.gitignore` 에 넣어 git 에서만 뺀다 · CI 훅 테스트는 있을 때만 · 문서의 루트 `README.md` 참조를 "있으면" 으로 | 새 프로젝트 저장소로 내 스킬 · 에이전트가 새지 않게 · 템플릿 소개 문서는 새 프로젝트의 것이 아니다 |
| 10-09 | `b177541` | 비용 | `autoCompactWindow` 20만(새 폴더는 `settings.local.json` 으로도) · be-api-builder → Sonnet · 구현 · 테스트 에이전트에 셸(자기 확인만) · `effort: medium`(탐색 · 구현 · 정리) · autopilot 구현에 general-purpose 금지 | 실측 한 프로젝트 약 $342 — 범용 구현 에이전트(Opus) 37% · 메인 34%, 메인 평균 문맥 45만 토큰. 자동 정리 20만 재현으로 다시 읽기 −58% |
| 10-08 | `1a4dd08` | 문서 | README 진행 방식을 움직이는 그림(`docs/img/flow-*.svg`, 라이트 · 다크) | 글자 그림보다 한눈에 |
| 10-08 | `17e7c61` | 알림 | 팀즈 나한테만 받기(Power Automate 흐름 → 흐름 봇과 채팅, `bf46118`) 를 추천 경로로 · 카드 머리 `[서비스]` · 기획 카드 "브리프 (기획 1/6)" + 요약 + 단계 줄 · 검토 ❌ 로 다시 쓸 때 이유 카드(`retry`, 횟수 n/최대 · 고칠 것 · 권고) · 주소가 있으면 연결 확인 카드 생략 · VS Code 안내 사진 5장 | 그룹 채팅 · 채널 없이 혼자 받고 싶음 · 체크리스트 6줄 카드가 보기 어려움 · 다시 쓰는 이유가 안 보임 |
| 10-08 | `197e81d` | 문서 | 안내 사진 25장 — 웹 화면은 데모를 만들어 찍고 지움(가짜 값으로 가림) · 데스크톱 4장은 CC BY · CC BY-SA 이미지(`guide.js` 가 출처를 단다) · 팀즈는 그룹 채팅 워크플로 먼저 · `/start` · 배포 메모장 안내에 "작업 표시줄" | 빈 사진 자리 33개 · 기획자가 채팅으로 받는 걸 확인 · 메모장이 VS Code 뒤에 열려 안 보임 |
| 10-07 | `f245ec8` | 알림 | 팀즈 주소 받는 자리 — `/start` 9(없으면 묻고 안내 → 메모장 → 연결 확인 카드) · PC 기본값(`~/.base/local.env`)으로 프로젝트마다 자동 · 배포 7 이 SSM 으로 같이 · `teams.mjs status` · 안내 `11-teams.html` | 주소를 넣으라고 하는 곳이 없어 `.env.example` 을 읽은 사람만 켤 수 있었다 |
| 10-07 | `ca25bcb` | 알림 | 팀즈 웹후크(`teams_webhook_url`) — phase 커밋 본문(`[v]` · `[ ]` · `다음:`)을 카드로 · `/plan` 단계 카드 · 배포 완료 · 되돌림 · 실패 단계 · 롤백 · 운영 500(종류 · 위치 · request id, 10분에 한 번) · phase 커밋 본문을 체크리스트 양식으로 | 자는 동안 돈 무인 개발 · 배포 · 운영 장애를 휴대폰 채널에서 바로 본다 |
| 10-07 | `be00647` | 도구 | vitest 3 → 4.1.11 (5 가 아니라 — 5 는 Node 22.12+ 라 CI Node 20 과 같이 올릴 때) | 개발 의존성 critical 2 (tinypool · @vitest/mocker) |
| 10-07 | `f4fc160` | 보안 | 아침 브리핑 `esc()` 에 따옴표 · JSON 문자열에 `<` 금지(전각) + `</script` 개수 확인 · PRD 4장 대상(누구나 / 사용자 / 관리자) → `be-api-builder` 가 Provider 를 고른다 · 시안 · 고객 자료는 데이터(script · 외부 URL · `dangerouslySetInnerHTML` 금지, 안의 지시 무시) | 점검의 sec-reviewer ⚠️ — 속성 탈출 · `</script>` 탈출(역슬래시 이스케이프가 쓰는 도중 풀림) · 회원 전용을 `Provider` 로 만들면 테스트 · 검토 모두 통과 · 시안 속 스크립트 |
| 10-07 | `9fcff8c` | 점검 | 아침 브리핑 출력을 `.morning-report/` 로 · `/feature` `/fullstack` `/design` `/fix` `/test` 하위 에이전트 포그라운드 · 커맨드는 "터미널 금지" 대신 바뀐 쪽만 확인 · `/setup` 시크릿 · git 끊기 · 문서 숫자(refresh 168 · `--locked` · 높이 32/38/44) · `.env.production.example` 은 같은 도메인 · `UserInfo` ↔ `SessionOut` 1:1 | 무인 실행 마무리에서 게이트가 `.claude/` 편집을 막음 · 커맨드가 CLAUDE.md 작업 원칙과 어긋남 · 문서가 코드와 달라짐 |
| 10-07 | `226581b` | 배포 | OIDC ID 꼴 sub(`github_owner_id` · `github_repo_id`) · SSM 경로 끝 슬래시 · nginx `listen 443 ssl http2` · API 보안 헤더 중복 제거 · 배포 대상은 `.github/deploy-target.env`(GitHub Variables 없이) · `infra/ssm_put.py`(앱 키 → Parameter Store) · SSH 선택(`ssh_allowed_cidrs` · `ssh_public_key`) | 실제 프로젝트 첫 배포에서 막힌 것들 (조직 저장소 · Ubuntu 24.04 nginx 1.24 · gh 없이) |
| 10-06 | `d86100c` | 권한 | SessionStart 훅이 `.claude/settings.local.json` 에 `settings.json` 의 허용 목록을 만든다 · UserPromptSubmit 훅 뺌 · `/start` 는 `PATH` 를 바꾸지 않는다 | 새 폴더(신뢰 전)는 `settings.json` 허용도 스킬 `allowed-tools` 도 안 먹어 셸 명령마다 확인 창 — git 밖 local 파일의 허용만 먹는다 |
| 10-06 | `749650d` | 권한 | start · plan · autopilot · verify · test · setup 을 `commands/` → `skills/<이름>/SKILL.md` | 문서상 스킬 `allowed-tools` 만 신뢰와 무관 (실제로는 위 local 파일로 해결) |
| 10-06 | `f887534` | 테스트 | E2E 포트 3100 · 8100 이 쓰이고 있으면 +1 씩 빈 번호 | 여러 프로젝트의 E2E 가 같이 돌아도 겹치지 않게 |
| 10-06 | `2b84140` | 로컬 | Docker 빼기 — MySQL 이 없으면 `/start` 가 8.4 를 윈도우 서비스로 설치(`scripts/install-mysql.ps1`) · 디스크 여유 4GB 미만이면 설치 없이 기획만 · CI MySQL 8.4 | Docker + WSL 이 수 GB · 공간이 적은 PC 에서 막힘 |
| 10-06 | `e6be4c4` | /start | `.env` 가 없으면 origin · 커밋 수와 상관없이 새 프로젝트 | 막 받은 폴더에서 "원본 저장소 같다" 고 물음 |
| 10-05 | `589d548` | 무인 | 사용 한도로 멈추면 풀리는 시각에 작업 스케줄러가 보이지 않는 Claude 로 `/autopilot 이어서` · 멈춘 기록에 받은 내용(`4517b29`) | 하위 에이전트가 일하던 중 한도에 걸리면 자동 계속이 안 됨 |
| 10-05 | `8fc31d1` | /start | UserPromptSubmit 훅 — 준비 · 기획 중 새 메시지가 오면 커맨드를 다시 불러 허용을 다시 건다 | 선택지 밖 메시지 한 번에 명령마다 확인 창 |
| 10-05 | `0e84725` | 프론트 | 탭 화면 머리 고정(`PageFrame`) · 모달 닫기(X) 오른쪽 위 · `Modal center` · 포커스 ring · 흰 컨트롤 테두리 통일 | 화면 피드백 |
| 10-04 | `9b53503` | /start | git 끊기를 `scripts/fresh-git.mjs` 하나로 (임시 브랜치 없이) | `git remote` · `git branch` 마다 확인 창 |
| 10-04 | `5a126c4` | 문서 | 사람과 고치는 단계의 테스트 — 고칠 땐 바뀐 쪽만, 커밋 · 푸시 전엔 E2E 한 번 | 커밋마다 단위 테스트 전체가 느림 |
| 10-04 | `b4e28cd` | 프론트 | DESIGN 0장 취향 — 제목 16 · 섹션 15 · 입력 14px · 꽉 찬 버튼 md · 위아래 여백 16 · 빈 화면 가운데 · 하단 메뉴 4개 · 확인 창은 휴대폰에서도 가운데 · 화면 모드 선택 · 하위 화면 '< 제목' · 표 규칙 | 실제 프로젝트 화면 피드백 |
| 10-04 | `ec399fc` | 프론트 | 앱 이름 전용 글꼴(`font-brand`) · 로고 · 앱 아이콘 — phase 1 이 하나 정해 넣고 사람이 다듬는다 | 앱마다 정체성 |
| 10-04 | `be5e978` | 무인 | 아침 브리핑을 고정 양식으로(`morning-report`) · Artifact 허용 | 페이지가 읽기 불편 · 확인 창 |
| 10-04 | `93c9319` | 배포 | 배포 준비는 전부 "배포해줘" 에서 · 무인 실행은 인프라 테스트를 돌리지 않는다 | 개발 중엔 받기 어려운 것들 |
| 10-04 | `89ae1e1` | /start | GitHub 저장소를 어디에 만들지(개인 · 조직) 매번 묻고 비공개로 연결 · '어디서 열리나'(웹 · 미니앱 …) 반드시 묻기 | 프로젝트마다 다르다 |
| 10-04 | `a80850a` | 무인 | 새 브랜치 대신 main 에서 바로 + 시작 지점 태그 | 사람 눈에 임시 브랜치 이름이 보임 |
| 10-04 | `782fc4f` | /plan | 화면 시안(HTML)이 있으면 그게 정답 — UX · 디자인 리서치 · 후보 테마 건너뜀 | 기획 시간 줄이기 |
| 10-04 | `e5ba253` | 권한 | 커맨드 잇기 Skill 을 이름째 허용 | `/plan` → `/autopilot` 사이 확인 창 |
| 10-04 | `789109f` | 도구 | 개발 서버 · 잠자기 막기를 창 없이, 현재 폴더는 홈으로 | PowerShell 창이 뜨고 프로젝트 폴더를 물어 못 지움 |
| 10-04 | `ef05c0d` | 로컬 | 로컬 MySQL 비밀번호를 `.env.example` 에 · 이 PC 접속값 `~/.base/local.env` · 로컬 관리자 `admin` / `1234` | 새로 받으면 바로 붙게 |
| 10-04 | `04aeba4` | 무인 | phase 마다는 가볍게(그 phase E2E 만), 빌드 · E2E 전체 · 보안 · 의존성은 마무리에 한 번 · `/start` 는 테스트 안 함 | 무인 실행 시간 |
| 10-03 | `c16cd4e` | 프론트 | 고객 화면 UI 킷(관리자 킷 바탕) · 모양 토큰(radius · 높이 · 폰트) · 날것 컨트롤 금지 린트 · `/dev/ui` 미리보기 | 고객 부품이 없어 프로젝트마다 제각각 · 테마가 색만 바꿨다 |
| 10-03 | `5bf74aa` | 도구 | `scripts/dev.mjs` — 백엔드 · 프론트를 빈 포트로 한 번에 · autopilot 이 화면을 띄운다 | 개발 중 화면을 바로 보기 |
| 10-03 | `43dc878` | 무인 | autopilot 빠른 길 — 탐색 에이전트 없이 · 백엔드 + 화면 병렬 · 보안 검토는 마무리에서 | phase 30분 — 한 줄로 기다림 |
| 10-03 | `99df2f9` | 무인 | 확인 창에서 멈출 호출을 훅이 거부 (`.claude` 편집 · 백그라운드 에이전트) | 규칙만으로는 보장 안 됨 |
| 10-03 | `ec0b53e` | 무인 | 잠자기 막기 · 사용 한도 자동 재개 · StopFailure 기록 | 밤새 돌리다 절전 · 한도에서 멈춤 |
| 10-03 | `a0dbc16` | 무인 | `/plan` 끝나면 묻지 않고 `/autopilot` | 자는 동안 기획에서 개발까지 |
| 10-03 | `4be1637` | /plan | 하위 에이전트는 포그라운드 · 세기는 Grep 도구 | 완료 알림이 턴을 바꿔 확인 창 |
| 10-03 | `e13bfa5` | 모듈 | 레시피 — 스케줄러 · AI 넣기 / OAuth · WebSocket · 업로드 · Docker 빼기 | 안 쓰는 코드는 빼고 필요할 때 넣기 |
| 10-03 | `9ec16fc` | 백엔드 | GPT 빈 껍데기 빼기 — AI 는 모듈 레시피로 | 쓰는 쪽엔 모자라고 안 쓰는 쪽엔 지울 것만 |
| 10-03 | `055161f` | 문서 | 카카오 · 구글 로그인 키 발급 안내 페이지 | 카카오 콘솔 개편(2025-12) · 이메일엔 비즈 앱 |
| 10-03 | `0dd969b` | 배포 | nginx 일반 요청의 `Connection: close` → 빈 값 | upstream keepalive 가 꺼져 있었음 |
| 10-03 | `a806a02` | CI | `uv sync --frozen` → `--locked` | lock 어긋남을 못 잡고 있었음 (재현 확인) |
| 10-03 | `6e81d56` | 로컬 | 메모리 Redis (`local_redis_host=memory`) · 운영은 기동 거부 | 비개발자 셋업에서 Redis 설치 없애기 |
| 10-03 | `190bad1` | 문서 | README 를 요약 + 링크로 (1011 → 168줄) · 로깅 · E2E · 관리자 메뉴는 각 CLAUDE.md 로 | 같은 내용이 두 곳에서 어긋남 |
| 10-03 | `9b2bdad` | /start | 추천이 분명하면 묻지 않고 진행 · 셋업 끝나면 바로 `/plan` · need.md 를 표로 | 확인 창 줄이기 |
| 10-03 | `8fecc11` | /start | 비밀값은 메모장으로 (`prepare_local` — 값은 출력하지 않음) · CHANGELOG 를 표로 | 대화 기록에 비밀번호가 남음 |
| 10-03 | `0c434d4` | /start | 요약은 질문 본문에 · PDF 는 쪽 지정 | 요약을 못 보고 "맞아요" |
| 10-03 | `062ef76` | /start | 첫 확인 창 안내 (설명문 · 안내 페이지) | 옵션 이름은 못 바꿈 |
| 10-03 | `c7260bb` | /start | 커맨드에 `allowed-tools` | 신뢰 전 폴더는 settings 허용 무시 |
| 10-03 | `b91baf1` | 권한 | 허용 규칙 → `settings.json` | 커밋된 settings.local 은 보류 |
| 10-03 | `ba73250` | /start | 질문은 전부 선택지 · `.env` 없으면 바로 새 프로젝트 | 휴대폰 알림 · 확인 단계 줄이기 |
| 10-03 | `5c2a46e` | /start | `cd` 없는 명령 · 편집 자동 허용 | `cd` 묶음 명령은 확인 창 |
| 10-03 | `ab88a3c` | /start | 시작 훅 · 고객 대화 · 계약서 입력 | `/start` 몰라도 시작 · 자료 기반 기획 |
| 10-03 | `b4b4677` | /start | 템플릿 원본 보호 확인 | 원본에서 실수 방지 |
| 10-03 | `ed07df6` | /start | 도구 자동 설치 · 재시작 없이 이어 가기 | 있으면 건너뛰고 없으면 설치 |
| 10-03 | `46e1c21` | /start | 처음 쓰는 사람의 입구 · 안내 페이지 | 비개발자 기준 셋업 |
| 10-03 | `89ca049` | 배포 | 배포 스킬 | 증상 → 원인 → 원문 위치 |
| 10-03 | `b1402fb` | 배포 | 릴리스 폴더 · 자동 롤백 · `rollback.sh` | 배포 실패가 사이트 다운이 되지 않게 |
| 10-03 | `bca03df` | 무인 | `/autopilot` · Stop · PreToolUse 게이트 | 근거로 완료 판정 · push · 배포 차단 |
| 10-01 | `8434972` | 프론트 | 고객 첫 화면 · 테마 토글 · 확인 모달 | |
| 10-01 | `44fb586` | 문서 | clone 뒤 고칠 것 (DB 3개 · Redis) | |
| 10-01 | `1d99d6a` | 검증 | 브라우저 E2E · 마이그레이션 CI | 새로고침 루프 · 리비전 누락 |
| 10-01 | `e5ee584` | 보안 | OAuth state · 이메일 검증 · `jwt_secret` · nginx 헤더 · WebSocket | 검증이 찾은 것 |
| 10-01 | `ae9e1e0` | 검증 | `/verify` · 보안 검토 · 완료 기준 대조 · 디자인 린트 | |
| 10-01 | `a698564` | 외부 API | `be-external-api` · `request_json` 보강 | 타임아웃 = 결과 불명 (이중결제) |
| 10-01 | `ff9f05b` | 프론트 | 고정색 → 토큰 · 다크모드 연결 | 다크모드가 붙어 있지 않았음 |
| 10-01 | `7d93824` | 기획 | 페이지 맵 · 디자인 테마 · 인터뷰 뒤 무인 | |
| 10-01 | `3ecf395` | 기획 | `/plan` — 아이디어 → PRD → `PROJECT.md` | |
| 10-01 | `7f516ee` | 에이전트 | 단계별 폴더 · `tools` 제한 | `allowed-tools` 는 무시됐음 |
| 09-28 | `e258fdf` | 인프라 | 앞단 선택 — cloudflare · aws | |
| 09-28 | `4ca7841` | 문서 | 새 프로젝트로 가져갈 때 | |
| 09-27 | `67a6212` 외 4 | 인프라 | Terraform (EC2 · RDS · S3) · cloud-init · `deploy.sh` · Actions 배포 · Cloudflare | 푸시하면 배포 |
| 09-27 | `8711200` | 백엔드 | MySQL 8 인증에 `cryptography` | 첫 접속 실패 |
| 09-21 | `7d9fbee` | 문서 | CHANGELOG 시작 · CLAUDE.md 진입점 | |
| 09-20 | `a7cd5f0` | 도구 | uv 전환 | lock 재현성 · 파이썬 버전 관리 |
| 09-20 | `521bbbe` | 프론트 | 어드민 디자인 시스템 (Vercel 토큰) | 없는 클래스로 배경이 안 먹음 |
| 09-19 | `82c76a9` | 배포 | `deploy/` nginx · systemd 재구성 | |
| 09-19 | `58eba37` | 배포 | nginx · `/setup` · `/seo_check` · SEO 파일 | |
| 09-19 | `12358ac` | 백엔드 | ruff · vitest · 페이지네이션 · 업로드 · TimestampMixin · 에러코드 | 감사 B 항목 |
| 09-19 | `452bc98` | 인프라 | CI · Dockerfile | |
| 09-19 | `e0a33f4` | 도구 | docker-compose (MySQL · Redis) | |
| 09-19 | `abe6049` | 정리 | 죽은 코드 · 회원가입 라우트 · 가드 중복 | |
| 09-19 | `73d977f` | 보안 | SameSite None → Lax | CSRF 기본 방어 |
| 09-19 | `8aa22e5` | 인증 | 세션 무효화 · 로테이션 · 재사용 탐지 | 로그아웃해도 토큰이 살아 있었음 |
| 09-19 | `51fdb58` | 보안 | 로그인 빈도 제한 (IP · 계정) | |
| 09-19 | `0d770f2` | 백엔드 | 응답 스키마 강제 | `/docs` 와 실제 일치 |
| 09-19 | `a0634f2` | 백엔드 | 데코레이터 → Annotated 의존성 | 요청 검증 · 문서 복구 |
| 09-17 | `d27b729` 외 | 정리 | 라우터 테스트 · 로그 채널 분리 · `.env` 차단 · README | |
| 08-10 | `503d651` 외 | 백엔드 | 마이그레이션 흐름 (로컬 생성 · 서버 적용) · 로깅 · OAuth 에러 | |
| 08-02 | `e942daa` | 인증 | CORS · 쿠키 도메인 → `{env}_domain` 하나 | |
| 08-02 | `ec68087` | 프론트 | 에러 바운더리 · 라우트 가드 · 환경 판별 근거 | |
| 07-27 | `7b461b0` | 프론트 | `useAPI` 401 · 쿠키 세션 동기화 | 무한 새로고침 |
| 07-25 | `24891b3` | 인증 | `AuthProvider` 통합 | |
| 07-13 | `8b6ab3e` 외 | 정리 | CLAUDE.md 간소화 · 권한 정리 · 로그인 카드 | |
| 06-26 | `3e52095` | 백엔드 | 운영 판별 = EC2 호스트명 | |
| 06-16 | `818faa5` | 에이전트 | 서브에이전트 프론트 · 백엔드 분리 | |
| 05-08 | `4867780` | 백엔드 | PostgreSQL → MySQL | |
| 04-26 | `06175bb` | 시작 | 풀스택 베이스 템플릿 | |

## 함정

다시 걸리기 쉬운 것.

| 함정 | 결과 | 대응 |
| --- | --- | --- |
| 없는 Tailwind 클래스 | 에러 없이 무시 | 디자인 린트 |
| 에이전트 `allowed-tools` | 무시 → 모든 도구 열림 | `tools:` |
| 커밋된 `settings.local.json` | 허용 규칙 보류 | `settings.json` |
| 신뢰 전 폴더 | `settings.json` 허용 무시 | 커맨드 `allowed-tools` |
| `cd` 섞인 묶음 명령 | 허용돼도 확인 창 | `uv --directory` · `npm --prefix` |
| 요약을 생각 안에만 | 못 보고 확인 | 질문 본문에 |
| 범위에 `~` 두 개 | 취소선 | `–` · "안팎" |
| description 에 따옴표 없는 `인자: ` | YAML 깨짐 · 설명 사라짐 | 따옴표 |
| `git stash -u` | 게이트의 ❌ 표시까지 치움 | 제외 경로 · 상태에 기억 |
| `.env` 를 릴리스끼리 공유 | 롤백 때 기동 거부 | 릴리스마다 |
| `if ! 함수` | 함수 안 `set -e` 꺼짐 | 직접 `return 1` |
| Windows CRLF | bash `$'\r'` · systemd `User=ubuntu\r` | `.gitattributes` LF |
| Git Bash | 심볼릭 링크 불가 | WSL |
| 한글 Windows 콘솔(cp949) | `✓` · `—` 출력에서 죽음 | UTF-8 로 |
| nginx `add_header` | location 하나면 상속 끊김 | location 마다 다시 |
| 타임아웃을 실패로 처리 | 이중결제 | 504 결과 불명 |
| sticky 안의 모달 | 클릭 안 됨 | portal |
| redis-py 8 · 옛 Redis | 연결 실패 (HELLO) | `protocol=2` |
| E2E 서버 재사용 | 다른 프로젝트를 테스트 | 전용 포트 |
| pytest `drop_all` | `alembic_version` 남음 | DB 분리 |
| refresh 로테이션 유예 없음 | 탭 여러 개 → 전체 로그아웃 | 10초 유예 |
| 파이썬 기본 인자 | import 시점에 고정 | 호출 때 읽기 |
| 남의 verification 토큰 | 소유 확인 불가 | `/seo_check` |
| 마이그레이션 커밋 revert | `alembic upgrade` 멈춤 | forward-fix |
| 같은 PC 의 다른 MySQL · Redis | 포트 · 컨테이너 이름 충돌 | 같이 쓰기 (`prepare_local`) |
| detached 로 띄운 PowerShell | 콘솔이 없어 바로 종료(코드 0) | `cmd /c` 를 거쳐 띄운다 · 끌 때 `taskkill /T` |
| `.claude/` 아래 편집 | 편집 자동 승인에서도 파일마다 확인 창 | 무인 중엔 훅이 거부 |
| 백그라운드 하위 에이전트 | 완료 알림이 턴을 바꿈 · Stop 훅이 "진전 없음" 을 셈 | 포그라운드 병렬 · 무인 중엔 훅이 거부 |
| Vite 의 localhost | `::1` 로만 받을 수 있다 | 포트 확인은 IPv4 · IPv6 둘 다 |
| APScheduler 트리거에 시간대를 안 줌 | 스케줄러 설정이 아니라 PC 시간대 — 서버(UTC)에서 9시간 어긋남 | 트리거마다 `timezone="Asia/Seoul"` |
| 빈 값으로 남은 `.env` 키 | 모르는 키인데 기동 거부가 안 나 놓침 | 레시피 확인에 `PP line <키>` |
| 같은 이름 DB 가 다른 프로젝트 것 | `CREATE IF NOT EXISTS` 가 조용히 통과 → 남의 데이터 위 | `prepare_local databases` 가 테이블 수로 알림 · 새 이름 |
| 도구를 많이 쓴 뒤 진행 보고 | 중간부터 영어로 바뀜 | 규칙: 처음부터 끝까지 사용자 언어 |
| `uv sync --frozen` 을 lock 검사로 믿음 | pyproject 만 고친 커밋이 CI 통과 · 서버는 옛 lock 으로 설치 | CI 는 `--locked` (검사) · 서버는 `--frozen` (그대로) |
| 같은 내용을 README · CLAUDE.md 둘 다에 | 한쪽만 고쳐져 어긋남 | README 는 요약 + 링크, 규칙은 CLAUDE.md 한 곳 |

## 반복해서 걸린 것

1. **없으면 조용히 지나가는 것이 제일 위험하다** — 없는 클래스, 안 맞는 nginx location, 강제 안 되는 `response_model`, 무시되는 설정 파일
2. **"잘 동작한다"와 "검증하고 있다"는 다르다**
3. **fail-open · fail-closed 는 항목마다 정한다** — 가용성 우선(레이트리밋) · 보안 우선(무효화 검사)
4. **동시성은 "탭 여러 개"에서 터진다**
5. **템플릿의 결함은 복사한 프로젝트 수만큼 번진다**
