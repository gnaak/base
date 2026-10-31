---
name: deploy
description: "배포(Terraform · EC2 · nginx · systemd · Cloudflare 또는 ALB · GitHub Actions)를 안내하고 장애를 진단한다. 첫 배포, 앞단 바꾸기, CI deploy 실패, 526 · 521 · 522 · 502 · 503 · 504, 로그인은 200 인데 세션이 안 잡힘, 모두가 429, 롤백, 마이그레이션 호환. '배포해줘', '서버 올려줘', '배포 실패', '서버가 안 떠', '롤백해줘' 요청에 사용."
---

# deploy — 이 템플릿의 배포

원문은 **`infra/README.md`**(자동 배포: Terraform · CI · 서버 구조 · 롤백)와 **`deploy/README.md`**(nginx · systemd · 손 배포 · 배포 후 확인)다.
이 스킬은 길 찾기와 진단 순서다. **원문을 베끼지 않는다** — 복사본은 어긋난다. 답할 때 원문의 해당 절을 열어 확인하고 그 위치를 같이 알려 준다.

## 구성

```
사용자 ─▶ 앞단 (edge = cloudflare: CF 프록시 · Origin 인증서 / aws: Route 53 · ALB · ACM)
       ─▶ EC2: nginx(443) ─▶ gunicorn+uvicorn(127.0.0.1:8000, systemd fastapi) ─▶ Redis(같은 서버) · RDS MySQL(프라이빗)
main 푸시 ─▶ CI: backend(+ 마이그레이션 검사) · frontend · infra ─▶ deploy: 운영 값으로 빌드 → S3 → SSM → 서버의 deploy.sh
deploy.sh: 새 릴리스 → 마이그레이션 → 인증서 · real IP → 전환 → 확인, 실패하면 이전 릴리스로
서버: /srv/app/releases/<시각>-<sha>/ (최근 3개) · shared/backend/{logs,media} · current → 켜진 릴리스
```

누가 무엇을 하는지(사람 · Terraform · cloud-init · CI)는 `infra/README.md` 맨 위 표.

## 불변 원칙

1. **실제로 바꾸는 일은 사람이 요청했을 때만** — `apply` · 배포 · `rollback.sh` · Parameter Store 수정은 무엇을 할지 보여 주고 확인받은 뒤에
2. **증거부터** — CI 의 실패 스텝 로그, 서버의 `journalctl -u fastapi`, `curl -sSI` 응답 코드. 추측으로 설정을 바꾸지 않는다
3. **키는 `infra/.env` 에만** — 대화나 다른 파일에 AWS 키 · CF 토큰 · 시크릿 값을 옮겨 적지 않는다
4. **DB 는 되돌리지 않는다** — 롤백을 말하기 전에 그 사이 마이그레이션이 있었는지 본다 (`references/rollback.md`)
5. **원문이 진실** — 이 스킬과 원문이 다르면 원문을 따르고 이 스킬을 고친다

## 무엇을 물었나 → 읽을 것

| 상황 | 읽을 것 |
| --- | --- |
| 처음 올린다 · 앞단을 고른다 · 바꾼다 | 아래 "배포해줘" + `edge`(`infra/terraform.tfvars`, 없으면 cloudflare) 에 따라 `references/cloudflare.md` / `references/aws.md` |
| CI deploy 잡 실패 · 사이트 에러 코드 · 세션 · 429 · 업로드 | `references/troubleshoot.md` |
| 되돌리고 싶다 · 마이그레이션이 이전 코드와 맞나 | `references/rollback.md` |
| CSP 강제로 바꾸기 · 외부 스크립트(결제 · 분석 · 지도)를 더했더니 콘솔에 `Refused to` | `deploy/site.conf` 의 CSP 주석 ("강제로 바꾸기") — 아래 "CSP 강제" |
| 사무실(`tools/office`)을 건물 서버에 올린다 | `tools/office/README.md` "건물 서버에 올리기" — 이 스킬의 CI 배포와 별개 |

## "배포해줘" — 처음 올리기를 진행한다

사람이 "배포해줘" 할 때 시작한다 (개발 흐름에는 넣지 않는다 · 원문 `infra/README.md` 1~2절). **이미 된 단계는 건너뛰고**, 사람 손이 필요한 단계에서만 멈춘다.
한 번에 하나씩, 사람의 말로. 시작할 때 전체 목록과 **기다려야 하는 것**(네임서버 반영 몇 분~하루 · 플랫폼 콘솔 검수)을 먼저 알려 준다 — 사람이 순서를 정해 천천히 해도 된다.

**맨 먼저 — 회사 서버에 배포인가** (`infra/terraform.tfvars` 에 `shared_alb_listener_arn` 이 있으면 이미 회사 것 — 묻지 않는다).
AskUserQuestion — "어디에 배포할까요?" [회사 서버 — 회사 공용 ALB 에 `○○.<회사 영역>` 으로 / 회사 서버 아님 — 고객사 · 개인 AWS 에 따로].
- **회사 서버** — 회사 값은 이 PC 의 `~/.base/company.env` 에 있다 (`infra/company.py` 머리말: AWS 키 · 계정 · 회사 DNS 영역 · 공용 ALB 리스너 ·
  서버 종류 · GitHub 배포 권한 · IAM 권한 경계 · 회사 태그). 주소만 묻는다 — "주소를 무엇으로 할까요?" [`{slug}.<영역>` (추천) / 직접 입력].
  회사 영역 한 단계 아래만 된다 (와일드카드 인증서가 덮는 곳).
  → `uv run --no-project --with boto3 python infra/company.py fill --domain <주소>` 가 `infra/.env`(키) · `terraform.tfvars` 를 채운다
  (edge aws · DNS · 인증서 안 건드림 · 공용 ALB · 규칙 우선순위 · 서버 종류 · 경계 · 태그). 그 뒤 **1 · 2 · 3 은 건너뛰고** 4 는 `project` · `github_repo`
  (조직 저장소면 `github_owner_id` · `github_repo_id` 도)만 채워 5 로.
  우선순위는 공용 ALB 의 규칙(주소 → 이 서버)을 읽어 고른다 — 규칙이 없으면 DNS 가 맞아도 404. 읽지 못했다고 나오면 apply 뒤 `target_group_arn` · 주소를 ALB 관리자에게 넘길 글을 만든다.
  DNS 는 회사 와일드카드라 손대지 않는다 — 그 주소가 공용 ALB 로 안 가면(`nslookup`) 영역 관리자에게 `alb_dns_name` · `alb_zone_id` 로 A 별칭을 부탁하는 글을 만든다.
  `company.py` 가 PC 파일이 없다고 하면 처음 한 번이다 — 아래 1~4 를 회사 값으로 하고(edge aws · `manage_dns = false` · `shared_alb_listener_arn` · 경계 · 태그),
  배포가 끝나면 `company.py save` 로 PC 에 남긴다
- **회사 서버 아님** — 아래 표 그대로. 고객사는 그 회사 AWS 계정의 관리자 키를 받아 2 에 적는다 (회사 공용 서버에 섞지 않는다)

| 단계 | 됐는지 보는 법 | 안 됐으면 |
| --- | --- | --- |
| 0. GitHub 저장소 | `git remote get-url origin` | **gh 는 쓰지 않는다.** https://github.com/new 를 브라우저로 열고 AskUserQuestion — "저장소 이름 `{slug}`, **Private**, README 등은 체크하지 말고 만든 뒤 주소(`https://github.com/…/{slug}.git`)를 직접 입력 칸에 붙여 주세요" (Owner 는 사람이 고른다) → `git remote add origin {주소}` → `git push -u origin main` (처음이면 Git 로그인 창이 브라우저로 뜬다) |
| 1. 앞단 고르기 | `infra/terraform.tfvars` 의 `edge` | AskUserQuestion — 사람이 답할 수 있는 말로: "도메인 관리(네임서버)를 Cloudflare 로 옮겨도 되나요?" [옮겨도 돼요 — 무료 (추천) → cloudflare / 못 옮겨요(회사 IT 가 관리 등) — 월 2~3만 원 더 → aws] |
| 2. AWS 키 · (cf 면) CF 토큰 | `infra/.env` 가 있고 키 줄이 비어 있지 않은지 — **값은 읽지 않는다** (`prepare_local line` 처럼 줄 번호만) | `infra/README.md` 1절 ① 을 쉬운 말로 → `infra/.env.example` 을 복사해 메모장으로 연다(`Start-Process "$env:WINDIR\System32\notepad.exe" … -WorkingDirectory $env:USERPROFILE` — 메모장은 전체 경로로) → [다 적었어요 / 메모장이 안 보여요]. 창이 뒤에 열려 작업 표시줄에서 깜빡이기만 할 수 있다 — 질문에 그걸 쓴다. 탐색기에서 `.env` 를 직접 열게 하지 않는다 (연결된 앱이 없다) |
| 3. 도메인 네임서버 | `nslookup -type=NS {도메인}` 에 CF · AWS 네임서버 (cloudflare 면 CF 대시보드 Active) | 구매처에서 바꾸는 법 안내 → 반영까지 기다린다 — 반영 전에 5 를 하면 실패한다. 오래 걸리면 멈추고 "반영되면 다시 배포해줘" |
| 4. `terraform.tfvars` | 파일 · `project` · `aws_account_id` · `domain` · `github_repo` | slug · 원격 주소에서 채우고 계정 ID 와 도메인만 묻는다. SSH 는 **묻지 않고 끈 채로** 간다 (Session Manager 로 충분) — 한 줄로 알린다: "서버 직접 접속(SSH)은 꺼 뒀어요. 필요하면 'SSH 열어줘'". 사람이 SSH 를 원하면 `ssh-keygen -t ed25519 -N "" -C {slug} -f infra/.ssh/{slug}` (MobaXterm 이 PEM 이 편하면 `-t rsa -b 4096 -m PEM`), 공개키 한 줄을 `ssh_public_key` 에, `curl -s https://checkip.amazonaws.com` 의 IP 를 `ssh_allowed_cidrs = ["IP/32"]` 에. GitHub **조직** 저장소면 `github_owner_id` · `github_repo_id` 도 (`variables.tf`) |
| 5. 만들기 | `./infra/tf.ps1 output` 이 값을 준다 | `bootstrap` · `init` · `plan` → **plan 요약과 월 비용(약 6만 원 · 회사 공용 ALB 면 ALB 몫이 빠진다)을 보여 주고 AskUserQuestion 으로 확인받은 뒤** `apply` (10분쯤). 회사 서버면 plan 에 `aws_lb_listener_rule.shared` 가 있는지 본다 — 없으면 우선순위가 비어 404 가 난다 |
| 6. 배포 대상 파일 | `.github/deploy-target.env` 에 역할 ARN 이 있다 | `tf.ps1 output -raw deploy_target` 의 세 줄을 Write 도구로 그 파일에 그대로 (비밀 아님 — PowerShell `>` 는 UTF-16 이라 안 쓴다). 8 의 커밋에 같이 들어간다 |
| 7. 외부 키 | 앱이 쓰는 키(`RawEnv` 의 비밀 필드 중 로컬에 값이 있는 것)가 `/<project>/backend/` 에 있는지 — `infra/ssm_put.py` 가 끝에 이름 목록을 찍는다 | **사람 손 없이 옮긴다**: `uv run --no-project --with boto3 python infra/ssm_put.py <이름…>` (backend/.env → SecureString, 값은 안 찍힌다), 프론트 공개 키는 `--frontend`, 운영 값이 달라야 하는 것(토큰 수명 등)은 `이름=값`. 로컬에 없는 키만 사람이 콘솔에 넣는다. **팀즈** — `node scripts/teams.mjs status` 가 `있음` 이면 `teams_webhook_url` 도 옮긴다 (배포 결과 · 500 에러 카드). `없음` 이면 같은 질문 묶음에서 "배포 결과 · 서버 에러를 팀즈로 받을래요?" [안 받아요 / 받을래요 — `/start` 9 와 같은 순서(안내 `docs/guides/11-teams.html` → 메모장)] |
| 8. 첫 배포 | `https://{도메인}/api/health` 200 (CI 진행은 저장소 Actions 탭 — 사람이 본다) | `.github/deploy-target.env` 를 커밋. `infra/` 설정(`terraform.tfvars` · `backend.hcl` 포함)은 새 프로젝트에서 git 밖이다(`/start` 가 뺀다 — 인프라는 소유자 PC 에만) — 커밋하지 않고 `~/.base/infra/{slug}/` 에 복사해 둔다 (이 폴더를 잃어도 다시 apply 할 수 있게 · `infra/README.md` "누가 무엇을") → **`/verify full` 한 번** (배포 전 보안 · 의존성 검토는 여기서만 — ❌ 가 있으면 보여 주고 AskUserQuestion [고치고 올리기 (추천) / 그대로 올리기]) → `git push origin main` → health 가 200 이 될 때까지 1분 간격으로 15분 기다리고 결과를 한 줄로. 안 되면 Actions 탭의 실패 단계를 물어 `references/troubleshoot.md` |

**플랫폼 · 연동에 따라 더할 것** — `PROJECT.md` phase 0 과 `DECISIONS.md` 🧑 에서 배포에 걸린 것(미니앱 번들 `.ait` 업로드 · 플랫폼 인증서(mTLS) · 콜백 URL 등록 · PG 운영 키 등)을
같은 방식으로 넣는다. 우리가 못 하는 콘솔 작업은 무엇을 어디에 넣을지 표로 준다.

끝나면 보고: 사이트 주소 · 관리자 주소 · 월 비용 · 남은 사람 할 일 (아래 "CSP 강제" 확인 포함). 이후는 main 에 올릴 때마다 자동 배포된다.
SSH 를 켰으면 접속 정보도: Host = `tf.ps1 output -raw public_ip` · Username `ubuntu` · 개인키 `infra/.ssh/{slug}` (공개키는 첫 배포가 서버에 넣는다 — 그 전엔 Session Manager).
로그는 `sudo journalctl -u fastapi -f` · `/srv/app/shared/backend/logs/`. IP 가 바뀌면 `ssh_allowed_cidrs` 를 고치고 apply.

**CSP 강제** — 템플릿의 CSP(콘텐츠 보안 정책)는 Report-Only 다. 경고만 남기고 아무것도 막지 않는다.
첫 배포 보고의 "남은 사람 할 일" 에 이 한 줄을 넣는다: "실제 사이트의 주요 화면(고객 · 관리자 · 로그인 · 업로드)을 브라우저 개발자 도구 콘솔을 연 채로 돌고,
`Refused to` 경고가 없으면 'CSP 강제로 바꿔줘' 라고 해 주세요".
요청을 받으면 `deploy/site.conf` 의 `Content-Security-Policy-Report-Only` 네 곳을 `Content-Security-Policy` 로 바꾸고,
`infra/tests/deploy_smoke.sh` 의 CSP 검사 줄도 같이 바꾼 뒤 커밋한다. 배포는 사람이 푸시할 때.
경고가 있으면 그 도메인을 `$csp` 의 해당 지시어에 더하거나 그 코드를 고친다. 전부 `deploy/site.conf` 주석에 있다.
외부 스크립트(결제 · 분석 · 지도)를 더할 때마다 그 도메인을 `$csp` 에 같이 더한다. 강제한 뒤에 빠뜨리면 그 기능이 조용히 막힌다.

## 함정 — 여기서 제일 많이 틀린다

| 함정 | 결과 | 어디 |
| --- | --- | --- |
| `fastapi.service` 에 `APP_ENV=prod` 가 없다 | 호스트명 추측 → `env=local` → 쿠키 `secure=False` → **세션이 안 잡힌다** | 기동 로그 `설정: env=… (근거: …)` |
| HTTP→HTTPS 리다이렉트가 없다 | 평문 방문자에게 `Secure` 쿠키가 안 저장된다 — 로그인은 200 인데 세션 없음 | CF Always Use HTTPS · ALB 80 리스너 |
| 앞단 뒤에서 real IP 를 안 푼다 | 전 사용자가 앞단 IP 몇 개로 묶여 **서로 429** | `deploy.sh` 의 `edge-realip.conf` |
| `edge=aws` 에서 `edge-realip.conf` 의 `CF-Connecting-IP` 덮어쓰기를 지운다 | ALB 는 사용자가 보낸 헤더를 그대로 넘긴다 → 위조로 레이트리밋 우회 | `infra/server/deploy.sh` 의 real_ip |
| Parameter Store 이름 오타 | `RawEnv` 가 모르는 키 → `Extra inputs are not permitted` 로 기동 거부 | `/<project>/backend/*` |
| systemd 파일에 줄 끝 주석 · CRLF | `User=ubuntu  # …` · `User=ubuntu\r` 가 사용자 이름이 돼 기동 실패 | `deploy/*` 는 `.gitattributes` 로 LF |
| `location /auth` 로 적는다 | 실제 경로는 `/api/auth/**` — 로그인 한도가 조용히 안 걸린다 | `deploy/site.conf` |
| `client_max_body_size` < `MAX_UPLOAD_BYTES` | 업로드가 nginx 413 HTML 로 끝난다 | `site.conf` · `upload.py` |
| `--workers` 를 올린다 | 파일 로그 로테이션이 충돌한다 | `fastapi.service` 주석 |
| `cloud-init.sh` 를 고친다 | 떠 있는 서버엔 안 먹는다 (첫 부팅 1회) — 배포마다 바뀔 일은 `deploy.sh` | `infra/README.md` 6절 |
| EC2 를 교체한다 | 막혀 있다. 정말 바꾸면 `jwt_secret` 이 같이 바뀌어 전원 재로그인 | `main.tf` |
| 마이그레이션이 든 커밋을 `git revert` | 리비전 파일이 사라져 다음 배포의 `alembic upgrade` 가 멈춘다 → forward-fix | `backend/CLAUDE.md` |
| CF 서브도메인으로 들어간 고객사 Zone | `ssl=strict` · Always HTTPS 는 Zone 전체 — 같은 Zone 의 다른 사이트가 526 | `cloudflare.tf` 주석 |

## 진단 보고 형식

```
증상: (사용자가 본 것 — 응답 코드 · CI 스텝 · 화면)
근거: (로그 줄 · curl 결과 · 콘솔 상태 — 실제로 본 것)
원인: (한 줄)
고칠 곳: 파일:줄 / 콘솔 위치 / Parameter Store 이름
확인: (고친 뒤 무엇으로 확인하나 — deploy/README.md "배포 후 확인" 네 줄 중 해당하는 것)
```

근거가 없으면 원인을 단정하지 말고, 근거를 얻을 명령을 먼저 준다.
