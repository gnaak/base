# edge = "aws" (Route 53 · ALB · ACM)

원문: `infra/README.md` 맨 위 앞단 비교(언제 고르나 · 비용) · 1-②(사람이 할 것) · 4절(회사 공용 ALB) · 5절(고객사 계정), `infra/aws_edge.tf`.

## 무엇이 만들어지나

| 것 | 메모 |
| --- | --- |
| ACM 인증서 + DNS 검증 레코드 | **네임서버가 Route 53 으로 넘어가기 전에 apply 하면 검증이 안 끝나 한참 멈췄다가 실패**한다 — `nslookup -type=NS <도메인>` 에 AWS 네임서버가 보인 **뒤에** apply |
| ALB 80 리스너 | 443 으로 301 — HTTP→HTTPS 리다이렉트가 여기 있다 |
| ALB 443 리스너 | `ELBSecurityPolicy-TLS13-1-2-2021-06` (TLS 1.2+) |
| 대상 그룹 → EC2:443 | 헬스체크 `/api/health` 200. ALB→서버는 HTTPS(자체 서명, ALB 는 검증 안 함) |
| Route 53 A(별칭) → ALB | |
| 방문자 실제 IP | `deploy.sh` 가 `edge-realip.conf` 에 VPC 대역 + `X-Forwarded-For` + **`CF-Connecting-IP` 덮어쓰기** — 지우지 말 것 (SKILL.md "함정") |

CF 토큰은 필요 없다 (`infra/.env` 의 `CLOUDFLARE_API_TOKEN` 비워도 된다).

## 자주 묻는 것

- 503 · 502 / 504 · ACM 검증에서 멈춤 — `troubleshoot.md` 3 · 5. 503 은 첫 배포 전이면 정상(앱이 아직 없다)
- **cloudflare 로 바꿀 때** — `edge = "cloudflare"` → apply(네임서버를 CF 로) → 재배포. `deploy.sh` 가 real IP 설정을 CF 목록으로 바꾼다
