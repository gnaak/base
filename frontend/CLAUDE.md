# Frontend — CLAUDE.md

React 19 + TypeScript + Vite 6 + TanStack Query v5 + Tailwind CSS v3 + react-router v7 + lucide-react

## 폴더 구조

```
src/
├── App.tsx                  # 루트 라우터 (여기만 function 키워드 허용)
├── container/               # 라우터 연결 페이지 (비즈니스 로직 + 훅)
│   ├── admin/               # layout, login, main
│   ├── client/              # layout(.theme-client), main, auth/(google, kakao)
│   └── dev/                 # uiPreview — /dev/ui, 개발 서버에서만
├── component/               # 순수 UI (props만 받아 렌더링)
│   ├── common/              # errorBoundary · themeToggle (관리자·고객 공통)
│   ├── admin/               # layout/(sideBar, login) modal/
│   │                        # ui/(form, feedback, table) + statCard skeleton pagination loading emptyState
│   └── client/              # 고객 화면 킷 — ui/(button, textField, modal …) layout/(clientHeader, bottomTab, pageContainer)
├── hooks/
│   ├── auth/                # OAuth 로그인·콜백, publicRoute, privateRoute
│   └── common/              # useAPI.ts useAuth.ts getCookie.ts useScrollLock.ts
├── context/AuthProvider.tsx
├── types/                   # auth.ts user.ts errorCode.ts admin/
├── test/setup.ts            # vitest 공통 설정 (jsdom, 쿠키 초기화)
└── utils/format/            # date.ts number.ts time.ts
```

**Provider 순서** (`App.tsx`) — `ErrorBoundary > QueryClientProvider > BrowserRouter > AuthProvider`.
`AuthProvider`가 Router 안에 있어야 인증 로직에서 `navigate`를 쓸 수 있다.
`QueryClient`는 **컴포넌트 밖**에서 만든다. 안에서 만들면 리렌더마다 캐시가 날아간다.

`component/admin/ui/`의 컴포넌트(button, inputbox, modal, table 등)는 관리자 화면용 참고 구현이다.
프로젝트마다 필요한 컴포넌트를 새로 만들어 사용해도 된다.

## 고객 화면 킷 — `component/client/ui` · `component/client/layout`

**고객 화면은 이 킷만 쓴다.** 목록 · 덮어쓸 수 있는 토큰 · 주의점은 루트 [`DESIGN.md`](../DESIGN.md) 8장.

- `container/client/**` · `component/client/**` 에서 날 `<button>` `<input>` `<select>` `<textarea>` 는 **린트 에러**다
  (`ui/` · `layout/` 만 예외). 없는 컨트롤이면 페이지에 그리지 말고 `ui/` 에 추가한다
- API 는 관리자 킷과 같은 이름 — `variant="main"|"sub1"|"sub2"|"danger"`(+ghost) · `size` · `leftIcon` · `full` ·
  `onChange(값)`. 다른 점: 높이 `h-control-*`(기본 sm 32px · 휴대폰 주요 버튼은 lg 44px) · `rounded-control`/`card`/`sheet` · `font-client` 라 테마가 모양까지 바꾼다
- 진행 중인 버튼은 `loading`(disabled + `aria-busy` + 스피너). 확인 창은 `ConfirmModal`, 고르기·폼은 `Modal`(모바일 바텀시트)
- 테마는 `container/client/layout.tsx` 의 `.theme-client` 요소에 `data-theme` 으로 건다 — 모달 portal 이 이 요소에서 테마를 읽어 간다
- 화면으로 확인: `npm run dev` 후 **`/dev/ui`** (운영 빌드에는 빠진다)

## 코딩 컨벤션

**경로 alias**: `@/*` → `src/*`, `container/*` → `src/container/*`

**컴포넌트 / 훅 정의**
```typescript
const MyComponent = ({ label }: MyComponentProps) => <div>{label}</div>;
export default MyComponent;              // 컴포넌트: 화살표 함수 + default export
export const useMyHook = () => {};       // 훅: named export
// ❌ function 키워드 금지 (App.tsx 제외)
```

## 테스트 — vitest

```bash
npm test          # 1회 실행 (CI가 이걸 돌린다)
npm run test:watch
```

- 파일은 `src/**/*.test.ts(x)` 어디에 둬도 잡힌다. 소스 옆에 두는 것을 기본으로
- `jsdom` 환경이라 `document.cookie` 가 동작한다. `src/test/setup.ts` 가 테스트마다 쿠키를 비운다
- 본보기는 `src/hooks/common/useAPI.test.ts` — **401 → refresh 경로**를 덮는다.
  이 템플릿에서 반복적으로 터졌던 지점이라 여기부터 고정했다
  (동시 refresh 1회 합치기, 실패 시 쿠키 삭제, **새로고침 금지**)

## 테스트 — 브라우저 E2E (Playwright, `e2e/`)

```bash
npx playwright install chromium   # 처음 한 번 (+ DB: uv --directory ../backend run python -m scripts.prepare_local databases db_base_e2e — /start 를 거쳤으면 이미 있다)
npm run e2e       # 마이그레이션 · 관리자 생성(globalSetup) → 백엔드 8100 · 프론트 3100 (쓰이고 있으면 +1) → 테스트
```

| 변수 | 기본값 | |
|---|---|---|
| `E2E_MYSQL_DB` | `db_base_e2e` | 백엔드 `LOCAL_MYSQL_DB` 로 넘어간다 (`.env` 는 그대로). 기본값은 `e2e/env.ts` |
| `E2E_REDIS_DB` | `15` | 한 Redis 를 여러 프로젝트가 같이 써도 키가 섞이지 않게 |
| `E2E_WEB_PORT` / `E2E_API_PORT` | `3100` / `8100` 부터 +1 씩 빈 번호 | 떠 있는 서버를 재사용하지 않는다 (다른 프로젝트 서버를 테스트하는 사고 방지) — 여러 프로젝트의 E2E 가 같이 돌아도 된다 |

CI 의 `e2e` 잡은 빈 DB 에 마이그레이션을 처음부터 적용하고 `alembic check` 로 모델 · 리비전 어긋남도 본다.

- vitest(jsdom)로는 안 보이는 것을 본다 — 페이지 **재로드**가 일어나는지, 쿠키가 실제로 지워지는지,
  모달 버튼이 실제로 눌리는지(다른 요소가 가리면 클릭이 실패한다), 다크모드·모바일 드로어
- 본보기는 `e2e/session.spec.ts` — 죽은 세션 쿠키로 들어가도 **재로드 0번**. `load` 이벤트와 window 표식으로 센다
  (`framenavigated` 는 라우트 이동도 세서 루프 판정에 쓰면 안 된다). 일부러 `reload()` 를 심으면 실패하는 것까지 확인했다
- 로그인은 IP 당 10회/분 — 테스트는 한 줄로(workers 1) 돌고, 로그인 횟수를 늘릴 땐 이 한도를 생각할 것
- 선택자는 역할·이름(`getByRole("button", { name: "로그아웃" })`)으로. 버튼에 글자가 없으면 `aria-label` 을 단다
- **모달은 `document.body` 로 portal 한다** — sticky·transform 부모 안에서 그리면 쌓임 맥락에 갇혀 뒤 형제가 모달을 덮는다.
  관리자 사이드바의 로그아웃 확인이 실제로 그래서 눌리지 않았다 (E2E 가 찾았다)

**규칙**
- `container/` = 페이지 (로직 + 훅) / `component/` = 순수 UI. 컴포넌트가 API를 직접 호출하게 되면 컨테이너로 로직을 올릴 것
- 상태: TanStack Query(서버) + useState(로컬). 전역은 context
- 타입은 `src/types/`에 정의
- `errorCode` 로 분기할 땐 `@/types/errorCode` 의 `ERROR_CODE` 상수를 쓴다
  (백엔드 `core/utils/error_code.py` 와 1:1. 문자열 리터럴을 쓰면 오타가 조용히 통과한다)

## API 호출 — `@/hooks/common/useAPI`

`useGet` `usePost` `usePatch` `useDelete` — AI 채팅처럼 스트리밍(SSE)이 필요하면 `.claude/skills/modules` 의 ai 레시피가 `useChatStream` 을 넣는다

```typescript
const { data, isLoading } = useGet<MyType>("api/resource", ["query-key"]);
const mutation = usePost<ReqType, ResType>("api/resource");
mutation.mutate(payload, { onSuccess: () => {}, onError: () => {} });
```

- URL은 `baseURL` 뒤에 `/`로 이어붙는다 → **선행 슬래시 없이** `"api/resource"`
- 모든 요청은 `credentials: "include"`
- 응답: `BaseResponse<T> = { success, message, data, errorCode }` — 훅은 `data`만 꺼내 반환
- `success: false`면 throw
- 요청 바디가 백엔드 스키마와 안 맞으면 **422 + `errorCode: "VALIDATION_ERROR"`** 가 온다.
  `message`가 `"email: Field required"` 형태라 그대로 띄워도 된다.
  요청·응답 필드는 `http://localhost:8000/docs` 에서 확인할 것 (백엔드가 스키마로 강제한다)
- refresh가 401로 실패하면 세션이 끊긴 것이다. `errorCode`로 이유가 구분된다:
  `SESSION_REVOKED`(로그아웃·비번변경·계정정지) / `SESSION_REUSE_DETECTED`(토큰 유출 감지로 전체 종료)
  / `ACCOUNT_DISABLED`(403). 어느 쪽이든 `useAPI`가 쿠키를 지우고 라우트 가드가 로그인 화면으로 보낸다
- 빈도 제한에 걸리면 **429 + `errorCode: "TOO_MANY_REQUESTS"`** 가 오고 `Retry-After` 헤더(초)가 붙는다.
  로그인 화면에서는 `message`를 그대로 띄우면 된다 (재시도 안내 문구가 들어 있다)
- **로그인·refresh 응답의 `data`는 `UserInfo`다** (백엔드 `SessionOut`). `{p}user_info` 쿠키에
  담기는 것과 같은 내용이라, 로그인 직후에는 쿠키를 파싱하지 않고 이 값을 바로 써도 된다.
  다만 **Context 갱신은 여전히 `syncAuth()`로 한다** — 쿠키가 단일 출처로 남아야
  새로고침·탭 전환에서도 같은 값이 나온다

**401 처리** — 훅이 자동으로 처리한다. 호출부에서 신경 쓸 게 없다.

1. 401 → refresh 1회 시도 → 성공하면 원 요청 재시도
2. refresh 실패(또는 재시도도 401) → `user_info`·`refresh_exp` 쿠키를 지우고 `AuthExpiredError` throw
3. AuthProvider가 이를 감지해 `user`/`admin`을 `null`로 만든다 → **라우트 가드가 로그인 화면으로 보낸다**

refresh 대상(user/admin)은 기본적으로 `window.location.pathname`이 `/admin`으로 시작하는지로 판단한다.
`/admin` 화면에서 user API를 부르는 것처럼 경로와 세션이 어긋나면 마지막 인자로 명시할 것:

```typescript
useGet<T>("api/user/me", ["me"], true, "user");   // enabled 다음이 authType
usePost<Req, Res>("api/user/thing", "user");      // mutation은 url 다음
```

- `AuthExpiredError`는 재시도해도 결과가 같으므로 React Query 재시도에서 제외된다
- 동시에 401이 여러 개 떠도 refresh 네트워크 호출은 타입당 1회만 나간다
- **리다이렉트는 API 레이어가 하지 않는다.** 세션 해제만 하고, 이동은 라우트 가드 책임

## 인증 상태 — `@/hooks/common/useAuth`

`user`(일반)와 `admin`(관리자)은 **서로 독립된 세션**이다. 쿠키 접두사가 다르고 동시에 살아있을 수 있다.

```typescript
const { user, admin, isLoading, syncAuth, refreshAuth, setUser, setAdmin } = useAuth();
```

| 항목 | 설명 |
|------|------|
| `user` / `admin` | `{user\|admin}_user_info` 쿠키를 파싱한 `UserInfo \| null` |
| `isLoading` | 최초 쿠키 파싱 완료 전 `true` |
| `syncAuth(type?)` | 쿠키를 다시 읽어 Context에 반영. 파싱 결과를 **동기 반환** |
| `refreshAuth(type?)` | refresh API 호출 후 재동기화. `Promise<UserInfo \| null>`. 같은 type 동시 호출은 하나로 합쳐진다 |
| `setUser` / `setAdmin` | 로그아웃 등에서 상태만 즉시 비울 때 |

**쿠키는 반응형이 아니다.** 서버가 새 쿠키를 내려준 시점(로그인 성공, OAuth 콜백, refresh)에 반드시 `syncAuth()`를 호출해야 화면이 갱신된다.

```typescript
// 로그인 성공 후
loginMutation.mutate(body, {
  onSuccess: () => {
    syncAuth("admin");                        // ✅ 쿠키 → Context 반영
    navigate("/admin", { replace: true });
  },
});
```

**금지 사항**
- `window.location.reload()` / `location.href = <현재 URL>`로 세션을 다시 읽지 말 것. 쿠키가 그대로라 루프가 돈다
- effect 안에서 refresh를 호출할 땐 `useRef` 가드로 마운트당 1회로 제한할 것 (`hooks/auth/privateRoute.tsx` 참고)
- refresh 시도 전에 `refreshExp(type)`로 세션 마커를 먼저 확인할 것 — 없으면 시도 자체가 무의미하다

**OAuth `state`** (`hooks/auth/oauthState.ts`) — 로그인 CSRF 를 막는다. state 가 없으면 공격자가 자기 code 로 만든
`/kakao/login?code=…` 링크 하나로 피해자를 **공격자 계정으로 로그인**시킨다.
- 로그인 버튼은 `beginOAuth(provider, next)` 의 값을 인가 URL 의 `state` 로 보낸다. 콜백은 `consumeOAuthState()` 가 ok 일 때만
  code 를 백엔드로 보낸다 (한 번 쓰면 지워진다 — 콜백 effect 에 `useRef` 가드 필수)
- 로그인 뒤 돌아갈 곳(`?next=`)은 state 에 싣지 않고 sessionStorage 에 같이 둔다. `safeNext()` 가 같은 오리진 경로만 남긴다
  (`//evil.com` 같은 값은 버린다 — 오픈 리다이렉트)
- 새 OAuth 업체를 붙이면 같은 두 함수를 쓴다

## 라우트 가드

| 컴포넌트 | 용도 |
|----------|------|
| `hooks/auth/privateRoute.tsx` | 로그인 필요. 세션이 없고 `refresh_exp`가 살아있으면 refresh 1회 시도 후 판단 |
| `hooks/auth/publicRoute.tsx` | 로그인 상태면 들여보내지 않음 (로그인/회원가입 화면) |

```tsx
<Route path="/mypage" element={<PrivateRoute><MyPage /></PrivateRoute>} />
<Route path="/admin/x" element={<PrivateRoute authType="admin"><AdminX /></PrivateRoute>} />
```

`authType`을 안 주면 `"user"`. 세션이 없으면 `authType`에 따라 `/` 또는 `/admin/login`으로 보내고,
원래 가려던 경로를 `location.state.from`에 담아준다.

`/admin` 하위도 `App.tsx`에서 `<PrivateRoute authType="admin">`으로 감싼다.
**`AdminLayout`은 레이아웃만 담당하고 인증을 알지 못한다** — 예전엔 같은 가드 로직이
양쪽에 있어서 고칠 때 두 군데를 같이 봐야 했다.

**관리자 메뉴** — `container/admin/layout.tsx` 의 `adminMenu` 한 곳. 라우트는 `App.tsx` 의 `AdminLayout` 아래에.
페이지 제목은 각 컨테이너가 그린다 (상단 바는 테마 토글만).

```tsx
const adminMenu: AdminMenuItem[] = [
  { type: "link", label: "대시보드", to: "/admin", icon: ChartColumnIcon },
  {
    type: "group", title: "회원 관리", icon: UsersIcon,   // 접히는 그룹
    children: [{ label: "회원 목록", to: "/admin/users", icon: UsersIcon }],
  },
];
```

## 에러 처리

`component/common/errorBoundary.tsx`가 `App.tsx` 최상단을 감싼다. 렌더 중 터진 에러를 잡아
화면이 백지가 되는 것을 막는다.

- **에러 바운더리는 클래스 컴포넌트로만 만들 수 있다.** "function 키워드 금지" 규칙의 유일한 예외
- 이벤트 핸들러·비동기 콜백·SSR 에러는 못 잡는다 → try/catch나 React Query의 `error` 상태로
- 복구는 상태 초기화로만. `location.reload()`는 쓰지 않는다

## 스타일 — Tailwind

**전체 규칙과 토큰 표는 루트 [`DESIGN.md`](../DESIGN.md) 에 있다.** 여기엔 코드 쓸 때 걸리는 것만.

Vercel 콘솔 계열 시스템이다. 색은 `index.css`의 CSS 변수로 정의하고 `tailwind.config.js`가
클래스로 노출한다 (`darkMode: "class"`로 자동 전환). **색을 직접 쓰지 말고 토큰을 쓴다.**

| 그룹 | 클래스 |
|------|--------|
| 배경 | `bg-bg` `bg-bg-card` `bg-bg-sub` `bg-bg-hover` `bg-bg-active` `bg-bg-disabled` |
| 텍스트 | `text-text-main` `text-text-sub` `text-text-disabled` `text-text-placeholder` `text-text-inverse` |
| 테두리 | `border-line` `border-line-strong` `border-line-focus` |
| 강조 | `bg-primary` `bg-primary-light` `bg-primary-dark` (라이트=near-black, 다크=near-white) |
| 상태 | `text-success` `bg-success-bg` / `error` `warning` `info` 동일 패턴 |
| 포인트 | `text-point-green` `point-red` `point-amber` `point-blue` — **`bg-point`는 DEFAULT가 없어 존재하지 않는다** |
| 기타 | `bg-overlay` `bg-surface-raised` `bg-skeleton-base` `bg-skeleton-shine` `text-ship` `text-preview` `text-develop` |

**깊이는 `border`가 아니라 `shadow-border`로 준다.** 1px 링이라 레이아웃 크기를 바꾸지 않아
hover·focus에서 요소가 밀리지 않는다. 그 외 `shadow-subtle` `shadow-card` `shadow-focus`.

**트래킹**: `tracking-display`(−0.06em) `tracking-heading` `tracking-title`(−0.04em) `tracking-tight`(−0.02em).
큰 글자일수록 조인다.
**radius**: `rounded-micro`(2) `rounded-subtle`(4) `rounded`(6) `rounded-comfy`(8) `rounded-image`(12) `rounded-tab`.
고객 화면 킷은 테마가 바꾸는 변수형만 — `rounded-control`(8) `rounded-card`(12) `rounded-sheet`(16) · 높이 `h-control-sm/md/lg`(32/38/44) · `font-client`.
**폰트**: Geist → Pretendard (`font-sans`) / Geist Mono (`font-mono`, 식별자·코드에만).
폰트 크기는 임의값(`text-[13px]`)을 쓴다 — 기본 스케일은 이 밀도에 비해 성기다.
숫자가 세로로 정렬되는 곳(표·지표)에는 `tabular-nums`.

**고정색은 브랜드 로그인 버튼 두 묶음뿐이다** — `bg-kakao` `hover:bg-kakao-hover` `text-kakao-text` /
`bg-google` `hover:bg-google-hover` `border-google-border` `text-google-text`. 각 사 가이드가 색을 정해 둬서 다크모드에서도 안 바뀐다.
그 밖의 `bg-white`·`gray-*`·`[#hex]` 는 쓰지 않는다 (다크모드·고객 화면 테마가 닿지 않는다). 예전의 `main`/`sub1`/`sub2` 는 지웠다.
흰 글자는 `text-white` 가 아니라 `text-text-inverse` — 다크모드에서 `primary` 가 거의 흰색이 되기 때문이다.
색이 없는 맨 `border` 는 Tailwind 기본 gray-200 고정색이 나오므로 항상 `border-line` 같은 토큰을 같이 붙인다.

새 클래스를 쓰기 전에 `tailwind.config.js`에 실제로 있는지 확인할 것. 없는 클래스는 에러 없이
조용히 무시된다 — 실제로 어드민 레이아웃이 `bg-adminMain`(존재하지 않는 클래스)을 쓰고 있어서
배경색이 통째로 안 먹고 있었다.

**`npm run lint` 가 이걸 막는다 (디자인 린트, `eslint.config.js`)** — 전부 에러로 잡는다:
- 고정색 (`bg-white`·`gray-*`·`[#hex]`) — `no-restricted-syntax`
- 화면 글자(문자열 · JSX 글자)의 긴 줄표 `—`·`–`·`ㅡ` — 빈 값은 `-`, 구분은 `·`. 주석 · 테스트 이름은 상관없다 (테스트 블록이 맨 뒤에서 뺀다)
- `tailwind.config.js`·`src/**/*.css` 에 없는 클래스 — `tailwindcss/no-custom-classname`.
  런타임에 붙이는 클래스는 `whitelist` 에 넣는다 (지금은 `theme-client`)
- `-DEFAULT` 클래스 (`rounded-DEFAULT` 등) — 플러그인이 놓치는 패턴이라 따로 막는다. Tailwind 는 `rounded` 만 만든다
- 고객 화면의 날 `<button>`·`<input>`·`<select>`·`<textarea>` — `container/client/**`·`component/client/**`(킷 `ui/`·`layout/` 제외).
  같은 `no-restricted-syntax` 라 그 블록에 디자인 규칙을 다시 적어 두었다 (뒤 블록의 옵션이 앞을 통째로 바꾼다)

`className` 속성·`clsx`·`cn` 밖(객체 맵 등)에 둔 클래스 문자열은 "없는 클래스" 검사가 못 본다 — 고정색 검사는 본다.
