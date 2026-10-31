#!/bin/bash
# authorized_keys 의 base 블록을 KEYS(줄마다 공개키 하나)로 다시 쓴다. deploy.sh 가 **SSH 사용자(ubuntu) 권한으로** 부른다:
#
#   sudo -u <SSH 사용자> -H setpriv --no-new-privs env KEYS=<키> SSH_DIR=<~/.ssh> bash -s < ssh_keys.sh
#
# root 로 돌리지 않는 이유 — ~/.ssh 는 그 사용자 것이라, 그 사용자 권한을 얻은 누군가가 검사와 쓰기 사이에 파일을 링크로 바꿔 끼워
# root 가 /etc/shadow 같은 파일을 쓰거나 주인을 바꾸게 할 수 있다. 사용자 권한이면 닿아도 자기 파일뿐이다.
#
# `# BEGIN base-managed` 부터 `# END base-managed` 까지만 우리 것이다. 블록 밖(손으로 넣은 키)은 그대로 둔다.
# 블록이 처음 생길 때 블록 밖에 KEYS 와 같은 줄이 있으면(표시 전 배포가 덧붙인 것) 블록으로 옮긴다.
#
# 출력 "LEFTOVER <n>" — 블록을 처음 만들었는데 블록 밖에 키가 n줄 남았다 (표시 전 배포가 덧붙인 옛 키일 수 있다)
# 종료 코드 — 0 됨 · 2 읽지 못했거나 표시가 깨짐 · 3 링크 · 그 밖 실패. 0 이 아니면 authorized_keys 는 그대로다
set -euo pipefail

begin="# BEGIN base-managed"
end="# END base-managed"
dir=$SSH_DIR
file=$dir/authorized_keys

if [ -L "$dir" ] || [ -L "$file" ]; then exit 3; fi
[ -f "$file" ] || [ -n "$KEYS" ] || exit 0

umask 077
mkdir -p "$dir"
chmod 700 "$dir"
touch "$file"
fresh=1
if grep -qxF "$begin" "$file"; then fresh=""; fi

tmp=$(mktemp "$dir/.authorized_keys.XXXXXX")
trap 'rm -f "$tmp"' EXIT
# exit 2 = 표시가 깨졌다 (BEGIN 만 있음 · 두 번 · END 가 먼저) — 어디까지가 우리 것인지 몰라 그대로 둔다
B=$begin E=$end awk '
  BEGIN { b = ENVIRON["B"]; e = ENVIRON["E"]; n = split(ENVIRON["KEYS"], k, "\n")
          for (i = 1; i <= n; i++) if (k[i] ~ /[^ \t]/ && !(k[i] in want)) { want[k[i]] = 1; keys[++nk] = k[i] } }
  { s = $0; sub(/\r$/, "", s) }
  s == b { if (open || seen) bad = 1; open = 1; seen = 1; next }
  s == e { if (!open) bad = 1; open = 0; next }
  open { next }
  { line[++m] = $0; plain[m] = s }
  END {
    if (bad || open) exit 2
    for (i = 1; i <= m; i++) if (seen || !(plain[i] in want)) print line[i]
    if (nk) { print b; for (i = 1; i <= nk; i++) print keys[i]; print e }
  }' "$file" > "$tmp" || exit 2
chmod 600 "$tmp"
mv -f "$tmp" "$file"

if [ -n "$fresh" ] && [ -n "$KEYS" ]; then
  echo "LEFTOVER $(sed "/^$begin\$/,/^$end\$/d" "$file" | grep -cv '^[[:space:]]*\(#\|$\)' || true)"
fi
