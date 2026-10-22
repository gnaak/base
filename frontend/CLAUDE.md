# Frontend — CLAUDE.md

루트 스택 + lucide-react. 화면 규칙 · 토큰은 루트 [`DESIGN.md`](../DESIGN.md)(공통) + 화면 종류의 `DESIGN-*.md`(`DESIGN.md` 맨 위 표), 여기는 코드 · 데이터 흐름.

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
`AuthProvider` 가 Router 안에 있어야 인증 로직에서 `navigate` 를 쓴다. `QueryClient` 는 **컴포넌트 밖**에서 만든다 (안에서 만들면 리렌더마다 캐시가 날아간다).

## 코딩 컨벤션

- 경로 alias: `@/*` → `src/*`, `container/*` → `src/container/*`
- 컴포넌트는 화살표 함수 + `export default`, 훅은 named export (`export const useMyHook = () => {}`).
  **`function` 키워드 금지** — 예외는 `App.tsx` 와 에러 바운더리(클래스로만 만들 수 있다)
- `container/` = 페이지(로직 + 훅) / `component/` = 순수 UI. 컴포넌트가 API 를 부르게 되면 로직을 컨테이너로 올린다
- 상태: TanStack Query(서버) + useState(로컬), 전역은 context. 타입은 `src/types/`
- `errorCode` 분기는 `@/types/errorCode` 의 `ERROR_CODE` 상수로
- **모달은 `document.body` 로 portal 한다** — sticky · transform 부모 안에서 그리면 쌓임 맥락에 갇혀 뒤 형제가 모달을 덮는다 (버튼이 안 눌린다)

## 고객 화면 킷 — `component/client/ui` · `component/client/layout`

**고객 화면은 이 킷만 쓴다** — 목록 · API · 덮어쓸 수 있는 토큰 · 주의점은 [`DESIGN-client.md`](../DESIGN-client.md) 1장, 화면 확인은 개발 서버 `/dev/ui`.
날 `<button>` `<input>` `<select>` `<textarea>` 는 린트 에러다 (아래 "디자인 린트").

## 테스트 — vitest

```bash
npm test          # 1회 실행 (CI가 이걸 돌린다)
npm run test:watch
```

- `src/**/*.test.ts(x)` 어디든 잡힌다 — 소스 옆이 기본. jsdom 이라 `document.cookie` 가 돌고, `src/test/setup.ts` 가 테스트마다 쿠키를 비운다
- 본보기는 `src/hooks/common/useAPI.test.ts` — 401 → refresh 경로 (동시 refresh 1회로 합치기 · 실패 시 쿠키 삭제 · **새로고침 금지**)

## 테스트 — 브라우저 E2E (Playwright, `e2e/`)

```bash
npx playwright install chromium   # 처음 한 번 (+ DB: uv --directory ../backend run python -m scripts.prepare_local databases db_base_e2e — /start 를 거쳤으면 이미 있다)
npm run e2e       # 마이그레이션 · 관리자 생성(globalSetup) → 백엔드 8100 · 프론트 3100 (쓰이고 있으면 +1) → 테스트
```

| 변수 | 기본값 (`e2e/env.ts`) | |
|---|---|---|
| `E2E_MYSQL_DB` | `db_base_e2e` | 백엔드 `LOCAL_MYSQL_DB` 로 넘어간다 (`.env` 는 그대로) |
| `E2E_REDIS_DB` | `15` | 한 Redis 를 여러 프로젝트가 써도 키가 안 섞이게 |
| `E2E_WEB_PORT` / `E2E_API_PORT` | `3100` / `8100` 부터 빈 번호 | 떠 있는 서버를 재사용하지 않는다 (다른 프로젝트 서버를 테스트하지 않게) — 여러 프로젝트 E2E 가 같이 돌아도 된다 |

- CI 의 `e2e` 잡은 빈 DB 에 마이그레이션을 처음부터 적용하고 `alembic check` 로 모델 · 리비전 어긋남도 본다
- vitest(jsdom)로 안 보이는 것을 본다 — 페이지 **재로드**, 쿠키가 실제로 지워지는지, 모달 버튼이 실제로 눌리는지(가려지면 클릭 실패), 다크모드 · 모바일 드로어
- 본보기 `e2e/session.spec.ts` — 죽은 세션 쿠키로 들어가도 **재로드 0번**. `load` 이벤트와 window 표식으로 센다
  (`framenavigated` 는 라우트 이동도 세서 루프 판정에 쓰면 안 된다)
- 로그인 한도(IP 10회/분) 때문에 workers 1 로 돈다 — 로그인 횟수를 늘릴 땐 이 한도를 생각할 것
- 선택자는 역할 · 이름(`getByRole("button", { name: "로그아웃" })`). 글자 없는 버튼엔 `aria-label`

## API 호출 — `@/hooks/common/useAPI`

`useGet` `usePost` `usePatch` `useDelete` — AI 채팅처럼 스트리밍(SSE)이 필요하면 `.claude/skills/modules` 의 ai 레시피가 `useChatStream` 을 넣는다

```typescript
const { data, isLoading } = useGet<MyType>("api/resource", ["query-key"]);
const mutation = usePost<ReqType, ResType>("api/resource");
mutation.mutate(payload, { onSuccess: () => {}, onError: () => {} });

useGet<T>("api/user/me", ["me"], true, "user");   // authType — enabled 다음
usePost<Req, Res>("api/user/thing", "user");      // mutation 은 url 다음
```

- URL 은 `baseURL` 뒤에 `/` 로 이어붙는다 → **선행 슬래시 없이** `"api/resource"`
- 모든 요청 `credentials: "include"`. 응답 `BaseResponse<T> = { success, message, data, errorCode }` — 훅은 `data` 만 꺼내고, `success: false` 면 throw
- 요청 · 응답 필드는 `http://localhost:8000/docs` 에서 확인한다 (백엔드가 스키마로 강제한다). 바디가 안 맞으면
  **422 + `VALIDATION_ERROR`** — `message` 가 `"email: Field required"` 꼴이라 그대로 띄워도 된다
- 빈도 제한은 **429 + `TOO_MANY_REQUESTS`** + `Retry-After` 헤더(초). 로그인 화면은 `message` 를 그대로 띄운다 (재시도 안내가 들어 있다)
- **로그인 · refresh 응답의 `data` 는 `UserInfo`** — 로그인 직후엔 쿠키를 파싱하지 않고 써도 된다.
  다만 **Context 갱신은 `syncAuth()`** — 쿠키가 단일 출처로 남아야 새로고침 · 탭 전환에서도 같은 값이 나온다

**401 은 훅이 처리한다 — 호출부에 리다이렉트 코드를 넣지 않는다.**
401 → refresh 1회 → 성공하면 원 요청 재시도. refresh 실패(또는 재시도도 401) → `user_info` · `refresh_exp` 쿠키를 지우고 `AuthExpiredError`
→ AuthProvider 가 `user`/`admin` 을 `null` 로 → **라우트 가드가 로그인 화면으로 보낸다**.

- 끊긴 이유는 `errorCode` — `SESSION_REVOKED`(로그아웃 · 비번 변경 · 계정 정지) / `SESSION_REUSE_DETECTED`(토큰 유출 감지로 전체 종료) / `ACCOUNT_DISABLED`(403)
- refresh 대상(user/admin)은 `window.location.pathname` 이 `/admin` 으로 시작하는지로 정한다.
  `/admin` 화면에서 user API 를 부르듯 경로와 세션이 어긋나면 마지막 인자로 authType 을 준다 (위 예시)
- `AuthExpiredError` 는 React Query 재시도에서 빠진다. 동시 401 이 여러 개여도 refresh 는 타입당 1회만 나간다
- **리다이렉트는 API 레이어가 하지 않는다** — 세션 해제만, 이동은 라우트 가드 책임

## 인증 상태 — `@/hooks/common/useAuth`

```typescript
const { user, admin, isLoading, syncAuth, refreshAuth, setUser, setAdmin } = useAuth();
```

| 항목 | 설명 |
|------|------|
| `user` / `admin` | `{user\|admin}_user_info` 쿠키를 파싱한 `UserInfo \| null` |
| `isLoading` | 최초 쿠키 파싱 완료 전 `true` |
| `syncAuth(type?)` | 쿠키를 다시 읽어 Context 에 반영. 파싱 결과를 **동기 반환** |
| `refreshAuth(type?)` | refresh API 호출 후 재동기화 → `Promise<UserInfo \| null>`. 같은 type 동시 호출은 하나로 합쳐진다 |
| `setUser` / `setAdmin` | 로그아웃 등에서 상태만 즉시 비울 때 |

- **쿠키는 반응형이 아니다** — 서버가 새 쿠키를 내려준 때(로그인 성공 · OAuth 콜백 · refresh) 반드시 `syncAuth(type)` 를 불러야 화면이 바뀐다.
  예: `onSuccess: () => { syncAuth("admin"); navigate("/admin", { replace: true }); }`
- effect 안에서 refresh 를 부를 땐 `useRef` 가드로 마운트당 1회 (`hooks/auth/privateRoute.tsx` 참고)
- refresh 전에 `refreshExp(type)` 로 세션 마커부터 확인한다 — 없으면 시도 자체가 무의미하다

**OAuth `state`** (`hooks/auth/oauthState.ts`) — 로그인 CSRF 를 막는다. 없으면 공격자가 자기 code 로 만든
`/kakao/login?code=…` 링크 하나로 피해자를 **공격자 계정으로 로그인**시킨다.
- 로그인 버튼은 `beginOAuth(provider, next)` 의 값을 인가 URL 의 `state` 로 보낸다. 콜백은 `consumeOAuthState()` 가 ok 일 때만
  code 를 백엔드로 보낸다 (한 번 쓰면 지워진다 — 콜백 effect 에 `useRef` 가드 필수)
- 돌아갈 곳(`?next=`)은 state 에 싣지 않고 sessionStorage 에 같이 둔다. `safeNext()` 가 같은 오리진 경로만 남긴다 (`//evil.com` 은 버린다 — 오픈 리다이렉트)
- 새 OAuth 업체도 같은 두 함수를 쓴다
- **앱 서비스면 로그인 버튼을 이 기기에서 처음 누를 때 동의 시트부터** — `hooks/auth/consent.ts` 의 `CONSENT_SHEET = true`
  (웹이 메인이면 false · 템플릿 기본). 버튼은 `useConsentGate` 로 시작 함수를 `gate.guard(…)` 로 감싸고 `component/client/auth/consentSheet` 를 같이 그린다 —
  새 업체 버튼도 같게. 항목 · 제목은 `consent.ts` 만 고친다

## 라우트 가드

- `hooks/auth/privateRoute.tsx` — 로그인 필요. 세션이 없고 `refresh_exp` 가 살아 있으면 refresh 1회 후 판단.
  세션이 없으면 `authType`(기본 `"user"`)에 따라 `/` 또는 `/admin/login` 으로, 가려던 경로는 `location.state.from` 에
- `hooks/auth/publicRoute.tsx` — 로그인 상태면 들여보내지 않는다 (로그인 · 가입 화면)

```tsx
<Route path="/mypage" element={<PrivateRoute><MyPage /></PrivateRoute>} />
<Route path="/admin/x" element={<PrivateRoute authType="admin"><AdminX /></PrivateRoute>} />
```

- `/admin` 하위도 `App.tsx` 에서 `<PrivateRoute authType="admin">` 으로 감싼다. **`AdminLayout` 은 레이아웃만 — 인증을 알지 못한다** (가드는 한 곳)
- 관리자 메뉴는 `container/admin/layout.tsx` 의 `adminMenu` 한 곳 — `{ type: "link", label, to, icon }` ·
  `{ type: "group", title, icon, children: [{ label, to, icon }] }`(접히는 그룹). 라우트는 `App.tsx` 의 `AdminLayout` 아래에

## 에러 처리

`component/common/errorBoundary.tsx` 가 `App.tsx` 최상단을 감싸 렌더 중 에러로 화면이 백지가 되는 것을 막는다.

- 이벤트 핸들러 · 비동기 콜백 · SSR 에러는 못 잡는다 → try/catch 나 React Query 의 `error` 상태로
- 복구는 상태 초기화로만 — `location.reload()` 는 쓰지 않는다

## 스타일 — Tailwind

**토큰 표 · 화면 규칙은 루트 [`DESIGN.md`](../DESIGN.md)** (토큰 2~4장, 고객 킷은 `DESIGN-client.md`). 여기엔 코드에서 걸리는 것만.

- 색 · 모양은 `src/index.css` 의 CSS 변수 → `tailwind.config.js` 가 클래스로 노출 (`darkMode: "class"`)
- 새 클래스는 `tailwind.config.js` 에 실제로 있는지 먼저 확인 — 없는 클래스는 에러 없이 조용히 무시된다

**디자인 린트** — `npm run lint` 가 전부 에러로 잡는다 (`eslint.config.js`):
- 고정색 (`bg-white` · `gray-*` · `[#hex]`) — `no-restricted-syntax`
- 화면 글자(문자열 · JSX 글자)의 긴 줄표 `—` · `–` · `ㅡ` — 빈 값은 `-`, 구분은 `·`. 주석 · 테스트 이름은 상관없다 (테스트 블록이 맨 뒤에서 뺀다)
- `tailwind.config.js` · `src/**/*.css` 에 없는 클래스 — `tailwindcss/no-custom-classname`. 런타임에 붙이는 클래스는 `whitelist` 에 (지금은 `theme-client`)
- `-DEFAULT` 클래스(`rounded-DEFAULT` 등) — 플러그인이 놓치는 패턴이라 따로 막는다. Tailwind 는 `rounded` 만 만든다
- 고객 화면의 날 `<button>` · `<input>` · `<select>` · `<textarea>` — `container/client/**` · `component/client/**`(킷 `ui/` · `layout/` 제외).
  같은 `no-restricted-syntax` 라 그 블록에 디자인 규칙을 다시 적어 두었다 (뒤 블록의 옵션이 앞을 통째로 바꾼다)
- `className` · `clsx` · `cn` 밖(객체 맵 등)의 클래스 문자열은 "없는 클래스" 검사가 못 본다 — 고정색 검사는 본다
