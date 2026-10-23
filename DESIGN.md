# DESIGN — base 디자인 시스템

화면 규칙은 **이 파일(공통 · 토큰) + 만드는 화면 종류의 파일**만 읽는다.

| 만드는 화면 | 읽을 파일 |
| --- | --- |
| 관리자 (`/admin/**`) | 이 파일 + [`DESIGN-admin.md`](DESIGN-admin.md) |
| 고객 - 앱 (휴대폰이 메인 · PWA · 스토어 앱) | 이 파일 + [`DESIGN-client.md`](DESIGN-client.md) + [`DESIGN-app.md`](DESIGN-app.md) |
| 고객 - 웹이 메인 | 이 파일 + [`DESIGN-client.md`](DESIGN-client.md) + [`DESIGN-web.md`](DESIGN-web.md) |

고객 화면이 앱인지 웹인지는 기획의 `PRD/04_DESIGN.md` 가 한 줄로 적는다 (정해지지 않았으면 웹 — 템플릿 기본).
고객 화면은 **정해진 킷(`component/client/ui`, `DESIGN-client.md` 1장)** 을 쓰고 톤만 프로젝트마다 다르다 —
`/plan` 이 업종 디자인 리서치로 `PRD/04_DESIGN.md` 에 테마별 **토큰 값**을 적으면, phase 1 이 고객 레이아웃 최상단의
`.theme-client[data-theme]` 범위에서 토큰(색 · 모양 · 글꼴)을 덮어쓴다. 테마 전환은 `data-theme` 값 하나.

Vercel 콘솔 계열의 절제된 시스템 — **깊이를 선이 아니라 1px 링(그림자)으로** 주고, 색은 거의 쓰지 않으며, 음수 트래킹으로 밀도를 만든다.
토큰은 `frontend/src/index.css`(CSS 변수)에 있고 `frontend/tailwind.config.js` 가 Tailwind 클래스로 노출한다.

---

## 0. 사람이 정한 취향 — 화면을 만들기 전에 먼저 읽는다

사람이 실제 화면을 보고 정한 것들이다. 아래 장의 일반 규칙과 부딪히면 **이 장이 이긴다**.
**기획(`04_DESIGN.md`) · 무인 개발은 이 장을 바꾸지 않는다** — 플랫폼 검수 · 접근성 때문에 달라야 할 것 같으면 따르지 말고
`DECISIONS.md` 에 "0장과 다르게: 무엇을 · 왜(출처)" 로 올린다. 사람이 아침에 정한다.
부품 기본값으로 담을 수 있는 건 이미 부품에 들어 있다 (쓰기만 하면 된다) — 여기 적힌 건 그 이유와, 부품이 못 막는 배치 · 순서 규칙이다.
이 파일의 0장은 **모든 화면 공통**이다. 고객 화면(앱 · 웹) 공통은 `DESIGN-client.md`, 한 종류에만 해당하는 것은 그 `DESIGN-*.md` 의 0장에 있다.

**크기 · 입력**
- 버튼은 **sm 이 기본** — 관리자 · 고객 둘 다. 꽉 찬 버튼(`full`)만 한 단계 두툼하게 md(크기를 안 적으면 저절로) — 단 창(모달) 안 버튼은 꽉 차도 sm (부품이 맞춘다).
  **`size` 는 적지 않는다** — 중요한 버튼이라고 `size="md"` 로 키우지 않는다 (강조는 `variant="main"`). 예외는 휴대폰에서 자주 누르는 주요 버튼의 `size="lg"`,
  표 안의 글자 버튼(PDF 받기 · 발송 같은 동작)의 `size="xs"` 뿐 — 수정 · 삭제는 글자 버튼이 아니라 `RowActions` 아이콘
- 관리자 입력칸 · 드롭다운 · 날짜도 **sm(32px · 글자 14px)이 기본** — 버튼과 한 줄에 놓여도 높이가 같다.
  예외는 관리자 로그인 폼(꽉 찬 로그인 버튼과 세로로 쌓여 md)
- 작게 — 고객 킷 컨트롤 기본 sm(32px) · 버튼 글자 13px · 입력 · 드롭다운 · 여러 줄 입력 글자 14px(휴대폰도 — 아이폰 확대는 viewport `maximum-scale=1` 로 막는다) · 모달 제목 14px — 창 안에서 가장 큰 글자. 설명 · 본문 · 버튼은 13px, 제목은 굵기로 나눈다 (문서 화면과 같은 방식)
- **손가락 44px 는 크기를 키워서 맞추지 않는다** — 고객 `Button` · `IconButton` 이 보이는 크기는 그대로 두고 누르는 칸만 투명하게 44px 로 넓힌다.
  "터치 영역" 을 이유로 기본 크기를 md · lg 로 올리거나 control 높이 토큰을 키우지 않는다
- 포커스는 **진한 2px 선**(주 색 — 고른 카드와 같다). 퍼지는 그림자 링은 쓰지 않는다

**그림 · 아이콘 · 로고 — 직접 그리지 않는다**
- 아이콘 · 일러스트 SVG 를 손으로 그리지 않는다 (식물 · 캐릭터처럼 생긴 것). 어설퍼 보인다 —
  **로고 · 앱 아이콘(브랜드 심볼)만 예외**로 원 · 호 · 둥근 선 같은 단순한 도형으로 직접 짓는다 (아래 "로고")
- **브랜드(로고 · 앱 아이콘 · 시작 화면 대표 그림 · 탭 아이콘)에는 외부 이모지 · 아이콘 모음을 쓰지 않는다** — Fluent Emoji 같은 이모지,
  lucide 아이콘 그대로 · 가공 모두. 남의 그림이라 브랜드가 안 되고, 같은 그림을 쓰는 다른 앱과 구분이 안 된다
- 아이콘은 `lucide-react`. 브랜드 로고는 각 사 공식 파일(카카오 · 구글은 `assets/client/login/`)
- 화면 속 일러스트 · 캐릭터 · 단계 그림(브랜드가 아닌 것)은 **상업 이용이 무료인 에셋을 찾아 받는다** — 예: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji)(MIT · 식물 · 사물 · 표정이 단계별로 많다) · [unDraw](https://undraw.co/)(빈 화면 · 소개).
  `frontend/src/assets/` 에 두고 출처 · 라이선스를 `frontend/src/assets/CREDITS.md` 에 한 줄씩

**로고 · 앱 아이콘 — 없으면 하나를 정해 넣는다**
- 고객사가 준 로고가 있으면 그것을 쓴다 (`PRD/sources/` 에 넣는다)
- 없으면 phase 1 이 **하나를 정해 바로 넣는다** — 후보를 늘어놓고 묻지 않는다. 세부는 사람이 나중에 다듬는다
- 모양: 앱 아이콘 = 단색 타일(주 색) + 이름 · 서비스에서 나온 단순한 심볼 하나, 워드마크 = 앱 이름을 `font-brand` 로 + 심볼과 이어지는 작은 포인트.
  아이콘 모음(lucide) 그대로 · 이모지 · 그라데이션 · 빛 번짐은 쓰지 않는다 (AI 가 만든 티가 난다). 워드마크의 포인트도 같은 심볼에서 따온다
- 시작 화면의 대표 그림은 **앱 아이콘 타일** — 따로 그림을 두지 않는다. 나중에 이미지 생성(GPT 등)으로 바꿔도 넣을 곳은 아래와 같다
- 넣을 곳: `assets/client/brand/app-icon.svg` · `component/client/brand/logo.tsx`(`variant="icon" | "name" | "both"` · `size` = 워드마크 글자 px, 타일은 그 1.6배) · 저장소 루트 `brand/app-icon-600.png`(스토어 · 콘솔 제출용, Playwright 로 SVG 를 그려 저장)
  · PWA 아이콘 `frontend/public/pwa-192x192.png` · `pwa-512x512.png`(꽉 찬 정사각형 — 모서리는 기기가 둥글린다)
  · **`frontend/public/image.png` 를 같은 PNG 로 덮어쓴다** — 탭 아이콘(favicon) · `og:image` · 관리자 로그인 로고가 전부 이 파일 하나를 본다. 안 덮으면 템플릿 그림이 그대로 나간다

**빈 값 · 빈 화면 (관리자 · 고객 공통)**
- **데이터가 없으면 아이콘 + 한 줄을 그 칸의 가운데에** — 글자 한 줄만 띄우지 않는다. 관리자 `component/admin/ui/emptyState` · 고객 `component/client/ui/emptyState`.
  관리자 `Table` 은 데이터가 없으면 이미 그렇게 그린다 (`rowCount` 줄만큼 높이도 지킨다). 데이터가 있으면 있는 줄만 — 모자란 줄을 빈 줄로 채우지 않는다
- 관리자 화면에 빈 상태만 남으면(아직 데이터 없음 · 불러오기 실패 · 권한 없음) **남는 칸의 세로 가운데** — 페이지 맨 바깥 `div` 에 `flex-1`
  (레이아웃이 높이를 넘긴다), 빈 상태는 `EmptyState fill`. `py-24` 같은 여백으로 내려 맞추지 않는다 (화면 높이마다 어긋난다)
- **줄표는 `-`** — 화면 글자에 긴 줄표(`—` · `–` · `ㅡ`)를 쓰지 않는다. 빈 값은 `-`(`Table` 기본 칸이 그렇다), 구분은 `·` · 쉼표. `npm run lint` 가 막는다

**모달**
- "~할까요?" 같은 예/아니오는 `ConfirmModal`, 안에 내용(입력 · 선택 · 목록)이 있으면 `Modal`. 본문 없는 `Modal` 은 쓰지 않는다
- **휴대폰에서도 창은 가운데** — `ConfirmModal` · `Modal` 둘 다 (부품 기본값). 바텀시트는 로그인 동의처럼 긴 체크 목록만 `Modal sheet`.
  더보기 메뉴 · 안내 · 고르기 목록도 가운데 창이다. 본문 없이 묻거나 알리기만 하는 창은 `sheet` 를 적어도 가운데
- 모달의 닫기(X)는 오른쪽 위에 띄운다 — 자리를 차지하지 않아 설명이 창 끝까지 간다 (제목만 X 자리를 비운다)
- 본문(내용)이 끝나고 버튼 줄까지는 16px — 멀면 버튼이 다른 덩어리처럼 보인다 (`Modal` 이 맞춘다)

**이 장을 늘리는 법** — 사람이 화면을 보고 "이렇게" 라고 하면: 부품 기본값으로 바꿀 수 있으면 부품을 고치고(모든 화면이 따라온다),
배치 · 순서처럼 부품이 못 막는 건 0장에 한 줄 — 모든 화면이면 이 파일, 고객 공통이면 `DESIGN-client.md`, 한 종류(관리자 · 고객 앱 · 고객 웹)면 그 `DESIGN-*.md`. 같은 말을 두 번 듣지 않게 한다.

---

## 1. 원칙

1. **선이 아니라 링으로 띄운다** — `border` 대신 `shadow-border`. 1px 링은 레이아웃 크기를 바꾸지 않아 hover · focus 에서 요소가 밀리지 않는다 (흰 컨트롤의 테두리는 0장)
2. **색은 정보일 때만** — 회색조가 기본, 색은 상태(성공 · 경고 · 위험)나 단 하나의 강조에만. 장식으로 칠하지 않는다
3. **큰 글자일수록 좁게** — 제목은 음수 트래킹(`tracking-title` · `tracking-heading`)으로 조인다. 기본값은 한글에서 특히 헐겁다
4. **숫자는 `tabular-nums`** — 표 · 지표에서 자릿수가 흔들리면 싸 보인다
5. **로딩은 스켈레톤으로** — 0 을 먼저 그리면 실제 값으로 바뀔 때 숫자가 튄다

**화면 공통 동작**
- 다크모드는 `ThemeProvider`(`src/context/ThemeProvider.tsx`)가 `<html>` 에 `.dark` 를 붙여 켠다. 처음엔 OS 설정을 따르고,
  `ThemeToggle`(`component/common/themeToggle.tsx`)로 고르면 localStorage `theme` 에 남는다. 관리자 상단 바와 고객 첫 화면 헤더가 같은 토글을 쓴다.
  첫 페인트는 `index.html` 의 인라인 스크립트가 맡는다
- 텍스트 선택을 막지 않는다 (전역 `user-select: none` 없음 — 버튼만 막는다). 판매자 정보 · 약관 · 표의 값은 복사돼야 한다
- 한글 줄바꿈은 띄어쓰기에서 (`body` 의 `word-break: keep-all`) — 음절에서 끊기면 "있습니 / 다" 처럼 한 글자가 떨어진다

---

## 2. 색

### 시맨틱 토큰 (라이트/다크 자동 전환)

| 그룹 | 클래스 | 용도 |
|---|---|---|
| 배경 | `bg-bg` `bg-bg-card` `bg-bg-sub` `bg-bg-hover` `bg-bg-active` `bg-bg-disabled` | 페이지 / 카드 / 옅은 면 / 상태 |
| 텍스트 | `text-text-main` `text-text-sub` `text-text-disabled` `text-text-placeholder` `text-text-inverse` | 본문 / 보조 / 비활성 |
| 선 | `border-line` `border-line-strong` `border-line-focus` | 구분선 (강조는 `shadow-border` 선호) |
| 강조 | `bg-primary` `bg-primary-light` `bg-primary-dark` | 라이트에서 near-black, 다크에서 near-white |
| 상태 | `text-point-green` `point-red` `point-amber` `point-blue` (= `success` `error` `warning` `info`) | 값 자체를 칠할 때 |
| 상태 배경 | `bg-success-bg` `bg-error-bg` `bg-warning-bg` `bg-info-bg` | 아주 옅은 틴트. 뱃지 · 알림 |
| 입력 | `bg-input-bg` `border-input-border` | 폼 컨트롤 |
| 면 | `bg-overlay` `bg-surface-raised` | 모달 · 드로어 뒤 어둠(`bg-overlay/40`) · 떠 있는 면 |
| 형광펜 | `bg-highlight` | 나란히 비교하는 두 안의 차이 (라이트 옅은 노랑 · 다크 어두운 노랑) |
| 스켈레톤 | `bg-skeleton-base` `bg-skeleton-shine` | `Skeleton` 컴포넌트가 쓴다 |
| 워크플로 | `text-ship` `text-preview` `text-develop` | Vercel식 배포 단계 색. 선택적 |

- ⚠️ `bg-point` 는 없다 — `point` 에 DEFAULT 를 두지 않았다. `point-red` 같은 하위 키만 쓴다
- **흰 글자는 `text-text-inverse`** (`text-white` 아님) — 다크모드에서 `primary` 가 거의 흰색이 된다
- 색 없는 맨 `border` 는 Tailwind 기본 gray-200 고정색이 나온다 — 항상 `border-line` 같은 토큰을 같이 붙인다

### 고정색 — 브랜드 로그인 버튼뿐

| 클래스 | 용도 |
|---|---|
| `bg-kakao` `hover:bg-kakao-hover` `text-kakao-text` | 카카오 로그인 버튼 (카카오 가이드 색) |
| `bg-google` `hover:bg-google-hover` `border-google-border` `text-google-text` | 구글 로그인 버튼 (구글 가이드 색) |

각 사 가이드가 색을 정해 둬서 다크모드에서도 안 바뀐다. 이 둘 말고는 고정색을 쓰지 않는다 — `bg-white` · `gray-*` · `[#hex]` 는
다크모드 · 고객 화면 테마가 닿지 않는다 (`npm run lint` 가 막는다).

---

## 3. 타이포그래피

`sans`: Geist → Pretendard → system · `mono`: Geist Mono → ui-monospace.
폰트는 `frontend/public/fonts/` 에 있고 `index.css` 의 `@font-face` 가 가변 폰트로 로드한다. Pretendard 는 CDN 에서 받아 한글을 맡는다.

| 클래스 | 값 | 쓰는 곳 |
|---|---|---|
| `tracking-display` | −0.06em | 초대형 제목 (48px+) |
| `tracking-heading` | −0.04em | 섹션 제목 (32px) |
| `tracking-title` | −0.04em | 페이지 제목 (24px) |
| `tracking-tight` | −0.02em | 본문 · 라벨 (16px) |

- **크기는 임의값(`text-[13px]`)을 쓴다** — Tailwind 기본 스케일(14/16/18)은 이 밀도에 비해 성기다. 관리자 화면은 11 · 12 · 13 · 15 · 18 · 22px 위주
- 모노스페이스(`font-mono`)는 **식별자에만** — 워드마크(`base · admin`), 코드, 파일 경로

### 글(카피) — 사람이 읽는 문구는 AI 티를 뺀다

랜딩 · 소개 · 마케팅 · 빈 화면 안내 등 **사람이 읽는 문구**는 아래로 한 번 훑는다. 핵심은 "누가 무엇을 한다"를 구체적으로 — 추상 · 선언 · 나열로 알맹이를 가리지 않는다.

- **대비 구조 금지** — "단순히 A가 아니라 C다", "A보다 B에 가깝다". 그냥 "C다"로. 꼭 대비가 필요하면 "~을 넘어서"
- **추상어 조합 금지** — "정서의 결", "여운의 농도", "맥락의 밀도". 무슨 뜻인지 구체적으로 쓰거나 뺀다 ("감성적으로"를 추상어로 때우지 않는다)
- **선언형 마무리 금지** — "중요한 것은 ~입니다", "기준은 분명합니다". 새 내용이 없으면 빼고 구체적 행동 · 근거를 바로 쓴다
- **지시대명사 확인** — "그 기준", "이를 통해" 가 앞에서 가리키는 대상이 있는지. 없으면 대상을 직접 쓰거나 빠진 과정을 채운다
- **사전적 합성어 반복 금지** — "판단 기준", "작동 구조", "운영 관점" 이 반복되면 실제로 무엇을 하는지 풀어 쓴다
- **3단계 나열 금지** — "A, B, 그리고 C가 중요합니다". 셋이 실제로 연결될 때만. 아니면 가장 중요한 것만, 또는 각각 행동으로
- **주어를 밝힌다** — "분석하고 개선합니다" (누가?). 담당이 정해졌으면 그 팀을, 안 정해졌으면 사람을 임의로 넣지 말고 "~할 담당자를 정할 예정"
- **두루뭉술 금지** — "함께 봅니다" 대신 "저장 · 공유 수를 비교하고 반응 높은 주제를 정리합니다"
- **간결하게** — 수식을 걷어내고 핵심만
- **끝맺음을 한 가지로** — 한 화면 · 한 문서 안에서 해요체("…저장해요.")와 명사형("…체크 기록.")을 섞지 않는다. 고객 화면은 해요체가 기본

---

## 4. 모양

### radius

| 클래스 | 값 | 쓰는 곳 |
|---|---|---|
| `rounded-micro` | 2px | 아주 작은 뱃지 |
| `rounded-subtle` | 4px | 뱃지 · 칩 |
| `rounded` | 6px | 기본 (버튼 · 입력) |
| `rounded-comfy` | 8px | 카드 · 패널 |
| `rounded-image` | 12px | 이미지 · 썸네일 |
| `rounded-tab` / `rounded-nav-pill` | 64px / 100px | 탭 · 필 |

위는 고정값(관리자용)이다. **고객 화면 킷은 아래 모양 토큰만 쓴다** — 값이 `index.css` 의 CSS 변수라 테마가 모양을 바꿀 수 있다.
기본값은 지금 화면 그대로라 테마가 없으면 아무것도 안 바뀐다.

| 클래스 | 변수 | 기본값 | 쓰는 곳 |
|---|---|---|---|
| `rounded-control` | `--radius-control` | 8px (관리자 버튼의 `rounded-lg`) | 버튼 · 입력칸 · 뱃지 · 체크박스(절반) |
| `rounded-card` | `--radius-card` | 12px | 카드 · 목록 묶음 · 토스트 |
| `rounded-sheet` | `--radius-sheet` | 16px | 모달 · 바텀시트 윗모서리 |
| `h-control-sm` · `min-h-` · `w-` · `min-w-` | `--control-h-sm` | 32px | **기본** — 버튼 · 입력칸 · 아이콘 버튼 · 선택 · 체크 · 토글 · 뱃지 (size 를 안 적으면 sm) |
| `h-control-md` · … | `--control-h-md` | 38px | 조금 큰 버튼 · 입력칸 |
| `h-control-lg` · … | `--control-h-lg` | 44px — **손가락 터치 권장** | 휴대폰에서 자주 누르는 주요 버튼(결제 등) · 목록 한 줄 |
| `font-client` | `--font-client` | Geist → Pretendard (`font-sans` 와 같다) | 고객 화면 전체 (`.theme-client` 아래는 자동) |
| `font-brand` | `--font-brand` | `--font-client` 와 같다 | 앱 이름(워드마크)만 — 프로젝트마다 개성 있는 글꼴 하나 (본문 · 숫자에는 쓰지 않는다) |

### 그림자

| 클래스 | 용도 |
|---|---|
| `shadow-border` | **시그니처.** 1px 링 (1장 원칙 1). 라이트/다크 자동 전환 |
| `shadow-subtle` | 살짝 떠 있는 느낌 |
| `shadow-card` | 다층 카드 스택 (링 + 근접 + 원거리) |
| `shadow-focus` | 포커스 링 (2px 배경색 + 2px 파랑) |

### 모션

`animate-fade-slide`(150ms) · `animate-shimmer`(스켈레톤) · `animate-drawer-in`(180ms) · `animate-fade-in` · `animate-caret`.
**150~180ms 를 넘기지 않는다** — 관리자 도구에서 긴 애니메이션은 느리게 느껴진다.

---

## 5. 바꿀 때

색감은 **`index.css` 의 CSS 변수만** 고친다 — `tailwind.config.js` 는 그 변수를 가리킬 뿐이다.
예: `:root { --primary: 37 99 235; }` · `.dark { --primary: 96 165 250; }`

**고객 화면만 바꿀 때**는 `:root` 가 아니라 범위 클래스에 쓴다 — `:root` 를 바꾸면 관리자 화면까지 바뀐다.

```css
/* 고객 레이아웃 최상단 요소: <div class="theme-client" data-theme="a"> */
.theme-client[data-theme="a"]       { --primary: 194 65 12; }
.dark .theme-client[data-theme="a"] { --primary: 251 146 60; }  /* 없으면 다크모드에서도 라이트 값이 나온다 */
```

> ⚠️ 테마가 여럿이면 **모든 테마가 같은 변수를 라이트 · 다크 둘 다** 정의하고, 기본 테마도 `[data-theme]` 를 붙여 쓴다.
> - 다크 값이 빠진 변수는 그 요소에 선언된 라이트 값이 `<html class="dark">` 에서 물려받는 값을 이겨서, 다크모드에서도 라이트로 나온다
> - 기본 테마를 `[data-theme]` 없는 `.dark .theme-client` 로 쓰면 다른 테마의 `.theme-client[data-theme="b"]` 와
>   우선순위가 같아져, 작성 순서에 따라 테마끼리 값이 섞인다

> ⚠️ 값은 **공백으로 구분한 RGB 숫자**다 (`37 99 235`, `#2563eb` 아님) — `rgb(var(--primary) / <alpha-value>)` 로 쓰기 때문이고, 그래야 `bg-primary/50` 이 동작한다.
