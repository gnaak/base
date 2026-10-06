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

output "github_variables" {
  description = "첫 줄 주소(저장소 Settings → Secrets and variables → Actions → Variables)에서 New repository variable 로 세 개를 넣는다 (비밀 아님)"
  value       = <<-EOT
    https://github.com/${var.github_repo}/settings/variables/actions
    AWS_DEPLOY_ROLE_ARN = ${aws_iam_role.deploy.arn}
    AWS_REGION          = ${data.aws_region.current.region}
    APP_PROJECT         = ${var.project}
  EOT
}

output "ssm_connect" {
  description = "서버 접속 (AWS CLI + Session Manager 플러그인 필요. 콘솔 EC2 → 연결 → Session Manager 도 된다)"
  value       = "aws ssm start-session --target ${aws_instance.app.id} --region ${data.aws_region.current.region}"
}
