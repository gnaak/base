# ── GitHub Actions 배포 권한 — 저장된 키 없이 (OIDC) ──────────────────────
# 워크플로가 돌 때마다 GitHub 이 "이 저장소의 main 에서 돈다" 는 서명된 토큰을 주고,
# AWS 가 그걸 확인해서 한 시간짜리 임시 권한을 준다. GitHub Secrets 에 AWS 키가 없다.

# 계정당 하나. 이미 있으면 create_github_oidc_provider = false 로 두고 기존 것을 쓴다
resource "aws_iam_openid_connect_provider" "github" {
  count          = var.create_github_oidc_provider ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 0 : 1
  url   = "https://token.actions.githubusercontent.com"
}

locals {
  github_oidc_arn = (var.create_github_oidc_provider
    ? aws_iam_openid_connect_provider.github[0].arn
  : data.aws_iam_openid_connect_provider.github[0].arn)

  # 토큰의 sub 는 두 꼴이 있다 — 이름만(repo:owner/name:…) 또는 ID 를 붙인 꼴(repo:owner@123/name@456:…).
  # 조직 설정에 따라 ID 꼴로 오고, 그러면 이름 꼴 조건에 안 맞아 "Not authorized to perform sts:AssumeRoleWithWebIdentity" 로 막힌다.
  # 실제로 온 sub 는 CloudTrail 의 AssumeRoleWithWebIdentity 이벤트에 있다. ID 를 적어 두면 두 꼴을 다 받는다
  github_repo_parts = split("/", var.github_repo)
  github_oidc_subs = compact([
    "repo:${var.github_repo}:ref:refs/heads/main",
    var.github_owner_id != null && var.github_repo_id != null
    ? "repo:${local.github_repo_parts[0]}@${var.github_owner_id}/${local.github_repo_parts[1]}@${var.github_repo_id}:ref:refs/heads/main"
    : "",
  ])
}

locals {
  deploy_role_name = "${var.project}-deploy"
  deploy_role_trust = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = local.github_oidc_arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          # ⚠️ main 브랜치만. PR·다른 브랜치·포크의 워크플로는 이 역할을 못 빌린다.
          #    워크플로에 `environment:` 를 붙이면 sub 가 바뀌어서 여기에 안 맞는다.
          #    목록은 OR — 이름 꼴 / ID 꼴 중 하나면 된다 (위 locals)
          "token.actions.githubusercontent.com:sub" = local.github_oidc_subs
        }
      }
    }]
  })

  # 할 수 있는 건 셋뿐: 릴리스 올리기 · 그 서버에 deploy.sh 실행 · 빌드용 공개 설정 읽기.
  # backend 시크릿(/<project>/backend/*)은 못 읽는다 — 그건 서버만 읽는다
  deploy_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "s3:PutObject"
        Resource = "${aws_s3_bucket.releases.arn}/releases/*"
      },
      # 역할을 서버보다 먼저(남이) 만들면 서버 ARN 을 모른다 — 그땐 Project 태그(versions.tf default_tags)로 서버를 고른다.
      # 두 꼴의 모양이 달라 조건식이 타입을 못 맞추므로 JSON 을 거친다
      jsondecode(var.manage_iam ? jsonencode({
        Effect   = "Allow"
        Action   = "ssm:SendCommand"
        Resource = aws_instance.app.arn
        }) : jsonencode({
        Effect    = "Allow"
        Action    = "ssm:SendCommand"
        Resource  = "arn:aws:ec2:${data.aws_region.current.region}:${var.aws_account_id}:instance/*"
        Condition = { StringEquals = { "ssm:resourceTag/Project" = var.project } }
      })),
      {
        Effect   = "Allow"
        Action   = "ssm:SendCommand"
        Resource = "arn:aws:ssm:${data.aws_region.current.region}::document/AWS-RunShellScript"
      },
      {
        Effect   = "Allow"
        Action   = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"]
        Resource = "*" # 이 두 API 는 리소스 단위 권한을 지원하지 않는다
      },
      {
        Effect = "Allow"
        Action = "ssm:GetParametersByPath"
        # 리소스 ARN 은 요청한 경로 문자열 그대로라 끝 슬래시가 있으면 다른 리소스로 본다 — 두 꼴을 다 적는다
        Resource = flatten([
          for p in ["deploy", "frontend"] : [
            "arn:aws:ssm:${data.aws_region.current.region}:${var.aws_account_id}:parameter/${var.project}/${p}",
            "arn:aws:ssm:${data.aws_region.current.region}:${var.aws_account_id}:parameter/${var.project}/${p}/",
          ]
        ])
      },
    ]
  })
}

# manage_iam = false 면 만들지 않는다 — 계정 관리자가 output iam_for_admin 의 정의대로 만든다
resource "aws_iam_role" "deploy" {
  count                = var.manage_iam ? 1 : 0
  name                 = local.deploy_role_name
  assume_role_policy   = local.deploy_role_trust
  permissions_boundary = var.iam_permissions_boundary
}

resource "aws_iam_role_policy" "deploy" {
  count  = var.manage_iam ? 1 : 0
  name   = "deploy"
  role   = aws_iam_role.deploy[0].id
  policy = local.deploy_role_policy
}

moved {
  from = aws_iam_role.deploy
  to   = aws_iam_role.deploy[0]
}

moved {
  from = aws_iam_role_policy.deploy
  to   = aws_iam_role_policy.deploy[0]
}

# ── 워크플로가 읽는 값 ─────────────────────────────────────────────
# 역할·리전·프로젝트 셋은 .github/deploy-target.env(outputs.tf 의 deploy_target)에 두고, 나머지는 여기서 읽는다
resource "aws_ssm_parameter" "deploy" {
  for_each = {
    instance_id    = aws_instance.app.id
    release_bucket = aws_s3_bucket.releases.id
    domain         = var.domain # 배포 후 외부 확인 (CF → nginx → 앱)
  }
  name  = "/${var.project}/deploy/${each.key}"
  type  = "String"
  value = each.value
}

# 프론트 빌드용 (frontend/.env.production). 번들에 박혀 브라우저에 보이는 값이라 비밀이 아니다.
# OAuth 공개 키는 콘솔에서 같은 경로에 String 으로 넣는다:
#   /<project>/frontend/VITE_APP_PUBLIC_KAKAO_REST_API_KEY · VITE_APP_PUBLIC_GOOGLE_CLIENT_ID
resource "aws_ssm_parameter" "frontend" {
  for_each = {
    VITE_APP_PUBLIC_BASE_URL            = "https://${var.domain}"
    VITE_APP_PUBLIC_KAKAO_REDIRECT_URI  = local.backend_env.prod_kakao_redirect_uri
    VITE_APP_PUBLIC_GOOGLE_REDIRECT_URI = local.backend_env.prod_google_redirect_uri
  }
  name  = "/${var.project}/frontend/${each.key}"
  type  = "String"
  value = each.value
}
