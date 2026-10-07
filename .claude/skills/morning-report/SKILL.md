---
name: morning-report
description: 무인 실행(/autopilot) 마무리의 아침 브리핑 페이지를 고정 양식으로 만들어 비공개 Artifact 로 올린다. DECISIONS.md · PROGRESS.md 를 읽어 JSON 만 채운다 — 디자인은 새로 하지 않는다. "/autopilot 마무리", "아침 페이지", "휴대폰 페이지 다시 올려" 에 사용.
---

# 아침 브리핑 — 고정 양식

양식은 `template.html` 하나다. **데이터만 바꾼다** — 레이아웃 · 색 · 글꼴은 손대지 않는다 (프로젝트마다 같은 모양이어야 아침에 바로 읽힌다).
넓은 화면은 왼쪽 요약 · 오른쪽 본문 두 칸, 휴대폰은 한 줄.

## 순서

1. `template.html` 을 `.morning-report/report.html` 로 복사한다 (git 에 안 올라가는 폴더).
   ⚠️ `.claude/` 아래에 두지 않는다 — 무인 실행 게이트가 그 아래 편집을 막고(마무리 중에도 켜져 있다), 확인 창도 뜬다
2. `<title>` 의 `PROJECT_NAME` 을 표시명으로 바꾼다 (redeploy 해도 같은 이름)
3. `<script type="application/json" id="report">` 안의 `{}` 를 아래 형식의 JSON 으로 바꾼다.
   **문자열에 `<` 를 쓰지 않는다** (꼭 필요하면 전각 `＜`) — 닫는 script 태그가 섞이면 JSON 이 태그 밖으로 빠져나가 페이지가 깨지거나
   그 뒤가 스크립트로 돈다. 역슬래시 이스케이프는 쓰는 도중 `<` 로 풀릴 수 있어 믿지 않는다.
   다 쓴 뒤 `report.html` 에서 `</script` 가 **2번**(양식 그대로)인지 Grep 으로 확인한다
4. 올린다 — `DECISIONS.md` 에 이전 페이지 URL 이 있으면 Artifact `read` 로 먼저 읽고 그 `url` 로 publish (같은 주소 유지),
   없으면 새로 publish (`icon: "checklist"`, `description` 한 문장). 이 페이지는 `capabilities` 를 쓰지 않는다
5. 받은 URL 을 `DECISIONS.md` 요약의 `- 페이지:` 줄에 적는다

## 쓰는 법 — 사람이 아침에 휴대폰으로 읽는다

- **쉬운 말.** U1 · F11 같은 ID, 파일 경로, 개발 용어(mTLS · userKey · scope)는 빼거나 풀어 쓴다. 설정 이름은 `how` 에만
- **짧게.** 한 항목 한두 문장. `today` 는 3개까지 — 가장 급한 것부터
- **`decide` 는 바꾸면 다시 개발해야 하는 것만** (DECISIONS 🔴 의 "구조"). 값 하나로 바뀌는 건 `settings` 로
- `**굵게**` · `` `코드` `` 만 쓸 수 있다. 그 밖의 마크다운 · HTML 은 글자 그대로 나온다

## JSON 형식

```json
{
  "eyebrow": "무인 실행 결과 · 10월 4일 18:17 → 20:20",
  "headline": "habitat 은 **5단계까지** 만들어졌어요",
  "meta": "푸시 · 배포는 안 했어요",
  "phases": [{ "n": 1, "name": "디자인 기반", "status": "ok", "why": "" }],
  "checks": [{ "label": "완료 기준", "value": "49 충족 · 0 미충족", "tone": "good" }],
  "today": ["**사업자 등록부터** — 토스 로그인 · 앱 등록이 전부 여기에 걸려요"],
  "decide": [{ "title": "관리자 화면을 첫 출시에 넣을까요", "now": "지금은 없어요", "alt": "출시 전에 사용자 목록 · 정지만", "why": "사용자를 정지할 방법이 없어요" }],
  "tasks": [{ "title": "사업자 등록", "detail": "없으면 개인사업자 → 앱인토스 콘솔에 등록 (영업일 1–2일)" }],
  "blocked": ["무엇이 왜 막혔는지 · 치워 둔 곳(stash 이름)"],
  "settings": [{ "title": "같이하기 정원", "now": "5명", "how": "`group_capacity`" }],
  "review": [{ "group": "실제 폰에서 볼 것", "items": ["토스 내비게이션 바"] }],
  "fine": ["디자인 테마 — 기본 a, `data-theme` 하나로 b · c 를 볼 수 있어요"],
  "footer": "원본은 저장소의 `DECISIONS.md`"
}
```

| 키 | 어디서 | 비면 |
| --- | --- | --- |
| `phases` | `PROGRESS.md` — `status` 는 `ok` · `fail` · `skip`(사람이 건너뜀) · `todo` | 칸이 안 그려진다 |
| `checks` | 마무리 `/verify full` — `tone` 은 `good` · `warn` · `bad` | |
| `decide` · `settings` | `DECISIONS.md` 🔴 (구조 → decide, 설정 · 운영 · 일정 → settings) | |
| `tasks` | 🧑 사람이 할 일, 오래 걸리는 순 | |
| `blocked` | ⛔ 막힌 곳 | 절이 안 나온다 |
| `review` | 🔍 검토 필요를 묶음으로 | |
| `fine` | 🟡 확인 권장 | |
