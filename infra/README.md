# infra — 서버 만들기부터 자동 배포까지

빈 AWS 계정에서 `apply` 한 번이면 서버·DB·도메인·HTTPS 가 다 서고,
그 뒤로는 **main 에 푸시하면 테스트 → 배포**가 알아서 돈다.

> Claude 에게 **"배포해줘"** 라고 하면 이 순서대로 진행한다 (`.claude/skills/deploy`).
> 사람이 할 일은 그림과 함께 `docs/guides/` 에 있다 — [배포하기](../docs/guides/10-deploy.html) ·
> [AWS 키](../docs/guides/08-aws-key.html) · [도메인 연결](../docs/guides/09-domain.html).
> 문제가 생기면 증상을 말하면 된다 — 진단표는 `.claude/skills/deploy/references/troubleshoot.md`.

앞단(DNS·TLS)은 `terraform.tfvars` 의 **`edge` 하나로** 고른다.

```
edge = "cloudflare" (기본)
사용자 ─HTTPS─▶ Cloudflare ─HTTPS(Origin 인증서)─▶ EC2 ─ nginx ─ 앱(systemd) ─ Redis
               DNS · TLS · http→https                  │
                                                       └──▶ RDS (MySQL 8.4, 프라이빗)
edge = "aws"
사용자 ─HTTPS─▶ Route 53 → ALB(ACM 인증서) ─HTTPS─▶ EC2 ─ (위와 같음)
                          80 은 https 로 301

GitHub Actions ─ 테스트 → 빌드 → S3(릴리스) → SSM ─▶ 서버의 deploy.sh
```

| | `cloudflare` | `aws` |
|---|---|---|
| 비용 | 무료 | ALB 월 2~3만 원 + Route 53 월 $0.5 |
| 서버 IP | 숨겨진다 | ALB 뒤라 서버는 안 보이지만 ALB 는 공개 |
| DDoS · 캐시 | CF 가 해준다 | AWS 기본(Shield Standard)만 |
| 서버 여러 대 | 못 한다 (DNS 가 서버 하나를 가리킨다) | 대상 그룹에 붙이면 된다 |
| 필요한 것 | CF 계정 · API 토큰 | AWS 만 |

바꿔도 서버·DB·nginx 설정은 그대로다 — 앞단만 갈린다. 서버는 어느 쪽이든 443 하나만 연다 (SSH 를 켜면 지정한 IP 에 22 도).

| 누가 | 무엇을 |
|---|---|
| **사람 (프로젝트당 1회)** | AWS 키 · 도메인 네임서버(CF 또는 Route 53) · (cloudflare 면) CF 토큰 |
| **Claude ("배포해줘")** | 파일 두 개 · `apply` · 배포 대상 파일 · 앱 키 옮기기 · 첫 배포 확인 |
| **Terraform** | EC2 · 보안그룹 · 고정 IP · RDS · S3 · IAM · SSM 설정값 · 시크릿 생성 · 앞단(DNS · 인증서 · HTTPS 강제, ALB) |
| **cloud-init** (첫 부팅 1회) | nginx · AWS CLI · uv · Redis · 임시 인증서 |
| **GitHub Actions** (푸시마다) | 테스트 → 운영 값으로 빌드 → 릴리스 → 서버에 `deploy.sh` → 안팎 확인 |

**대략 월 $41 (6만 원 안팎)** — 서울 리전, EC2 t4g.small + RDS db.t4g.micro + 고정 IP 기준, `edge = "cloudflare"`.
트래픽 제외. `aws` 면 ALB 만큼 더. 서버는 CPU 크레딧 standard 라 바쁠 때 느려질 뿐 요금이 더 붙지 않는다 (unlimited 는 넘긴 만큼 붙는다).

### 새 프로젝트 저장소에는 인프라 설정이 없다

`/start` 가 새 프로젝트를 만들 때 `infra/` 를 git 에서 뺀다 (`scripts/fresh-git.mjs` 의 `PRIVATE_INFRA` — `.gitignore` 에 `infra/*` · `!infra/server/`).
`infra/server/` 만 남는다 — CI 가 릴리스에 묶고 서버가 배포 때 실행한다. Terraform · 설정 스크립트 · 이 문서는 소유자 PC 에만 있다.

| 누가 | 무엇을 | 어디서 |
|---|---|---|
| **소유자** | `apply` · `.github/deploy-target.env` 커밋 · 첫 배포 · 인프라 변경 | `/start` 한 폴더 — `infra/` 파일이 디스크에 그대로 있다 (git 만 모른다) |
| **같이 일하는 사람** (프로젝트 저장소에만 초대) | 코드 수정 → main 푸시 → CI 가 테스트 · 배포 | clone 한 폴더 — `infra/` 에는 `server/` 뿐이다 |

- 소유자는 프로젝트마다 `infra/terraform.tfvars` · `infra/backend.hcl` 을 `~/.base/infra/<slug>/` 에 복사해 둔다.
  state 는 S3 에 있어서, 이 두 파일과 AWS 키(`infra/.env`)만 있으면 어느 PC 에서든 다시 apply 할 수 있다
- 다른 PC · 새로 clone 한 폴더에서 인프라를 바꿀 때: base 의 `infra/` 를 그 폴더에 복사한다 (`infra/server/` 는 저장소 것을 그대로 둔다) →
  보관한 두 파일과 `infra/.env` 를 넣는다 → `tf.ps1 init` · `plan` · `apply`. `.gitignore` 의 `infra/*` 때문에 커밋되지 않는다
- **base 를 업데이트해 `infra/server/`(배포 스크립트)를 가져오면, 같은 base 버전의 Terraform 도 apply 해야 할 수 있다.**
  예: `deploy.sh` 는 SSM `/<project>/server/ssh_public_key` 를 읽는데, 이 값은 `server.tf` 가 만든다. 둘을 같은 base 버전으로 맞춘다
- CI 는 Terraform 파일 · `infra/tests/` 가 없으면 그 단계를 건너뛰고 `infra/server/` 의 문법만 본다 — 배포를 막지 않는다

---

## 1. 1회 준비

### ① AWS — 액세스 키

1. (고객사 계정이면 받은 root 로) **IAM → 사용자 생성** → `AdministratorAccess` 를 직접 연결
2. 그 사용자 → **보안 자격 증명 → 액세스 키 만들기** → 사용 사례 **CLI**. **PC 마다 따로** 만든다 (한 사용자에 2개까지) —
   PC 하나를 잃어버려도 그 키만 끄면 된다
3. 계정 ID(콘솔 우측 상단 12자리)를 적어 둔다

이 키가 쓰이는 곳은 **내 PC 에서 `apply` 할 때 하나뿐**이다. 서버는 IAM Role, GitHub Actions 는 OIDC 로 권한을 받아서
키가 서버·GitHub 에 올라가지 않는다. root 는 이후로 쓰지 않는다.

### ② 도메인 — 네임서버를 앞단으로

어느 쪽이든 **도메인 구매처(가비아 등)의 네임서버를 바꾸는 것**만 사람이 한다.

**`edge = "cloudflare"`**

1. 대시보드 → **Add a site** → 도메인 입력 → Free 플랜
2. CF 가 알려주는 **네임서버 2개로 구매처의 네임서버를 바꾼다.** CF 대시보드에 **Active** 가 뜨면 넘어간 것이다
   (CF 에서 산 도메인이면 이 단계는 없다)
3. My Profile → **API Tokens → Create Token → Custom token**
   - 권한: `Zone · Zone · Read` / `Zone · DNS · Edit` / `Zone · SSL and Certificates · Edit` / `Zone · Zone Settings · Edit`
   - Zone Resources: **Specific zone → 이 도메인만**

**`edge = "aws"`**

1. AWS 콘솔 → **Route 53 → 호스팅 영역 생성** → 도메인 입력 → 퍼블릭
2. 생긴 **NS 레코드 4개로 구매처의 네임서버를 바꾼다** (Route 53 에서 산 도메인이면 1·2 가 이미 돼 있다)
3. 토큰은 필요 없다 — ①의 AWS 키로 전부 된다

네임서버가 넘어간 걸 확인한 다음(`nslookup -type=NS <도메인>`) 2절로 간다.

### ③ 파일 두 개

```bash
cp infra/.env.example              infra/.env               # 키 — git 에 안 올라간다
cp infra/terraform.tfvars.example  infra/terraform.tfvars   # 설정 — 커밋한다
```

| 파일 | 내용 | 커밋 |
|---|---|---|
| `infra/.env` | `AWS_ACCESS_KEY_ID` · `AWS_SECRET_ACCESS_KEY` · `AWS_REGION` · `CLOUDFLARE_API_TOKEN`(cloudflare 만) | ❌ |
| `infra/terraform.tfvars` | `project` · `aws_account_id` · `domain` · `github_repo` · `edge`(생략하면 cloudflare) · (선택) SSH | ✅ |

- 키는 메모장으로 `infra/.env` 에 적는다 — 대화창에 붙이지 않는다. `backend/.env` 와 합치지 않는다 (그 파일은 서버로 간다)
- GitHub **조직** 저장소면 조직 설정에 따라 배포 권한에 저장소 숫자 ID 가 필요하다 — `github_owner_id` · `github_repo_id` (`variables.tf`)

**terraform 은 설치하지 않는다.** `tf.ps1` / `tf.sh` 가 `.terraform-version` 의 버전을 처음 한 번
받아서 `infra/.bin/` 에 둔다 (uv 가 파이썬을 받아오는 것과 같다). AWS CLI 도 필요 없다.

---

## 2. 띄우기

```powershell
./infra/tf.ps1 bootstrap   # 최초 1회: state 버킷 + backend.hcl (커밋하지 않고 ~/.base/infra/<slug>/ 에 보관 — 위 "새 프로젝트 저장소에는…")
./infra/tf.ps1 init
./infra/tf.ps1 plan        # 뭐가 만들어지는지 먼저 본다
./infra/tf.ps1 apply       # RDS 때문에 10분쯤
```

macOS·Linux·Git Bash 는 `sh infra/tf.sh …`. 실행 정책이 막으면 `powershell -ExecutionPolicy Bypass -File infra/tf.ps1 plan`.

### 자동 배포 연결 — 배포 대상 파일

```powershell
./infra/tf.ps1 output -raw deploy_target
```

나온 세 줄(`AWS_DEPLOY_ROLE_ARN=…` · `AWS_REGION=…` · `APP_PROJECT=…`)을 편집기로 **`.github/deploy-target.env`** 에 붙여 넣어 커밋한다.
비밀이 아니다 — 역할 ARN 은 계정 번호와 역할 이름일 뿐이고, 그 역할은 OIDC 로 이 저장소의 main 에만 열린다(`github.tf`).
이 파일이 생기면 CI 의 `deploy` 잡이 돌기 시작한다 (없으면 건너뛴다). 저장소 Variables 에 같은 이름을 넣으면 그 값이 우선한다.

### 앱 키 — Parameter Store

외부 키(OAuth · AI · 결제 · 알림톡 …)는 **Parameter Store** 에 두고, 배포할 때마다 서버가 여기서 `backend/.env` 를 새로 만든다.
로컬 `.env` 에 값이 있으면 스크립트로 옮긴다 — 값은 화면에 찍지 않고, Terraform 이 만드는 값은 건드리지 않는다:

```bash
uv run --no-project --with boto3 python infra/ssm_put.py kakao_client_id kakao_client_secret openai_api_key
uv run --no-project --with boto3 python infra/ssm_put.py --frontend VITE_APP_PUBLIC_KAKAO_REST_API_KEY
uv run --no-project --with boto3 python infra/ssm_put.py access_token_minutes=60     # 운영 값을 직접 (String)
uv run --no-project --with boto3 python infra/ssm_put.py teams_webhook_url           # 팀즈 알림 (선택)
```

손으로 넣을 때는 **AWS 콘솔 → Systems Manager → Parameter Store** 에 이 이름으로:

| 이름 | 타입 | 값 |
|---|---|---|
| `/<project>/backend/kakao_client_id` · `kakao_client_secret` | SecureString | 카카오 REST API 키 · 시크릿 |
| `/<project>/backend/google_client_id` · `google_client_secret` | SecureString | 구글 OAuth |
| `/<project>/backend/teams_webhook_url` | SecureString | 팀즈 알림(선택) — 배포 결과 · 롤백 · 운영 500 에러가 이 채팅 · 채널로 간다 |
| `/<project>/backend/<RawEnv 필드>` | SecureString | 외부 API 키 — 모듈 · 연동을 넣을 때 그 이름으로 |
| `/<project>/frontend/VITE_APP_PUBLIC_KAKAO_REST_API_KEY` | String | 카카오 REST API 키 (위와 같은 값) |
| `/<project>/frontend/VITE_APP_PUBLIC_GOOGLE_CLIENT_ID` | String | 구글 클라이언트 ID (위와 같은 값) |

- 이름 끝이 `.env` 키가 된다. 이름은 `RawEnv` 필드와 같아야 한다 (모르는 이름이면 앱이 기동을 거부한다)
- 같은 값을 backend/frontend 에 두 번 넣는 건 일부러다 — 배포 역할이 backend 시크릿을 못 읽게 경로를 나눴다
- OAuth 콘솔에 리다이렉트 URI 를 더한다: `https://<domain>/kakao/login` · `https://<domain>/google/login`

나머지(DB 접속·비번, Redis 비번, `jwt_secret`, `hash_key`, 도메인, 리다이렉트 URI)는 Terraform 이 만들어 넣는다.

### SSH (선택 — MobaXterm 등)

기본은 22번을 닫고 **Session Manager** 로만 들어간다. SSH 로도 들어가려면 `terraform.tfvars` 에:

```hcl
ssh_allowed_cidrs = ["1.2.3.4/32"]                  # 내 공인 IP — https://checkip.amazonaws.com
ssh_public_key    = "ssh-ed25519 AAAA… myapp"       # infra/.ssh/<이름>.pub 한 줄 (개인키는 커밋 안 함)
```

`apply` 하면 그 IP 에만 22 가 열리고, 공개키는 **다음 배포 때** 서버의 `ubuntu` 사용자에 들어간다 (서버를 교체하지 않는다).
접속: Host = `tf.ps1 output -raw public_ip` · Username `ubuntu` · 개인키 `infra/.ssh/<이름>`. IP 가 바뀌면 고치고 apply.

- 키는 `~/.ssh/authorized_keys` 의 `# BEGIN base-managed` 부터 `# END base-managed` 까지의 블록에 들어간다. 배포마다 이 블록을 SSM 값으로 다시 쓴다 —
  **키를 바꾸면 옛 키는 다음 배포 때 빠지고, 비우면 블록이 사라진다.** 블록 밖에 손으로 넣은 키는 건드리지 않는다.
  SSM 을 못 읽었거나 표시가 깨졌거나 파일이 링크면 그대로 두고 배포 로그 · 팀즈에 `⚠️ SSH 공개키` 로 알린다 (잠기지 않게)
- 키가 새어 나갔으면 키를 바꾸는 것과 함께 `ssh_allowed_cidrs` 를 비우고 apply — 22 가 바로 닫힌다 (키 정리는 다음 배포를 기다린다)
- **블록이 생기기 전에 키를 바꾼 서버는 한 번 손으로 본다.** 예전 `deploy.sh` 는 표시 없이 덧붙이기만 했다. 첫 배포가 지금 SSM 값과 같은 줄은 블록으로 옮기지만,
  그 전에 쓰던 옛 키는 블록 밖에 남는다. 블록을 처음 만든 배포가 블록 밖에 남은 키 줄 수를 `⚠️ SSH 공개키` 로 알린다 —
  Session Manager 로 들어가 `sudo -u ubuntu cat ~ubuntu/.ssh/authorized_keys` 를 보고 모르는 줄을 지운다
- 이 정리는 root 가 아니라 `ubuntu` 권한으로 돈다 (`infra/server/ssh_keys.sh`) — `~/.ssh` 는 `ubuntu` 것이라 root 로 만지면 링크로 root 파일을 건드리게 할 수 있다.
  앱은 `ubuntu` 가 아니라 `app` 으로 돌아서 이 폴더에 닿지 않는다 (아래 "주인")

### 첫 배포

main 에 푸시하거나 **Actions → CI → Run workflow**. 초록불이면 끝이다.
`deploy` 잡이 `deploy/README.md` 의 "배포 후 확인" 을 전부 한다:

| 어디서 | 확인 |
|---|---|
| 서버 안 | 앱 헬스체크 · 기동 로그 `근거: APP_ENV` · nginx 경유 헬스체크 |
| 밖에서 | `https://<domain>/api/health` 200 · `http://` 가 301 |

---

## 3. 평소

| 하고 싶은 것 | 방법 |
|---|---|
| 배포 | main 에 푸시 (테스트 통과 시) |
| 재배포 | Actions → CI → Run workflow |
| 롤백 | 확인에 실패한 배포는 **자동으로 이전 릴리스로 돌아간다.** 손으로는 아래 "롤백" (`rollback.sh`). 코드로 되돌리려면 `git revert` → 푸시 — 마이그레이션이 든 커밋은 revert 말고 forward-fix |
| 서버 접속 | 콘솔 EC2 → 연결 → **Session Manager** · (켰다면) SSH |
| 앱 로그 | `sudo journalctl -u fastapi -f` · `/srv/app/shared/backend/logs/` |
| 설정값 바꾸기 | Parameter Store 수정(`ssm_put.py --overwrite`) → 재배포 (`backend/.env` 는 배포마다 새로 만들어진다) |
| 앞단(edge) 바꾸기 | `terraform.tfvars` 의 `edge` → `apply` → 재배포. DNS 가 옮겨 가는 몇 분 동안 접속이 끊길 수 있다 |
| 다른 PC 에서 | clone → base 의 `infra/` 복사 + 보관한 `terraform.tfvars` · `backend.hcl` + `infra/.env` → `tf.ps1 init` (state 는 S3 에 있다 · 위 "새 프로젝트 저장소에는 인프라 설정이 없다") |

배포 도중 또 푸시하면 앞 배포가 끝날 때까지 기다린다 (반쯤 교체된 서버가 남지 않게 취소하지 않는다).

### 서버 안 구조

| 경로 | |
|---|---|
| `/srv/app/releases/<시각>-<sha>/` | 릴리스마다 한 폴더 (최근 3개). `backend/.venv` · `backend/.env` 도 릴리스마다 — `.env` 는 그 배포 때의 SSM 값 |
| `/srv/app/shared/backend/{logs,media}` | 릴리스가 바뀌어도 남는 것. 각 릴리스의 `backend/` 에 링크로 걸린다 |
| `/srv/app/current` | 지금 켜진 릴리스로 가는 링크. nginx · systemd 는 이 경로만 본다 |
| `/etc/app.env` | `PROJECT` · `AWS_REGION` · `DOMAIN` · `RELEASE_BUCKET` (cloud-init) |
| `/etc/ssl/app/` | cloudflare: Origin 인증서 (배포마다 SSM 에서) / aws: cloud-init 의 임시 인증서 (ALB 는 검증 안 함) |
| `/etc/nginx/conf.d/edge-realip.conf` | 방문자 실제 IP — 배포마다 edge 에 맞춰 만든다 (cloudflare: CF 대역 / aws: VPC 대역 + `CF-Connecting-IP` 덮어쓰기) |
| `/var/log/app-setup.log` | 첫 부팅 로그 |

**주인** — `/srv/app` · `releases/` · 각 릴리스 · `shared/backend` 는 **root** 것이고, 릴리스 안의 `backend/`(`.venv` · `.env`)와
`shared/backend/{logs,media}` 만 앱 사용자 `app` 것이다. root 가 배포 · 롤백 때 릴리스의 `deploy/` 를 nginx · systemd 에 깔고
`infra/server/rollback.sh` 를 실행하기 때문이다 — 앱 사용자가 고칠 수 있으면 앱이 뚫렸을 때 root 로 올라가는 길이 된다 (`lib.sh` 의 `owner` · `own_release`).

| 사용자 | 누가 | sudo |
|---|---|---|
| `root` | 배포 · 롤백 (SSM Run Command) | — |
| `app` | 앱(fastapi) · uv sync · 마이그레이션. 홈 `/var/lib/app`, 로그인 셸 없음 | **없음** |
| `ubuntu` | SSH 로 들어오는 사람 (켰을 때). 배포가 이 사용자의 `authorized_keys` 를 고친다 | 비밀번호 없이 됨 |
| `ssm-user` | Session Manager 로 들어오는 사람 (SSM 이 만든다) | 비밀번호 없이 됨 |

- 앱은 sudo 가 없는 `app` 으로 돈다. 앱이 뚫려도 얻는 것은 `backend/` · `shared` 끝 폴더 · `/var/lib/app` 정도다.
  그 위에 `NoNewPrivileges` · `ProtectHome=read-only`(`deploy/fastapi.service`)와, 배포가 앱 사용자로 돌리는 것(uv sync · 마이그레이션 · SSH 키 정리)의
  `setpriv --no-new-privs` 를 겹쳐 둔다 — `APP_USER` 를 sudo 되는 사용자로 바꾼 서버에서도 root 로 못 올라가게
- 서버에서 앱 명령을 손으로 돌릴 때는 `app` 으로: `cd /srv/app/current/backend && sudo -u app -H env APP_ENV=prod uv run …`.
  `ubuntu` · `ssm-user` 로 돌리면 앱이 고칠 수 있는 코드를 sudo 되는 사용자가 실행하게 된다
- root 가 주인을 바꾸거나 따라 들어갈 자리(`/srv/app` · `releases` · `shared` 와 그 아래 · 예전 구조의 `deploy`)가 링크면 배포가 멈춘다
- 앱이 `ubuntu` 로 돌던 서버는 다음 배포가 바꾼다 — `app` 을 만들고, 남은 릴리스의 `backend/` 와 `shared` 의 로그 · 업로드를 `app` 것으로 맞춘다.
  유닛의 `User` · `Group` 은 배포가 이 서버의 앱 사용자로 깔아서, 옛 릴리스로 롤백해도 `app` 으로 돈다 (`lib.sh` 의 `render` · `adopt`).
  다만 그 전에 이미 고쳐진 내용까지 되돌리지는 못한다 — 앱이 뚫렸던 적이 있다면 남은 릴리스로 롤백하지 말고 새로 배포한다

앱이 서버에 쓰는 폴더를 추가하면(예: `backend/data`) `infra/server/lib.sh` 의 `shared_dirs`
와 `deploy/fastapi.service` 의 `ReadWritePaths` 둘 다에 넣는다 — 그래야 릴리스가 바뀌어도 내용이 남는다.

예전 구조(`/srv/app` 에 바로 풀던 것)의 서버는 **처음 이 방식으로 배포할 때 한 번 자동으로 바뀐다** — 로그·업로드는
`shared/` 로 옮겨지고, 그 배포가 성공하면 옛 파일은 `/srv/app/legacy-<시각>/` 로 치워진다(지우지 않는다).

### 롤백

배포가 확인(헬스체크 · `근거: APP_ENV` · nginx 경유)을 통과하지 못하면 `deploy.sh` 가 **스스로 이전 릴리스로 되돌린다**
— CI 는 빨갛게, 사이트는 살아 있게. 배포는 됐는데 나중에 되돌리고 싶으면:

```bash
# 남아 있는 릴리스 보기 / 바로 전으로 / 골라서
aws ssm send-command --instance-ids <instance_id> --document-name AWS-RunShellScript \
  --parameters 'commands=["bash /srv/app/current/infra/server/rollback.sh --list"]'
aws ssm send-command --instance-ids <instance_id> --document-name AWS-RunShellScript \
  --parameters 'commands=["bash /srv/app/current/infra/server/rollback.sh"]'
# 결과: aws ssm get-command-invocation --command-id <위 출력의 CommandId> --instance-id <instance_id>
```

Session Manager 로 들어가 `sudo bash /srv/app/current/infra/server/rollback.sh` 를 쳐도 같다.

- **DB 는 되돌리지 않는다** — 그래서 마이그레이션은 이전 코드와 같이 돌게 만든다 (`backend/CLAUDE.md` "expand / contract")
- 롤백한 릴리스의 `.env` 는 그 릴리스를 배포할 때 것이다. 그 뒤 Parameter Store 에서 비번을 바꿨다면 롤백 대신 이전 커밋을 다시 배포한다
- 다음 main 푸시가 다시 최신을 배포한다 — 롤백은 고칠 때까지 버티는 용도다
- **앱 사용자를 `app` 으로 바꾼 직후에는 두 번 연달아 롤백하지 않는다** — 바꾸기 전 릴리스로 롤백하면 그 뒤 `current/` 의 `rollback.sh` 는
  예전 것이라 유닛을 `User=ubuntu` 로 깐다 (`app` 것인 `.env` 를 못 읽어 뜨지 못한다). 더 되돌려야 하면 가장 새 릴리스의 것으로 부른다:
  `sudo bash "$(ls -d /srv/app/releases/*/ | tail -n 1)infra/server/rollback.sh" <릴리스>`

---

## 4. 회사 공용 서버(공용 ALB)에 올릴 때

회사 AWS 에 여러 프로젝트가 같이 쓰는 ALB 가 있고 `*.<회사 영역>` 와일드카드 인증서 · DNS 가 거기로 걸려 있으면, ALB · 인증서 · DNS 를 만들지 않고 붙는다
(ALB 를 따로 두면 프로젝트마다 월 2~3만 원이 더 든다).

- `edge = "aws"` + `shared_alb_listener_arn`(공용 ALB 의 443 리스너) — 대상 그룹과 **호스트 규칙**(`<주소>` → 이 서버)만 만든다.
  규칙이 없으면 DNS 가 맞아도 공용 ALB 의 기본 동작(보통 404)으로 간다. `shared_alb_rule_priority` 는 다른 규칙과 겹치지 않는 번호 —
  비우면 규칙은 ALB 관리자가 넣는다 (output `target_group_arn` 을 넘긴다)
- `manage_dns = false` — Route 53 을 건드리지 않는다. 와일드카드가 아닌 주소면 output `alb_dns_name` · `alb_zone_id` 로 A 별칭을 부탁한다
- IAM — 계정이 "권한 경계를 달 때만 역할 생성" 을 허용하면 `iam_permissions_boundary`, 역할 생성 자체가 막혀 있으면 `manage_iam = false`
  (output `iam_for_admin` 의 정의대로 관리자가 만든다)
- 회사 태그는 `tags = { owner = "…", env = "prod" }` — 모든 자원에 붙는다
- 서버 기본값은 Graviton `t4g.small` (arm64 이미지를 저절로 고른다). **이미 t3 로 띄운 서버는 `instance_type = "t3.small"` 을 적어 둔다** — 이미지는 바꾸지 않아서 t3 ↔ t4g 로 바꾸면 부팅하지 못한다
- 이 값들은 회사 프로젝트마다 같아서 PC 에 한 번 저장해 두고 채운다 — `infra/company.py` (`save` · `fill --domain` · `priority`, 파일은 `~/.base/company.env`).
  "배포해줘" 가 맨 먼저 회사 서버인지 묻고 이걸 부른다 (`deploy` 스킬)

---

## 5. 고객사 계정에 올릴 때

- 1-① 을 고객사 계정에서 한다. 키는 그 프로젝트 폴더의 `infra/.env` 에만. **폴더마다 자기 계정이라 섞이지 않는다**
- `aws_account_id` 에 고객사 계정 ID — 키가 다른 계정 것이면 아무것도 만들지 않고 멈춘다 (`allowed_account_ids`)
- 그 계정에 GitHub OIDC 공급자가 이미 있으면 `create_github_oidc_provider = false`
- 고객사가 CF 를 안 쓰면 `edge = "aws"` — Route 53 호스팅 영역만 있으면 된다
- 도메인이 고객사 CF 에 있으면 **그 Zone 만 권한이 있는 토큰**을 받는다. 서브도메인으로 들어가면 `dns_zone` 에 상위 도메인을 적는다 —
  CF 의 SSL strict · Always HTTPS 는 **Zone 전체**에 걸리니 고객사와 먼저 맞춘다 (`aws` 는 레코드 하나만 건드린다)
- root 는 받은 뒤 MFA 켜서 돌려준다. 계약이 끝나면 고객사가 IAM 사용자를 지우면 된다 —
  서버·CI 는 그 키에 기대지 않으므로 **지워도 서비스는 계속 돈다**

---

## 6. 지켜야 할 것

- **EC2 는 교체되지 않게 막혀 있다** (`prevent_destroy`, `ignore_changes = [ami, user_data]`, 콘솔 종료 방지).
  Redis(로그아웃·비번 변경으로 끊은 세션 목록)와 업로드 파일이 그 디스크에 있기 때문이다.
  정말 교체하면 `jwt_secret` 이 같이 바뀌어 **전원 재로그인**된다 — 끊은 세션이 살아나지 않게 하려는 것
- **`cloud-init.sh` 는 첫 부팅 1회만 돈다.** 배포마다 바뀔 일은 `deploy.sh` 에 둔다
- **RDS 는 두 겹으로 지우기 어렵다** (삭제 방지 + `prevent_destroy`, 지워져도 최종 스냅샷). 백업 7일·시점 복구
- **state 에 비밀값이 평문으로 있다** (DB 비번, Origin 인증서 키). state 버킷은 비공개·암호화·버전 관리
- **MySQL 은 VPC 안에서 SSL 없이 붙는다.** 그래서 백엔드 의존성의 `cryptography` 를 빼지 않는다
- 정말 내리려면 보호(`prevent_destroy` · 삭제 방지)를 풀고 `terraform destroy`

---

## 설계 결정

| 결정 | 선택 | 이유 |
|---|---|---|
| 앞단 | `edge` 로 선택 (기본 cloudflare) | CF 는 무료에 DDoS·IP 숨김까지. CF 를 못 쓰는 고객사·여러 대 확장엔 aws(ALB). 서버 쪽은 같게 둬서 바꾸기 쉽게 |
| ALB→서버 | HTTPS 443 (자체 서명) | ALB 는 서버 인증서를 검증하지 않는다. nginx 설정을 edge 별로 나누지 않아도 되고 구간도 암호화된다 |
| DB | RDS | Terraform 이 EC2 를 교체하면 같은 서버의 DB 는 같이 날아간다 |
| Redis | EC2 안 | 비용 0. EC2 교체 시 `jwt_secret` 교체로 끊은 세션 부활을 막는다 |
| 코드 전달 | CI 빌드 → S3 → 서버는 교체만 | 테스트 통과한 빌드가 그대로 나간다 · 빌드가 깨져도 서버는 안 건드린다 · 서버에 Node·GitHub 키 없음 |
| Docker | 안 씀 | 한 대에선 이점이 약하다. 재현성은 `uv.lock` + Ubuntu 24.04 고정 |
| TLS | cloudflare: Full (strict) + Origin 인증서 / aws: ACM | 앞단↔서버도 암호화. CF Flexible 은 그 구간이 평문이라 안 쓴다 |
| 접속 | SSM 기본 · SSH 선택 | 기본은 22 를 닫는다. SSH 는 지정한 IP 에만, 키로만 |
| 배포 대상 | `.github/deploy-target.env` (커밋) | gh · 웹 설정 없이 푸시만으로 배포가 켜진다. 비밀이 아니다 |
| 네트워크 | 기본 VPC | 새로 만들 이유가 없다 |
| 키 | 로컬 `infra/.env` · 서버 IAM Role · CI OIDC | 계정 전체 권한 키는 내 PC 에만 |
