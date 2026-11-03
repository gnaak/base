# edge 스위치 검사 — AWS·Cloudflare 에 붙지 않고(mock) 두 방식의 plan 이 서는지,
# 리소스가 맞게 갈리는지 본다. 키가 필요 없다.
#
#   ./infra/.bin/<버전>/terraform -chdir=infra init -backend=false
#   ./infra/.bin/<버전>/terraform -chdir=infra test
#
# ⚠️ 실제 API 동작(권한·검증·요금)은 못 본다. 그건 첫 apply 가 본다.

variables {
  project        = "tst"
  aws_account_id = "123456789012"
  domain         = "example.com"
  github_repo    = "owner/repo"
  # 프로젝트의 terraform.tfvars(커밋됨)에 적은 실제 SSH 값이 테스트에 섞이지 않게 기본(닫힘)으로 고정한다
  ssh_allowed_cidrs = []
  ssh_public_key    = ""
  # 같은 이유로 DNS · 인증서 · OIDC 도 기본값으로
  dns_zone                    = null
  manage_dns                  = true
  acm_certificate_arn         = null
  shared_alb_listener_arn     = null
  shared_alb_rule_priority    = null
  create_github_oidc_provider = true
  instance_type               = "t3.small"
  manage_iam                  = true
  iam_permissions_boundary    = null
}

mock_provider "aws" {
  override_during = plan

  mock_data "aws_region" {
    defaults = { region = "ap-northeast-2" }
  }
  mock_data "aws_vpc" {
    defaults = { id = "vpc-1", cidr_block = "172.31.0.0/16" }
  }
  mock_data "aws_subnet" {
    defaults = { id = "subnet-a", availability_zone = "ap-northeast-2a" }
  }
  mock_data "aws_subnets" {
    defaults = { ids = ["subnet-a", "subnet-b"] }
  }
  mock_data "aws_ami" {
    defaults = { id = "ami-1" }
  }
  mock_data "aws_route53_zone" {
    defaults = { zone_id = "Z1" }
  }
  mock_data "aws_lb_listener" {
    defaults = { load_balancer_arn = "arn:aws:elasticloadbalancing:ap-northeast-2:123456789012:loadbalancer/app/shared/1" }
  }
  mock_data "aws_lb" {
    defaults = { dns_name = "shared-1.ap-northeast-2.elb.amazonaws.com", zone_id = "ZALB", security_groups = ["sg-shared"] }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::tst-releases-123456789012" }
  }
  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:ap-northeast-2:123456789012:certificate/1"
      domain_validation_options = [{
        domain_name           = "example.com"
        resource_record_name  = "_x.example.com."
        resource_record_type  = "CNAME"
        resource_record_value = "_y.acm-validations.aws."
      }]
    }
  }
}

mock_provider "http" {
  override_during = plan
  mock_data "http" {
    defaults = {
      status_code   = 200
      response_body = "{\"result\":{\"ipv4_cidrs\":[\"173.245.48.0/20\"],\"ipv6_cidrs\":[\"2400:cb00::/32\"]}}"
    }
  }
}

mock_provider "cloudflare" {
  override_during = plan
  mock_data "cloudflare_zone" {
    defaults = { id = "zone-1" }
  }
}

mock_provider "tls" {
  override_during = plan
}

mock_provider "random" {
  override_during = plan
}

run "cloudflare" {
  command = plan

  variables {
    edge = "cloudflare"
  }

  assert {
    condition     = length(cloudflare_dns_record.app) == 1 && length(cloudflare_origin_ca_certificate.origin) == 1
    error_message = "cloudflare: DNS 레코드·Origin 인증서가 있어야 한다"
  }
  assert {
    condition     = length(aws_lb.edge) == 0 && length(aws_route53_record.app) == 0 && length(aws_acm_certificate.edge) == 0
    error_message = "cloudflare: ALB·Route 53·ACM 이 없어야 한다"
  }
  assert {
    condition     = length(aws_security_group.app.ingress) == 1 && tolist(one(aws_security_group.app.ingress).cidr_blocks) == tolist(["173.245.48.0/20"])
    error_message = "cloudflare: 서버 443 은 CF IP 만"
  }
  assert {
    condition     = aws_ssm_parameter.server["edge"].value == "cloudflare"
    error_message = "cloudflare: deploy.sh 가 읽는 edge 값"
  }
}

run "aws" {
  command = plan

  variables {
    edge = "aws"
  }

  assert {
    condition     = length(cloudflare_dns_record.app) == 0 && length(data.cloudflare_zone.site) == 0 && length(data.http.cloudflare_ips) == 0
    error_message = "aws: Cloudflare 리소스·조회가 없어야 한다"
  }
  assert {
    condition     = length(aws_lb.edge) == 1 && length(aws_route53_record.app) == 1 && length(aws_acm_certificate_validation.edge) == 1
    error_message = "aws: ALB·Route 53·ACM 이 있어야 한다"
  }
  assert {
    condition     = aws_lb_listener.http[0].default_action[0].redirect[0].status_code == "HTTP_301"
    error_message = "aws: 80 은 https 로 301 (없으면 Secure 쿠키가 안 잡힌다)"
  }
  assert {
    condition     = aws_lb_target_group.app[0].protocol == "HTTPS" && aws_lb_target_group.app[0].health_check[0].path == "/api/health"
    error_message = "aws: ALB→서버는 HTTPS 443, 헬스체크는 /api/health"
  }
  assert {
    condition     = length(aws_security_group.app.ingress) == 1 && length(coalesce(one(aws_security_group.app.ingress).cidr_blocks, [])) == 0 && length(one(aws_security_group.app.ingress).security_groups) == 1
    error_message = "aws: 서버 443 은 ALB 보안그룹에서만 (인터넷 대역 없이)"
  }
  assert {
    condition     = aws_lb.edge[0].idle_timeout == 3600
    error_message = "aws: WebSocket 이 60초에 끊기지 않게"
  }
  assert {
    condition     = aws_ssm_parameter.server["edge"].value == "aws" && aws_ssm_parameter.server["vpc_cidr"].value == "172.31.0.0/16"
    error_message = "aws: deploy.sh 가 real_ip 에 쓸 값"
  }
}

# 공용 영역을 다른 팀이 관리 — Route 53 · 새 ACM 없이 기존 인증서로 ALB 만
run "aws_external_dns" {
  command = plan

  variables {
    edge                = "aws"
    manage_dns          = false
    acm_certificate_arn = "arn:aws:acm:ap-northeast-2:123456789012:certificate/wild"
  }

  assert {
    condition     = length(data.aws_route53_zone.site) == 0 && length(aws_route53_record.app) == 0 && length(aws_route53_record.acm_validation) == 0
    error_message = "aws_external_dns: Route 53 조회·기록이 없어야 한다 (배포 키에 권한이 없다)"
  }
  assert {
    condition     = length(aws_acm_certificate.edge) == 0 && length(aws_acm_certificate_validation.edge) == 0
    error_message = "aws_external_dns: 새 인증서를 만들지 않는다"
  }
  assert {
    condition     = aws_lb_listener.https[0].certificate_arn == "arn:aws:acm:ap-northeast-2:123456789012:certificate/wild"
    error_message = "aws_external_dns: 443 리스너가 기존 인증서를 쓴다"
  }
}

# 공용 ALB — ALB · 리스너 · 인증서 없이 대상 그룹만, 서버 443 은 공용 ALB 보안그룹에서만
run "aws_shared_alb" {
  command = plan

  variables {
    edge                    = "aws"
    manage_dns              = false
    shared_alb_listener_arn = "arn:aws:elasticloadbalancing:ap-northeast-2:123456789012:listener/app/shared/1/2"
  }

  assert {
    condition     = length(aws_lb.edge) == 0 && length(aws_lb_listener.http) == 0 && length(aws_lb_listener.https) == 0 && length(aws_security_group.alb) == 0
    error_message = "aws_shared_alb: ALB · 리스너 · ALB 보안그룹을 만들지 않는다"
  }
  assert {
    condition     = length(aws_acm_certificate.edge) == 0 && length(aws_route53_record.app) == 0
    error_message = "aws_shared_alb: 인증서 · DNS 를 만들지 않는다"
  }
  assert {
    condition     = length(aws_lb_target_group.app) == 1 && length(aws_lb_target_group_attachment.app) == 1
    error_message = "aws_shared_alb: 대상 그룹에 서버를 붙인다"
  }
  assert {
    condition     = length(aws_lb_listener_rule.shared) == 0
    error_message = "aws_shared_alb: 우선순위가 없으면 규칙은 ALB 관리자가 넣는다"
  }
  assert {
    condition     = length(aws_security_group.app.ingress) == 1 && tolist(one(aws_security_group.app.ingress).security_groups) == tolist(["sg-shared"])
    error_message = "aws_shared_alb: 서버 443 은 공용 ALB 보안그룹에서만"
  }
  assert {
    condition     = output.alb_dns_name == "shared-1.ap-northeast-2.elb.amazonaws.com" && output.alb_zone_id == "ZALB"
    error_message = "aws_shared_alb: DNS 요청에 넘길 값은 공용 ALB 의 것"
  }
}

run "aws_shared_alb_rule" {
  command = plan

  variables {
    edge                     = "aws"
    manage_dns               = false
    shared_alb_listener_arn  = "arn:aws:elasticloadbalancing:ap-northeast-2:123456789012:listener/app/shared/1/2"
    shared_alb_rule_priority = 50
  }

  assert {
    condition     = aws_lb_listener_rule.shared[0].priority == 50 && tolist(aws_lb_listener_rule.shared[0].condition)[0].host_header[0].values == toset(["example.com"])
    error_message = "aws_shared_alb_rule: 이 도메인 → 대상 그룹 규칙을 넣는다"
  }
}

run "aws_external_dns_needs_cert" {
  command = plan

  variables {
    edge       = "aws"
    manage_dns = false
  }

  expect_failures = [var.manage_dns]
}

# SSH — 적은 IP 에만 22 를 열고, 443(ALB) 규칙은 그대로 남아야 한다. 키는 SSM 으로만 (값이 없으면 파라미터도 없다)
run "ssh" {
  command = plan

  variables {
    edge              = "aws"
    ssh_allowed_cidrs = ["203.0.113.7/32"]
    ssh_public_key    = "ssh-ed25519 AAAATEST test"
  }

  assert {
    condition     = length([for r in aws_security_group.app.ingress : r if r.from_port == 22 && r.to_port == 22 && tolist(r.cidr_blocks) == tolist(["203.0.113.7/32"])]) == 1
    error_message = "ssh: 22 는 적은 IP 에만 열린다"
  }
  assert {
    condition     = length([for r in aws_security_group.app.ingress : r if r.from_port == 443 && length(r.security_groups) == 1]) == 1
    error_message = "ssh: 22 를 열어도 443 은 ALB 보안그룹에서만"
  }
  assert {
    condition     = aws_ssm_parameter.server["ssh_public_key"].value == "ssh-ed25519 AAAATEST test"
    error_message = "ssh: 공개키가 SSM /<project>/server/ssh_public_key 로 간다"
  }
}

# 배포 키에 iam:CreateRole 이 없을 때 — 역할은 관리자가 만들고, 서버는 그 이름의 프로필을 쓴다
run "iam_external" {
  command = plan

  variables {
    manage_iam = false
  }

  assert {
    condition     = length(aws_iam_role.app) == 0 && length(aws_iam_role.deploy) == 0 && length(aws_iam_instance_profile.app) == 0 && length(aws_iam_role_policy.app) == 0 && length(aws_iam_role_policy.deploy) == 0 && length(aws_iam_role_policy_attachment.ssm_core) == 0
    error_message = "iam_external: IAM 을 만들지 않는다"
  }
  assert {
    condition     = aws_instance.app.iam_instance_profile == "tst-app"
    error_message = "iam_external: 서버는 관리자가 만든 tst-app 프로필을 쓴다"
  }
  assert {
    condition     = strcontains(output.deploy_target, "AWS_DEPLOY_ROLE_ARN=arn:aws:iam::123456789012:role/tst-deploy")
    error_message = "iam_external: 배포 대상은 관리자가 만든 tst-deploy 역할"
  }
  assert {
    condition     = strcontains(output.iam_for_admin["tst-deploy"].inline_policy.deploy, "\"ssm:resourceTag/Project\":\"tst\"")
    error_message = "iam_external: 서버 ARN 을 모르니 SendCommand 는 Project 태그로 고른다"
  }
}

run "iam_managed" {
  command = plan

  assert {
    condition     = length(aws_iam_role.app) == 1 && length(aws_iam_role.deploy) == 1 && output.iam_for_admin == null
    error_message = "iam_managed: 기본은 Terraform 이 역할을 만든다"
  }
  assert {
    condition     = aws_iam_role.app[0].permissions_boundary == null && aws_iam_role.deploy[0].permissions_boundary == null
    error_message = "iam_managed: 경계를 적지 않으면 달지 않는다"
  }
}

# 계정이 "경계를 달 때만 역할 생성"을 허용할 때 — 두 역할 모두에 단다
run "iam_boundary" {
  command = plan

  variables {
    iam_permissions_boundary = "arn:aws:iam::123456789012:policy/deploy-boundary"
  }

  assert {
    condition     = aws_iam_role.app[0].permissions_boundary == "arn:aws:iam::123456789012:policy/deploy-boundary" && aws_iam_role.deploy[0].permissions_boundary == "arn:aws:iam::123456789012:policy/deploy-boundary"
    error_message = "iam_boundary: app · deploy 역할 모두 경계를 단다"
  }
}

# Graviton 이면 arm64 이미지, 아니면 amd64 (GPU g5 · 인텔 m7i 같은 이름에 속지 않게)
run "ami_arch" {
  command = plan

  assert {
    condition     = local.ami_arch == "amd64"
    error_message = "ami_arch: t3.small 은 amd64"
  }
}

run "ami_arch_graviton" {
  command = plan

  variables {
    instance_type = "t4g.small"
  }

  assert {
    condition     = local.ami_arch == "arm64" && strcontains(one(one(data.aws_ami.ubuntu.filter).values), "-arm64-")
    error_message = "ami_arch_graviton: t4g.small 은 arm64 이미지"
  }
}

run "cpu_credits_standard" {
  command = plan

  assert {
    condition     = one(aws_instance.app.credit_specification).cpu_credits == "standard"
    error_message = "cpu_credits_standard: T 계열은 standard (unlimited 는 넘긴 만큼 요금이 붙는다)"
  }
}

run "cpu_credits_not_burstable" {
  command = plan

  variables {
    instance_type = "m7g.large"
  }

  assert {
    condition     = length(aws_instance.app.credit_specification) == 0
    error_message = "cpu_credits_not_burstable: T 계열이 아니면 크레딧 설정을 넣지 않는다"
  }
}

run "ssh_closed" {
  command = plan

  assert {
    condition     = length([for r in aws_security_group.app.ingress : r if r.from_port == 22]) == 0
    error_message = "ssh_closed: 기본은 22 가 닫혀 있다"
  }
  assert {
    condition     = !contains(keys(aws_ssm_parameter.server), "ssh_public_key")
    error_message = "ssh_closed: 키가 없으면 SSM 파라미터도 없다"
  }
}
