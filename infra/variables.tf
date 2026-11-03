variable "project" {
  description = "리소스 이름 접두사. state 버킷 이름에도 들어간다"
  type        = string

  validation {
    # S3 버킷 규칙(소문자·숫자·하이픈, 63자) — 뒤에 `-tfstate-<계정ID>` 21자가 붙는다
    condition     = can(regex("^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$", var.project))
    error_message = "project 는 소문자·숫자·하이픈 3~42자여야 합니다."
  }
}

variable "aws_account_id" {
  description = "이 프로젝트가 쓰는 AWS 계정. 키가 다른 계정 것이면 plan 단계에서 멈춘다"
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id 는 숫자 12자리입니다 (콘솔 우측 상단)."
  }
}

variable "domain" {
  description = "서비스 도메인 (스킴 없이). CORS·쿠키(prod_domain)·nginx server_name·OAuth 리다이렉트가 여기서 나온다"
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9-]+\\.)+[a-z]{2,}$", var.domain))
    error_message = "domain 은 example.com 처럼 적습니다 (https:// · 끝의 / 없이)."
  }
}

variable "edge" {
  description = <<-EOT
    앞단(DNS·TLS)을 누가 맡는가.
      cloudflare — CF DNS · CF Origin 인증서 · Full (strict). 무료. 서버 IP 숨김 · DDoS 방어 · 캐시
      aws        — Route 53 · ALB · ACM. ALB 비용(월 2~3만 원). 서버를 여러 대로 늘릴 때 그대로 쓴다
  EOT
  type        = string
  default     = "cloudflare"

  validation {
    condition     = contains(["cloudflare", "aws"], var.edge)
    error_message = "edge 는 \"cloudflare\" 또는 \"aws\" 입니다."
  }
}

variable "dns_zone" {
  description = "DNS 존(CF Zone / Route 53 호스팅 영역). domain 이 서브도메인(app.example.com)일 때만 적는다 (example.com)"
  type        = string
  default     = null
}

variable "manage_dns" {
  description = "edge = \"aws\" 에서 Route 53 기록(A 별칭)을 Terraform 이 만드는가. 영역을 다른 팀이 관리하면 false — output 의 alb_dns_name · alb_zone_id 로 넣어 달라고 한다"
  type        = bool
  default     = true

  validation {
    # 새 ACM 인증서는 Route 53 에 검증 기록을 넣어야 발급된다
    condition     = var.manage_dns || var.acm_certificate_arn != null || var.shared_alb_listener_arn != null || var.edge != "aws"
    error_message = "manage_dns = false 면 acm_certificate_arn(기존 인증서)이나 shared_alb_listener_arn(공용 ALB)을 같이 적습니다."
  }
}

variable "shared_alb_listener_arn" {
  description = "edge = \"aws\" 에서 ALB 를 만들지 않고 붙을 공용 ALB 의 HTTPS(443) 리스너 ARN. 그 리스너에 이 도메인의 인증서가 있어야 하고, 80→443 은 공용 ALB 가 한다"
  type        = string
  default     = null

  validation {
    condition     = var.shared_alb_listener_arn == null || can(regex("^arn:aws:elasticloadbalancing:[a-z0-9-]+:[0-9]{12}:listener/app/", var.shared_alb_listener_arn))
    error_message = "shared_alb_listener_arn 은 arn:aws:elasticloadbalancing:<리전>:<계정>:listener/app/… 꼴입니다."
  }
}

variable "shared_alb_rule_priority" {
  description = "공용 ALB 에 호스트 규칙을 Terraform 이 넣을 때의 우선순위(다른 규칙과 겹치지 않게). 비우면 ALB 관리자가 넣는다 — output target_group_arn 을 넘긴다"
  type        = number
  default     = null
}

variable "acm_certificate_arn" {
  description = "edge = \"aws\" 에서 ALB 를 만들 때 붙일 기존 ACM 인증서(같은 리전, 예: *.example.com 와일드카드). 비우면 새로 발급한다. 공용 ALB 면 쓰지 않는다"
  type        = string
  default     = null

  validation {
    condition     = var.acm_certificate_arn == null || can(regex("^arn:aws:acm:[a-z0-9-]+:[0-9]{12}:certificate/", var.acm_certificate_arn))
    error_message = "acm_certificate_arn 은 arn:aws:acm:<리전>:<계정>:certificate/… 꼴입니다."
  }
}

variable "github_repo" {
  description = "배포 권한을 줄 저장소 (owner/name). 이 저장소의 main 브랜치 워크플로만 배포할 수 있다"
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repo))
    error_message = "github_repo 는 owner/name 형식입니다 (예: myteam/myapp)."
  }
}

variable "github_owner_id" {
  description = "GitHub 조직/사용자 숫자 ID. 조직이 OIDC sub 를 ID 꼴(repo:owner@ID/name@ID:…)로 보내면 github_repo_id 와 같이 적는다"
  type        = number
  default     = null
}

variable "github_repo_id" {
  description = "GitHub 저장소 숫자 ID (github_owner_id 참고). 배포가 'Not authorized to perform sts:AssumeRoleWithWebIdentity' 로 막히면 CloudTrail 의 sub 에서 확인"
  type        = number
  default     = null
}

variable "tags" {
  description = "모든 자원에 더 붙일 태그 (회사 규칙 — 예: { owner = \"gnaak\", env = \"prod\" }). Project · ManagedBy 는 항상 붙는다"
  type        = map(string)
  default     = {}
}

variable "manage_iam" {
  description = "IAM 역할(<project>-app · <project>-deploy)을 Terraform 이 만드는가. 배포 키에 iam:CreateRole 이 아예 없으면 false — output iam_for_admin 의 정의대로 계정 관리자가 만들고, 배포 키엔 iam:PassRole(<project>-app)만 있으면 된다. 경계를 달 때만 허용되면 true + iam_permissions_boundary"
  type        = bool
  default     = true
}

variable "iam_permissions_boundary" {
  description = "Terraform 이 만드는 IAM 역할에 달 권한 경계(정책 ARN). 계정이 '경계를 달 때만 역할 생성'을 허용하면 그 정책을 적는다"
  type        = string
  default     = null
}

variable "create_github_oidc_provider" {
  description = "GitHub OIDC 공급자는 계정당 하나다. 이 계정에 이미 있으면(다른 프로젝트가 만들었으면) false"
  type        = bool
  default     = true
}

variable "instance_type" {
  description = "앱 + nginx + Redis 가 한 대에 올라간다 (빌드는 CI 가 한다). Graviton(t4g 등)이면 arm64 이미지를 고른다 (main.tf). ⚠️ 이미 떠 있는 서버는 t3 ↔ t4g 를 바꾸지 않는다 — 이미지(ami)는 그대로라 CPU 종류가 달라져 부팅하지 못한다. t3 로 띄운 프로젝트는 terraform.tfvars 에 instance_type = \"t3.small\""
  type        = string
  default     = "t4g.small"
}

variable "ssh_allowed_cidrs" {
  description = "SSH(22)를 열어 줄 IP 대역 (예: [\"1.2.3.4/32\"]). 비우면 22 는 닫히고 SSM(Session Manager)으로만 들어간다. 키 로그인만 된다"
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for c in var.ssh_allowed_cidrs : can(cidrhost(c, 0)) && c != "0.0.0.0/0"])
    error_message = "ssh_allowed_cidrs 는 CIDR 형식(1.2.3.4/32)이고, 0.0.0.0/0(전 세계)은 안 됩니다."
  }
}

variable "ssh_public_key" {
  description = "SSH 공개키 한 줄 (ssh-rsa … / ssh-ed25519 …). 배포할 때마다 서버 ubuntu 의 authorized_keys 의 base 블록을 이 값으로 다시 쓴다 — 바꾸면 옛 키는 다음 배포 때 빠지고, 비우면 블록이 지워진다 (블록 밖 키 · 서버는 그대로). 개인키는 infra/.ssh/ (커밋 안 함)"
  type        = string
  default     = ""
}

variable "volume_size" {
  description = "루트 디스크(GB). 로그 14일 + 업로드(media/)가 여기 쌓인다"
  type        = number
  default     = 20
}

variable "db_instance_class" {
  description = "RDS 크기. micro(1GB)로 시작해서 부족하면 올린다 — 올릴 때 수 분 끊긴다"
  type        = string
  default     = "db.t4g.micro"
}

variable "db_name" {
  description = "RDS 안의 데이터베이스 이름 (backend/.env 의 prod_mysql_db)"
  type        = string
  default     = "app"

  validation {
    condition     = can(regex("^[a-zA-Z][a-zA-Z0-9_]{0,63}$", var.db_name))
    error_message = "db_name 은 영문으로 시작하고 영문·숫자·밑줄만 됩니다 (하이픈 불가)."
  }
}
