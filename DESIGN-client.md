# DESIGN-client — 고객 화면 공통 (앱 · 웹)

고객 화면(`.theme-client` 아래)을 만들 때 루트 [`DESIGN.md`](DESIGN.md)(공통 · 토큰)와 함께 읽는다.
앱이면 [`DESIGN-app.md`](DESIGN-app.md), 웹이 메인이면 [`DESIGN-web.md`](DESIGN-web.md) 도 읽는다.

## 0. 사람이 정한 취향 (고객 공통)

루트 `DESIGN.md` 0장과 같은 규칙이다 — 아래 장 · `04_DESIGN.md` 보다 이기고, 기획 · 무인 개발은 바꾸지 않는다 (다르게 해야 하면 `DECISIONS.md` 에).

**글씨 단계 — 이 여섯 개만 쓴다** (웹 기준 — 앱은 `DESIGN-app.md` 0장 "글씨 크기": 머리 14px 가 가장 크고 그 아래 13px 부터)

| 단계 | 크기 · 굵기 | 쓰는 곳 |
| --- | --- | --- |
| 페이지 제목 | 16px · 600 | 화면 맨 위 제목 하나 — **글자 중 가장 크다** (하위 화면 머리 줄 `ClientHeader` 제목 · 모달 제목은 14px — 창 안 본문 · 설명 · 버튼은 13px, 굵기로 나눈다) |
| 섹션 제목 | 15px · 600 | 카드 · 묶음 제목 |
| 본문 | 14px · 400 | 대부분의 글 (입력칸과 같다) |
| 보조 | 13px · 400 · `text-text-sub` | 설명 · 날짜 · 버튼 글씨 |
| 작은 글씨 | 12px · 400 · 줄 간격 좁게(`leading-snug`) · `text-text-sub` | 각주 · 약관 링크 · 뱃지 · 항목 아래 설명 |
| 큰 숫자 | 28px · 700 · `tabular-nums` | 스트릭 · 달성률처럼 강조할 숫자 하나 |
| 앱 이름 | 32–44px · 800 · `font-brand` | 시작 화면 · 헤더의 워드마크 (로고 컴포넌트가 그린다) |

- **설명(작은 글씨)은 위 글과 띄우고, 줄끼리는 좁게** — 라벨 · 제목 바로 아래 설명은 `mt-1`(4px), 여러 줄이면 `leading-snug`.
  작은 글씨에 `leading-relaxed` 를 쓰지 않는다 (줄 사이가 위 글과의 간격보다 넓어져 어느 글에 붙은 설명인지 흐려진다)
- 드롭다운은 둥근 목록(`Select`) — 네이티브 `<select>` 를 쓰지 않는다
- 흰 컨트롤의 테두리는 하나 — 입력칸 · 드롭다운 · 흰 버튼(`sub1`) · 안 고른 라디오 카드 모두 1px `input-border`.
  흰 바탕 위에서 경계가 보여야 한다. 옅은 그림자 링(`shadow-border`)으로 대신하지 않는다
- 삭제(`danger`) 버튼은 **다크에서 옅게** — 라이트는 빨간 면 + 흰 글자, 다크는 옅은 빨강 면(`point-red/15`) + 빨간 글자.
  다크에서 빨간 면을 그대로 칠하면 화면에서 그것만 튄다 (`Button` 기본값이라 화면에서 따로 칠하지 않는다)
- 한 폼 안의 입력칸 · 드롭다운 높이는 라디오 카드와 같게 (`lg`)

**휴대폰 · PC 둘 다 (PWA 여도 웹으로 들어오는 사람이 있다)**
- 휴대폰이 기본이고, 넓어지면 내용도 넓힌다. 휴대폰 폭 기둥(448px)에 PC 를 가두지 않는다
- `PageContainer size="sm"` 은 로그인 · 가입 폼만. 앱 화면은 기본(md), 소개 · 랜딩은 lg. 목록 · 카드는 `md:grid-cols-2`
- 확인은 두 폭에서 — 375px · 1280px

**한 줄로**
- 목록 한 줄 · 단계 · 설명은 **웬만하면 한 줄**이다. 길면 먼저 줄인다 ("주소창 오른쪽의 설치 아이콘을 눌러요" → "주소창의 설치 아이콘을 눌러요")
- 두 줄이 불가피하면 괄호 같은 **덧붙임을 아랫줄로** 내린다 — 본문 한 줄 + 아랫줄 12px · `text-text-sub`. 한 줄 안에 "(Safari 는 아래쪽 …)" 처럼 붙여 두 줄로 꺾이게 하지 않는다
- 이름 · 이메일처럼 짝인 값은 쌓지 않고 한 줄에 — 이름은 왼쪽, 이메일은 오른쪽(`ListRow trailing`, 길면 말줄임). 창 제목도 한 줄에 들어가게 쓴다

**빈 화면**
- 페이지 위아래 여백은 **같게 16px** (`PageContainer` 기본) — 화면마다 `pt-8` 같은 걸 더하지 않는다. 하단 메뉴가 있으면 아래만 메뉴 높이만큼
- **머리 · 본문 · 바닥만 있는 화면은 한 장** — 고객 레이아웃이 화면 높이(`min-h-svh-safe`, safe-area 를 뺀 100svh)를 주고 화면이 그걸 채운다.
  내용이 짧으면 스크롤이 생기지 않고, 길면 그대로 자란다. `h-screen` · `h-[100svh]` 를 화면마다 다시 박지 않는다 (노치 폰에서 safe-area 만큼 스크롤된다)
- 화면에 빈 상태(`EmptyState`)만 있으면 **본문의 세로 가운데** — `<PageContainer fill><EmptyState fill …/></PageContainer>`.
  "아직 등록된 정보가 없어요" · 검색 결과 없음 · 불러오기 실패 · 404 전부. 위에 제목 · 탭이 있어도 남는 칸의 가운데, `PageFrame` 본문 안이면 `EmptyState fill` 만
- **한 화면에 같은 버튼은 하나** — 빈 상태에 다음 할 일 버튼(`action`)이 있으면 머리의 같은 버튼(추가 · 만들기)은 숨긴다.
  목록이 생기면 머리 버튼이 돌아온다 (불러오는 중 · 실패면 머리에 둔다)
- 빈 상태의 다음 할 일 버튼은 **머리 버튼과 같은 모양** — 아이콘까지 (`leftIcon={<Plus />}` "심기" 처럼). 글자만 있으면 무엇을 하는 버튼인지 애매하다

**시작 · 로그인 화면 (고객 공통)**
- 어느 쪽이든 **로그인 화면 본문에 고지 · 안내 블록을 두지 않는다** — 받는 항목 · 연령은 동의 시트(앱)나 처리방침 · 약관 본문(웹)에.
  규제 리서치가 "로그인 전에 알려야" 한다고 해도 그 자리가 아니다. 버튼 위를 글로 채우면 버튼이 엄지 자리에서 밀려난다
- 약관 링크 자리 · 동의 시트는 앱과 웹이 다르다 — `DESIGN-app.md` · `DESIGN-web.md` 의 "시작 · 로그인 화면"
- 아이디 · 비밀번호를 적는 폼 로그인: **로고 · 폼 · 안내를 한 덩어리로 세로 가운데** — `<PageContainer size="sm" fill className="items-center justify-center">`.
  위에 붙이면 PC · 큰 폰에서 아래가 텅 빈다
- 대표 그림은 앱 아이콘 타일, 작게 — 폭 160px 이하 (`DESIGN.md` 0장 "로고")
- 한 줄 소개는 **앱 이름을 다시 쓰지 않는다**(바로 위가 로고). 두 줄이 되면 **뜻 단위로 직접 끊는다**(`<br />`) —
  폭에 맡기면 "…바로 예약까지 / 해요" 처럼 구절 끝이 다음 줄로 떨어진다. 첫 화면이라 더 눈에 띈다

**문서 화면 (약관 · 처리방침 · 공지처럼 긴 글)**
- 글씨는 한 단계 작게 — 소제목 13px · 600 · `text-text-main`(본문과 같은 크기에 굵기로만 — 머리 줄 제목 14px 보다 작게), 본문 13px · 줄 간격 `leading-normal` · `text-text-sub`, 시행일 · 각주 12px
- **간격은 세 단계로 달리 준다 — 소제목 → 본문 8px, 문단 사이 4px, 섹션 사이 24px.** 소제목은 본문과 떨어져야 제목으로 읽히고,
  같은 섹션의 문단은 가까워야 한 덩어리로 읽힌다 (줄 간격 여백이 더해져 4px 여도 문단은 나뉘어 보인다). 셋이 같으면 어디서 끊기는지 안 보인다

---

## 1. 고객 화면 킷 — `component/client/ui`

고객 화면의 컴포넌트는 **정해져 있다** — 프로젝트마다 다른 건 토큰 값(테마)뿐이고, 컴포넌트를 새로 지어내지 않는다 (phase 를 몇 번 돌아도 한 모양으로 남게).
API 는 관리자 킷(`DESIGN-admin.md` 1장)과 같은 이름 — `variant="main"|"sub1"|"sub2"|"danger"` · `size` · `leftIcon` · `rightIcon` · `full` · `value`/`onChange(값)` …

### 규칙 — 고객 화면은 이 킷만 쓴다 (린트)

- `src/container/client/**` · `src/component/client/**` 에서 날 `<button>` `<input>` `<select>` `<textarea>` 는
  **`npm run lint` 에러**다 (`eslint.config.js` 의 `CLIENT_KIT_RULES`). 날 태그는 킷(`component/client/ui/` · `layout/`) 안에만 있다
- 킷에 없는 컨트롤이 필요하면 페이지에 그리지 말고 `component/client/ui/` 에 추가한다 — 그때도 토큰 클래스만
  (`rounded-control` · `h-control-*` · `bg-bg-card` …). 킷을 묶은 조합(예: `planCard`)은 `component/client/{도메인}/` 에 — 여러 페이지가 써도 `ui/` 가 아니다 (`ui/` 는 린트 예외라)
- 범위 밖: 소셜 로그인 버튼(`hooks/auth/` — 각 사 가이드 색) · `ThemeToggle`(`component/common/` — 관리자와 같이 쓴다)
- 눈으로 확인: 개발 서버의 **`/dev/ui`**(`container/dev/uiPreview.tsx` — 쓰는 모양도 여기) — 모든 컴포넌트 · 상태 + 데모 테마 셋(기본 · 둥글고 따뜻한 · 각지고 단단한) + 라이트/다크.
  "프로젝트 테마" 칸에 `data-theme` 이름을 넣으면 `index.css` 의 실제 테마로 본다. 운영 빌드에는 없다 (`import.meta.env.DEV`)

### 컴포넌트

| 경로 | 컴포넌트 | 관리자 짝 · 메모 |
|---|---|---|
| `ui/button.tsx` | **Button** — main · sub1(흰 면 + 1px 테두리) · sub2(옅은 회색) · danger · ghost / `loading`(진행 중 — disabled · `aria-busy` · 스피너) | Button. `type` 기본 "button". ghost · loading 은 고객에만 |
| `ui/iconButton.tsx` | **IconButton** — 글자 없는 버튼, `label` 필수(aria-label) | — (뒤로 · 닫기 · 장바구니) |
| `ui/textField.tsx` · `textArea.tsx` | **TextField** · **TextArea** — label · hint · error · required, aria 연결 | InputBox · TextareaBox. 글자 크기는 `DESIGN.md` 0장 "크기 · 입력" · hover · 포커스는 같은 1px 주 색 테두리 |
| `ui/select.tsx` | **Select** — 직접 그린 둥근 목록 (네이티브 `<select>` 대신 — 0장) | SelectBox 와 같은 방식. 목록은 body 로 portal 해서 모달 안에서도 안 잘린다 |
| `ui/checkbox.tsx` · `toggle.tsx` · `radioGroup.tsx` | **Checkbox** · **Toggle**(`role="switch"`) · **RadioGroup**(카드형 선택) | Checkbox · Toggle · RadioButton |
| `ui/card.tsx` · `badge.tsx` · `listRow.tsx` | **Card**(flat · raised) · **Badge**(neutral · success · warning · error · info) · **ListRow**(`to` → 링크, `onClick` → 버튼) | — |
| `ui/emptyState.tsx` · `skeleton.tsx` · `spinner.tsx` | **EmptyState** · **Skeleton** · Spinner | Skeleton · Loading |
| `ui/themeModeToggle.tsx` | **ThemeModeToggle** — 아이콘 버튼 하나, 지금 모드의 아이콘(해 · 달)이 보이고 누르면 바뀐다 (웹은 머리 오른쪽 · 앱은 설정 화면) | 관리자는 상단 `ThemeToggle` (아이콘 둘) |
| `ui/modal.tsx` · `confirmModal.tsx` · `toast.tsx` | **Modal**(어디서나 가운데 · `sheet` 면 휴대폰에서 바텀시트 — 로그인 동의만) · **ConfirmModal** · **Toast** — 고르는 기준은 `DESIGN.md` 0장 "모달" | Modal · ConfirmModal · Toast 와 같은 API (+ children · loading) |
| `layout/clientHeader.tsx` · `bottomTab.tsx` · `pageContainer.tsx` · `pageFrame.tsx` | **ClientHeader**(뒤로 · 제목 · 오른쪽) · **BottomTab**(NavLink, safe-area) · **PageContainer**(최대 폭 · 여백) · **PageFrame**(머리 고정 · 본문만 스크롤 — 탭 화면) | — |

킷 내부용: `dialogShell.tsx`(모달 껍데기 — ESC · 스크롤 잠금 · 포커스) · `themePortal.tsx` · `field.tsx` · `fieldStyle.ts`.

### 테마가 덮어쓸 수 있는 토큰 — 이 목록만

`.theme-client[data-theme="x"]`(라이트) · `.dark .theme-client[data-theme="x"]`(다크) 에서 **아래 변수만** 덮어쓴다.
컴포넌트 · 클래스는 손대지 않는다.

| 묶음 | 변수 | 라이트·다크 |
|---|---|---|
| 강조 | `--primary` `--primary-light` `--primary-dark` | 둘 다 |
| 배경 | `--bg` `--bg-card` `--bg-sub` `--bg-hover` `--bg-active` `--bg-disabled` | 둘 다 |
| 글자 | `--text-main` `--text-sub` `--text-disabled` `--text-placeholder` `--text-inverse` | 둘 다 |
| 선 | `--border` `--border-strong` `--border-focus` `--shadow-border` | 둘 다 |
| 입력 | `--input-bg` `--input-border` | 둘 다 |
| 상태 | `--point-green` `--point-red` `--point-amber` `--point-blue` `--success-bg` `--error-bg` `--warning-bg` `--info-bg` | 둘 다 — 바꾸면 흰 배경 · 흰 글자 대비 4.5:1 을 다시 확인 |
| 면 | `--overlay` `--surface-raised` `--skeleton-base` `--skeleton-shine` | 둘 다 |
| **모양** | `--radius-control` `--radius-card` `--radius-sheet` `--control-h-sm` `--control-h-md` `--control-h-lg` | 라이트 규칙에 한 번 — 다크 규칙이 안 덮으니 그대로 간다 |
| **글씨** | `--text-client-item`(14px) · `--text-client-strong`(15px) | 라이트 규칙에 한 번 — 앱은 둘 다 13px (`DESIGN-app.md` 0장) |
| **글꼴** | `--font-client` · `--font-brand` | 라이트 규칙에 한 번 (웹폰트 로딩은 phase 1 이 `index.html` · `index.css` 에) |

- 덮어쓰지 않는 것: `--ship` `--preview` `--develop`(관리자 워크플로 색 — 킷이 안 쓴다), 고정 radius 클래스(`rounded-comfy` 등 — 관리자용),
  브랜드 로그인 색(`kakao` · `google`)
- 모양 값은 공백 RGB 가 아니라 그대로 CSS 길이(`14px`)다. 색 변수는 `DESIGN-tokens.md` 4장의 ⚠️ 그대로 — 테마마다 라이트 · 다크 둘 다, 기본 테마도 `[data-theme]` 를 붙인다

### 알아 둘 것

- **글꼴** — `index.css` 의 전역 `*` 가 요소마다 글꼴을 박아서 부모 글꼴이 상속되지 않는다. 그래서
  `:where(.theme-client, .theme-client *)` 가 `--font-client` 로 다시 잡는다 (code · `font-mono` 는 그대로)
- **테마는 `.theme-client` 요소 자체에 건다** (`container/client/layout.tsx`) — 모달 · 토스트는 `document.body` 로 portal 되는데(`frontend/CLAUDE.md` 코딩 컨벤션)
  body 는 `.theme-client` 밖이라, `themePortal.tsx` 가 가장 가까운 `.theme-client` 의 `data-theme` 과 인라인 `--*` 변수를 portal 감싸개로 옮긴다.
  중간 요소에 변수를 두면 모달에 안 따라간다
- 글자색 · 배경은 `.theme-client` 요소에서 다시 잡는다(`bg-bg text-text-main`) — body 의 값은 `:root` 토큰으로 계산돼 내려온다
- safe-area(노치 · 홈 인디케이터)는 body 가 네 방향 모두 비운다. 화면에 붙는 것(BottomTab · 시트 · 토스트 · sticky 헤더)만 따로 비운다
