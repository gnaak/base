---
name: morning-report
description: 무인 실행(/autopilot) 마무리의 아침 브리핑 페이지를 고정 양식의 HTML 파일로 만든다 (사무실 서류함 "아침 보고" · 휴대폰은 건물에서). DECISIONS.md · PROGRESS.md 를 읽어 JSON 만 채운다 — 디자인은 새로 하지 않는다. "/autopilot 마무리", "아침 페이지", "아침 보고 다시 만들어" 에 사용.
---

# 아침 브리핑 — 고정 양식

모양은 `template.html`(제목 · 글꼴 · 스타일), 그리는 건 `render.mjs` 다. **데이터(JSON)만 쓴다** — 레이아웃 · 색 · 글꼴은 손대지 않는다 (프로젝트마다 같은 모양).
Artifact 로 올리지 않는다 — 사무실 · 한도 뒤 재개 세션엔 그 도구가 없고, 파일은 늘 만들어진다.

## 순서

1. 아래 형식의 JSON 을 `.morning-report/report.json` 에 쓴다 (git 밖 폴더 — `.claude/` 아래에 두지 않는다, 게이트가 그 아래 편집을 막는다).
   `project` 에 표시명 (탭 제목이 된다)
2. `node .claude/skills/morning-report/render.mjs` — `.morning-report/report.html` 이 생긴다 (스크립트 없는 HTML · 글자는 알아서 이스케이프)
3. `DECISIONS.md` 요약의 `- 페이지:` 줄에 `.morning-report/report.html (사무실 서류함 "아침 보고")` 라고 적는다

## 쓰는 법 — 사람이 아침에 휴대폰으로 읽는다

- **쉬운 말.** U1 · F11 같은 ID, 파일 경로, 개발 용어(mTLS · userKey · scope)는 빼거나 풀어 쓴다. 설정 이름은 `how` 에만
- **짧게.** 한 항목 한두 문장. `today` 는 3개까지 — 가장 급한 것부터
- **`decide` 는 바꾸면 다시 개발해야 하는 것만** (DECISIONS 🔴 에서 수고가 "다시 개발" 인 것). 값 하나로 바뀌는 건 `settings` 로
- `**굵게**` · `` `코드` `` 만 쓸 수 있다. 그 밖의 마크다운 · HTML 은 글자 그대로 나온다

## JSON 형식

```json
{
  "project": "동네 클래스",
  "eyebrow": "무인 실행 결과 · 10월 4일 18:17 → 20:20",
  "headline": "우리 앱은 **5단계까지** 만들어졌어요",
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
| `decide` · `settings` | `DECISIONS.md` 🔴 (다시 개발 → decide, 값 하나 · 운영 · 일정 → settings) | |
| `tasks` | 🧑 사람이 할 일, 오래 걸리는 순 | |
| `blocked` | ⛔ 막힌 곳 | 절이 안 나온다 |
| `review` | 🔍 개발 메모 중 **사람이 확인할 것만**(실기기 · 화면 · 문구) 묶음으로 — 마이그레이션 · 의존성 같은 개발자 메모는 뺀다 | |
| `fine` | 🟡 확인 권장 | |
