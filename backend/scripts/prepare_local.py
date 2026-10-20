"""로컬 개발 DB · Redis · 시크릿을 준비한다 — `/start` 가 부른다. 손으로 써도 된다.

한 PC 에서 여러 프로젝트가 MySQL · Redis 하나를 같이 쓰는 게 보통이다. 그래서 새 서버를 띄우기 전에
이미 떠 있는 것에 붙어 보고, 붙으면 **이 프로젝트 이름의 DB 만 만들고 비어 있는 Redis 번호를 고른다.**
남의 DB · 키는 건드리지 않는다 (`CREATE DATABASE IF NOT EXISTS` 와 읽기만).

**비밀값은 출력하지 않는다** — 화면에 찍히면 Claude 의 대화 기록에 남는다.
그래서 Claude 가 `.env` 를 읽지 않아도 되게:
`secrets` 는 `.env` 에 바로 쓰고, `set` 은 비밀이 아닌 값만 바꾸고,
`line` 은 줄 번호만 알려 준다(사람이 메모장으로 열어 직접 적게).

    uv --directory backend run python -m scripts.prepare_local <명령>

    secrets                  빈 jwt_secret · hash_key 채우기
    pc                       이 PC 의 MySQL · Redis 접속값 · 팀즈 주소(~/.base/local.env)를 .env 로
                             — 한 번 적으면 프로젝트마다 그대로
    set local_mysql_db db_x  비밀이 아닌 값 바꾸기 (비밀값은 비우기만)
    set local_redis_host memory   Redis 설치 없이 — 로컬 전용 메모리 Redis
    unset vendor_client_id   그 키의 줄을 지운다 (값은 보지 않는다 — 모듈을 뺀 뒤 남은 키는 기동 거부)
    line · unset 에 --file frontend/.env 를 주면 그 파일 (기본 backend/.env)
    admin                    로컬 관리자 admin / 1234 + 테스트 고객 test / 1234 (운영이면 거부)
    line local_mysql_password  그 키의 줄 번호
    check                    MySQL · Redis 에 붙는지
    databases db_x db_x_test db_x_e2e
    drop-databases db_x db_x_test db_x_e2e   이 프로젝트 DB 지우기 — 사무실의 "프로젝트 지우기" 가 부른다
                             (템플릿 기본 · MySQL 시스템 DB 는 거부)
    redis-db                 비어 있는 번호 (1~14) 하나

접속 정보는 backend/.env 의 local_* 를 쓴다 (APP_ENV 와 무관하게 로컬).
"""

import argparse
import re
import secrets as token
import sys
from pathlib import Path

import pymysql
import redis

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
# 로컬 전용 고정 관리자 — 비밀값이 아니라 약속이다 (운영에서는 make_admin 이 거부한다)
LOCAL_ADMIN_ID = "admin"
LOCAL_ADMIN_PASSWORD = "1234"
LOCAL_USER_ID = "test"  # 고객 — 비밀번호는 같은 1234. 프론트 hooks/auth/devLogin.ts 와 맞춘다
SECRET_KEYS = ("jwt_secret", "hash_key")
SECRET_HINT = re.compile(r"password|secret|token|api_key|hash_key|client_secret", re.I)
REDIS_MEMORY = "memory"  # settings.REDIS_MEMORY — 여기서 settings 를 불러오면 막 받은 .env 에서 검증에 걸린다
# 0 은 기본값이라 다른 프로젝트가 쓰고 있을 가능성이 가장 크고, 15 는 E2E 가 쓴다
CANDIDATE_REDIS_DBS = range(1, 15)
# 이 PC 에 깔린 MySQL · Redis 접속값 — 프로젝트를 새로 받을 때마다 같으니 한 번만 적는다 (`pc` 명령).
# 팀즈 알림 주소도 — 카드에 프로젝트 이름이 찍혀서 한 채팅으로 받아도 된다
PC_DEFAULTS = Path.home() / ".base" / "local.env"
PC_KEYS = (
    "local_mysql_user", "local_mysql_password", "local_mysql_host", "mysql_port",
    "local_redis_host", "local_redis_port", "local_redis_password",
    "teams_webhook_url",
)
DB_NAME = re.compile(r"^[A-Za-z0-9_]{1,64}$")
# 지우지 않는 DB — MySQL 자체 것과 템플릿 기본 이름
# (.env.example · e2e/env.ts 그대로면 여러 프로젝트가 같이 쓴다)
KEEP_DBS = {
    "mysql", "information_schema", "performance_schema", "sys",
    "db_example", "db_base", "db_base_test", "db_base_e2e",
}


def _raw():
    # 설정은 쓸 때 읽는다 — 모듈을 불러오는 순간 읽으면, jwt_secret 이 비어 있는 막 받은 .env 에서
    # 검증에 걸려 `secrets`(그걸 채우는 명령)조차 못 돈다
    from app.core.config.settings import settings

    return settings.raw


def fill_secrets(env_file: Path = ENV_FILE) -> int:
    """비어 있는 jwt_secret · hash_key 를 새 값으로 채운다. 값은 출력하지 않는다. 이미 있는 값은 그대로."""
    if not env_file.exists():
        print(f"{env_file.name} 이 없습니다 — .env.example 을 복사한 뒤 다시")
        return 1
    text = env_file.read_text(encoding="utf-8")
    filled = []
    for key in SECRET_KEYS:
        pattern = re.compile(rf"^{key}=[ \t]*$", re.M)
        if pattern.search(text):
            text = pattern.sub(f"{key}={token.token_urlsafe(48)}", text, count=1)
            filled.append(key)
    if filled:
        env_file.write_text(text, encoding="utf-8")
    print(f"채움: {', '.join(filled)}" if filled else "이미 채워져 있음")
    return 0


def set_value(key: str, value: str, env_file: Path = ENV_FILE) -> int:
    """`key=value` 로 바꾼다 (없으면 끝에 더한다). 비밀값은 받지 않는다 — 비우는 것(빈 값)만 된다.

    Claude 가 DB 이름 하나 바꾸려고 `.env` 를 열어 읽으면 그 안의 비밀값이 통째로 대화 기록에 들어간다.
    """
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
        print(f"키 이름이 이상합니다: {key!r}")
        return 1
    if SECRET_HINT.search(key) and value:
        print(f"{key} 는 비밀값이라 여기서 받지 않는다 — 편집기로 열어 사람이 적게 한다 (line {key})")
        return 1
    if not env_file.exists():
        print(f"{env_file.name} 이 없습니다")
        return 1
    text = env_file.read_text(encoding="utf-8")
    pattern = re.compile(rf"^{re.escape(key)}=.*$", re.M)
    if pattern.search(text):
        text = pattern.sub(lambda _: f"{key}={value}", text, count=1)
    else:
        text = text.rstrip("\n") + f"\n{key}={value}\n"
    env_file.write_text(text, encoding="utf-8")
    print(f"설정: {key}" + (f"={value}" if not SECRET_HINT.search(key) else " (비움)"))
    return 0


def apply_pc_defaults(src: Path = PC_DEFAULTS, env_file: Path = ENV_FILE) -> int:
    """이 PC 의 MySQL · Redis 접속값 · 팀즈 주소(`~/.base/local.env`)를 backend/.env 에 옮긴다.
    프로젝트마다 다시 적지 않게.

    저장소 밖 · 내 PC 에만 있는 파일이라 비밀번호를 둬도 git 에 안 간다
    (`.env.example` 은 공개 저장소에 있다). 값은 출력하지 않는다.
    접속에 관한 키(PC_KEYS)만 옮기고 DB 이름 · Redis 번호처럼 프로젝트마다 다른 건 두지 않는다.
    """
    if not src.exists():
        print(f"PC 기본값 없음 ({src}) — .env.example 값 그대로")
        return 0
    if not env_file.exists():
        print(f"{env_file.name} 이 없습니다")
        return 1
    text = env_file.read_text(encoding="utf-8")
    moved = []
    for line in src.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.strip().partition("=")
        if not sep or key not in PC_KEYS or line.lstrip().startswith("#"):
            continue
        pattern = re.compile(rf"^{re.escape(key)}=.*$", re.M)
        text = pattern.sub(lambda _, k=key, v=value: f"{k}={v}", text, count=1) if pattern.search(text) else (
            text.rstrip("\n") + f"\n{key}={value}\n"
        )
        moved.append(key)
    env_file.write_text(text, encoding="utf-8")
    if moved:
        print(f"PC 기본값 적용: {', '.join(moved)} (값은 찍지 않는다)")
    else:
        print(f"PC 기본값이 비어 있음 ({src})")
    return 0


def _repo_env(rel: str | None) -> Path | None:
    """`--file` 값을 저장소 안의 `.env` 계열 파일로만 푼다 (기본 backend/.env). 밖이면 None."""
    if not rel:
        return ENV_FILE
    root = ENV_FILE.parents[1]
    path = (root / rel).resolve()
    if not path.is_relative_to(root) or not path.name.startswith(".env"):
        return None
    return path


def unset_value(key: str, env_file: Path = ENV_FILE) -> int:
    """`key=` 줄을 지운다. 값은 읽어 출력하지 않는다 — 비밀값 키도 지울 수 있다.

    모듈을 빼면서 `RawEnv` 필드를 지웠는데 `.env` 에 키가 남으면 모르는 키라 기동을 거부한다.
    """
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
        print(f"키 이름이 이상합니다: {key!r}")
        return 1
    if not env_file.exists():
        print(f"{env_file.name} 이 없습니다")
        return 1
    text = env_file.read_text(encoding="utf-8")
    pattern = re.compile(rf"^{re.escape(key)}=.*(?:\n|$)", re.M)
    text, n = pattern.subn("", text)
    if n:
        env_file.write_text(text, encoding="utf-8")
    print(f"지움: {key}" if n else f"없음: {key}")
    return 0


def make_admin() -> int:
    """로컬 관리자 `admin` / `1234` 를 만든다 — 외우기 쉬우라고 고정이다. 운영 DB 를 가리키면 거부한다
    (운영 관리자는 `create_admin` 으로 따로, 비밀번호는 프롬프트로)."""
    import asyncio

    from app.core.config.settings import settings
    from scripts.create_admin import create_admin

    if settings.env == "prod":
        print("운영(APP_ENV=prod)에서는 고정 비밀번호 관리자를 만들지 않는다 — scripts.create_admin 을 쓸 것")
        return 1
    result = asyncio.run(create_admin(LOCAL_ADMIN_ID, LOCAL_ADMIN_PASSWORD, reset=False))
    if result == "exists":
        print(f"이미 있는 관리자: {LOCAL_ADMIN_ID} — 비밀번호는 그대로 (바꾸려면 create_admin --reset)")
    else:
        print(f"로컬 관리자: {LOCAL_ADMIN_ID} / {LOCAL_ADMIN_PASSWORD}")
    made = asyncio.run(create_local_user())
    note = " (이미 있음)" if made == "exists" else ""
    print(f"로컬 테스트 고객: {LOCAL_USER_ID} / {LOCAL_ADMIN_PASSWORD}{note}")
    return 0


async def create_local_user() -> str:
    """OAuth 키가 없어도 고객 화면을 볼 수 있게 — 개발 서버의 소셜 로그인 버튼이
    이 계정으로 들어간다 (`hooks/auth/devLogin.ts`)."""
    from sqlalchemy import select

    from app.core.database.base import SessionLocal, engine
    from app.module.auth.auth_service import hash_password
    from app.module.user.user import User

    async with SessionLocal() as db:
        if (await db.execute(select(User).where(User.email == LOCAL_USER_ID))).scalar_one_or_none():
            result = "exists"
        else:
            db.add(User(email=LOCAL_USER_ID, password=hash_password(LOCAL_ADMIN_PASSWORD), name="테스트"))
            await db.commit()
            result = "created"
    await engine.dispose()
    return result


def env_line(key: str, env_file: Path = ENV_FILE) -> int:
    """`key=` 가 있는 줄 번호만 출력한다 (값은 출력하지 않는다). 편집기로 그 줄을 여는 데 쓴다."""
    if not env_file.exists():
        print(f"{env_file.name} 이 없습니다")
        return 1
    for n, line in enumerate(env_file.read_text(encoding="utf-8").splitlines(), 1):
        if line.startswith(f"{key}="):
            print(n)
            return 0
    print(f"{key} 줄이 없습니다", file=sys.stderr)
    return 1


def _in_memory(raw) -> bool:
    return raw.local_redis_host.strip().lower() == REDIS_MEMORY


def _mysql() -> pymysql.connections.Connection:
    raw = _raw()
    return pymysql.connect(
        host=raw.local_mysql_host,
        port=raw.mysql_port,
        user=raw.local_mysql_user,
        password=raw.local_mysql_password,
        connect_timeout=5,
    )


def _redis(db: int = 0) -> redis.Redis:
    raw = _raw()
    return redis.Redis(
        host=raw.local_redis_host,
        port=raw.local_redis_port,
        password=raw.local_redis_password or None,
        db=db,
        protocol=2,  # 옛 Redis(3.x)는 RESP3 의 HELLO 를 모른다 — core/database/redis.py 와 같다
        socket_connect_timeout=5,
    )


def check() -> int:
    """둘 다 붙으면 0. 안 붙으면 무엇이 왜 안 되는지 출력하고 1. 비밀번호는 출력하지 않는다."""
    raw = _raw()
    ok = True
    try:
        with _mysql() as conn, conn.cursor() as cur:
            cur.execute("SELECT VERSION()")
            print(f"MySQL OK {cur.fetchone()[0]} ({raw.local_mysql_host}:{raw.mysql_port})")
    except pymysql.err.OperationalError as e:
        ok = False
        # "Access denied … (using password: YES/NO)" — 비밀번호가 틀렸는지 / 비어 있는지까지만 알 수 있다
        print(f"MySQL 실패 {e.args[-1]} — backend/.env 의 local_mysql_user · local_mysql_password 를 맞출 것")
    if _in_memory(raw):
        print("Redis 메모리 — 설치 없이 (로컬 전용 · 재시작하면 비워진다)")
        return 0 if ok else 1
    try:
        info = _redis().info("server")
        print(f"Redis OK {info.get('redis_version')} ({raw.local_redis_host}:{raw.local_redis_port})")
    except redis.AuthenticationError as e:
        ok = False
        # 비밀번호가 없는 Redis 에 값을 줬거나, 있는 Redis 에 안 줬다 — local_redis_password 를 맞춘다
        print(f"Redis 실패 인증 — {e} (backend/.env 의 local_redis_password 를 실제 Redis 와 맞출 것)")
    except redis.RedisError as e:
        ok = False
        print(f"Redis 실패 {e}")
    return 0 if ok else 1


def create_databases(names: list[str]) -> int:
    for name in names:
        if not DB_NAME.match(name):
            print(f"DB 이름이 이상합니다: {name!r} (영문 · 숫자 · _ 만)")
            return 1
    taken = []
    with _mysql() as conn, conn.cursor() as cur:
        for name in names:
            # 이미 있고 테이블까지 있으면 다른 프로젝트 것일 수 있다 — 같이 쓰면 마이그레이션이
            # 남의 기록에 걸리고(alembic "Can't locate revision"),
            # 테스트 DB 면 pytest 가 남의 테이블을 지운다. 만들지도, 지우지도 않고 알린다
            cur.execute(
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = %s", (name,)
            )
            tables = cur.fetchone()[0]
            if tables:
                taken.append(name)
                print(f"DB 이미 있음 {name} — 테이블 {tables}개 (다른 프로젝트일 수 있다 · 손대지 않음)")
                continue
            cur.execute(
                f"CREATE DATABASE IF NOT EXISTS `{name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )
            print(f"DB OK {name}")
    return 2 if taken else 0


def drop_databases(names: list[str]) -> int:
    """이 프로젝트의 DB 를 지운다 — 사람이 사무실에서 프로젝트 이름을 똑같이 적고
    "DB 도 지우기" 를 골랐을 때만 불린다.

    이상한 이름 · 지우지 않는 DB(KEEP_DBS)가 하나라도 있으면 접속하기 전에 멈춘다. 없는 DB 는 건너뛴다.
    """
    for name in names:
        if not DB_NAME.match(name):
            print(f"DB 이름이 이상합니다: {name!r} (영문 · 숫자 · _ 만)")
            return 1
        if name.lower() in KEEP_DBS:
            print(f"지우지 않는 DB: {name} (MySQL 것이거나 템플릿 기본 이름)")
            return 1
    with _mysql() as conn, conn.cursor() as cur:
        for name in names:
            cur.execute("SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = %s", (name,))
            if not cur.fetchone()[0]:
                print(f"DB 없음 {name}")
                continue
            cur.execute(f"DROP DATABASE `{name}`")
            print(f"DB 지움 {name}")
    return 0


def free_redis_db() -> int:
    """키가 하나도 없는 번호 중 가장 작은 것을 출력한다. 없으면 1."""
    if _in_memory(_raw()):
        print(0)  # 메모리 Redis 는 이 프로젝트 혼자 쓴다
        return 0
    for n in CANDIDATE_REDIS_DBS:
        with _redis(n) as client:
            if client.dbsize() == 0:
                print(n)
                return 0
    print("비어 있는 Redis 번호가 없습니다 (1~14 가 전부 쓰이는 중)", file=sys.stderr)
    return 1


def main() -> None:
    # 한글 Windows 의 기본 출력 인코딩(cp949)은 — 같은 글자를 못 찍고 죽는다.
    # Claude Code 의 셸(Git Bash)은 UTF-8 로 읽는다
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(description="로컬 DB · Redis · 시크릿 준비")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("secrets", help="빈 jwt_secret · hash_key 채우기 (값은 출력하지 않는다)")
    setter = sub.add_parser("set", help="비밀이 아닌 값 바꾸기 (비밀값은 비우기만)")
    setter.add_argument("key")
    setter.add_argument("value")
    unsetter = sub.add_parser("unset", help="그 키의 줄을 지운다 (값은 보지 않는다)")
    unsetter.add_argument("key")
    unsetter.add_argument("--file", help="저장소 안의 다른 .env (예: frontend/.env)")
    sub.add_parser("pc", help="이 PC 의 MySQL · Redis 접속값(~/.base/local.env)을 .env 로 (값은 찍지 않는다)")
    sub.add_parser("admin", help="로컬 관리자 admin / 1234 (운영이면 거부)")
    line = sub.add_parser("line", help="backend/.env 에서 그 키의 줄 번호")
    line.add_argument("key")
    line.add_argument("--file", help="저장소 안의 다른 .env (예: frontend/.env)")
    sub.add_parser("check", help="MySQL · Redis 접속 확인")
    db = sub.add_parser("databases", help="DB 만들기 (이미 있으면 그대로)")
    db.add_argument("names", nargs="+")
    drop = sub.add_parser("drop-databases", help="이 프로젝트 DB 지우기 (템플릿 기본 · 시스템 DB 는 거부)")
    drop.add_argument("names", nargs="+")
    sub.add_parser("redis-db", help="비어 있는 Redis 번호")
    args = parser.parse_args()

    if args.command == "secrets":
        sys.exit(fill_secrets())
    if args.command == "set":
        sys.exit(set_value(args.key, args.value))
    if args.command in ("line", "unset"):
        env_file = _repo_env(args.file)
        if env_file is None:
            print(f"--file 은 저장소 안의 .env 파일만: {args.file!r}")
            sys.exit(1)
        sys.exit((env_line if args.command == "line" else unset_value)(args.key, env_file))
    if args.command == "pc":
        sys.exit(apply_pc_defaults())
    if args.command == "admin":
        sys.exit(make_admin())
    if args.command == "check":
        sys.exit(check())
    if args.command == "databases":
        sys.exit(create_databases(args.names))
    if args.command == "drop-databases":
        sys.exit(drop_databases(args.names))
    sys.exit(free_redis_db())


if __name__ == "__main__":
    main()
