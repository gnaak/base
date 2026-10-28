#!/bin/bash
# 내 PC 사무실 설치 · 건물 연결 (macOS 터미널) — install.ps1 의 Mac 판
# 건물(같이 쓰는 사무실 서버)이 '내 PC 연결' 창의 코드를 넣어 내려준다 — 사람은 한 줄만 붙여 넣는다:
#   curl -fsSL <건물 주소>/m/<코드> | bash
# 1) git: Xcode 명령줄 도구 (없으면 설치 창을 띄우고, 끝나면 같은 줄을 다시 붙여 넣게 한다)
# 2) Node.js: 관리자 비밀번호 없이 공식 압축본을 ~/.local/node 에 (Homebrew 는 비밀번호를 묻는다)
# 3) Claude Code: 공식 설치기  4) 템플릿 받기 (건물 압축본 · 또는 git 주소)  5) 받은 폴더 잠금 빼기 — 건물에서 여왕개미가 승인한 사람의 PC 다
#    GitHub 레포가 주어지면(팀원이 공유 레포를 받을 때) 템플릿 대신 그 레포를 clone 하고, 레포에 없는 .claude(git 밖)만 건물 템플릿에서 입힌다
# 6) 이 PC 사무실을 켜고 건물에 붙인다  7) Claude Code 로그인이 안 돼 있으면 터미널 새 창에서 로그인
set -u
HUB='__HUB__'
CODE='__CODE__'
TEMPLATE='__TEMPLATE__'
NAME='__DIR__'
REPO='__REPO__' # GitHub 레포 (주인/이름) — 비면 새 프로젝트(템플릿)
case "$REPO" in __REPO_*) REPO='' ;; esac # 레포 자리를 채우지 않는 옛 건물이 내려줘도 새 프로젝트로
case "$NAME" in /*) DIR="$NAME"; WHERE="$NAME" ;; *) DIR="$HOME/Desktop/$NAME"; WHERE="바탕화면/$NAME" ;; esac # WHERE: 건물 화면에 보일 자리 (짧게)

# 단계는 하늘색 "> ", 그 단계의 짧은 소식은 회색 — scripts/office.mjs 가 이어 찍는 단계와 같은 모양이다
say() { printf '\n\033[36m> %s\033[0m\n' "$1"; }
aside() { printf '\033[90m  %s\033[0m\n' "$1"; }
# 건물 화면의 '내 PC 연결' 창에도 같은 단계를 보낸다 (tools · claude · template — 나머지는 office.mjs). 못 보내도 설치는 그대로
CUR='' # 지금 단계 — 막히면 fail 이 이 단계를 실패로 알린다
report() {
  [ "$2" = doing ] && CUR="$1"
  note=$(printf '%s' "${3:-}" | tr '"\\\n' "' " | cut -c1-200)
  curl -fsS -m 5 -X POST -H 'Content-Type: application/json' --data "{\"step\":\"$1\",\"state\":\"$2\",\"note\":\"$note\"}" "$HUB/i/$CODE/progress" >/dev/null 2>&1 || true
}
fail() { printf '\n\033[31m멈췄어요 - %s\033[0m\n' "$1"; [ -n "$CUR" ] && report "$CUR" failed "$1"; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
export PATH="$HOME/.local/bin:$HOME/.local/node/bin:$PATH"

printf '\n\033[33m  내 PC 사무실 입주를 시작해요\033[0m\n'
aside '공구함 챙기기 > Claude Code 모셔 오기 > 사무실 도면 펼치기 > 짐 풀기 > 건물과 잇기'
aside '처음 Mac 은 5~10분쯤 걸려요. 끝났다는 초록 글씨가 나올 때까지 이 창을 닫지 말아 주세요'
aside "진행은 건물 화면의 '내 PC 연결' 창에서도 볼 수 있어요"

say '공구함 챙기는 중 (git · Node.js)'
report tools doing
if ! xcode-select -p >/dev/null 2>&1; then
  aside '개발자 도구(git) 설치 창을 띄워요 - 창에서 "설치" 를 누르고, 끝나면 같은 줄을 다시 붙여 넣어 주세요'
  report tools failed '개발자 도구(git) 설치 창을 띄웠어요. 설치가 끝나면 같은 줄을 다시 붙여 넣어 주세요'
  xcode-select --install >/dev/null 2>&1 || true
  exit 0
fi
have git || fail 'git 을 찾지 못했어요. 개발자 도구 설치가 끝났는지 확인해 주세요'

if ! have node; then
  aside 'Node.js 들여놓는 중 (사용자 폴더, 처음 한 번)'
  report tools doing 'Node.js 들여놓는 중 (처음 한 번)'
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
aside '공구함 준비 끝'
report tools done

say 'Claude Code 모셔 오는 중'
report claude doing
if have claude; then
  aside '이미 와 계세요'
  report claude done '이미 와 계세요'
else
  curl -fsSL https://claude.ai/install.sh | bash || fail 'Claude Code 를 설치하지 못했어요'
  report claude done
fi

if [ -n "$REPO" ]; then # GitHub 레포 받기 — 레포엔 .claude 가 없어(git 밖) 건물 템플릿에서 .claude 만 입힌다. 레포의 파일은 건드리지 않는다
  say "GitHub 에서 받는 중 ($REPO) -> $DIR"
  report template doing "$REPO -> $WHERE"
  if [ -d "$DIR/.git" ]; then
    aside '이미 받은 폴더예요 - 그대로 써요'
  else
    if [ -d "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then fail "$WHERE 폴더가 이미 있어요. 건물에서 폴더 이름을 바꿔 새 줄을 받아 주세요"; fi
    aside '처음이면 GitHub 로그인 창이 떠요 - 그 레포에 들어갈 수 있는 계정으로 로그인해 주세요'
    git clone "https://github.com/$REPO.git" "$DIR" || fail "레포를 받지 못했어요 ($REPO) - 주소 · 권한 · GitHub 로그인을 확인해 주세요"
  fi
  aside '사무실(.claude) 입히는 중'
  TGZ="$(mktemp)"
  curl -fsSL "$HUB/t/$CODE.tar.gz" -o "$TGZ" || fail '사무실(.claude)을 받지 못했어요'
  tar -xzmf "$TGZ" -C "$DIR" .claude || fail '사무실(.claude)을 입히지 못했어요'
  if [ ! -f "$DIR/tools/office/server.mjs" ]; then # 사무실이 git 밖인 레포(새 프로젝트) · 사무실로 만든 적 없는 레포 — 사무실 · 안내 페이지도
    tar -xzmf "$TGZ" -C "$DIR" tools/office scripts/office.mjs scripts/dev.mjs docs/guides || fail '사무실 파일을 입히지 못했어요'
  fi
  rm -f "$TGZ"
  # 받아온 프로젝트 표시 — /start 가 git 기록을 끊지 않고 이 PC 준비(도구 · DB)만 한다
  mkdir -p "$DIR/.claude/autopilot" && printf '{"repo":"%s"}\n' "$REPO" > "$DIR/.claude/autopilot/imported"
else
say "사무실 도면 펼치는 중 -> $DIR"
report template doing "$WHERE"
# 건물 설치로 받았는데 짐(사무실 패키지)을 끝까지 못 푼 폴더 — 창을 닫았거나 끊겼다. 사무실이 한 번도 켜진 적 없으니
# 도면을 새로 받아 덮는다 (고쳐진 설치 도구가 같이 온다 · 템플릿에 없는 파일은 그대로)
BROKEN=''
if [ -f "$DIR/scripts/office.mjs" ] && [ -z "$TEMPLATE" ] && [ -f "$DIR/.claude/autopilot/from-hub" ] && [ ! -f "$DIR/tools/office/node_modules/.package-lock.json" ]; then BROKEN=1; fi
if [ -f "$DIR/scripts/office.mjs" ] && [ -z "$BROKEN" ]; then
  aside '이미 받은 폴더예요 - 그대로 써요'
  # 건물 확인 잠금(.claude/hooks/lock.mjs)은 새 것으로 — 여왕개미가 내보낸 PC 를 막는 장치가 예전 폴더에도 들어가게.
  # 건물에서 받은 폴더면 사무실 새 단장까지 (새 직원 · 사무실 그림 · 새 단장 단추 — 만든 앱 코드는 그대로)
  if [ -z "$TEMPLATE" ]; then
    TGZ="$(mktemp)"
    if curl -fsSL "$HUB/t/$CODE.tar.gz" -o "$TGZ"; then
      tar -xzmf "$TGZ" -C "$DIR" .claude/hooks/lock.mjs 2>/dev/null || true
      if [ -f "$DIR/.claude/autopilot/from-hub" ]; then
        aside '새 직원 · 사무실 받아 오는 중 (사무실 새 단장)'
        { tar -xzmf "$TGZ" -C "$DIR" scripts/office.mjs 2>/dev/null && (cd "$DIR" && node scripts/office.mjs refresh --file "$TGZ" --no-restart); } || true
      fi
    fi
    rm -f "$TGZ"
  fi
elif [ -n "$TEMPLATE" ]; then # 건물이 git 저장소 주소를 주면 (공개 저장소)
  git clone --depth 1 "$TEMPLATE" "$DIR" || fail '사무실 도면(템플릿)을 받지 못했어요'
else # 아니면 건물이 내려주는 압축본 (프라이빗 저장소) — git 기록은 /start 가 새로 만든다
  [ -n "$BROKEN" ] && aside '지난번에 다 못 푼 폴더예요 - 도면을 새로 받아 덮어요'
  aside '건물에서 도면 받아 펼치는 중'
  mkdir -p "$DIR"
  curl -fsSL "$HUB/t/$CODE.tar.gz" | tar -xzm -C "$DIR" || fail '사무실 도면(템플릿)을 받지 못했어요'
fi
fi

# 건물 설치로 받은 폴더라는 표시 — 건물 화면의 "프로젝트 지우기" 는 이 표시가 있는 폴더만 지운다 (원래 있던 폴더를 실수로 지우지 않게)
mkdir -p "$DIR/.claude/autopilot" && printf '%s\n' "$HUB" > "$DIR/.claude/autopilot/from-hub"

if [ -f "$DIR/.claude/hooks/lock.json" ]; then
  rm -f "$DIR/.claude/hooks/lock.json"
  aside '출입문 잠금을 풀었어요 (여왕개미님이 승인한 PC)'
fi
report template done "$WHERE"

# 출입증 받기 > 짐 풀기 > 사무실 불 켜기 > 건물과 잇기 는 office.mjs 가 같은 모양으로 이어 찍고 건물에도 알린다
CUR=''
(cd "$DIR" && node scripts/office.mjs connect "$CODE" --hub "$HUB") || fail '건물에 붙지 못했어요. 위 글을 여왕개미님께 보여 주고, 건물에서 새 코드를 받아 다시 붙여 넣어 주세요'

# Mac 은 로그인 정보를 키체인에 둔다 — ~/.claude.json 의 계정 줄로 로그인했는지 본다
if ! grep -q '"oauthAccount"' "$HOME/.claude.json" 2>/dev/null; then
  say 'Claude Code 로그인 - 터미널 새 창이 열리면 안내대로 본인 Claude 계정으로 로그인해 주세요 (사무실 직원들이 이 계정으로 일해요)'
  osascript -e "tell application \"Terminal\" to do script \"cd '$DIR' && claude\"" >/dev/null 2>&1 || true
fi
if [ -n "$REPO" ]; then
  printf '\n\033[32m입주 완료! 받아온 프로젝트(%s)예요. 대표 책상에 /start 를 보내면 이 PC 준비(도구 · DB)만 하고, 기획 · 코드는 그대로 이어서 써요\n내 PC 사무실 폴더: %s\033[0m\n' "$REPO" "$DIR"
else
  printf '\n\033[32m입주 완료! 건물 화면이 내 PC 사무실로 바뀌어요. 대표 책상에 /start 를 보내면 무엇을 만들지부터 시작해요\n내 PC 사무실 폴더: %s\033[0m\n' "$DIR"
fi
