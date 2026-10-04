#!/bin/sh
# UserPromptSubmit 훅 — 준비 · 기획 중(/start · /plan)에 사용자가 새 메시지를 보내면 "커맨드를 다시 불러 허용을 다시 걸라" 고 알린다.
#
# 커맨드의 allowed-tools 는 그 커맨드를 부른 턴에만 유효하다. 사용자가 선택지(AskUserQuestion) 밖에서 메시지를 보내면 턴이 바뀌어 풀리고,
# 새로 받은 폴더(아직 신뢰 전)라 .claude/settings.json 의 허용도 안 먹어서 셸 명령마다 확인 창이 뜬다.
# 출력은 그대로 Claude 의 맥락이 된다. 조용히 지나가는 경우: PROJECT.md 가 있다(기획 끝 — 그 뒤는 autopilot 게이트가 맡는다) ·
# backend/.env 가 있는데 /start 브리프가 없다(이미 셋업한 저장소 — 템플릿을 고치는 원본 포함). session-start.sh 와 같은 조건이다.

root="${CLAUDE_PROJECT_DIR:-.}"

[ -f "$root/PROJECT.md" ] && exit 0

brief="$root/PRD/00_brief.md"
from_start=0
[ -f "$brief" ] && grep -q '/start 인터뷰' "$brief" 2>/dev/null && from_start=1
[ -f "$root/backend/.env" ] && [ "$from_start" = 0 ] && exit 0

# 셋업이 끝나고 리서치가 시작됐으면 기획(/plan), 아니면 준비(/start)
skill=start
[ -f "$root/backend/.env" ] && [ -d "$root/PRD/01_research" ] && skill=plan

cat <<EOF
[준비 · 기획 중 — 이어 가기 전에 허용을 다시 걸 것]
PROJECT.md 가 아직 없다. 커맨드의 미리 허용(allowed-tools)은 그 커맨드를 부른 턴에만 유효해서, 사용자가 이렇게 새 메시지를 보내면 풀린다 —
그대로 셸 명령을 쓰면 명령마다 "허용할까요?" 가 뜬다.
이 메시지가 준비 · 기획을 이어 가자는 뜻(계속 · 고고 · 답 · 정정 · 건너뛰기 등)이면, **다른 도구보다 먼저 Skill 로 \`$skill\` 을 다시 불러**
허용을 다시 걸고 이어 간다 (했던 단계는 건너뛴다 — 커맨드의 0 단계가 어디까지 했는지 본다). 사용자가 다른 일을 분명히 원하면 그걸 한다.
EOF
