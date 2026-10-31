#!/bin/bash
# deploy.sh · rollback.sh 스모크 테스트 — 진짜 서버 없이 임시 폴더에서 돈다. CI infra 잡이 돌린다.
#
#   bash infra/tests/deploy_smoke.sh                         (Linux)
#   wsl bash infra/tests/deploy_smoke.sh                     (Windows — Git Bash 는 심볼릭 링크를 못 만든다)
#
# 서버 명령(aws · systemctl · nginx · journalctl · curl · sudo · uv · sleep)은 PATH 앞에 둔 가짜로 바꾸고,
# 경로(/srv/app · /etc/…)는 lib.sh 의 환경변수로 임시 폴더를 가리킨다. 설정은 deploy/ 의 진짜 파일을 렌더링한다.
# 가짜 앱은 릴리스에 BROKEN 파일이 있으면 헬스체크에 실패한다.
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
real_sleep=$(command -v sleep)

export APP_ENV_FILE=$T/etc/app.env APP_SETUP_DONE=$T/setup.done NGINX_DIR=$T/etc/nginx SSL_DIR=$T/etc/ssl/app \
  UNIT_FILE=$T/etc/fastapi.service APP_USER APP_GROUP CALLS=$T/calls.log TEAMS=$T/teams.log \
  SSH_DIR=$T/home/.ssh SSM_SSH_KEY=$T/ssm-ssh-key SSM_SSH_FAIL=$T/ssm-ssh-fail
APP_USER=$(id -un)
APP_GROUP=$(id -gn)
# 릴리스 주인(서버에선 root) — root 가 아니라 실제로 바꿀 수 없으니 chown 은 기록만 하고, 그 기록을 본다
export APP_OWNER=owner-test APP_OWNER_GROUP=owner-test

mkdir -p "$T/bin" "$NGINX_DIR/sites-available" "$NGINX_DIR/sites-enabled" "$NGINX_DIR/conf.d" "$SSL_DIR"
cat > "$APP_ENV_FILE" <<'EOF'
PROJECT=smoke
AWS_REGION=ap-northeast-2
DOMAIN=smoke.test
RELEASE_BUCKET=bucket
EOF
touch "$APP_SETUP_DONE"

# ── 가짜 서버 명령 ─────────────────────────────────────────────
shim() { printf '#!/bin/bash\n%s\n' "$2" > "$T/bin/$1" && chmod +x "$T/bin/$1"; }
shim systemctl 'echo "systemctl $*" >> "$CALLS"'
shim journalctl 'echo "설정: env=prod (근거: APP_ENV)"'
shim sleep 'exit 0'
shim chown 'echo "chown $*" >> "$CALLS"'
shim useradd 'echo "useradd $*" >> "$CALLS"'
shim sudo 'while [ $# -gt 0 ]; do case $1 in -u) shift 2 ;; -H) shift ;; *) break ;; esac; done; exec "$@"'
# nginx -t: 사이트 설정에 BROKEN_NGINX 가 있으면 문법 오류
shim nginx '[ "${1:-}" = -t ] || exit 0; ! grep -q BROKEN_NGINX "$NGINX_DIR/sites-available/app"'
shim uv 'case $1 in
  sync) mkdir -p .venv/bin && touch .venv/bin/gunicorn && echo "uv sync $PWD" >> "$CALLS" ;;
  run) [ ! -e FAIL_MIGRATION ] || { echo "가짜 마이그레이션 실패" >&2; exit 1; }; echo "migrate $PWD" >> "$CALLS" ;;
  cache) echo "uv cache $2" >> "$CALLS" ;;
esac'
shim aws 'case "$*" in
  *get-parameters-by-path*) printf "/smoke/backend/jwt_secret\tsmoke-secret\n/smoke/backend/prod_domain\tsmoke.test\n" ;;
  *server/edge*) echo cloudflare ;;
  *tls/cert*) echo NEW-CERT ;;
  *tls/key*) echo NEW-KEY ;;
  *teams_webhook_url*) echo https://teams.test/hook ;;
  *server/ssh_public_key*)
    if [ -e "$SSM_SSH_FAIL" ]; then echo "Could not connect to the endpoint URL" >&2; exit 255; fi
    if [ -f "$SSM_SSH_KEY" ]; then cat "$SSM_SSH_KEY"; else echo "An error occurred (ParameterNotFound) when calling the GetParameter operation" >&2; exit 254; fi ;;
  *) exit 255 ;;
esac'
# 헬스체크: 지금 켜진 코드(current, 없으면 예전 구조 /srv/app)에 BROKEN 이 있으면 실패
shim curl 'case "$*" in
  *ips-v4*) echo 173.245.48.0/20 ;;
  *ips-v6*) echo 2400:cb00::/32 ;;
  *teams.test*) cat >> "$TEAMS" && echo >> "$TEAMS" ;;
  *api/health*) if [ -L "$APP_DIR/current" ]; then [ ! -e "$APP_DIR/current/backend/BROKEN" ]; else [ ! -e "$APP_DIR/backend/BROKEN" ]; fi ;;
  *) exit 1 ;;
esac'
export PATH="$T/bin:$PATH"

# ── 도우미 ──────────────────────────────────────────────────────
passed=0
ok() { passed=$((passed + 1)) && echo "  ✓ $*"; }
die() {
  echo "  ✗ $*" >&2
  echo "── 마지막 실행 로그" >&2 && cat "$T/last.log" >&2
  exit 1
}
use_server() { # 서버 하나 = APP_DIR 하나
  export APP_DIR=$T/$1/srv/app
  mkdir -p "$APP_DIR"
  echo "# 기본" > "$NGINX_DIR/nginx.conf"
  rm -f "$NGINX_DIR/sites-available/app" "$NGINX_DIR/sites-enabled/app" "$NGINX_DIR/conf.d/edge-realip.conf"
  echo OLD-CERT > "$SSL_DIR/cert.pem" && echo OLD-KEY > "$SSL_DIR/key.pem"
}
make_release() { # make_release <sha> [BROKEN|BROKEN_NGINX|FAIL_MIGRATION|MISSING] → 폴더 경로
  local d=$T/src/release-$1
  rm -rf "$d" && mkdir -p "$d/backend" "$d/frontend/dist" "$d/infra/server"
  cp -r "$repo/deploy" "$d/deploy"
  cp "$repo/infra/server/deploy.sh" "$repo/infra/server/lib.sh" "$repo/infra/server/rollback.sh" \
    "$repo/infra/server/ssh_keys.sh" "$d/infra/server/"
  cp "$repo/backend/migrate_server.sh" "$d/backend/"
  echo "[project]" > "$d/backend/pyproject.toml" && echo "lock" > "$d/backend/uv.lock"
  echo "<html>$1</html>" > "$d/frontend/dist/index.html"
  case ${2:-} in
    BROKEN) touch "$d/backend/BROKEN" ;;
    BROKEN_NGINX) echo "# BROKEN_NGINX" >> "$d/deploy/site.conf" ;;
    FAIL_MIGRATION) touch "$d/backend/FAIL_MIGRATION" ;;
    MISSING) rm "$d/frontend/dist/index.html" ;;
    NO_USER) sed -i '/^User=/d' "$d/deploy/fastapi.service" ;;
  esac
  echo "$d"
}
deploy() { # deploy <sha> [플래그] — deploy.sh 의 종료 코드를 그대로
  local d
  d=$(make_release "$@")
  "$real_sleep" 1 # 릴리스 이름이 초 단위 시각이라 같은 초에 두 번 배포하지 않게
  : > "$TEAMS"
  bash "$d/infra/server/deploy.sh" "$d" > "$T/last.log" 2>&1
}
rollback() { : > "$TEAMS" && bash "$APP_DIR/current/infra/server/rollback.sh" "$@" > "$T/last.log" 2>&1; }
current() { basename "$(readlink "$APP_DIR/current")"; }
count() { find "$APP_DIR/releases" -mindepth 1 -maxdepth 1 -type d | wc -l; }

# ── 새 서버 ─────────────────────────────────────────────────────
echo "새 서버"
use_server fresh

deploy aaaaaaaaaaaa0001 || die "첫 배포가 실패했다"
first=$(current)
[[ $first == *-aaaaaaaaaaaa ]] || die "current 가 첫 릴리스가 아니다: $first"
ok "첫 배포 → current = $first"

rel=$APP_DIR/releases/$first
[ "$(readlink "$rel/backend/logs")" = "$APP_DIR/shared/backend/logs" ] || die "logs 가 shared 를 가리키지 않는다"
[ "$(readlink "$rel/backend/media")" = "$APP_DIR/shared/backend/media" ] || die "media 가 shared 를 가리키지 않는다"
grep -qx "jwt_secret='smoke-secret'" "$rel/backend/.env" || die ".env 에 SSM 값이 없다"
[ -f "$rel/backend/.venv/bin/gunicorn" ] || die "릴리스 안에 .venv 가 없다"
ok "릴리스 안에 .env · .venv, logs · media 는 shared 링크"

grep -qx "chown owner-test:owner-test $APP_DIR $APP_DIR/releases" "$CALLS" || die "/srv/app · releases 가 root 것이 아니다"
grep -qx "chown -R owner-test:owner-test $rel" "$CALLS" || die "새 릴리스가 먼저 root 것이 되지 않았다"
grep -qx "chown -R $APP_USER:$APP_GROUP $rel/backend" "$CALLS" || die "backend/ 가 앱 사용자 것이 아니다"
! grep -Eq "^chown (-R )?$APP_USER:$APP_GROUP $rel( |\$)" "$CALLS" || die "릴리스 전체를 앱 사용자에게 넘겼다"
grep -qx "chown owner-test:owner-test $APP_DIR/shared" "$CALLS" && grep -qx "chown owner-test:owner-test $APP_DIR/shared/backend" "$CALLS" ||
  die "shared · shared/backend 가 root 것이 아니다 (앱 사용자가 logs · media 를 링크로 바꿔 끼울 수 있다)"
ok "주인: /srv/app · releases · 릴리스 · shared/backend 는 root, backend/ · shared 끝 폴더만 앱 사용자"
grep -qx "ProtectHome=read-only" "$UNIT_FILE" || die "유닛에 ProtectHome=read-only 가 없다"
grep -qx "User=$APP_USER" "$UNIT_FILE" && grep -qx "Group=$APP_GROUP" "$UNIT_FILE" || die "유닛의 User · Group 이 이 서버의 앱 사용자가 아니다"
! grep -q useradd "$CALLS" || die "이미 있는 앱 사용자를 다시 만들었다"
ok "유닛은 이 서버의 앱 사용자로 (deploy/ 의 User=app 을 덮는다 — 옛 릴리스로 롤백해도 같다)"

grep -qx "WorkingDirectory=$APP_DIR/current/backend" "$UNIT_FILE" || die "유닛 WorkingDirectory"
grep -qx "ReadWritePaths=$APP_DIR/shared/backend/logs $APP_DIR/shared/backend/media" "$UNIT_FILE" || die "유닛 ReadWritePaths"
grep -q "root $APP_DIR/current/frontend/dist;" "$NGINX_DIR/sites-available/app" || die "nginx root"
grep -q "alias $APP_DIR/shared/backend/media/;" "$NGINX_DIR/sites-available/app" || die "nginx /media alias"
! grep -q "/srv/example\|example\.com\|# CHANGE" "$NGINX_DIR/sites-available/app" "$UNIT_FILE" || die "자리표시가 남았다"
ok "설정: 코드는 current, 공유 폴더는 shared (자리표시 남김 없음)"
site=$NGINX_DIR/sites-available/app
csp=$(grep -c 'add_header Content-Security-Policy-Report-Only \$csp always;' "$site")
xfo=$(grep -c 'add_header X-Frame-Options' "$site")
[ "$csp" = "$xfo" ] && [ "$csp" -ge 4 ] || die "CSP 줄($csp)이 보안 헤더가 있는 곳($xfo)마다 있지 않다 (add_header 상속 함정)"
[ "$(grep -c '^ *set \$csp "default-src ' "$site")" = 1 ] || die "정책(set \$csp)이 한 곳이 아니다"
ok "CSP: 보안 헤더를 다시 적은 곳마다 (server + location $((csp - 1))곳), 정책은 한 곳"

grep -qx NEW-CERT "$SSL_DIR/cert.pem" || die "Origin 인증서"
grep -q "set_real_ip_from 173.245.48.0/20;" "$NGINX_DIR/conf.d/edge-realip.conf" || die "real IP"
grep -q "systemctl restart fastapi" "$CALLS" || die "재시작 안 함"
ok "인증서 · real IP · 재시작"
grep -q "✅ 배포 완료" "$TEAMS" || die "팀즈: 배포 완료 알림이 없다"
ok "팀즈: 배포 완료"

deploy bbbbbbbbbbbb0002 || die "두 번째 배포가 실패했다"
second=$(current)
[[ $second == *-bbbbbbbbbbbb ]] && [ -d "$APP_DIR/releases/$first" ] || die "두 번째 배포 뒤 상태"
ok "두 번째 배포 → current = $second, 이전 릴리스는 남는다"
grep -q "^chown -R owner-test:owner-test .*$APP_DIR/releases/$first/deploy" "$CALLS" || die "이미 있던 릴리스의 deploy/ 를 root 것으로 맞추지 않았다"
ok "이미 있던 릴리스도 backend/ 밖은 root 것으로 (이 규칙 전에 만든 서버)"

echo "실패하는 배포"
if deploy cccccccccccc0003 BROKEN; then die "확인에 실패한 배포가 성공으로 끝났다"; fi
[ "$(current)" = "$second" ] || die "확인 실패 뒤 current 가 이전 릴리스가 아니다: $(current)"
! ls "$APP_DIR/releases" | grep -q cccccccccccc || die "실패한 릴리스가 남았다"
grep -q "로 되돌렸습니다" "$T/last.log" || die "되돌렸다는 말이 없다"
ok "확인 실패 → 이전 릴리스로 되돌리고 exit 1"
grep -q "이전 릴리스로 되돌림" "$TEAMS" && [ "$(grep -c . "$TEAMS")" = 1 ] || die "팀즈: 되돌림 알림이 하나가 아니다"
ok "팀즈: 되돌림 알림 하나"

if deploy dddddddddddd0004 BROKEN_NGINX; then die "nginx 설정이 틀린 배포가 성공으로 끝났다"; fi
[ "$(current)" = "$second" ] || die "nginx 실패 뒤 current 가 바뀌었다"
! grep -q BROKEN_NGINX "$NGINX_DIR/sites-available/app" || die "틀린 nginx 설정이 남았다"
! ls "$APP_DIR/releases" | grep -q dddddddddddd || die "실패한 릴리스가 남았다"
ok "nginx -t 실패 → 설정 되돌림, current 그대로"

if deploy eeeeeeeeeeee0005 FAIL_MIGRATION; then die "마이그레이션이 실패한 배포가 성공으로 끝났다"; fi
[ "$(current)" = "$second" ] || die "마이그레이션 실패 뒤 current 가 바뀌었다"
! ls "$APP_DIR/releases" | grep -q eeeeeeeeeeee || die "실패한 릴리스가 남았다"
ok "마이그레이션 실패 → 전환 전에 멈춤, current 그대로"
grep -q "단계: 마이그레이션" "$TEAMS" && grep -q "전환 전" "$TEAMS" || die "팀즈: 실패 단계 알림이 없다"
ok "팀즈: 실패한 단계 · 사이트 그대로"

before=$(count)
if deploy ffffffffffff0006 MISSING; then die "파일이 빠진 릴리스가 배포됐다"; fi
[ "$(count)" = "$before" ] && [ "$(current)" = "$second" ] || die "빠진 릴리스가 서버를 건드렸다"
ok "필수 파일이 빠진 릴리스 → 아무것도 안 건드림"

echo "정리 · 롤백"
for sha in 111111111111 222222222222 333333333333; do deploy "${sha}0007" || die "배포 $sha"; done
[ "$(count)" = 3 ] && [[ $(current) == *-333333333333 ]] || die "릴리스가 3개가 아니다: $(ls "$APP_DIR/releases")"
ok "릴리스는 최근 3개만 (current 포함)"

rollback || die "롤백이 실패했다"
[[ $(current) == *-222222222222 ]] || die "바로 전 릴리스로 안 갔다: $(current)"
ok "rollback.sh → 바로 전 릴리스"
grep -q "롤백 완료" "$TEAMS" || die "팀즈: 롤백 알림이 없다"

rollback --list || die "--list"
grep -q "222222222222  ← current" "$T/last.log" || die "--list 에 current 표시가 없다"
oldest=$(find "$APP_DIR/releases" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort | head -n 1)
rollback "$oldest" || die "골라서 롤백"
[ "$(current)" = "$oldest" ] || die "고른 릴리스로 안 갔다"
if rollback 99999999-nope; then die "없는 릴리스로 롤백이 됐다"; fi
if rollback "$oldest"; then die "current 로 롤백이 됐다"; fi
if rollback; then die "더 이전이 없는데 롤백이 됐다"; fi
ok "rollback.sh <릴리스> · 없는 것 · current · 더 이전 없음"

# ── 앱 사용자가 바꿔 끼운 링크 — 따라가지 않고 멈춘다 ───────────────────────
echo "바꿔 끼운 링크"
use_server links
deploy 121212121212aaaa || die "링크 확인 전 배포"
before=$(current)
mkdir -p "$T/outside"
rm -rf "$APP_DIR/shared/backend/media" && ln -s "$T/outside" "$APP_DIR/shared/backend/media"
: > "$CALLS"
if deploy 131313131313aaaa; then die "shared 끝 폴더가 링크인데 배포가 됐다"; fi
grep -q "심볼릭 링크" "$T/last.log" && [ "$(current)" = "$before" ] || die "링크 경고 · current 그대로"
! grep -q "$T/outside" "$CALLS" || die "링크 너머의 주인을 바꿨다"
ok "shared/backend/media 가 링크면 멈춘다 (링크 너머를 건드리지 않음, current 그대로)"

# ── 앱 사용자 — 없으면 만들고, 옛 사용자(ubuntu)가 남긴 것은 새 사용자 것으로 ─────────
# 주인을 실제로 바꿀 수 없으니(root 가 아님) lib.sh 함수를 직접 불러 chown · useradd 기록을 본다
echo "앱 사용자"
lib=$repo/infra/server/lib.sh
: > "$CALLS"
(APP_USER=no-such-user-smoke APP_GROUP=no-such-group-smoke && . "$lib" && ensure_user) > "$T/last.log" 2>&1 || die "ensure_user 가 실패했다"
grep -qx "useradd --system --user-group --home-dir /var/lib/no-such-user-smoke --create-home --shell /usr/sbin/nologin no-such-user-smoke" "$CALLS" ||
  die "없는 앱 사용자를 만들지 않았다 (sudo 없음 · 로그인 셸 없음)"
: > "$CALLS"
(APP_USER=no-such-user-smoke APP_GROUP=$APP_GROUP && . "$lib" && ensure_user) > "$T/last.log" 2>&1 || die "ensure_user 가 실패했다"
grep -qx "useradd --system --gid $APP_GROUP --home-dir /var/lib/no-such-user-smoke --create-home --shell /usr/sbin/nologin no-such-user-smoke" "$CALLS" ||
  die "그룹이 이미 있는데 --user-group 으로 만들었다 (useradd 가 실패한다)"
ok "앱 사용자가 없으면 만든다 (로그인 셸 없음 · 홈 /var/lib/<사용자> · 그룹이 이미 있으면 그 그룹으로)"

old=$T/adopt/backend
mkdir -p "$old/.venv/bin" "$T/adopt-outside" && touch "$old/.env" "$T/adopt-outside/secret"
ln -s "$T/adopt-outside" "$old/media"
: > "$CALLS"
(. "$lib" && adopt "$old") > "$T/last.log" 2>&1 || die "adopt 가 실패했다"
[ ! -s "$CALLS" ] || die "이미 앱 사용자 것인데 주인을 바꿨다 · 캐시를 비웠다"
other_group=$(id -gn nobody)
(APP_USER=nobody APP_GROUP=$other_group && . "$lib" && adopt "$old") > "$T/last.log" 2>&1 || die "adopt 가 실패했다"
grep -qx "chown -R -P -h nobody:$other_group $old" "$CALLS" || die "옛 사용자 것을 링크를 따라가지 않고(-P -h) 새 사용자 것으로 바꾸지 않았다"
grep -qx "uv cache clean" "$CALLS" || die "옛 사용자의 uv 캐시를 비우지 않았다 (옛 .venv 와 하드링크라 앱이 고칠 수 있다)"
ok "옛 사용자 것을 새 사용자 것으로 (-P -h · 옛 사용자의 uv 캐시를 비움 · 이미 맞으면 아무것도 안 함)"

echo "앱 사용자 바꾸기 (배포)"
use_server switch
deploy 141414141414aaaa || die "바꾸기 전 배포"
before=$(current)
sed -i 's/^User=.*/User=old-user-smoke/' "$UNIT_FILE"
: > "$CALLS"
deploy 151515151515aaaa || die "앱 사용자를 바꾸는 배포가 실패했다"
grep -q "앱 사용자 바꾸기: $before" "$T/last.log" || die "지금 릴리스를 새 사용자로 먼저 다시 띄우지 않았다"
[ "$(grep -c 'systemctl restart fastapi' "$CALLS")" = 2 ] || die "다시 띄우기 + 새 릴리스로 재시작, 두 번이 아니다"
grep -qx "User=$APP_USER" "$UNIT_FILE" || die "유닛이 새 사용자가 아니다"
ok "떠 있는 앱이 옛 사용자면 지금 릴리스를 새 사용자로 먼저 다시 띄운다 (새 릴리스 준비가 실패해도 사이트가 돈다)"

before=$(current)
if deploy 161616161616aaaa NO_USER; then die "User= 가 없는 유닛으로 배포가 됐다"; fi
grep -q "User= 줄이 없습니다" "$T/last.log" && [ "$(current)" = "$before" ] || die "User= 없음 경고 · current 그대로"
grep -qx "User=$APP_USER" "$UNIT_FILE" || die "User= 없는 유닛을 깔았다"
ok "유닛에 User= 가 없으면 (앱이 root 로 돈다) 아무것도 바꾸지 않고 멈춘다"

# ── SSH 공개키 — base 블록만 SSM 값으로 다시 쓰고, 손으로 넣은 키는 그대로 ─────────
echo "SSH 공개키"
use_server ssh
keys=$SSH_DIR/authorized_keys
mkdir -p "$SSH_DIR"
# 표시를 쓰기 전 배포가 덧붙인 키 A + 사람이 손으로 넣은 키 M
printf 'ssh-ed25519 MMMM manual\nssh-ed25519 AAAA old\n' > "$keys"

echo "ssh-ed25519 AAAA old" > "$SSM_SSH_KEY"
deploy 888888888888aaaa || die "키 A 배포"
[ "$(grep -cxF "ssh-ed25519 AAAA old" "$keys")" = 1 ] || die "A 가 한 줄이 아니다"
[ "$(sed -n '/^# BEGIN base-managed$/,/^# END base-managed$/p' "$keys" | grep -cxF "ssh-ed25519 AAAA old")" = 1 ] || die "A 가 블록 안에 없다"
grep -qxF "ssh-ed25519 MMMM manual" "$keys" || die "손으로 넣은 키가 사라졌다"
[ "$(stat -c %a "$keys")" = 600 ] && [ "$(stat -c %a "$SSH_DIR")" = 700 ] || die "권한이 600 / 700 이 아니다"
! ls -A "$SSH_DIR" | grep -q '^\.authorized_keys\.' || die "임시 파일이 남았다"
grep -q "블록 밖에 키가 1줄 남았다" "$T/last.log" && grep -q "SSH 공개키 확인 필요" "$TEAMS" || die "블록 밖에 남은 키 경고가 없다"
ok "표시 없이 덧붙은 A → 블록으로 옮김 (중복 없음), 손 키 그대로, 600 / 700, 블록 밖에 남은 키는 경고 · 팀즈"

echo "ssh-ed25519 BBBB new" > "$SSM_SSH_KEY"
deploy 999999999999aaaa || die "키 B 배포"
! grep -q AAAA "$keys" || die "옛 키 A 가 남았다"
grep -qxF "ssh-ed25519 BBBB new" "$keys" && grep -qxF "ssh-ed25519 MMMM manual" "$keys" || die "B · 손 키"
[ "$(grep -cx '# BEGIN base-managed' "$keys")" = 1 ] || die "블록이 하나가 아니다"
ok "A → B 로 바꾸면 A 가 빠진다"

cp "$keys" "$T/keys-before"
touch "$SSM_SSH_FAIL"
deploy aaaaaaaaaaaabbbb || die "SSM 을 못 읽어도 배포는 된다"
rm -f "$SSM_SSH_FAIL"
cmp -s "$keys" "$T/keys-before" || die "SSM 을 못 읽었는데 authorized_keys 가 바뀌었다"
grep -q "SSM 을 읽지 못해" "$T/last.log" || die "경고가 없다"
grep -q "SSH 공개키 확인 필요" "$TEAMS" || die "팀즈: 정리 못 함 알림이 없다"
ok "SSM 을 못 읽으면 (ParameterNotFound 아님) 그대로 두고 경고 · 팀즈"

rm -f "$SSM_SSH_KEY"
deploy bbbbbbbbbbbbcccc || die "키를 비운 배포"
[ "$(cat "$keys")" = "ssh-ed25519 MMMM manual" ] || die "비웠는데 손 키만 남지 않았다: $(cat "$keys")"
ok "키를 비우면 (ParameterNotFound) 블록만 지운다"

printf '# BEGIN base-managed\nssh-ed25519 XXXX half\n' >> "$keys"
cp "$keys" "$T/keys-before"
echo "ssh-ed25519 BBBB new" > "$SSM_SSH_KEY"
deploy ccccccccccccdddd || die "표시가 깨져도 배포는 된다"
cmp -s "$keys" "$T/keys-before" || die "깨진 표시인데 authorized_keys 를 고쳤다"
grep -q "표시가 깨져" "$T/last.log" || die "경고가 없다"
ok "표시가 깨졌으면 (END 없음) 그대로 두고 경고"

echo "ssh-ed25519 MMMM manual" > "$T/elsewhere"
rm -f "$keys" && ln -s "$T/elsewhere" "$keys"
deploy ddddddddddddeeee || die "링크여도 배포는 된다"
[ -L "$keys" ] && [ "$(cat "$T/elsewhere")" = "ssh-ed25519 MMMM manual" ] || die "링크 너머 파일을 건드렸다"
grep -q "심볼릭 링크" "$T/last.log" || die "경고가 없다"
ok "authorized_keys 가 링크면 링크 너머를 건드리지 않고 경고"
rm -f "$SSM_SSH_KEY"

# ── 예전 구조(/srv/app 에 바로 풀던 것)에서 처음 바뀌는 서버 ──────────────
make_legacy() {
  mkdir -p "$APP_DIR/backend/logs" "$APP_DIR/backend/media/2026" "$APP_DIR/backend/.venv/bin" "$APP_DIR/frontend/dist"
  echo "old log" > "$APP_DIR/backend/logs/app.log"
  echo "png" > "$APP_DIR/backend/media/2026/up.png"
  echo "jwt_secret='old'" > "$APP_DIR/backend/.env"
  cp -r "$repo/deploy" "$APP_DIR/deploy"
}

echo "예전 구조 → 첫 전환이 실패"
use_server legacy-fail
make_legacy
if deploy 444444444444aaaa BROKEN; then die "확인에 실패한 첫 전환이 성공으로 끝났다"; fi
[ ! -e "$APP_DIR/current" ] || die "예전 구조로 되돌렸는데 current 가 남았다"
grep -qx "WorkingDirectory=$APP_DIR/backend" "$UNIT_FILE" || die "유닛이 예전 경로로 안 돌아갔다"
[ "$(cat "$APP_DIR/backend/logs/app.log")" = "old log" ] && [ -f "$APP_DIR/backend/media/2026/up.png" ] || die "예전 경로로 로그 · 업로드가 안 보인다"
[ -f "$APP_DIR/backend/.env" ] && ! ls "$APP_DIR" | grep -q '^legacy-' || die "예전 파일이 치워졌다"
ok "예전 구조로 되돌림 — 옛 코드 · .env 그대로, 로그 · 업로드는 shared 링크로 보인다"
grep -qx "chown -R owner-test:owner-test $APP_DIR/deploy" "$CALLS" || die "예전 구조의 deploy/ 가 root 것이 아니다"
ok "예전 구조의 deploy/ 도 root 것 (되돌릴 때 root 가 깐다)"

deploy 555555555555aaaa || die "다시 한 첫 전환이 실패했다"
[[ $(current) == *-555555555555 ]] || die "current"
ok "같은 서버에서 다시 → 전환 (이미 옮긴 shared 는 그대로 쓴다)"

echo "예전 구조 → 첫 전환이 성공"
use_server legacy-ok
make_legacy
deploy 666666666666aaaa || die "첫 전환이 실패했다"
[[ $(current) == *-666666666666 ]] || die "current"
[ "$(cat "$APP_DIR/shared/backend/logs/app.log")" = "old log" ] || die "로그가 안 옮겨졌다"
[ -f "$APP_DIR/shared/backend/media/2026/up.png" ] || die "업로드가 안 옮겨졌다"
[ "$(cat "$APP_DIR/current/backend/media/2026/up.png")" = "png" ] || die "새 릴리스에서 업로드가 안 보인다"
legacy=$(find "$APP_DIR" -mindepth 1 -maxdepth 1 -name 'legacy-*' | head -n 1)
[ -n "$legacy" ] && [ -f "$legacy/backend/.env" ] && [ ! -e "$APP_DIR/backend" ] || die "예전 파일이 legacy-* 로 안 치워졌다"
ok "로그 · 업로드 보존(shared), 예전 파일은 legacy-* 로 (지우지 않음)"

deploy 777777777777aaaa || die "전환 뒤 배포"
[ "$(cat "$APP_DIR/shared/backend/logs/app.log")" = "old log" ] || die "두 번째 배포가 로그를 건드렸다"
ok "전환 뒤 배포는 평소대로 (한 번만 돈다)"

echo
echo "deploy_smoke: $passed 통과"
