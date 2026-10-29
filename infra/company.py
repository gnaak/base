"""회사 공용 자원에 배포할 때 — 회사 값을 이 PC 에 한 번 저장해 두고, 회사 프로젝트마다 채운다.

    uv run --no-project --with boto3 python infra/company.py save
        지금 프로젝트의 회사 값을 PC 에 저장
    uv run --no-project --with boto3 python infra/company.py fill --domain app.example.com
        PC 값으로 infra/.env · terraform.tfvars 채우기
    uv run --no-project --with boto3 python infra/company.py priority
        공용 ALB 규칙 번호만 다시 고르기

- PC 파일은 `~/.base/company.env` (BASE_COMPANY_ENV 로 바꿀 수 있다). AWS 키가 들어 있어 저장소에 두지 않는다
  — 팀즈 주소를 두는 `~/.base/local.env` 와 같은 자리
- 담는 것: AWS 키 · 리전 · 계정 · 회사 DNS 영역 · 공용 ALB 의 443 리스너 · 서버 종류 ·
  GitHub 배포 권한(OIDC)이 이미 있는지 · IAM 권한 경계 · 회사 태그(owner · env 등)
- 저장소마다 다른 값(project · github_repo · 조직 저장소의 github_owner_id · github_repo_id)은 담지 않는다
- 상태 저장소(state 버킷)는 담지 않는다 — 프로젝트마다 `tf.ps1 bootstrap` 이 따로 만든다
- fill 은 공용 ALB 리스너의 규칙(호스트 → 대상 그룹)을 읽어 이 도메인의 우선순위를 고른다
  — 이미 있으면 그 번호, 없으면 10 단위 다음 빈 번호.
  규칙이 없으면 공용 ALB 가 404 를 준다 (DNS 가 와일드카드여도)
- 비밀값은 화면에 찍지 않는다 (있다 · 없다만)
"""

import argparse
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INFRA_ENV = ROOT / "infra" / ".env"
TFVARS = ROOT / "infra" / "terraform.tfvars"
COMPANY_ENV = Path(os.environ.get("BASE_COMPANY_ENV") or Path.home() / ".base" / "company.env")

AWS_KEYS = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION"]
# 회사 값 → terraform.tfvars (문자열은 따옴표, 참 · 거짓은 그대로)
TF_KEYS = {
    "aws_account_id": str,
    "dns_zone": str,
    "shared_alb_listener_arn": str,
    "instance_type": str,
    "create_github_oidc_provider": bool,
    "iam_permissions_boundary": str,  # 회사 계정이 "경계를 달 때만 역할 생성" 을 허용할 때
}
TAG_PREFIX = "tags_"  # 회사 태그(tags = { owner = …, env = … })는 PC 파일에 tags_owner=… 처럼 한 줄씩
STEP = 10
TAGS_BLOCK = re.compile(r"^[ \t]*tags[ \t]*=[ \t]*\{([^}]*)\}", re.MULTILINE)


def read_env(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def read_tfvars() -> dict[str, str]:
    """맨 위 키만 (tags 묶음 안의 줄은 read_tags)"""
    if not TFVARS.exists():
        return {}
    text = TAGS_BLOCK.sub("", TFVARS.read_text(encoding="utf-8"))
    out = {}
    for m in re.finditer(r'^\s*([a-z_]+)\s*=\s*(?:"([^"]*)"|(\S+))', text, re.MULTILINE):
        out[m.group(1)] = m.group(2) if m.group(2) is not None else m.group(3)
    return out


def read_tags() -> dict[str, str]:
    m = TAGS_BLOCK.search(TFVARS.read_text(encoding="utf-8")) if TFVARS.exists() else None
    return dict(re.findall(r'([A-Za-z_][\w-]*)\s*=\s*"([^"]*)"', m.group(1))) if m else {}


def set_tfvars(values: dict[str, object]) -> None:
    """키가 있으면 그 줄을 바꾸고(주석 처리된 줄도), 없으면 끝에 붙인다. 묶음(dict)은 tags = { … } 한 줄로"""
    text = TFVARS.read_text(encoding="utf-8") if TFVARS.exists() else ""
    for key, value in values.items():
        if isinstance(value, dict):
            inner = ", ".join(f'{k} = "{v}"' for k, v in value.items())
            line = f"{key} = {{ {inner} }}"
            if key == "tags" and TAGS_BLOCK.search(text):
                text = TAGS_BLOCK.sub(line, text, count=1)
                continue
        else:
            lit = (
                ("true" if value else "false")
                if isinstance(value, bool)
                else str(value)
                if isinstance(value, int)
                else f'"{value}"'
            )
            line = f"{key} = {lit}"
        pat = re.compile(rf"^[ \t]*#?[ \t]*{key}[ \t]*=.*$", re.MULTILINE)
        text = (
            pat.sub(line, text, count=1)
            if pat.search(text)
            else text.rstrip("\n") + ("\n" if text else "") + line + "\n"
        )
    TFVARS.write_text(text, encoding="utf-8")


def session(env: dict[str, str]):
    import boto3  # uv run --with boto3

    return boto3.Session(
        aws_access_key_id=env["AWS_ACCESS_KEY_ID"],
        aws_secret_access_key=env["AWS_SECRET_ACCESS_KEY"],
        region_name=env.get("AWS_REGION") or "ap-northeast-2",
    )


def pick_priority(env: dict[str, str], listener: str, domain: str) -> int | None:
    """이 도메인 규칙이 있으면 그 번호, 없으면 10 단위 다음 빈 번호. 읽기 권한이 없으면 None"""
    elb = session(env).client("elbv2")
    try:
        rules = elb.describe_rules(ListenerArn=listener)["Rules"]
    except Exception as e:  # noqa: BLE001 — 권한 · 주소 오류를 사람 말로
        print(f"✗ 공용 ALB 규칙을 읽지 못했다 ({type(e).__name__}) — 우선순위는 ALB 관리자에게 받는다")
        return None
    used = []
    for r in rules:
        if r["Priority"] == "default":
            continue
        hosts = [
            v
            for c in r["Conditions"]
            if c["Field"] == "host-header"
            for v in c.get("HostHeaderConfig", {}).get("Values", c.get("Values", []))
        ]
        if domain in hosts:
            print(f"  {domain} 규칙이 이미 있다 — 우선순위 {r['Priority']}")
            return int(r["Priority"])
        used.append(int(r["Priority"]))
        print(f"  {int(r['Priority']):>5}  {', '.join(hosts) or '(호스트 조건 없음)'}")
    nxt = (max(used, default=0) // STEP + 1) * STEP
    while nxt in used:
        nxt += STEP
    print(f"  → {domain} 는 {nxt} (비어 있는 다음 번호)")
    return nxt


def cmd_save() -> int:
    env, tf = read_env(INFRA_ENV), read_tfvars()
    missing = [k for k in AWS_KEYS[:2] if not env.get(k)] + [
        k for k in ("aws_account_id", "shared_alb_listener_arn") if not tf.get(k)
    ]
    if missing:
        print(f"✗ 저장할 값이 없다: {', '.join(missing)} — 회사 공용 ALB 로 배포한 프로젝트에서 돌린다")
        return 1
    lines = [
        "# 회사 배포 값 — infra/company.py fill 이 회사 프로젝트의 infra/.env · terraform.tfvars 를",
        "# 이걸로 채운다. AWS 키가 있어 저장소에 넣지 않는다",
    ]
    lines += [f"{k}={env[k]}" for k in AWS_KEYS if env.get(k)]
    lines += [f"{k}={tf[k]}" for k in TF_KEYS if tf.get(k) is not None]
    tags = read_tags()
    lines += [f"{TAG_PREFIX}{k}={v}" for k, v in tags.items()]
    COMPANY_ENV.parent.mkdir(parents=True, exist_ok=True)
    COMPANY_ENV.write_text("\n".join(lines) + "\n", encoding="utf-8")
    saved = [k for k in TF_KEYS if tf.get(k) is not None] + ([f"태그({', '.join(tags)})"] if tags else [])
    print(f"✓ {COMPANY_ENV} 에 저장했다 — AWS 키(있음) · " + " · ".join(saved))
    return 0


def cmd_fill(domain: str) -> int:
    company = read_env(COMPANY_ENV)
    if not company.get("AWS_ACCESS_KEY_ID") or not company.get("shared_alb_listener_arn"):
        print(
            f"✗ {COMPANY_ENV} 가 없거나 비었다 — 회사 프로젝트 하나를 배포한 뒤 그 폴더에서 company.py save"
        )
        return 1
    zone = company.get("dns_zone", "")
    if zone and not (domain == zone or domain.endswith("." + zone)):
        print(f"✗ {domain} 은 회사 영역({zone}) 이 아니다 — 고객사 도메인은 그 고객사 AWS 에 따로 배포한다")
        return 1
    if zone and domain.count(".") > zone.count(".") + 1:
        print(f"✗ {domain} 은 *.{zone} 와일드카드 인증서가 덮지 못한다 (한 단계 아래만) — app.{zone} 처럼")
        return 1

    env = read_env(INFRA_ENV)
    if not env.get("AWS_ACCESS_KEY_ID"):  # 이미 적힌 키는 두고, 없으면 회사 키로
        keep = (
            [
                line
                for line in INFRA_ENV.read_text(encoding="utf-8-sig").splitlines()
                if line.split("=", 1)[0].strip() not in AWS_KEYS
            ]
            if INFRA_ENV.exists()
            else []
        )
        INFRA_ENV.write_text(
            "\n".join([*keep, *(f"{k}={company[k]}" for k in AWS_KEYS if company.get(k))]) + "\n",
            encoding="utf-8",
        )
        print("✓ infra/.env — 회사 AWS 키를 넣었다")
        env = read_env(INFRA_ENV)
    else:
        print("· infra/.env — AWS 키가 이미 있어 그대로 둔다")

    values: dict[str, object] = {"edge": "aws", "domain": domain, "manage_dns": False}
    for k, typ in TF_KEYS.items():
        if company.get(k) is not None:
            values[k] = company[k].lower() == "true" if typ is bool else company[k]
    tags = {k[len(TAG_PREFIX) :]: v for k, v in company.items() if k.startswith(TAG_PREFIX)}
    if tags:
        values["tags"] = tags
    print("공용 ALB 규칙:")
    prio = pick_priority(env, company["shared_alb_listener_arn"], domain)
    if prio is not None:
        values["shared_alb_rule_priority"] = prio
    set_tfvars(values)
    shown = {
        k: "(값)"
        if k in ("aws_account_id", "shared_alb_listener_arn", "iam_permissions_boundary")
        else str(v).lower()
        if isinstance(v, bool)
        else v
        for k, v in values.items()
    }
    print("✓ infra/terraform.tfvars — " + " · ".join(f"{k}={v}" for k, v in shown.items()))
    if prio is None:
        print("  규칙은 ALB 관리자가 넣는다 — apply 뒤 output target_group_arn 과 도메인을 넘긴다")
    return 0


def cmd_priority() -> int:
    env, tf = read_env(INFRA_ENV), read_tfvars()
    if not tf.get("shared_alb_listener_arn") or not tf.get("domain"):
        print("✗ terraform.tfvars 에 shared_alb_listener_arn · domain 이 없다")
        return 1
    prio = pick_priority(env, tf["shared_alb_listener_arn"], tf["domain"])
    if prio is None:
        return 1
    set_tfvars({"shared_alb_rule_priority": prio})
    print(f"✓ infra/terraform.tfvars — shared_alb_rule_priority = {prio}")
    return 0


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서 한글이 깨지지 않게
    sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("save", help="지금 프로젝트의 회사 값을 PC 에 저장")
    fill = sub.add_parser("fill", help="PC 의 회사 값으로 infra/.env · terraform.tfvars 채우기")
    fill.add_argument("--domain", required=True, help="회사 영역 아래 도메인 (예: app.example.com)")
    sub.add_parser("priority", help="공용 ALB 규칙 우선순위만 다시 고르기")
    args = ap.parse_args()
    sys.exit({"save": cmd_save, "priority": cmd_priority}.get(args.cmd, lambda: cmd_fill(args.domain))())


if __name__ == "__main__":
    main()
