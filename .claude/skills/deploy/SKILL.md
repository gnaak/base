---
name: deploy
description: "이 템플릿의 배포(Terraform · EC2 · nginx · systemd · Cloudflare 또는 ALB · GitHub Actions)를 안내하고 장애를 진단한다. 첫 배포 준비, 앞단(edge) 고르기·바꾸기, CI deploy 잡 실패, 사이트가 526 · 521 · 522 · 502 · 503 · 504, 로그인은 200 인데 세션이 안 잡힘, 모두가 429, APP_ENV, 롤백, 마이그레이션 호환. '배포해줘', '배포 준비', '서버 올려줘', '배포 어떻게 해', '배포 실패', '526 떠', '서버가 안 떠', '롤백해줘', 'deploy failed', 'how do I deploy' 요청에 사용."
---

# deploy — 이 템플릿의 배포

원문은 둘이다 — **`infra/README.md`**(자동 배포: Terraform · CI · 서버 구조 · 롤백 · 트러블슈팅)와
**`deploy/README.md`**(nginx · systemd 설정과 손으로 올리는 절차 · 자주 밟는 지뢰). 이 스킬은 **길 찾기와 진단 순서**다.
원문을 베끼지 않는다 — 복사본은 어긋난다. 답할 때는 원문의 해당 절을 열어 확인하고 그 위치를 같이 알려준다.

## 구성 한 장

```
사용자 ─▶ 앞단 (edge = cloudflare: CF 프록시 · Origin 인증서 / aws: Route 53 · ALB · ACM)
       ─▶ EC2: nginx(443) ─▶ gunicorn+uvicorn(127.0.0.1:8000, systemd fastapi) ─▶ Redis(같은 서버)
                                                                              └▶ RDS MySQL (프라이빗)
main 푸시 ─▶ CI: backend · frontend · e2e · infra ─▶ deploy: 운영 값으로 빌드 → S3 → SSM → 서버의 deploy.sh
서버: /srv/app/releases/<시각>-<sha>/ (최근 3개) · shared/backend/{logs,media} · current → 켜진 릴리스
```

| 누가 | 무엇을 |
| --- | --- |
| 사람 (프로젝트당 1회) | AWS 키 · 네임서버 · (cloudflare 면) CF 토큰 · `infra/.env` · `terraform.tfvars` · OAuth 키(Parameter Store) |
| Terraform (`./infra/tf.ps1`) | EC2 · RDS · S3 · IAM · SSM 값 · 시크릿 · 앞단 |
| cloud-init (첫 부팅 1회) | nginx · AWS CLI · uv · Redis · 임시 인증서 |
| `infra/server/deploy.sh` (배포마다) | 새 릴리스 준비 → 마이그레이션 → 인증서 · real IP → 전환 → 확인, 실패하면 이전 릴리스로 |

## 불변 원칙

1. **실제로 바꾸는 일은 사람이 요청했을 때만** — `apply` · 배포 · `rollback.sh` · Parameter Store 수정은 무엇을 할지 보여주고
   확인받은 뒤에 한다. 무인 실행(`/autopilot`) 중에는 하지 않는다 (PreToolUse 훅이 막는다)
2. **증거부터** — CI 의 실패 스텝 로그, 서버의 `journalctl -u fastapi`, `curl -sSI` 응답 코드. 추측으로 설정을 바꾸지 않는다
3. **키는 `infra/.env` 에만** — 대화나 다른 파일에 AWS 키 · CF 토큰 · 시크릿 값을 옮겨 적지 않는다
4. **DB 는 되돌리지 않는다** — 롤백을 말하기 전에 그 사이 마이그레이션이 있었는지 본다 (`references/rollback.md`)
5. **원문이 진실** — 이 스킬과 원문이 다르면 원문을 따르고 이 스킬을 고친다

## 무엇을 물었나 → 읽을 것

| 상황 | 읽을 것 |
| --- | --- |
| 처음 올린다 · 앞단을 고른다 · 바꾼다 | `edge` 가 `cloudflare` 면 `references/cloudflare.md`, `aws` 면 `references/aws.md` (`infra/terraform.tfvars`, 없으면 cloudflare) |
| CI deploy 잡 실패 · 사이트 에러 코드 · 세션 · 429 · 업로드 | `references/troubleshoot.md` |
| 되돌리고 싶다 · 마이그레이션이 이전 코드와 맞나 | `references/rollback.md` |

처음 올리는 순서는 `infra/README.md` 1~2절 그대로다: AWS 키 → 네임서버 → 파일 두 개 → `tf.ps1 bootstrap · init · plan · apply`
→ 배포 대상 파일(`.github/deploy-target.env`) → Parameter Store 에 OAuth 키 → main 푸시. 각 단계에서 사람이 할 일과 기다릴 것(네임서버 반영)을 짚어 준다.

## "배포해줘" — 처음 올리기를 진행한다

배포 준비는 개발 흐름(`/start` → `/plan` → `/autopilot`)에 넣지 않는다. 사람이 "배포해줘" 라고 할 때 여기서 시작한다.
**이미 된 단계는 건너뛰고**, 사람 손이 필요한 단계에서만 멈춘다. 한 번에 하나씩, 사람의 말로.
시작할 때 전체 목록과 **기다려야 하는 것**(네임서버 반영 몇 분~하루 · 플랫폼 콘솔 검수)을 먼저 알려 준다 — 사람이 순서를 정해 천천히 해도 된다.

| 단계 | 됐는지 보는 법 | 안 됐으면 |
| --- | --- | --- |
| 0. GitHub 저장소 | `git remote get-url origin` | **gh 는 쓰지 않는다.** https://github.com/new 를 브라우저로 열고 AskUserQuestion — "저장소 이름 `{slug}`, **Private**, README 등은 체크하지 말고 만든 뒤 주소(`https://github.com/…/{slug}.git`)를 직접 입력 칸에 붙여 주세요" (개인 · 조직은 그 화면의 Owner 에서 사람이 고른다) → `git remote add origin {주소}` → `git push -u origin main` (처음이면 Git 의 로그인 창이 브라우저로 뜬다 — 사람이 로그인) |
| 1. 앞단 고르기 | `infra/terraform.tfvars` 의 `edge` | AskUserQuestion [cloudflare — 무료 (추천) / aws — ALB 월 2~3만 원] |
| 2. AWS 키 · (cf 면) CF 토큰 | `infra/.env` 가 있고 키 줄이 비어 있지 않은지 — **값은 읽지 않는다** (`prepare_local line` 처럼 줄 번호만) | `infra/README.md` 1절 ① 을 쉬운 말로 안내 → `infra/.env.example` 을 복사해 메모장으로 연다(`-WorkingDirectory $env:USERPROFILE`) → [다 적었어요 / 메모장이 안 보여요] — 창이 뒤에 열려 작업 표시줄에서 깜빡이기만 할 수 있다. 질문에 그걸 쓰고, 탐색기에서 `.env` 를 직접 열게 하지 않는다 (연결된 앱이 없어 "어떤 앱으로 열까요?") |
| 3. 도메인 네임서버 | `nslookup -type=NS {도메인}` 에 CF · AWS 네임서버 (cloudflare 면 CF 대시보드 Active) | 구매처에서 바꾸는 법 안내 → 반영까지 기다린다 — 반영 전에 5 를 하면 실패한다. 오래 걸리면 멈추고 "반영되면 다시 배포해줘" |
| 4. `terraform.tfvars` | 파일 · `project` · `aws_account_id` · `domain` · `github_repo` | slug · 원격 주소에서 채우고, 계정 ID 와 도메인만 묻는다. 같은 질문에 **"서버에 SSH(MobaXterm 등)로도 들어가고 싶나요?"** [아니요 — Session Manager 로 충분 (추천) / 네] — 네면 `ssh-keygen -t ed25519 -N "" -C {slug} -f infra/.ssh/{slug}` (MobaXterm 은 PEM 이 편하면 `-t rsa -b 4096 -m PEM`), 공개키 한 줄을 `ssh_public_key` 에, `curl -s https://checkip.amazonaws.com` 의 IP 를 `ssh_allowed_cidrs = ["IP/32"]` 에. GitHub **조직** 저장소면 `github_owner_id` · `github_repo_id` 도 채운다 (조직 설정에 따라 배포 권한이 숫자 ID 로 확인된다 — `variables.tf`) |
| 5. 만들기 | `./infra/tf.ps1 output` 이 값을 준다 | `bootstrap` · `init` · `plan` → **plan 요약과 월 비용(약 6만 원)을 보여 주고 AskUserQuestion 으로 확인받은 뒤** `apply` (10분쯤) |
| 6. 배포 대상 파일 | `.github/deploy-target.env` 에 역할 ARN 이 있다 | `tf.ps1 output -raw deploy_target` 의 세 줄을 Write 도구로 그 파일에 그대로 쓴다 (비밀 아님 — PowerShell `>` 는 UTF-16 이라 쓰지 않는다). 8 의 커밋에 같이 들어간다. 사람 손 · 웹 설정 없음 |
| 7. 외부 키 | 앱이 쓰는 키(`RawEnv` 의 비밀 필드 중 로컬에서 값이 있는 것)가 `/<project>/backend/` 에 있는지 — `infra/ssm_put.py` 가 끝에 이름 목록을 찍는다 | **사람 손 없이 옮긴다**: `uv run --no-project --with boto3 python infra/ssm_put.py <이름…>` (backend/.env → SecureString, 값은 안 찍힌다), 프론트 공개 키는 `--frontend`. 운영에서 값이 달라야 하는 것(토큰 수명 등)은 `이름=값`. 로컬에 없는 키만 사람이 콘솔에 넣는다. **팀즈** — `node scripts/teams.mjs status` 가 `있음` 이면 `teams_webhook_url` 도 같이 옮긴다 (그 배포부터 배포 결과 · 500 에러 카드). `없음` 이면 같은 질문 묶음에서 "배포 결과 · 서버 에러를 팀즈로 받을래요?" [안 받아요 / 받을래요 — `/start` 9 와 같은 순서(안내 `docs/guides/11-teams.html` → 메모장)] |
| 8. 첫 배포 | `https://{도메인}/api/health` 200 (CI 진행은 저장소 Actions 탭 — 사람이 본다) | `infra/terraform.tfvars` · `infra/backend.hcl` 을 커밋 → **`/verify full` 한 번** (배포 전 보안 · 의존성 검토는 여기서만 — ❌ 가 있으면 보여 주고 AskUserQuestion [고치고 올리기 (추천) / 그대로 올리기]) → `git push origin main` → health 가 200 이 될 때까지 1분 간격으로 15분 기다리고 결과를 한 줄로. 안 되면 Actions 탭의 실패 단계를 물어 `references/troubleshoot.md` |

**플랫폼 · 연동에 따라 더할 것** — `PROJECT.md` phase 0 과 `DECISIONS.md` 🧑 에서 배포에 걸린 것을 찾아 같은 방식으로 넣는다
(예: 미니앱 번들(`.ait`) 빌드와 콘솔 업로드 · 플랫폼 인증서(mTLS) · 콜백 URL 등록 · PG 운영 키). 우리가 못 하는 콘솔 작업은 무엇을 어디에 넣을지 표로 준다.

끝나면 보고: 사이트 주소 · 관리자 주소 · 월 비용 · 남은 사람 할 일. 이후는 main 에 올릴 때마다 자동 배포된다.
SSH 를 켰으면 접속 정보도: Host = `tf.ps1 output -raw public_ip` · Username `ubuntu` · 개인키 `infra/.ssh/{slug}` (공개키는 첫 배포가 서버에 넣는다 — 그 전엔 Session Manager).
로그는 `sudo journalctl -u fastapi -f` · `/srv/app/shared/backend/logs/`. IP 가 바뀌면 `ssh_allowed_cidrs` 를 고치고 apply.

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
| `cloud-init.sh` 를 고친다 | 떠 있는 서버엔 안 먹는다 (첫 부팅 1회) — 배포마다 바뀔 일은 `deploy.sh` | `infra/README.md` 5절 |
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
