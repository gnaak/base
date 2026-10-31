# deploy.sh · rollback.sh 가 같이 쓰는 것. 직접 실행하지 않는다 (source 한다).
#
# 서버 구조
#   /srv/app/releases/<시각>-<sha>/       릴리스마다 한 폴더 — backend/.venv · backend/.env 도 릴리스마다 따로
#   /srv/app/shared/backend/{logs,media}  릴리스가 바뀌어도 남는 것. 각 릴리스의 backend/ 에 링크로 걸린다
#   /srv/app/current → releases/<…>       nginx · systemd 는 이 경로만 본다. 바꿔 끼우는 게 배포이고 롤백이다
#
# .env 를 shared 에 두지 않는 이유 — 설정(RawEnv)은 모르는 키가 있으면 기동을 거부한다. 새 릴리스가 키를 더했는데
# 그 .env 로 이전 릴리스를 띄우면 롤백이 기동 실패로 끝난다. 그래서 배포할 때 만든 .env 를 그 릴리스에 같이 둔다.
#
# 경로 · 사용자는 환경변수로 덮을 수 있다 — 서버에선 기본값 그대로, infra/tests/deploy_smoke.sh 가 임시 폴더로 바꾼다.
# shellcheck shell=bash

app=${APP_DIR:-/srv/app}
# 앱 사용자 — sudo 가 없는 전용 사용자. 없으면 deploy.sh 가 만든다 (ensure_user).
# ubuntu 는 비밀번호 없이 sudo 가 돼서, 앱이 ubuntu 로 돌면 앱이 뚫렸을 때 root 까지 가는 길이 systemd 설정 몇 줄에만 기댄다
user=${APP_USER:-app}
group=${APP_GROUP:-$user}
app_home=${APP_HOME:-/var/lib/$user} # uv 캐시가 여기 생긴다
# 사람이 SSH 로 들어오는 사용자 — 앱 사용자와 따로다. 배포가 이 사용자의 authorized_keys 를 고친다
ssh_user=${SSH_USER:-ubuntu}
# 릴리스 · /srv/app · releases/ 의 주인. root 가 배포 · 롤백 때 릴리스의 deploy/ · infra/server/ 를 읽어 nginx · systemd 에
# 깔고 rollback.sh 를 실행한다 — 앱 사용자가 고칠 수 있으면 앱이 뚫렸을 때 root 로 올라가는 길이 된다
owner=${APP_OWNER:-root}
owner_group=${APP_OWNER_GROUP:-root}
app_env_file=${APP_ENV_FILE:-/etc/app.env}
setup_done=${APP_SETUP_DONE:-/var/lib/app-setup.done}
nginx_dir=${NGINX_DIR:-/etc/nginx}
ssl_dir=${SSL_DIR:-/etc/ssl/app}
unit_file=${UNIT_FILE:-/etc/systemd/system/fastapi.service}
ssh_dir=${SSH_DIR:-$(getent passwd "$ssh_user" | cut -d: -f6)/.ssh}
keep_releases=${KEEP_RELEASES:-3}

# 릴리스가 바뀌어도 남아야 하는 폴더 = 앱이 서버에서 쓰는 곳.
# CHANGE — 더 있으면 여기에 추가하고 deploy/fastapi.service 의 ReadWritePaths 에도 넣는다
shared_dirs=(backend/logs backend/media)

step() {
  last_step=$*
  printf '\n── %s\n' "$*"
}
last_step=""

# 팀즈 알림 — 주소는 SSM /<project>/backend/teams_webhook_url (백엔드 에러 알림과 같은 값). 없으면 아무것도 안 한다.
#   notify <제목> [줄 …]
# 알림이 실패해도 배포 · 롤백은 그대로 간다
notify() {
  local url
  url=$(aws ssm get-parameter --region "$AWS_REGION" --name "/$PROJECT/backend/teams_webhook_url" \
    --with-decryption --query Parameter.Value --output text 2>/dev/null) || return 0
  case $url in https://*) ;; *) return 0 ;; esac
  # -I — root 로 돈다. 현재 폴더 · PYTHON* 환경변수 · 사용자 site 의 모듈을 읽지 않는다 (앱 사용자 폴더에서 불려도)
  python3 -I - "$PROJECT · $DOMAIN" "$@" <<'PY' | curl -fsS --max-time 10 -H 'Content-Type: application/json' -d @- "$url" > /dev/null 2>&1 || true
import json, sys
where, title, *lines = sys.argv[1:]
text = lambda t, **kw: {"type": "TextBlock", "text": t, "wrap": True, **kw}
body = [text(title, weight="Bolder", size="Medium"), text(where, isSubtle=True, spacing="None")]
body += [text(line, spacing="Small") for line in lines if line]
card = {"type": "message", "attachments": [{
    "contentType": "application/vnd.microsoft.card.adaptive",
    "content": {"$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "type": "AdaptiveCard",
                "version": "1.4", "msteams": {"width": "Full"}, "body": body}}]}
sys.stdout.buffer.write(json.dumps(card, ensure_ascii=False).encode())
PY
}

# deploy/ 의 설정 파일을 이 서버 값으로 — 자리표시만 바꾼다. 설정의 본체는 deploy/ 에 있다.
#   render <파일> [루트]   루트 = 앱 코드 위치. 기본은 $app/current (예전 구조로 되돌릴 때만 $app)
# 공유 폴더(/srv/example/backend/logs 등)는 루트와 상관없이 shared 로 — nginx 의 /media alias, ReadWritePaths
# 유닛의 User · Group 은 이 서버의 앱 사용자로 — 옛 릴리스(User=ubuntu)로 롤백해도 지금 사용자로 돈다
render() {
  local root=${2:-$app/current} args=() d
  for d in "${shared_dirs[@]}"; do args+=(-e "s#/srv/example/$d#$app/shared/$d#g"); done
  sed "${args[@]}" \
    -e "s#/etc/letsencrypt/live/example\\.com/fullchain\\.pem#$ssl_dir/cert.pem#" \
    -e "s#/etc/letsencrypt/live/example\\.com/privkey\\.pem#$ssl_dir/key.pem#" \
    -e "s#/srv/example#$root#g" \
    -e "s#example\\.com#$DOMAIN#g" \
    -e "s#^User=.*#User=$user#" \
    -e "s#^Group=.*#Group=$group#" \
    -e 's/[[:space:]]*# CHANGE.*$//' \
    "$1"
}

# 앱 사용자가 없으면 만든다 — 로그인 셸 없음 · sudo 없음 · 홈은 $app_home
ensure_user() {
  local grp=--user-group
  if id -u "$user" > /dev/null 2>&1; then return 0; fi
  if getent group "$group" > /dev/null; then grp="--gid $group"; fi
  # shellcheck disable=SC2086
  useradd --system $grp --home-dir "$app_home" --create-home --shell /usr/sbin/nologin "$user"
  echo "앱 사용자 $user 를 만들었다 (sudo 없음)"
}

# 앱 사용자를 바꾼 서버(ubuntu → app)의 남은 릴리스 backend/ · shared 끝 폴더를 새 사용자 것으로.
# 맨 위 폴더가 이미 앱 사용자 것이면 아무것도 안 한다 — 바꾼 뒤로는 그 아래를 앱이 마음대로 바꿀 수 있어서, root 가 배포마다
# 훑으면 경로를 링크로 바꿔 끼워 다른 파일의 주인을 바꾸게 할 수 있다. chown -R -P 는 링크를 따라가지 않고 폴더를 연 채로 내려간다.
# 옛 사용자의 uv 캐시도 비운다 — 옛 .venv 파일은 그 캐시와 같은 파일(하드링크)이라, 주인이 바뀌면 앱이 그 사용자의 캐시를 고쳐
# 그 사용자(sudo 가 되는 ubuntu)가 다음에 uv 를 돌릴 때 실행되게 할 수 있다
adopt() {
  local old
  if [ ! -e "$1" ] || [ -L "$1" ]; then return 0; fi
  old=$(stat -c %U "$1")
  [ "$old" != "$user" ] || return 0
  chown -R -P -h "$user:$group" "$1"
  echo "주인 바꿈: $1 ($old → $user)"
  if [ "$old" != root ] && id -u "$old" > /dev/null 2>&1; then
    sudo -u "$old" -H setpriv --no-new-privs uv cache clean > /dev/null 2>&1 ||
      echo "⚠️ $old 의 uv 캐시를 비우지 못했다 — 서버에서 sudo -u $old -H uv cache clean" >&2
  fi
}

# 릴리스 하나의 주인을 맞춘다 — backend/ 만 앱 사용자 것(uv sync 가 .venv 를 만들고 앱이 .env 를 읽는다), 나머지는 root 것.
# root 가 읽는 deploy/ · infra/server/ 와 nginx 가 주는 frontend/ 를 앱 사용자가 못 고친다.
# backend/ 는 앱 사용자 권한으로만 돈다 (uv sync · 마이그레이션 · 앱)
#   own_release <릴리스 폴더>    새 릴리스 — 전부
#   lock_release <릴리스 폴더>   이미 있는 릴리스 — backend/ 밖만 (배포마다 .venv 를 다시 훑지 않게)
lock_release() {
  chown "$owner:$owner_group" "$1"
  find "$1" -mindepth 1 -maxdepth 1 ! -name backend -exec chown -R "$owner:$owner_group" {} +
}
own_release() {
  lock_release "$1"
  if [ -d "$1/backend" ]; then chown -R "$user:$group" "$1/backend"; fi
}

# 지금 current 가 가리키는 릴리스 이름 (없으면 빈 값)
current_release() {
  if [ -L "$app/current" ]; then basename "$(readlink "$app/current")"; fi
}

# releases/ 의 릴리스 이름을 오래된 순으로 (이름이 시각으로 시작한다)
list_releases() {
  if [ -d "$app/releases" ]; then find "$app/releases" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort; fi
}

# 릴리스 하나를 실제로 켠다 — 그 릴리스의 deploy/ 로 nginx · systemd 를 깔고 current 를 바꾼 뒤 재시작.
#   activate <릴리스 이름>   또는   activate legacy   (예전 구조 /srv/app 바로 아래로 — 첫 전환이 실패했을 때만)
# nginx -t 가 실패하면 nginx 설정을 되돌리고 1 — current 와 앱은 그대로다.
# `if ! activate …` 처럼 조건 안에서 부르면 set -e 가 함수 안에서 꺼지므로, 실패할 수 있는 줄은 직접 return 한다
activate() {
  local name=$1 dir root backup unit
  if [ "$name" = legacy ]; then
    dir=$app root=$app
  else
    dir=$app/releases/$name root=$app/current
  fi

  # 유닛에 User= 가 없으면 앱이 root 로 돈다 — 아무것도 바꾸기 전에 멈춘다
  unit=$(render "$dir/deploy/fastapi.service" "$root") || return 1
  if ! printf '%s\n' "$unit" | grep -qx "User=$user"; then
    echo "$name 의 deploy/fastapi.service 에 User= 줄이 없습니다 — 앱이 root 로 돌게 되어 멈춥니다" >&2
    return 1
  fi

  backup=$(mktemp -d)
  cp -a "$nginx_dir/nginx.conf" "$backup/"
  if [ -f "$nginx_dir/sites-available/app" ]; then cp -a "$nginx_dir/sites-available/app" "$backup/"; fi
  render "$dir/deploy/nginx.conf" "$root" > "$nginx_dir/nginx.conf"
  render "$dir/deploy/site.conf" "$root" > "$nginx_dir/sites-available/app"
  ln -sf "$nginx_dir/sites-available/app" "$nginx_dir/sites-enabled/app"
  if ! nginx -t; then
    cp -a "$backup/nginx.conf" "$nginx_dir/nginx.conf"
    if [ -f "$backup/app" ]; then
      cp -a "$backup/app" "$nginx_dir/sites-available/app"
    else
      rm -f "$nginx_dir/sites-enabled/app" "$nginx_dir/sites-available/app"
    fi
    rm -rf "$backup"
    echo "nginx 설정이 틀려서 되돌렸습니다 ($name 의 deploy/nginx.conf · site.conf 확인)" >&2
    return 1
  fi
  rm -rf "$backup"

  printf '%s\n' "$unit" > "$unit_file" || return 1
  systemctl daemon-reload || return 1
  systemctl enable fastapi || return 1

  if [ "$name" = legacy ]; then
    rm -f "$app/current"
  else
    # 새 링크를 만들어 이름을 바꾼다 — 바꾸는 순간에도 current 가 비는 때가 없다
    ln -sfn "releases/$name" "$app/current.tmp" || return 1
    mv -Tf "$app/current.tmp" "$app/current" || return 1
  fi
  systemctl restart fastapi || return 1
  systemctl reload nginx || return 1
}

# deploy/README.md 의 "배포 후 확인" 중 서버 안에서 되는 것. 실패하면 이유를 출력하고 1
#   health <기동 시각>   — 그 시각 이후의 기동 로그만 본다
health() {
  local since=$1 ok=""
  for _ in $(seq 1 30); do
    if curl -fsS -o /dev/null http://127.0.0.1:8000/api/health; then ok=1 && break; fi
    sleep 1
  done
  [ -n "$ok" ] || { echo "✗ 앱이 30초 안에 뜨지 않았습니다" >&2; return 1; }
  echo "✓ 앱 헬스체크"

  # env=local 로 뜨면 쿠키가 secure=False 로 나가서 세션이 안 잡힌다 — 다른 무엇보다 먼저.
  # ⚠️ grep -q 를 쓰지 않는다 — 찾자마자 끝나서 아직 쓰던 journalctl 이 SIGPIPE 로 죽고, pipefail(deploy.sh)이
  #    그 줄이 있는데도 실패로 본다 (기동 로그가 긴 앱에서 난다). 끝까지 읽고 버린다.
  # journald 가 기동 로그를 받아 적기까지 조금 늦을 수 있어 1초 간격으로 5번까지 다시 본다
  local logged=""
  for _ in 1 2 3 4 5; do
    if journalctl -u fastapi --since "$since" --no-pager | grep '근거: APP_ENV' > /dev/null; then logged=1 && break; fi
    sleep 1
  done
  [ -n "$logged" ] || {
    echo "✗ 기동 로그에 '근거: APP_ENV' 가 없습니다 — fastapi.service 의 APP_ENV=prod 확인" >&2
    return 1
  }
  echo "✓ env=prod (근거: APP_ENV)"

  # nginx 경유 (서버 인증서는 CF Origin / 자체 서명이라 브라우저용이 아니다 → -k)
  curl -fsSk -o /dev/null --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health" || {
    echo "✗ nginx 를 거친 헬스체크 실패 — deploy/site.conf 확인" >&2
    return 1
  }
  echo "✓ nginx 경유 헬스체크"
}

show_logs() {
  journalctl -u fastapi --since "$1" --no-pager | tail -n 40 >&2
}

# 최근 keep_releases 개만 남긴다. current 는 몇 번째든 지우지 않는다
prune() {
  local cur all n i
  cur=$(current_release)
  mapfile -t all < <(list_releases)
  n=${#all[@]}
  for ((i = 0; i < n - keep_releases; i++)); do
    [ "${all[i]}" = "$cur" ] && continue
    rm -rf "${app:?}/releases/${all[i]}"
    echo "정리: ${all[i]}"
  done
}
