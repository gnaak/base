#!/bin/sh
# SessionStart 훅 — 막 받은 템플릿이면 Claude 에게 "첫 메시지부터 /start 흐름으로" 를 알려 준다.
#
# 대화 화면에서는 Claude 가 먼저 말을 걸 수 없다 (initialUserMessage 는 `claude -p` 에서만 된다).
# 그래서 첫 메시지가 "안녕" 이든 아이디어든 /start 를 친 것처럼 이어 가게 한다 — 사용자가 명령을 몰라도 된다.
#
# Node 가 없는 PC(처음 쓰는 사람)에서도 돌아야 해서 sh 로 쓴다. 출력은 그대로 Claude 의 맥락이 된다.
# 조용히 지나가는 경우: PROJECT.md 가 있다(기획 끝) · backend/.env 가 있다(이미 셋업한 저장소 — 템플릿을 고치는 원본 포함)

root="${CLAUDE_PROJECT_DIR:-.}"

# 받은 폴더 잠금 — 주인 PC 가 아니고 오늘 안 열었으면 비밀번호부터 묻게 한다 (lock.mjs). 아래 안내는 열린 뒤에 이어 간다
if command -v node >/dev/null 2>&1; then
  node "$root/.claude/hooks/lock.mjs" session-start 2>/dev/null
elif [ -f "$root/.claude/hooks/lock.json" ]; then
  echo "[잠긴 폴더] 이 PC 에 Node 가 없어 잠금을 확인할 수 없다 — 사람에게 https://nodejs.org 에서 LTS 를 설치하고 VS Code 를 다시 열자고만 말한다."
fi

# 새로 받은 폴더(신뢰 전)는 .claude/settings.json 의 허용(allow)을 무시하고, 스킬의 allowed-tools 도 먹지 않아 셸 명령마다 확인 창이 뜬다.
# git 에 안 올라가는 settings.local.json 의 허용은 신뢰 전에도 먹으므로, 없으면 settings.json 의 allow 목록을 그대로 옮겨 만든다.
# 금지(deny)는 settings.json 의 것이 신뢰와 상관없이 그대로 걸린다.
local_settings="$root/.claude/settings.local.json"
if [ ! -f "$local_settings" ] && [ -f "$root/.claude/settings.json" ]; then
  allow=$(awk '/"allow": *\[/ {on=1; next} on && /\]/ {exit} on {print}' "$root/.claude/settings.json")
  [ -n "$allow" ] && printf '{\n  "permissions": {\n    "allow": [\n%s\n    ]\n  }\n}\n' "$allow" > "$local_settings"
fi

[ -f "$root/PROJECT.md" ] && exit 0

brief="$root/PRD/00_brief.md"
if [ -f "$brief" ] && grep -q '/start 인터뷰' "$brief" 2>/dev/null; then
  cat <<'EOF'
[처음 쓰는 프로젝트 — /start 가 중간에 멈춰 있다]
PRD/00_brief.md 는 있는데 PROJECT.md 가 없다. 사용자의 첫 메시지에 답할 때, 지난번 준비를 이어서 할지 한 줄로 묻고
"예" 면 **Skill 로 `start` 를 부른다**(인자 "이어서" — 0 단계가 했던 단계를 건너뛴다). 파일을 읽어서 따라 하지 않는다 —
Skill 로 불러야 그 미리 허용(allowed-tools)이 걸려 셸 명령마다 확인 창이 뜨지 않는다. 사용자가 다른 일을 분명히 원하면 그걸 한다.
EOF
  exit 0
fi

[ -f "$root/backend/.env" ] && exit 0

cat <<'EOF'
[처음 연 템플릿 — 아직 아무것도 정하지 않았다]
이 폴더는 막 받은 템플릿이다 (PROJECT.md · backend/.env 가 없다). 사용자는 개발자가 아닐 수 있고 /start 를 모를 수 있다.
사용자의 첫 메시지가 무엇이든(인사 · 아이디어 · 고객과 나눈 대화나 계약서를 붙여넣은 긴 글 · "뭐부터 해?") **/start 를 친 것처럼**
다른 도구보다 먼저 **Skill 로 `start` 를 부른다** — 첫 메시지에 아이디어나 자료가 있으면 그걸 인자로 넘기고,
없으면 인자 없이 (start 1단계가 "무엇을 만들까요?" 를 묻는다). 파일을 읽어서 따라 하지 않는다 —
Skill 로 불러야 그 미리 허용(allowed-tools)이 걸려 셸 명령마다 확인 창이 뜨지 않는다.
**새 프로젝트인지는 묻지 않는다** — origin 이 gnaak/base 이고 커밋이 수백 개여도 템플릿을 그대로 받으면 원래 그렇다.
`backend/.env` 가 없다는 것(git 에 안 올라간다)이 곧 "막 받은 새 프로젝트" 라는 뜻이다. 그대로 start 0 단계의 git 끊기부터 한다.
사람의 답이 필요한 곳은 전부 AskUserQuestion 이다 — Remote Control 로 볼 때 그래야 휴대폰 알림이 간다.
단, 사용자가 다른 일(템플릿 자체를 고치기 · 질문)을 분명히 원하면 그걸 하고, /start 는 원할 때 하자고만 말한다.
EOF
# 사무실(tools/office)이 띄운 세션은 BASE_OFFICE=1 — 대표는 사무실 화면을 보고 있다
if [ -n "$BASE_OFFICE" ]; then
  echo '사무실(대표 책상)에서 온 세션이다 — 정해진 안내 문구 없이 실장 말투로 짧게 인사하고 바로 시작한다. 사무실은 이미 열려 있으니 start 의 "사무실을 연다" 는 건너뛴다.'
else
  echo '첫 답의 맨 앞에 한 줄로 알린다: "처음이시네요 — 만들 것을 같이 정하고, 이 PC 에서 돌아가게 준비한 뒤, 기획까지 갈게요."'
fi
