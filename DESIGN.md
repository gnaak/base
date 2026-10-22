# DESIGN — base 디자인 시스템

> **1~7장은 관리자(콘솔) 화면 기준이다.** 고객 화면은 **정해진 킷(`component/client/ui`)** 을 쓰고 톤만 프로젝트마다 다르다 —
> `/plan` 이 업종 디자인 리서치로 `PRD/04_DESIGN.md` 에 테마별 **토큰 값**을 적으면, phase 1 이 고객 레이아웃 최상단의
> `.theme-client[data-theme]` 범위에서 토큰(색 · 모양 · 글꼴)을 덮어쓴다. 테마 전환은 `data-theme` 값 하나.
> 킷 · 덮어쓸 수 있는 토큰 목록 · 린트는 [8장 "고객 화면"](#8-고객-화면--componentclientui).

Vercel 콘솔 계열의 절제된 시스템 — **깊이를 선이 아니라 1px 링(그림자)으로** 주고, 색은 거의 쓰지 않으며, 음수 트래킹으로 밀도를 만든다.
토큰은 `frontend/src/index.css`(CSS 변수)에 있고 `frontend/tailwind.config.js` 가 Tailwind 클래스로 노출한다.

---

## 0. 사람이 정한 취향 — 화면을 만들기 전에 먼저 읽는다

사람이 실제 화면을 보고 정한 것들이다. 아래 장의 일반 규칙과 부딪히면 **이 장이 이긴다**.
**기획(`04_DESIGN.md`) · 무인 개발은 이 장을 바꾸지 않는다** — 플랫폼 검수 · 접근성 때문에 달라야 할 것 같으면 따르지 말고
`DECISIONS.md` 에 "0장과 다르게: 무엇을 · 왜(출처)" 로 올린다. 사람이 아침에 정한다.
부품 기본값으로 담을 수 있는 건 이미 부품에 들어 있다 (쓰기만 하면 된다) — 여기 적힌 건 그 이유와, 부품이 못 막는 배치 · 순서 규칙이다.

**크기 · 입력**
- 버튼은 **sm 이 기본** — 관리자 · 고객 둘 다. 꽉 찬 버튼(`full`)만 한 단계 두툼하게 md(크기를 안 적으면 저절로).
  **`size` 는 적지 않는다** — 중요한 버튼이라고 `size="md"` 로 키우지 않는다 (강조는 `variant="main"`). 예외는 휴대폰에서 자주 누르는 주요 버튼의 `size="lg"`,
  표 안의 글자 버튼(PDF 받기 · 발송 같은 동작)의 `size="xs"` 뿐 — 수정 · 삭제는 글자 버튼이 아니라 `RowActions` 아이콘
- 관리자 입력칸 · 드롭다운 · 날짜도 **sm(32px · 글자 14px)이 기본** — 버튼과 한 줄에 놓여도 높이가 같다.
  예외는 관리자 로그인 폼(꽉 찬 로그인 버튼과 세로로 쌓여 md)
- 작게 — 고객 킷 컨트롤 기본 sm(32px) · 버튼 글자 13px · 입력 · 드롭다운 · 여러 줄 입력 글자 14px(휴대폰도 — 아이폰 확대는 viewport `maximum-scale=1` 로 막는다) · 모달 제목 16px
- **손가락 44px 는 크기를 키워서 맞추지 않는다** — 고객 `Button` · `IconButton` 이 보이는 크기는 그대로 두고 누르는 칸만 투명하게 44px 로 넓힌다.
  "터치 영역" 을 이유로 기본 크기를 md · lg 로 올리거나 control 높이 토큰을 키우지 않는다
- 포커스는 **진한 2px 선**(주 색 — 고른 카드와 같다). 퍼지는 그림자 링은 쓰지 않는다

**글씨 단계 (고객) — 이 여섯 개만 쓴다**

| 단계 | 크기 · 굵기 | 쓰는 곳 |
| --- | --- | --- |
| 페이지 제목 | 16px · 600 | 화면 맨 위 제목 하나 — **글자 중 가장 크다** (하위 화면 머리 줄 `ClientHeader` 제목은 14px) |
| 섹션 제목 | 15px · 600 | 카드 · 묶음 제목 (모달 제목은 16px 그대로) |
| 본문 | 14px · 400 | 대부분의 글 (입력칸과 같다) |
| 보조 | 13px · 400 · `text-text-sub` | 설명 · 날짜 · 버튼 글씨 |
| 작은 글씨 | 12px · 400 · 줄 간격 좁게(`leading-snug`) · `text-text-sub` | 각주 · 약관 링크 · 뱃지 · 항목 아래 설명 |
| 큰 숫자 | 28px · 700 · `tabular-nums` | 스트릭 · 달성률처럼 강조할 숫자 하나 |
| 앱 이름 | 32–44px · 800 · `font-brand` | 시작 화면 · 헤더의 워드마크 (로고 컴포넌트가 그린다) |

관리자 페이지 제목도 16px · 600 (`container/admin/main.tsx` 가 본보기). 큰 숫자(28px)와 앱 이름(로고)만 이보다 크다
- **설명(작은 글씨)은 위 글과 띄우고, 줄끼리는 좁게** — 라벨 · 제목 바로 아래 설명은 `mt-1`(4px), 여러 줄이면 `leading-snug`.
  작은 글씨에 `leading-relaxed` 를 쓰지 않는다 (줄 사이가 위 글과의 간격보다 넓어져 어느 글에 붙은 설명인지 흐려진다)
- 드롭다운은 둥근 목록(`Select`) — 네이티브 `<select>` 를 쓰지 않는다
- 흰 컨트롤의 테두리는 하나 — 입력칸 · 드롭다운 · 흰 버튼(`sub1`) · 안 고른 라디오 카드 모두 1px `input-border`.
  흰 바탕 위에서 경계가 보여야 한다. 옅은 그림자 링(`shadow-border`)으로 대신하지 않는다
- 한 폼 안의 입력칸 · 드롭다운 높이는 라디오 카드와 같게 (`lg`)

**표 (관리자 · 고객 공통)**
- **가운데 정렬 — 헤더 · 날짜 · 숫자 · 긴 글까지 전부.** 관리자 `Table` 은 정렬 옵션이 없다 (늘 가운데)
- **한 칸은 한 줄 — 두 줄로 꺾지 않는다.** 넘치면 말줄임(…)이고 마우스를 올리면 전체가 보인다 — `Table` 이 모든 칸을 한 줄로 두고, 기본 칸엔 `title` 도 단다.
  `render` 로 그린 글은 `title` 을 직접 단다
- **한 칸에 하나만** — 사진 · 이름은 다른 열. 이름 옆에 종류 · 상태 뱃지를 붙이지 말고 "종류" · "상태" 열로 뺀다.
  두 줄 정보(이름 + 연락처 등)도 쌓지 말고 열을 나누거나 상세로 보낸다
- **행 동작은 `RowActions` 한 칸 — 연필(수정) · 쓰레기통(삭제) 아이콘.** 열 이름 "관리", 맨 오른쪽. "수정" 같은 글자 버튼을 두지 않는다.
  아이콘엔 배경이 없고 쓰레기통은 빨강, 삭제는 확인 창을 거친다 (`RowActions` 에 들어 있다)
- **관리 목록은 등록 · 수정 · 삭제가 세트** — 수정이 있으면 삭제도 있다. 다른 기록이 쓰고 있어 못 지우면 쓰레기통을 흐리게 하고 이유(`deleteBlockedReason`)
- **빈 표는 화면 끝까지** — 데이터가 없으면 머리줄 아래 빈 상태 상자가 남는 높이를 다 채우고 그 가운데에 안내 (`Table` 이 한다).
  그러려면 표까지 이어지는 상자가 전부 `flex-1 flex flex-col` 이어야 한다 — 페이지 맨 바깥 · 표를 감싼 `section` 까지. 하나라도 빠지면 5줄 높이에서 멈춘다.
  안내 문구는 무엇이 없는지 — `emptyTitle="아직 등록한 상품이 없어요"` (필터로 비었으면 "조건에 맞는 … 이 없어요")
- **맨 앞 열은 숫자 ID** (좁게 · `tabular-nums`) — 견적번호 · 주문번호 같은 업무 번호를 ID 자리에 쓰지 않는다 (필요하면 따로 열). 양끝 셀은 안쪽 여백이 넉넉하다 — `Table` 에 들어 있다
- **열 폭은 전부 px 로, 합이 본문 폭(관리자 약 1100px)에 가깝게** — 남는 폭은 열마다 조금씩 나뉜다.
  `%` 로 나누면 넓은 화면에서 열 사이가 휑하고, 한 열(이메일 등)에 몰아주면 그 열만 길어진다.
  ID 72 · 이름 140 · 이메일 260 · 뱃지(상태 · 플랜) 100 · 날짜 140 · 날짜+시각 200 · 동작 100px. 열이 적어 합이 모자라면 열을 더 넣는다(상태 · 마지막 로그인 등).
  **합이 본문 폭을 넘으면 표가 가로로 넘친다 — 넘지 않게** (`max-w-6xl` 이면 1100 이하, 카드 안 표면 카드 안쪽 여백도 뺀다). 넘치면 글 열(이름 · 메모)부터 줄인다
  헤더 · 본문 모두 `Table` 이 한 줄로 둔다 — 잘려서 안 보이면 그 열의 폭을 늘리고 다른 글 열을 줄인다
- **사용자 목록이면 상태 · 가입일 · 마지막 로그인까지** — `tb_users` 의 `active` · `created_at` · `last_login_at`
- **열은 중요한 순서로** — ⓪ ID → ① 무엇인지(이름 · 사진) → ② 핵심 숫자(수량 · 금액) → ③ 날짜 → ④ 메모 · 부가 정보 →
  ⑤ 상태(판매 상태 · 사용 여부 · 상태 배지 — 동작 바로 왼쪽) → ⑥ 동작(맨 오른쪽). 상태는 바로 옆 동작과 함께 보고 바꾼다.
  한 표에 꼭 필요한 열만 — 7개 안팎. 나머지는 행을 눌러 여는 상세로
- **사용 여부(켜기 · 끄기)는 표의 토글로 바로** — 등록 · 수정 창에는 넣지 않는다. 상태 칸은 배지만 ("필수 N개 남음" 같은 설명을 붙이지 않는다)
- **날짜 열은 그 날짜로 판단할 때만** (접수일 · 납기 · 주문일 · 마지막 로그인). 상품 · 문구처럼 기준 정보를 관리하는 목록에는 수정일 · 등록일 열을 넣지 않는다
- **표가 있으면 페이지네이션도 있다** — 한 페이지뿐이어도, 데이터가 없어도 "1" 로. 위치는 페이지 맨 아래 15px 고정 — `Pagination` 이 항상 그렇게 붙는다. 카드처럼 `relative` 인 상자 안에 넣지 말고 페이지 맨 바깥에 둔다

**그림 · 아이콘 · 로고 — 직접 그리지 않는다**
- SVG 를 손으로 그리지 않는다 (식물 · 캐릭터 · 로고처럼 생긴 것 전부). 어설퍼 보인다
- 아이콘은 `lucide-react`. 브랜드 로고는 각 사 공식 파일(카카오 · 구글은 `assets/client/login/`)
- 일러스트 · 캐릭터 · 단계 그림은 **상업 이용이 무료인 에셋을 찾아 받는다** — 예: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji)(MIT · 식물 · 사물 · 표정이 단계별로 많다) · [unDraw](https://undraw.co/)(빈 화면 · 소개).
  `frontend/src/assets/` 에 두고 출처 · 라이선스를 `frontend/src/assets/CREDITS.md` 에 한 줄씩

**휴대폰 · PC 둘 다 (고객 — PWA 여도 웹으로 들어오는 사람이 있다)**
- 휴대폰이 기본이고, 넓어지면 내용도 넓힌다. 휴대폰 폭 기둥(448px)에 PC 를 가두지 않는다
- `PageContainer size="sm"` 은 로그인 · 가입 폼만. 앱 화면은 기본(md), 소개 · 랜딩은 lg. 목록 · 카드는 `md:grid-cols-2`
- 확인은 두 폭에서 — 375px · 1280px

**로고 · 앱 아이콘 — 없으면 하나를 정해 넣는다**
- 고객사가 준 로고가 있으면 그것을 쓴다 (`PRD/sources/` 에 넣는다)
- 없으면 phase 1 이 **하나를 정해 바로 넣는다** — 후보를 늘어놓고 묻지 않는다. 세부는 사람이 나중에 다듬는다
- 모양: 앱 아이콘 = 단색 타일(주 색) + 이름 · 서비스에서 나온 단순한 심볼 하나, 워드마크 = 앱 이름을 `font-brand` 로 + 심볼과 이어지는 작은 포인트.
  아이콘 모음(lucide) 그대로 · 이모지 · 그라데이션 · 빛 번짐은 쓰지 않는다 (AI 가 만든 티가 난다)
- 넣을 곳: `assets/client/brand/app-icon.svg` · `component/client/brand/logo.tsx`(아이콘 · 이름 · 둘 다) · 저장소 루트 `brand/app-icon-600.png`(스토어 · 콘솔 제출용, Playwright 로 SVG 를 그려 저장)
  · **`frontend/public/image.png` 를 같은 PNG 로 덮어쓴다** — 탭 아이콘(favicon) · `og:image` · 관리자 로그인 로고가 전부 이 파일 하나를 본다. 안 덮으면 템플릿 그림이 그대로 나간다

**빈 값 · 빈 화면 (관리자 · 고객 공통)**
- **데이터가 없으면 아이콘 + 한 줄을 그 칸의 가운데에** — 글자 한 줄만 띄우지 않는다. 관리자 `component/admin/ui/emptyState` · 고객 `component/client/ui/emptyState`.
  관리자 `Table` 은 데이터가 없으면 이미 그렇게 그린다 (`rowCount` 줄만큼 높이도 지킨다). 데이터가 있으면 있는 줄만 — 모자란 줄을 빈 줄로 채우지 않는다
- 관리자 화면에 빈 상태만 남으면(아직 데이터 없음 · 불러오기 실패 · 권한 없음) **남는 칸의 세로 가운데** — 페이지 맨 바깥 `div` 에 `flex-1`
  (레이아웃이 높이를 넘긴다), 빈 상태는 `EmptyState fill`. `py-24` 같은 여백으로 내려 맞추지 않는다 (화면 높이마다 어긋난다)
- **줄표는 `-`** — 화면 글자에 긴 줄표(`—` · `–` · `ㅡ`)를 쓰지 않는다. 빈 값은 `-`(`Table` 기본 칸이 그렇다), 구분은 `·` · 쉼표. `npm run lint` 가 막는다

**빈 화면 · 하단 메뉴 (고객)**
- 페이지 위아래 여백은 **같게 16px** (`PageContainer` 기본) — 화면마다 `pt-8` 같은 걸 더하지 않는다. 하단 메뉴가 있으면 아래만 메뉴 높이만큼
- **머리 · 본문 · 바닥만 있는 화면은 한 장** — 고객 레이아웃이 화면 높이(`min-h-svh-safe`, safe-area 를 뺀 100svh)를 주고 화면이 그걸 채운다.
  내용이 짧으면 스크롤이 생기지 않고, 길면 그대로 자란다. `h-screen` · `h-[100svh]` 를 화면마다 다시 박지 않는다 (노치 폰에서 safe-area 만큼 스크롤된다)
- 화면에 빈 상태(`EmptyState`)만 있으면 **본문의 세로 가운데** — `<PageContainer fill><EmptyState fill …/></PageContainer>`.
  "공연장 정보가 없습니다" · 검색 결과 없음 · 불러오기 실패 · 404 전부. 위에 제목 · 탭이 있어도 남는 칸의 가운데, `PageFrame` 본문 안이면 `EmptyState fill` 만
- 하단 메뉴는 **4개**가 기본이다. 3개면 비어 보인다 — 기능이 적으면 앱의 성격을 보여 줄 화면(랭킹 · 같이하기 등)을 하나 더 정한다
- 하단 메뉴가 있는 탭 화면은 **머리 고정** — `<PageFrame header={…}>목록</PageFrame>`. 위 `<header>` 는 스크롤해도 제자리, 아래 `<main>` 만 스크롤된다.
  머리에는 제목과, 늘 보여야 하는 것(보기 전환 · 기간 요약 · 내 기록)까지. 밀려 올라가는 건 목록뿐이다

**하위 화면 (고객)**
- 하단 메뉴 밖의 화면(만들기 · 수정 · 상세 · 약관 …)은 맨 위에 **`< 제목` 한 줄** — `<ClientHeader title="…" onBack={…} />`. 제목을 본문에 또 쓰지 않는다.
  머리 줄은 높이 48px · 제목 14px (부품이 맞춘다 — 56px 는 휴대폰에서 크다)
- 들어오기 전 화면이 없으면(딥링크 · 새로고침) 뒤로 가기는 갈 곳으로 replace. 다른 앱 안의 미니앱처럼 **플랫폼이 위쪽 바와 뒤로 가기를 그리면** 그 안에서는 숨긴다 (두 개가 된다)

**설정 화면 (고객)**
- **화면 모드(기기 설정대로 · 라이트 · 다크)를 기본으로 둔다** — `<ListRow title="화면 모드" trailing={<ThemeModeSelect />} />`.
  플랫폼이 라이트만 허용하면(앱인토스 미니앱 검수 등) 빼고 `DECISIONS.md` 에 이유를 적는다

**시작 · 로그인 화면 (고객) — 앱이냐 웹이냐로 나뉜다** (기획의 `04_DESIGN.md` 가 어느 쪽인지 한 줄로 적는다)
- **웹이 메인인 서비스**: 이용약관 · 개인정보 처리방침은 **푸터 링크만** (이용약관이 먼저). 동의 시트 없음 — `hooks/auth/consent.ts` 의 `CONSENT_SHEET = false`(템플릿 기본)
- **앱(휴대폰이 메인 · PWA · 스토어 앱)**: 소개(그림 · 이름 · 한 줄)는 위, **로그인 버튼과 약관 링크는 화면 아래쪽** — 엄지가 닿는 곳.
  버튼 바로 밑에 작은 글씨 링크 "이용약관 · 개인정보 처리방침" (이용약관 먼저). `CONSENT_SHEET = true` — 버튼을 이 기기에서 처음 누르면 **동의 시트**:
  전체 동의 · (필수) 만 14세 · 이용약관 · 개인정보 수집 · 이용(그 줄 아래 받는 항목 · 필수/선택 · 보유 기간) · "동의하고 계속하기". 항목 · 제목은 `consent.ts` 만 고친다
- 어느 쪽이든 **로그인 화면 본문에 고지 · 안내 블록을 두지 않는다** — 받는 항목 · 연령은 동의 시트(앱)나 처리방침 · 약관 본문(웹)에.
  규제 리서치가 "로그인 전에 알려야" 한다고 해도 그 자리가 아니다. 버튼 위를 글로 채우면 버튼이 엄지 자리에서 밀려난다
- **카카오 동의항목 심사**(이메일 등을 필수로 받을 때)는 "회원가입 화면" 캡처를 낸다 — 받는 항목 · 필수/선택이 보여야 하고 처리방침 화면은 반려.
  앱은 동의 시트가 그 화면이다. 웹이 메인인데 카카오 이메일이 필수면 낼 화면이 없다 — 시트를 켜거나 닉네임만 받는다(심사 없음)
- 아이디 · 비밀번호를 적는 폼 로그인: **로고 · 폼 · 안내를 한 덩어리로 세로 가운데** — `<PageContainer size="sm" fill className="items-center justify-center">`.
  위에 붙이면 PC · 큰 폰에서 아래가 텅 빈다
- 대표 그림은 작게 — 폭 160px 이하

**관리자 화면 배치**
- **한 페이지엔 표 하나.** 묶음이 여럿이면(종류별 · 구역별) 위아래로 늘어놓거나 `grid-cols-2` 로 나란히 두지 말고 상단 알약 탭(`Tabs`)으로 하나씩.
  여러 칸은 요약 숫자(`StatCard`)만 — 한 줄에 모은다 (보통 4칸)
- **분류로 거르는 알약 탭은 맨 앞이 "전체"**
- **페이지의 주 동작은 제목 줄 오른쪽** — 등록 · 기간 이동(이전 달 · 다음 달) · 내보내기는 `PageHeader` 의 `actions` 로 제목 · 설명과 같은 줄 오른쪽 끝에.
  탭 · 필터 줄이나 표 위에 두지 않는다. 탭마다 동작이 다르면 그 자리의 버튼이 지금 탭을 따라 바뀐다
- 표가 아니라 **대조해서 보는 두 덩어리(원문 ↔ 정리 결과 등)는 페이지를 넓혀 좌우로**
- **날짜는 `Calendar`(`ui/form/calendar`)** — 브라우저 기본 `<input type="date">` 는 쓰지 않는다 (OS · 브라우저마다 모양이 다르고 토큰 · 다크모드가 안 먹는다).
  기간은 기본, 날짜 하나는 `single`. `npm run lint` 가 막는다

**흐름 · 기다림 (관리자)**
- **단계 화면(입력 → 확인 → 다음)은 `StepLayout`** — 머리는 위, 버튼 줄은 늘 화면 맨 아래 같은 자리, 가운데만 스크롤.
  `다음` 은 맨 오른쪽, 그 왼쪽에 다시 만들기, 보조 동작은 줄 왼쪽 (목록 페이지의 주 동작은 제목 줄 오른쪽 — 둘은 다르다).
  버튼 글자는 기다리는 동안 바꾸지 않는다 (폭이 흔들린다)
- **카드 안의 동작 버튼도 오른쪽으로 모으고 주 버튼이 맨 오른쪽** — 남은 횟수 같은 안내는 버튼 바로 앞, 막힌 이유는 그 아래 오른쪽 정렬.
  한 화면에서 버튼이 왼쪽 · 오른쪽에 섞이지 않게
- **같은 동작 버튼을 한 화면에 두 번 두지 않는다** (위 · 아래 "다시 만들기" 처럼)
- **나란히 비교하는 두 안의 차이는 노란 형광펜(`bg-highlight`)으로 늘 칠해 둔다** — "차이만 보기" 같은 켜고 끄는 토글을 두지 않는다.
  접힌 목록이면 접힌 줄에도 "다른 항목 N개" 처럼 보이게
- **PDF · 문서 미리보기는 화면에 끼워 넣지 않는다** — 버튼을 누르면 큰 창(`FormModal size="xl"`). 끼워 넣으면 반쯤 잘린다
- **설정 화면엔 그 값이 무엇에 · 언제부터 반영되는지 한 줄** — 표 위에 (예: "다음에 만드는 것부터 반영돼요. 이미 만든 것은 그대로예요")
- **체크리스트는 한 상자 안의 줄 목록** — 항목마다 카드로 키우지 않는다. 체크 시각 같은 부가는 글 옆 작게, 버튼은 보통 크기로 오른쪽
- **확인만 하는 단계는 대상 + 안내 한 줄 + 버튼 하나** (예: "원문을 확인했다면 보내세요" + [보내기]). 내부 처리 내역(치환표 등)은 보여 주지 않는다
- **항상 참인 표시는 지운다** — 걸러서 보여 주는 목록의 "가능", 관리자 화면의 "내부용"처럼 전부 해당하면 정보가 아니다
- **길어지는 세부 목록(구성품 · 이력)은 접었다 펴기** — 요약 한 줄 + 오른쪽 `ChevronDown`, 기본은 접힘
- **몇 초 이상 걸리는 생성(AI 등)은 `<Loading title="구성안을 만들고 있어요" estimateSeconds={20} />`** — 화면 전체를 어둡게 덮고
  무엇을 하는 중인지 · 약 몇 초 · 지난 시간을 보여 준다. 버튼 안 작은 스피너로 끝내지 않는다

**문서 화면 (약관 · 처리방침 · 공지처럼 긴 글)**
- 글씨는 한 단계 작게 — 소제목 13px · 600 · `text-text-main`(본문과 같은 크기에 굵기로만 — 머리 줄 제목 14px 보다 작게), 본문 13px · 줄 간격 `leading-normal` · `text-text-sub`, 시행일 · 각주 12px
- **간격은 세 단계로 달리 준다 — 소제목 → 본문 8px, 문단 사이 4px, 섹션 사이 24px.** 소제목은 본문과 떨어져야 제목으로 읽히고,
  같은 섹션의 문단은 가까워야 한 덩어리로 읽힌다 (줄 간격 여백이 더해져 4px 여도 문단은 나뉘어 보인다). 셋이 같으면 어디서 끊기는지 안 보인다

**모달**
- "~할까요?" 같은 예/아니오는 `ConfirmModal`, 안에 내용(입력 · 선택 · 목록)이 있으면 `Modal`. 본문 없는 `Modal` 은 쓰지 않는다
- 휴대폰에서 `ConfirmModal` 은 **가운데 창**, `Modal` 은 바텀시트 (둘 다 넓은 화면에선 가운데). 짧은 고르기 목록처럼
  가운데가 어울리는 `Modal` 은 `center` 로 휴대폰에서도 가운데 창
- 모달의 닫기(X)는 오른쪽 위에 띄운다 — 자리를 차지하지 않아 설명이 창 끝까지 간다 (제목만 X 자리를 비운다)
- 본문(내용)이 끝나고 버튼 줄까지는 16px — 멀면 버튼이 다른 덩어리처럼 보인다 (`Modal` 이 맞춘다)

**이 장을 늘리는 법** — 사람이 화면을 보고 "이렇게" 라고 하면: 부품 기본값으로 바꿀 수 있으면 부품을 고치고(모든 화면이 따라온다),
배치 · 순서처럼 부품이 못 막는 건 여기에 한 줄. 같은 말을 두 번 듣지 않게 한다.

---

## 1. 원칙

1. **선이 아니라 링으로 띄운다** — `border` 대신 `shadow-border`. 1px 링은 레이아웃 크기를 바꾸지 않아 hover · focus 에서 요소가 밀리지 않는다 (흰 컨트롤의 테두리는 0장)
2. **색은 정보일 때만** — 회색조가 기본, 색은 상태(성공 · 경고 · 위험)나 단 하나의 강조에만. 장식으로 칠하지 않는다
3. **큰 글자일수록 좁게** — 제목은 음수 트래킹(`tracking-title` · `tracking-heading`)으로 조인다. 기본값은 한글에서 특히 헐겁다
4. **숫자는 `tabular-nums`** — 표 · 지표에서 자릿수가 흔들리면 싸 보인다
5. **로딩은 스켈레톤으로** — 0 을 먼저 그리면 실제 값으로 바뀔 때 숫자가 튄다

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

## 5. 컴포넌트

`frontend/src/component/admin/` — 관리자 화면용 참고 구현이자 출발점이다. 프로젝트에 맞게 고쳐 쓰거나 새로 만들어도 된다.
고객 화면은 이걸 쓰지 않고 `component/client/ui` 를 쓴다 (8장) — prop 이름이 같아서 쓰는 법은 하나다.

| 경로 | 컴포넌트 |
|---|---|
| `ui/form/` | Button · InputBox · SelectBox · ComboBox · TextareaBox · Checkbox · RadioButton · Toggle · Calendar |
| `ui/feedback/` | Modal · FormModal(`xl` = 문서 미리보기) · **ConfirmModal** · Alert · Toast |
| `ui/table/` | Table · TableHeader · TableBody — `Row` 제네릭 · **RowActions**(연필 · 쓰레기통, 삭제 확인 창) |
| `ui/` | **PageHeader**(제목 · 설명 + 오른쪽 주 동작) · **StepLayout**(단계 화면 — 맨 아래 같은 자리 버튼 줄) · **Tabs**(알약 탭) · **StatCard**(한 줄 높이 맞춤) · **Skeleton**(0.2초 뒤에 보임) · Pagination · **Loading**(전체 덮기 · `title` · `estimateSeconds`) · EmptyState |
| `layout/` | sideBar(GroupLink · SubLink) · login |
| `component/common/` | **ThemeToggle**(라이트/다크) · ErrorBoundary — 관리자 · 고객 화면이 같이 쓴다 |

본보기는 `container/admin/main.tsx` (PageHeader · StatCard · Table).
- `StatCard` — `loading` 이면 같은 높이의 스켈레톤이 자리를 잡는다
- `Table` — `Column<Row>[]` 로 선언하면 `render` 의 인자에도 타입이 붙는다
- `ConfirmModal` — 파괴적 동작 전 확인. 가운데 아이콘 → 제목 → 설명, 버튼은 반반. `icon` 으로 variant 기본 아이콘을 바꿔 끼울 수 있다

---

## 6. 레이아웃

- 관리자는 **사이드바(`w-60`) + 얇은 상단 바(`h-14`)**. 상단 바 우측은 라이트/다크 토글뿐이고, 페이지 제목은 각 컨테이너가 그린다
- 본문 폭은 `max-w-6xl mx-auto px-6 py-8`
- 높이는 `h-svh` — `100vh` 는 모바일 주소창이 접히고 펴질 때 화면 밖으로 삐져나간다
- **md 미만에서는 사이드바가 숨는 대신 상단 바 왼쪽의 메뉴 버튼이 같은 사이드바를 드로어로 연다** (`container/admin/layout.tsx`).
  경로가 바뀌거나 ESC · 바깥을 누르면 닫힌다 — 휴대폰으로 열어도 이동할 수 있게
- 다크모드는 `ThemeProvider`(`src/context/ThemeProvider.tsx`)가 `<html>` 에 `.dark` 를 붙여 켠다. 처음엔 OS 설정을 따르고,
  `ThemeToggle`(`component/common/themeToggle.tsx`)로 고르면 localStorage `theme` 에 남는다. 관리자 상단 바와 고객 첫 화면 헤더가 같은 토글을 쓴다.
  첫 페인트는 `index.html` 의 인라인 스크립트가 맡는다
- 텍스트 선택을 막지 않는다 (전역 `user-select: none` 없음 — 버튼만 막는다). 판매자 정보 · 약관 · 표의 값은 복사돼야 한다
- 한글 줄바꿈은 띄어쓰기에서 (`body` 의 `word-break: keep-all`) — 음절에서 끊기면 "있습니 / 다" 처럼 한 글자가 떨어진다

---

## 7. 바꿀 때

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

---

## 8. 고객 화면 — `component/client/ui`

고객 화면의 컴포넌트는 **정해져 있다** — 프로젝트마다 다른 건 토큰 값(테마)뿐이고, 컴포넌트를 새로 지어내지 않는다 (phase 를 몇 번 돌아도 한 모양으로 남게).
API 는 관리자 킷(5장)과 같은 이름 — `variant="main"|"sub1"|"sub2"|"danger"` · `size` · `leftIcon` · `rightIcon` · `full` · `value`/`onChange(값)` …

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
| `ui/textField.tsx` · `textArea.tsx` | **TextField** · **TextArea** — label · hint · error · required, aria 연결 | InputBox · TextareaBox. 글자 크기는 0장 "크기 · 입력" · 포커스는 테두리 색만 |
| `ui/select.tsx` | **Select** — 직접 그린 둥근 목록 (네이티브 `<select>` 대신 — 0장) | SelectBox 와 같은 방식. 목록은 body 로 portal 해서 모달 안에서도 안 잘린다 |
| `ui/checkbox.tsx` · `toggle.tsx` · `radioGroup.tsx` | **Checkbox** · **Toggle**(`role="switch"`) · **RadioGroup**(카드형 선택) | Checkbox · Toggle · RadioButton |
| `ui/card.tsx` · `badge.tsx` · `listRow.tsx` | **Card**(flat · raised) · **Badge**(neutral · success · warning · error · info) · **ListRow**(`to` → 링크, `onClick` → 버튼) | — |
| `ui/emptyState.tsx` · `skeleton.tsx` · `spinner.tsx` | **EmptyState** · **Skeleton** · Spinner | Skeleton · Loading |
| `ui/themeModeSelect.tsx` | **ThemeModeSelect** — 기기 설정대로 · 라이트 · 다크 (설정 화면에 기본) | 관리자는 상단 `ThemeToggle` |
| `ui/modal.tsx` · `confirmModal.tsx` · `toast.tsx` | **Modal**(모바일 바텀시트 · sm 이상 가운데) · **ConfirmModal** · **Toast** — 고르는 기준은 0장 "모달" | Modal · ConfirmModal · Toast 와 같은 API (+ children · loading) |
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
| **글꼴** | `--font-client` · `--font-brand` | 라이트 규칙에 한 번 (웹폰트 로딩은 phase 1 이 `index.html` · `index.css` 에) |

- 덮어쓰지 않는 것: `--ship` `--preview` `--develop`(관리자 워크플로 색 — 킷이 안 쓴다), 고정 radius 클래스(`rounded-comfy` 등 — 관리자용),
  브랜드 로그인 색(`kakao` · `google`)
- 모양 값은 공백 RGB 가 아니라 그대로 CSS 길이(`14px`)다. 색 변수는 7장의 ⚠️ 그대로 — 테마마다 라이트 · 다크 둘 다, 기본 테마도 `[data-theme]` 를 붙인다

### 알아 둘 것

- **글꼴** — `index.css` 의 전역 `*` 가 요소마다 글꼴을 박아서 부모 글꼴이 상속되지 않는다. 그래서
  `:where(.theme-client, .theme-client *)` 가 `--font-client` 로 다시 잡는다 (code · `font-mono` 는 그대로)
- **테마는 `.theme-client` 요소 자체에 건다** (`container/client/layout.tsx`) — 모달 · 토스트는 `document.body` 로 portal 되는데(`frontend/CLAUDE.md` 코딩 컨벤션)
  body 는 `.theme-client` 밖이라, `themePortal.tsx` 가 가장 가까운 `.theme-client` 의 `data-theme` 과 인라인 `--*` 변수를 portal 감싸개로 옮긴다.
  중간 요소에 변수를 두면 모달에 안 따라간다
- 글자색 · 배경은 `.theme-client` 요소에서 다시 잡는다(`bg-bg text-text-main`) — body 의 값은 `:root` 토큰으로 계산돼 내려온다
- safe-area(노치 · 홈 인디케이터)는 body 가 네 방향 모두 비운다. 화면에 붙는 것(BottomTab · 시트 · 토스트 · sticky 헤더)만 따로 비운다
