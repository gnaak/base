output "instance_id" {
  value = aws_instance.app.id
}

output "public_ip" {
  description = "Cloudflare DNS 가 가리킬 주소"
  value       = aws_eip.app.public_ip
}

output "db_host" {
  description = "비번은 SSM /<project>/backend/prod_mysql_password"
  value       = aws_db_instance.db.address
}

output "release_bucket" {
  description = "CI 가 빌드 묶음을 올리는 곳"
  value       = aws_s3_bucket.releases.id
}

output "alb_dns_name" {
  description = "edge = \"aws\" + manage_dns = false 일 때 영역 관리자에게 넘길 A 별칭 대상"
  value       = local.alb_dns_name
}

output "alb_zone_id" {
  description = "A 별칭 대상(ALB)의 호스팅 영역 ID"
  value       = local.alb_zone_id
}

output "target_group_arn" {
  description = "공용 ALB 에 규칙을 관리자가 넣을 때 넘길 대상 그룹 (host = domain → forward)"
  value       = one(aws_lb_target_group.app[*].arn)
}

output "iam_for_admin" {
  description = "manage_iam = false 일 때 계정 관리자에게 넘길 역할 정의 (이름 · 신뢰 정책 · 인라인 정책 · 관리형 정책). 배포 키에는 iam:PassRole(app 역할)만"
  value = var.manage_iam ? null : {
    (local.app_role_name) = {
      instance_profile = local.app_role_name
      trust_policy     = local.app_role_trust
      inline_policy    = { "read-own-config" = local.app_role_policy }
      managed_policies = [local.app_role_managed_policy]
    }
    (local.deploy_role_name) = {
      trust_policy     = local.deploy_role_trust
      inline_policy    = { deploy = local.deploy_role_policy }
      managed_policies = []
    }
  }
}

output "deploy_target" {
  description = "CI 의 배포 대상 — 이 세 줄을 .github/deploy-target.env 에 그대로 저장해 커밋한다 (비밀 아님). 저장소 Variables 에 같은 이름을 넣으면 그 값이 우선한다"
  value       = <<-EOT
    AWS_DEPLOY_ROLE_ARN=${coalesce(one(aws_iam_role.deploy[*].arn), "arn:aws:iam::${var.aws_account_id}:role/${local.deploy_role_name}")}
    AWS_REGION=${data.aws_region.current.region}
    APP_PROJECT=${var.project}
  EOT
}

output "ssm_connect" {
  description = "서버 접속 (AWS CLI + Session Manager 플러그인 필요. 콘솔 EC2 → 연결 → Session Manager 도 된다)"
  value       = "aws ssm start-session --target ${aws_instance.app.id} --region ${data.aws_region.current.region}"
}
