#!/bin/bash
# 내 PC 사무실 설치 · 건물 연결 (macOS 터미널) — install.ps1 의 Mac 판
# 건물(같이 쓰는 사무실 서버)이 '내 PC 연결' 창의 코드를 넣어 내려준다 — 사람은 한 줄만 붙여 넣는다:
#   curl -fsSL <건물 주소>/m/<코드> | bash
# 1) git: Xcode 명령줄 도구 (없으면 설치 창을 띄우고, 끝나면 같은 줄을 다시 붙여 넣게 한다)
# 2) Node.js: 관리자 비밀번호 없이 공식 압축본을 ~/.local/node 에 (Homebrew 는 비밀번호를 묻는다)
# 3) Claude Code: 공식 설치기  4) 템플릿 받기 (건물 압축본 · 또는 git 주소)  5) 받은 폴더 잠금 빼기 — 건물에서 대표가 승인한 사람의 PC 다
# 6) 이 PC 사무실을 켜고 건물에 붙인다  7) Claude Code 로그인이 안 돼 있으면 터미널 새 창에서 로그인
set -u
HUB='__HUB__'
CODE='__CODE__'
TEMPLATE='__TEMPLATE__'
NAME='__DIR__'
case "$NAME" in /*) DIR="$NAME" ;; *) DIR="$HOME/Desktop/$NAME" ;; esac

say() { printf '\n\033[36m> %s\033[0m\n' "$1"; }
fail() { printf '\n\033[31m멈췄어요 - %s\033[0m\n' "$1"; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
export PATH="$HOME/.local/bin:$HOME/.local/node/bin:$PATH"

if ! xcode-select -p >/dev/null 2>&1; then
  say '개발자 도구(git) 설치 창을 띄워요 - 창에서 "설치" 를 누르고, 끝나면 같은 줄을 다시 붙여 넣어 주세요'
  xcode-select --install >/dev/null 2>&1 || true
  exit 0
fi
have git || fail 'git 을 찾지 못했어요. 개발자 도구 설치가 끝났는지 확인해 주세요'

if ! have node; then
  say 'Node.js 설치 (사용자 폴더, 처음 한 번)'
  case "$(uname -m)" in arm64) ARCH=arm64 ;; *) ARCH=x64 ;; esac
  FILE=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep -o "node-v[0-9.]*-darwin-$ARCH.tar.gz" | head -1)
  [ -n "$FILE" ] || fail 'Node.js 를 찾지 못했어요 (인터넷 연결을 확인해 주세요)'
  mkdir -p "$HOME/.local"
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$FILE" | tar -xz -C "$HOME/.local" || fail 'Node.js 를 받지 못했어요'
  rm -rf "$HOME/.local/node"
  mv "$HOME/.local/${FILE%.tar.gz}" "$HOME/.local/node"
  for rc in "$HOME/.zshrc" "$HOME/.bash_profile"; do # 새 터미널에서도 node 가 잡히게
    grep -q '.local/node/bin' "$rc" 2>/dev/null || echo 'export PATH="$HOME/.local/node/bin:$PATH"' >> "$rc"
  done
fi
have node || fail 'Node.js 를 찾지 못했어요'

if ! have claude; then
  say 'Claude Code 설치 (공식 설치기)'
  curl -fsSL https://claude.ai/install.sh | bash || fail 'Claude Code 를 설치하지 못했어요'
fi

if [ -f "$DIR/scripts/office.mjs" ]; then
  say "이미 받은 폴더 - $DIR"
elif [ -n "$TEMPLATE" ]; then # 건물이 git 저장소 주소를 주면 (공개 저장소)
  say "템플릿 받기 -> $DIR"
  git clone --depth 1 "$TEMPLATE" "$DIR" || fail '템플릿을 받지 못했어요'
else # 아니면 건물이 내려주는 압축본 (프라이빗 저장소) — git 기록은 /start 가 새로 만든다
  say "템플릿 받기 -> $DIR"
  mkdir -p "$DIR"
  curl -fsSL "$HUB/t/$CODE.tar.gz" | tar -xzm -C "$DIR" || fail '템플릿을 받지 못했어요'
fi

# 건물 설치로 받은 폴더라는 표시 — 건물 화면의 "프로젝트 지우기" 는 이 표시가 있는 폴더만 지운다 (원래 있던 폴더를 실수로 지우지 않게)
mkdir -p "$DIR/.claude/autopilot" && printf '%s\n' "$HUB" > "$DIR/.claude/autopilot/from-hub"

if [ -f "$DIR/.claude/hooks/lock.json" ]; then
  rm -f "$DIR/.claude/hooks/lock.json"
  say '받은 폴더 잠금을 뺐어요 (건물에서 승인받은 PC)'
fi

say '내 PC 사무실을 켜고 건물에 붙이기'
(cd "$DIR" && node scripts/office.mjs connect "$CODE" --hub "$HUB") || fail '건물에 붙지 못했어요. 건물에서 새 코드를 받아 다시 붙여 넣어 주세요'

# Mac 은 로그인 정보를 키체인에 둔다 — ~/.claude.json 의 계정 줄로 로그인했는지 본다
if ! grep -q '"oauthAccount"' "$HOME/.claude.json" 2>/dev/null; then
  say 'Claude Code 로그인 - 터미널 새 창이 열리면 안내대로 본인 Claude 계정으로 로그인해 주세요'
  osascript -e "tell application \"Terminal\" to do script \"cd '$DIR' && claude\"" >/dev/null 2>&1 || true
fi
printf '\n\033[32m끝 - 건물 화면이 내 PC 사무실로 바뀌어요. 대표 책상에 /start 를 보내면 무엇을 만들지부터 시작해요\n내 PC 사무실 폴더: %s\033[0m\n' "$DIR"
