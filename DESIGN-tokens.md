# DESIGN-tokens — 색 · 타이포 · 모양 토큰

> `DESIGN.md` 에서 옮겨 왔다 — 화면마다 읽는 본문을 줄이려고. 클래스 이름이 헷갈릴 때 · 테마를 만들 때(phase 1 · `/plan` 디자인)만 연다.
> 꼭 지킬 것은 `DESIGN.md` 1장 "토큰" 에 있다.

## 1. 색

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

## 2. 타이포그래피

`sans`: Geist → Pretendard → system · `mono`: Geist Mono → ui-monospace.
폰트는 `frontend/public/fonts/` 에 있고 `index.css` 의 `@font-face` 가 가변 폰트로 로드한다. Pretendard 는 npm 패키지(`pretendard`)의 동적 서브셋을 `index.css` 가 import 해 한글을 맡는다 — 외부 글꼴 주소 없음.

손글씨 글꼴 둘도 등록돼 있다 — 귀여운 톤의 앱에서 테마가 `--font-brand`(앱 이름) · 제목에 고른다. 쓰지 않으면 내려받지 않는다.
본문 · 숫자 · 표 · 입력 칸에는 쓰지 않는다 (작은 글씨에서 읽기 어렵다). 뒤에 `"Pretendard", sans-serif` 를 꼭 잇는다.

| 글꼴 | 글자 | 크기 | 라이선스 |
|---|---|---|---|
| `"Gochi Hand"` | 영문 · 숫자만 | 37KB | OFL (이름 예약 — 파일을 고치지 않는다) |
| `"Gamja Flower"` | 한글 2,350자 + 영문 · 숫자 | 237KB | OFL — 드문 한글(똠 · 뷁 등)은 Pretendard 로 보인다 |

| 클래스 | 값 | 쓰는 곳 |
|---|---|---|
| `tracking-display` | −0.06em | 초대형 제목 (48px+) |
| `tracking-heading` | −0.04em | 섹션 제목 (32px) |
| `tracking-title` | −0.04em | 페이지 제목 (24px) |
| `tracking-tight` | −0.02em | 본문 · 라벨 (16px) |

- **크기는 임의값(`text-[13px]`)을 쓴다** — Tailwind 기본 스케일(14/16/18)은 이 밀도에 비해 성기다. 관리자 화면은 11 · 12 · 13 · 15 · 18 · 22px 위주
- 모노스페이스(`font-mono`)는 **식별자에만** — 워드마크(`base · admin`), 코드, 파일 경로

---

## 3. 모양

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
| `shadow-border` | **시그니처.** 1px 링 (`DESIGN.md` 1장 원칙 1). 라이트/다크 자동 전환 |
| `shadow-subtle` | 살짝 떠 있는 느낌 |
| `shadow-card` | 다층 카드 스택 (링 + 근접 + 원거리) |
| `shadow-focus` | 포커스 링 (2px 배경색 + 2px 파랑) |

### 모션

`animate-fade-slide`(150ms) · `animate-shimmer`(스켈레톤) · `animate-drawer-in`(180ms) · `animate-fade-in` · `animate-caret`.
**150~180ms 를 넘기지 않는다** — 관리자 도구에서 긴 애니메이션은 느리게 느껴진다.

---

## 4. 바꿀 때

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
