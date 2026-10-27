import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tailwind from 'eslint-plugin-tailwindcss'
import tseslint from 'typescript-eslint'

// ── 디자인 린트 ─────────────────────────────────────────────
// 둘 다 "에러 없이 조용히 틀리는" 것을 잡는다. 사람이 화면을 안 보는 무인 개발에서 특히 필요하다.
//
// 1) 고정색 — bg-white·gray-*·[#hex] 는 다크모드·고객 화면 테마가 닿지 않는다 (DESIGN-tokens.md "색").
//    예외는 tailwind.config.js 의 브랜드 토큰(bg-kakao·bg-google)뿐이라 여기 목록에 없다.
//    esquery 정규식 안에는 '/' 를 쓸 수 없어서 \x2F 로 적는다.
const PALETTE =
  'white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
const COLOR_UTILS =
  'bg|text|border|ring|from|to|via|fill|stroke|divide|outline|placeholder|accent|caret|decoration|shadow'
const FIXED_COLOR = `(^|[\\s:])(${COLOR_UTILS})-(${PALETTE})(-\\d{2,3})?(\\x2F\\d+)?(?=$|\\s)|-\\[#[0-9a-fA-F]{3,8}\\]`
const FIXED_COLOR_MESSAGE =
  '고정색 금지 — 시맨틱 토큰(bg-bg-card · text-text-main · border-line · text-text-inverse …)을 쓴다. DESIGN-tokens.md "색"'

// 2) 없는 클래스 — tailwind.config.js 에 없는 클래스는 빌드 에러 없이 조용히 무시된다
//    (예전 bg-adminMain, Skeleton 의 rounded-DEFAULT, InputBox 의 errorColor). index.css 에 정의한 클래스는 cssFiles 로 읽는다.
//    config 는 절대 경로로 준다 — 플러그인이 그 폴더를 기준으로 tailwindcss 패키지를 찾는다 (상대 경로면 못 찾는다)
const FRONTEND_DIR = dirname(fileURLToPath(import.meta.url))
//    플러그인은 `rounded-DEFAULT` 처럼 설정의 DEFAULT 키를 그대로 쓴 이름을 통과시킨다 — Tailwind 는 `rounded` 만 만든다.
//    그래서 이 패턴은 따로 막는다
const DEFAULT_SUFFIX = '(^|[\\s:])[a-z][a-z0-9-]*-DEFAULT(?=$|\\s)'
const DEFAULT_SUFFIX_MESSAGE =
  '`-DEFAULT` 클래스는 생성되지 않는다 — 접미사를 뺀다 (`rounded-DEFAULT` → `rounded`, `bg-primary-DEFAULT` → `bg-primary`)'

// 4) 긴 줄표 — 화면 글자에 `—` · `–` · `ㅡ` 를 쓰지 않는다. 빈 값은 `-`, 구분은 `·` · 쉼표 (DESIGN.md 0장 "빈 값 · 빈 화면").
//    문자열 · JSX 글자만 본다 — 주석은 상관없다. 테스트 이름은 화면이 아니라 맨 아래 블록에서 뺀다
const LONG_DASH = '[—–ㅡ]'
const LONG_DASH_MESSAGE = '화면 글자에 긴 줄표(— · – · ㅡ)를 쓰지 않는다 — 빈 값은 `-`, 구분은 `·` · 쉼표. DESIGN.md 0장 "빈 값 · 빈 화면"'

// 5) 날짜 (관리자 화면만) — 브라우저 기본 날짜 입력은 OS · 브라우저마다 모양이 다르고 토큰 · 다크모드가 안 먹는다 (DESIGN-admin.md 0장 "관리자 화면 배치").
//    고객 화면은 휴대폰 기본 날짜 입력이 오히려 쓰기 편해서 막지 않는다
const NATIVE_DATE_MESSAGE =
  '브라우저 기본 날짜 입력(type="date" 등)을 쓰지 않는다 — 관리자는 ui/form/calendar 의 Calendar (날짜 하나면 single). DESIGN-admin.md 0장 "관리자 화면 배치"'

const DESIGN_SYNTAX_RULES = [
  { selector: `Literal[value=/${FIXED_COLOR}/]`, message: FIXED_COLOR_MESSAGE },
  { selector: `TemplateElement[value.raw=/${FIXED_COLOR}/]`, message: FIXED_COLOR_MESSAGE },
  { selector: `Literal[value=/${DEFAULT_SUFFIX}/]`, message: DEFAULT_SUFFIX_MESSAGE },
  { selector: `TemplateElement[value.raw=/${DEFAULT_SUFFIX}/]`, message: DEFAULT_SUFFIX_MESSAGE },
]
const ADMIN_DATE_RULES = [
  {
    selector: 'JSXAttribute[name.name="type"][value.value=/^(date|datetime-local|month|week|time)$/]',
    message: NATIVE_DATE_MESSAGE,
  },
]
const LONG_DASH_RULES = [
  { selector: `Literal[value=/${LONG_DASH}/]`, message: LONG_DASH_MESSAGE },
  { selector: `TemplateElement[value.raw=/${LONG_DASH}/]`, message: LONG_DASH_MESSAGE },
  { selector: `JSXText[value=/${LONG_DASH}/]`, message: LONG_DASH_MESSAGE },
]

// 3) 고객 화면은 킷만 — 페이지마다 버튼·입력칸을 새로 그리면 화면마다 모양이 달라지고 테마(모양 토큰)가 안 닿는다.
//    킷 자체(ui/ · layout/)만 날 태그를 쓴다. 소셜 로그인 버튼(hooks/auth)·ThemeToggle(component/common)은 범위 밖이다
const CLIENT_KIT_MESSAGE =
  '고객 화면에서는 날 <button>·<input>·<select>·<textarea> 를 쓰지 않는다 — component/client/ui 의 Button · IconButton · TextField · TextArea · Select · Checkbox · Toggle · RadioGroup · ListRow 를 쓴다. 없는 컨트롤이면 ui/ 에 추가한다. DESIGN-client.md "고객 화면 킷"'
const CLIENT_KIT_RULES = [
  { selector: 'JSXOpeningElement[name.name=/^(button|input|select|textarea)$/]', message: CLIENT_KIT_MESSAGE },
]

export default tseslint.config(
  { ignores: ['dist'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      tailwindcss: tailwind,
    },
    settings: {
      tailwindcss: {
        config: resolve(FRONTEND_DIR, 'tailwind.config.js'),
        cssFiles: ['src/**/*.css'],
        callees: ['clsx', 'cn', 'classnames'],
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      'tailwindcss/no-custom-classname': [
        'error',
        {
          // 런타임에 붙이는 범위 클래스 (index.css 가 아니라 프로젝트마다 phase 1 에서 정의)
          whitelist: ['theme-client'],
        },
      ],
      'no-restricted-syntax': ['error', ...DESIGN_SYNTAX_RULES, ...LONG_DASH_RULES],
    },
  },
  {
    // 관리자 화면 — 기본 날짜 입력 금지를 더한다 (같은 규칙 이름이라 위 디자인 규칙을 다시 적는다)
    files: ['src/container/admin/**/*.{ts,tsx}', 'src/component/admin/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...DESIGN_SYNTAX_RULES, ...LONG_DASH_RULES, ...ADMIN_DATE_RULES],
    },
  },
  {
    // 고객 화면 — 같은 규칙 이름이라 위 디자인 규칙을 다시 적어야 한다 (뒤 블록의 옵션이 앞을 통째로 바꾼다)
    files: ['src/container/client/**/*.{ts,tsx}', 'src/component/client/**/*.{ts,tsx}'],
    ignores: ['src/component/client/ui/**', 'src/component/client/layout/**'],
    rules: {
      'no-restricted-syntax': ['error', ...DESIGN_SYNTAX_RULES, ...LONG_DASH_RULES, ...CLIENT_KIT_RULES],
    },
  },
  {
    // 테스트 · E2E — 테스트 이름은 화면이 아니라 긴 줄표를 뺀다 (맨 뒤에 둬야 위 블록을 덮는다)
    files: ['**/*.test.{ts,tsx}', 'e2e/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...DESIGN_SYNTAX_RULES],
    },
  },
)
