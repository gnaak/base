"""backend/.env 의 앱 키(외부 API 키 등)를 운영 Parameter Store `/<project>/backend/<이름>` 로 옮긴다.

    uv run --no-project --with boto3 python infra/ssm_put.py openai_api_key kakao_client_secret
    uv run --no-project --with boto3 python infra/ssm_put.py access_token_minutes=60      # 값을 직접 (String)
    uv run --no-project --with boto3 python infra/ssm_put.py --overwrite openai_api_key   # 이미 있는 값을 바꿀 때
    uv run --no-project --with boto3 python infra/ssm_put.py --frontend VITE_APP_PUBLIC_KAKAO_REST_API_KEY

- 이름만 주면 backend/.env 의 값을 SecureString 으로, `이름=값` 이면 그 값을 String 으로 넣는다
- `--frontend` 면 frontend/.env 의 값을 `/<project>/frontend/<이름>` 에 String 으로 (번들에 박히는 공개 값이다)
- 값은 화면에 찍지 않는다 (길이만). 키는 infra/.env, 프로젝트 이름은 infra/terraform.tfvars 의 project 에서 읽는다
- Terraform 이 만드는 값(`prod_*` · jwt_secret · hash_key · VITE_APP_PUBLIC_BASE_URL · *_REDIRECT_URI)은 거부한다 — 덮어쓰면 다음 apply 와 엇갈린다
- 이름은 backend 설정(RawEnv) 필드와 같아야 한다. 모르는 이름이 SSM 에 있으면 서버가 기동을 거부한다
"""

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TERRAFORM_OWNED = re.compile(r"^(prod_.*|jwt_secret|hash_key|VITE_APP_PUBLIC_BASE_URL|.*_REDIRECT_URI)$")


def read_env(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def project_name() -> str:
    tfvars = ROOT / "infra" / "terraform.tfvars"
    if tfvars.exists():
        m = re.search(r'^\s*project\s*=\s*"([^"]+)"', tfvars.read_text(encoding="utf-8"), re.MULTILINE)
        if m:
            return m.group(1)
    sys.exit("infra/terraform.tfvars 의 project 를 찾지 못했다 — 배포 준비(4 단계)부터")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서 한글 · 기호가 깨지거나 예외가 나지 않게
    sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("items", nargs="+", help="이름 (backend/.env 에서 읽음) 또는 이름=값")
    ap.add_argument("--overwrite", action="store_true", help="이미 있는 파라미터를 바꾼다")
    ap.add_argument("--frontend", action="store_true", help="frontend/.env 의 공개 값을 /<project>/frontend/ 에 String 으로")
    args = ap.parse_args()

    import boto3  # uv run --with boto3

    aws = read_env(ROOT / "infra" / ".env")
    if not aws.get("AWS_ACCESS_KEY_ID") or not aws.get("AWS_SECRET_ACCESS_KEY"):
        sys.exit("infra/.env 에 AWS 키가 없다 — 배포 준비 2 단계(메모장으로 적기)부터")
    area = "frontend" if args.frontend else "backend"
    local = read_env(ROOT / area / ".env")
    project = project_name()
    ssm = boto3.Session(
        aws_access_key_id=aws["AWS_ACCESS_KEY_ID"],
        aws_secret_access_key=aws["AWS_SECRET_ACCESS_KEY"],
        region_name=aws.get("AWS_REGION") or "ap-northeast-2",
    ).client("ssm")

    failed = False
    for item in args.items:
        name, plain = item.split("=", 1) if "=" in item else (item, None)
        name = name.strip()
        if TERRAFORM_OWNED.match(name):
            print(f"✗ {name}: Terraform 이 만드는 값이다 — 건드리지 않는다")
            failed = True
            continue
        if plain is None:
            value, kind = local.get(name, ""), "String" if args.frontend else "SecureString"
            if not value:
                print(f"✗ {name}: {area}/.env 에 값이 없다")
                failed = True
                continue
        else:
            value, kind = plain, "String"
        try:
            ssm.put_parameter(
                Name=f"/{project}/{area}/{name}", Value=value, Type=kind, Overwrite=args.overwrite
            )
        except ssm.exceptions.ParameterAlreadyExists:
            print(f"✗ {name}: 이미 있다 — 바꾸려면 --overwrite")
            failed = True
            continue
        shown = f"= {value}" if kind == "String" else f"({len(value)}자)"
        print(f"✓ {kind:12} /{project}/{area}/{name} {shown}")

    print(f"\n/{project}/{area}/ 에 있는 이름:")
    pages = ssm.get_paginator("get_parameters_by_path").paginate(Path=f"/{project}/{area}")
    for name in sorted(p["Name"] for page in pages for p in page["Parameters"]):
        print("  ", name)
    print(f"\n다음 배포부터 {area}/.env 에 실린다 (main 에 푸시하거나 Actions 에서 다시 돌리기)")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
