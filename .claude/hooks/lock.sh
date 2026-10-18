#!/bin/sh
# PreToolUse 훅 — 받은 폴더 잠금(lock.mjs pre-tool). Node 가 없으면 잠금을 확인할 수 없으니, 잠금이 있는 폴더는 막는다
# (없을 때 그냥 지나가면 Node 를 안 깐 PC 에서는 잠금이 없는 것과 같다).
dir="$(dirname "$0")"
if command -v node >/dev/null 2>&1; then
  exec node "$dir/lock.mjs" pre-tool
fi
[ -f "$dir/lock.json" ] || exit 0
printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"[잠긴 폴더] 이 PC 에 Node 가 없어 잠금을 확인할 수 없다. 사람에게 https://nodejs.org 에서 LTS 를 설치하고 VS Code 를 다시 연 뒤 이어 가자고만 말한다 (셸로 설치하지 않는다 — 막혀 있다)."}}'
