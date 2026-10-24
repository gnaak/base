# OAuth state · 동의 시트 — frontend

> `frontend/CLAUDE.md` 에서 옮겨 왔다 — 로그인 버튼 · OAuth 콜백 · 새 업체를 건드릴 때만 읽는다 (그 파일은 일할 때마다 통째로 실려서 줄였다).

**OAuth `state`** (`hooks/auth/oauthState.ts`) — 로그인 CSRF 를 막는다. 없으면 공격자가 자기 code 로 만든
`/kakao/login?code=…` 링크 하나로 피해자를 **공격자 계정으로 로그인**시킨다.

- 로그인 버튼은 `beginOAuth(provider, next)` 의 값을 인가 URL 의 `state` 로 보낸다. 콜백은 `consumeOAuthState()` 가 ok 일 때만
  code 를 백엔드로 보낸다 (한 번 쓰면 지워진다 — 콜백 effect 에 `useRef` 가드 필수)
- 돌아갈 곳(`?next=`)은 state 에 싣지 않고 sessionStorage 에 같이 둔다. `safeNext()` 가 같은 오리진 경로만 남긴다 (`//evil.com` 은 버린다 — 오픈 리다이렉트)
- 새 OAuth 업체도 같은 두 함수를 쓴다

**동의 시트** — 앱 서비스면 로그인 버튼을 이 기기에서 처음 누를 때 동의 시트부터 (`hooks/auth/consent.ts` 의 `CONSENT_SHEET = true`, 웹이 메인이면 false · 템플릿 기본).

- 버튼은 `useConsentGate` 로 시작 함수를 `gate.guard(…)` 로 감싸고 `component/client/auth/consentSheet` 를 같이 그린다 — 새 업체 버튼도 같게
- 항목 · 제목은 `consent.ts` 만 고친다
