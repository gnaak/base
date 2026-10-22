---
name: screen-spec
description: 다 만든 앱을 읽어 화면 기획서를 만든다 — 화면마다 HTML 시안(눌러 볼 수 있음) · 페이지 안내 · 테스트케이스, 목차 · 디자인 가이드 · UI 카탈로그, 더블클릭으로 여는 파일 하나. 고객사 · 기획자 · QA 에게 화면을 넘길 때. "화면 기획서 만들어줘", "기획서 뽑아줘", "화면설계서", "스토리보드", "테스트케이스 뽑아줘", "화면 정리해서 넘겨줘" 에 사용. 개발 전(앱 화면이 없을 때)에는 쓰지 않는다.
---

# 화면 기획서 — 다 만든 앱에서

양식(`template/`)은 프로젝트마다 같다 — 목차 · 기획서 창 · 시안 공통 동작 · 검사 · 묶기. **프로젝트에서는 내용만 만든다.**
양식이 모자라면 프로젝트의 사본이 아니라 이 스킬의 `template/` 을 고친다.

## 나오는 것 — `PRD/pages/`

| 파일 | 누가 | 무엇 |
| --- | --- | --- |
| `index.html` | 양식 | 목차 + 화면 보기 + 기획서 창(Ctrl+/ — 페이지 안내 · 테스트케이스, 읽기 전용) |
| `pages.js` | 메인 | 화면 목록 — 형식은 파일 머리 주석 |
| `assets/tokens.css` | `tools/tokens.mjs` | 앱 `frontend/src/index.css` 토큰 그대로 (손으로 안 고친다) |
| `assets/common.css` · `screen.js` | 양식 | 부품 · 공통 동작. 프로젝트가 부품을 바꿨으면 `common.css` 만 맞춘다 |
| `assets/app.js` · `dummy.js` | 메인 | 사이드바 메뉴 · 이 프로젝트 공통 부품 / 예시 데이터 `window.DUMMY` |
| `screens/{admin,client}/*.html` · `specs/…/*.md` · `*.tc.json` | `screen-writer` | 화면마다 시안 · 페이지 안내 · 테스트케이스 |
| `design-guide.html` · `ui-components.html` | `screen-writer` | 참조 문서 |
| `tools/build.mjs` · `smoke.mjs` | 양식 | 검사 + 파일 하나(`PRD/export/<서비스>_화면기획서_<기준일>.html`) / 브라우저로 화면마다 오류 확인 |

## 순서

### 0. 확인

- 앱 화면이 있는지 (`frontend/src/container/` 에 템플릿 말고 프로젝트 화면). 없으면 멈추고 "개발 전에는 `/plan` 의 페이지 맵" 이라고 알린다
- `PRD/pages/` 가 이미 있으면 AskUserQuestion — 바뀐 화면만 다시(추천 · `pages.js` 의 기준일 이후 git log 로 바뀐 container) / 전부 다시
- 시작 전에 한 줄: "화면 N개를 에이전트 M개가 나눠 그려요. 30분 안팎 걸려요."

### 1. 양식 깔기

```bash
mkdir -p PRD/pages && cp -r .claude/skills/screen-spec/template/. PRD/pages/
node PRD/pages/tools/tokens.mjs
```

### 2. 화면 목록 — `pages.js`

- 라우트(`frontend/src/App.tsx`) 하나 = 화면 하나. 모달 · 탭은 그 화면 안. 화면 없이 보내기만 하는 경로 · 없앤 화면은 `removed` 에 이유와 함께
- ID · F-ID 는 `PRD/03_PAGE.md` 에서. 03 에 있는데 라우트가 없으면 `removed`, 라우트가 있는데 03 에 없으면 새 ID
- 관리자 묶음 = 사이드바 메뉴 순서. 메뉴 밖 화면(상세 · 등록)은 들어오는 메뉴의 묶음에, 꼬리표 "메뉴 밖"
- 서비스 · 한 줄 · 설명은 `PRD/02_PRD.md` 1장 · `00_brief.md`. 로고는 `frontend/public` 에서 `assets/` 로 복사 (파일 이름은 영문)
- `date` = 오늘, `basis` = 실제로 읽은 것

### 3. 껍데기 · 예시 데이터 — 메인이 직접

- `app.js` — `frontend/src/container/admin/layout.tsx` 의 `adminMenu` 그대로. 여러 화면에 똑같이 반복되는 머리(상세 화면 머리 · 단계 줄)는 `init` 에
- `dummy.js` — `window.DUMMY = { today: "YYYY-MM-DD", … }`
  - **한 벌의 이야기** — 같은 회사 · 건이 목록 → 상세 → 다음 단계에 이어진다. 목록은 쪽이 넘어갈 만큼, 상태마다 하나 이상
  - **계산은 앱 규칙 그대로** — 금액 · 합계 · 비율은 backend 의 계산 코드를 읽어 같은 식으로. 길면 `PRD/pages/tools/make_dummy.mjs` 로 만든다
  - 개인정보는 가짜(`010-0000-0000` · `example.com`), 사진 자리는 `.ph-img`
- `common.css` — 프로젝트가 바꾼 부품(`DESIGN*.md` 0장 · `component/admin/ui`)이 있으면 맞춘다

### 4. 기준 시안 — 메인이 직접 하나

가장 많이 쓰는 목록 화면 하나를 세 벌 다 쓴다 (`pages.js` 꼬리표 "기준 시안"). 형식은 `screen-writer` 에이전트 파일 그대로.
`node PRD/pages/tools/build.mjs` 로 묶어 열어 본다 — 여기서 모양이 정해지고 나머지가 따라 그린다

### 5. 나머지 — `screen-writer` 병렬

- 화면 4~6개씩 한 에이전트에, 한 메시지에 여러 개 (`run_in_background: false`). 같은 흐름(목록 → 상세 → 등록)은 한 에이전트에
- 참조 문서 두 장(`design-guide` · `ui-components`)도 같은 메시지에 하나로
- 넘기는 것: 맡은 화면(key · ID · 이름 · 라우트 · 앱 소스 파일), 기준 시안 key, `dummy.js` 의 어느 건이 어느 화면에 나오는지
- 반환의 "모자란 것"은 메인이 `app.js` · `dummy.js` 에 넣고 그 화면만 다시 맡긴다

### 6. 검사 · 묶기

```bash
node PRD/pages/tools/build.mjs     # ❌ 0 이 될 때까지. ⚠️ 는 하나씩 보고 고치거나 이유가 있으면 둔다
node PRD/pages/tools/smoke.mjs     # 화면마다 스크립트 오류 · 빈 화면 · 휴대폰 폭 넘침
```

문제가 난 화면은 그 화면을 그린 `screen-writer` 에게 문제 줄을 그대로 넘겨 다시 맡긴다 (1회). 그래도 남으면 사람에게 알린다.

### 7. 마무리

- 커밋 `[기획] 화면 기획서 - 화면 N개 · 페이지 안내 · 테스트케이스` (`PRD/pages` · `PRD/export`)
- 사람에게: 파일 경로 · 화면 수 · 테스트케이스 수 · "확정 필요" 중 큰 것 몇 개 (앱과 PRD 가 다른 점부터).
  보내기는 사람이 "○○ 한테 보내" 할 때만 — 파일은 안 가니 저장소 경로로

## 하지 말 것

- 앱 코드 고치기 — 기획서는 읽기만. 앱 버그를 찾으면 그 화면의 "확정 필요" + 사람에게
- 앱에 없는 기능을 그리기 (PRD 에만 있으면 "확정 필요"에만)
- 프로젝트에서 `index.html` · `screen.js` · `tools/*` 고치기 — 양식은 이 스킬에서 고쳐 모든 프로젝트가 같게
- 시안에 진짜 개인정보 · 고객 원문
