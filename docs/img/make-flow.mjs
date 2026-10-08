// README 1장 "진행 방식" 그림 — 움직이는 SVG 두 장(라이트 · 다크). 문구를 고치면 다시 만든다:
//   node docs/img/make-flow.mjs
// README 는 <picture> 로 GitHub 테마에 맞는 쪽을 보여 준다
import { writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = process.argv[2] ?? dirname(fileURLToPath(import.meta.url));
const T = 20; // 한 바퀴 초
const W = 900;
const H = 380;

const THEMES = {
  light: { bg: "#ffffff", panel: "#f6f8fa", line: "#d0d7de", text: "#1f2328", muted: "#656d76", accent: "#d97757", ok: "#1a7f37", bad: "#cf222e", card: "#ffffff", done: "#e6f4ea", teams: "#5b5fc7", bubble: "#fff1eb", sky: "#1f2a44", sun: "#f0a020" },
  dark: { bg: "#0d1117", panel: "#161b22", line: "#30363d", text: "#e6edf3", muted: "#8d96a0", accent: "#e07a55", ok: "#3fb950", bad: "#f85149", card: "#0d1117", done: "#13261b", teams: "#7f85f5", bubble: "#2a1f1b", sky: "#c9d1d9", sun: "#f0b030" },
};

const STAGES = [
  { key: "talk", x: 90, label: "말하기", sub: "사람", icon: "💬", from: 0, to: 15 },
  { key: "start", x: 270, label: "/start", sub: "준비 30분", icon: "🧰", from: 15, to: 32 },
  { key: "plan", x: 450, label: "/plan", sub: "기획 1–2시간", icon: "📋", from: 32, to: 52 },
  { key: "auto", x: 630, label: "/autopilot", sub: "phase 마다 30분", icon: "🌙", from: 52, to: 80 },
  { key: "morning", x: 810, label: "아침 확인", sub: "사람", icon: "☀️", from: 80, to: 100 },
];

let css = "";
let kf = 0;
// 구간 [a, b] 동안만 보이게 (b=100 이면 바퀴 끝까지)
const show = (a, b, fade = 1.2) => {
  const name = `k${kf++}`;
  const p = (v) => `${Math.max(0, Math.min(100, v)).toFixed(2)}%`;
  const end = b >= 100 ? `${p(99)}{opacity:1}100%{opacity:0}` : `${p(b - fade)}{opacity:1}${p(b)}{opacity:0}100%{opacity:0}`;
  css += `@keyframes ${name}{0%{opacity:0}${p(a)}{opacity:0}${p(a + fade)}{opacity:1}${end}}\n`;
  return `style="opacity:0;animation:${name} ${T}s infinite"`;
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const svg = (c) => {
  css = "";
  kf = 0;
  const font = `font-family="Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI', sans-serif"`;
  const t = (x, y, s, { size = 14, w = 400, fill = c.text, anchor = "start", extra = "" } = {}) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${fill}" text-anchor="${anchor}" ${extra}>${esc(s)}</text>`;

  // ── 위: 단계 줄
  const top = [];
  top.push(`<line x1="90" y1="70" x2="810" y2="70" stroke="${c.line}" stroke-width="4" stroke-linecap="round"/>`);
  // 진행선 — 단계가 시작될 때마다 그 노드까지 차오른다
  const prog = `p${kf++}`;
  const len = 720;
  let steps = `0%{stroke-dashoffset:${len}}`;
  let prev = 0;
  for (const s of STAGES.slice(1)) {
    steps += `${(s.from - 3).toFixed(1)}%{stroke-dashoffset:${len - prev}}${s.from}%{stroke-dashoffset:${len - (s.x - 90)}}`;
    prev = s.x - 90;
  }
  steps += `99%{stroke-dashoffset:0}100%{stroke-dashoffset:${len}}`;
  css += `@keyframes ${prog}{${steps}}\n`;
  top.push(`<line x1="90" y1="70" x2="810" y2="70" stroke="${c.accent}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${len}" style="stroke-dashoffset:${len};animation:${prog} ${T}s infinite"/>`);
  for (const s of STAGES) {
    top.push(`<circle cx="${s.x}" cy="70" r="24" fill="${c.bg}" stroke="${c.line}" stroke-width="3"/>`);
    top.push(`<g ${show(s.from, 100, 0.8)}><circle cx="${s.x}" cy="70" r="24" fill="${c.accent}"/></g>`);
    // 지금 단계 — 바깥 고리가 숨 쉰다
    const pulse = `u${kf++}`;
    css += `@keyframes ${pulse}{0%,100%{r:28;opacity:.0}50%{r:34;opacity:.35}}\n`;
    top.push(`<g ${show(s.from, s.to, 0.8)}><circle cx="${s.x}" cy="70" r="30" fill="none" stroke="${c.accent}" stroke-width="2" style="animation:${pulse} 1.6s infinite"/></g>`);
    top.push(t(s.x, 77, s.icon, { size: 20, anchor: "middle" }));
    top.push(t(s.x, 120, s.label, { size: 15, w: 700, anchor: "middle" }));
    top.push(t(s.x, 139, s.sub, { size: 12, fill: c.muted, anchor: "middle" }));
  }

  // ── 아래: 단계 설명 판
  const P = { x: 40, y: 165, w: 820, h: 190 };
  const scenes = [];
  scenes.push(`<rect x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" rx="14" fill="${c.panel}" stroke="${c.line}"/>`);

  // 1) 말하기 — 말풍선 타이핑
  {
    const [a, b] = [STAGES[0].from, STAGES[0].to];
    const typing = `w${kf++}`;
    // 글자를 덮은 판이 오른쪽으로 접히며 타이핑처럼 보인다
    css += `@keyframes ${typing}{0%{transform:scaleX(1)}2%{transform:scaleX(1)}11%{transform:scaleX(0)}100%{transform:scaleX(0)}}\n`;
    scenes.push(`<g ${show(a, b)}>
      ${t(70, 200, "Claude 패널에 만들 것을 말한다", { size: 13, fill: c.muted })}
      <rect x="70" y="215" width="470" height="56" rx="14" fill="${c.bubble}" stroke="${c.accent}"/>
      ${t(90, 249, "할 일 목록 앱 만들어줘. 로그인 있고, 휴대폰에서도 보기 좋게", { size: 15 })}
      <rect x="86" y="226" width="446" height="36" fill="${c.bubble}" style="transform-box:view-box;transform-origin:532px 244px;animation:${typing} ${T}s infinite"/>
      ${t(70, 300, "한 줄 · 고객과 나눈 대화 · 계약서 파일 무엇이든", { size: 12, fill: c.muted })}
      ${t(70, 322, "→ 몇 번 묻고 요약해서 확인받으면 그다음은 사람 없이", { size: 12, fill: c.muted })}
    </g>`);
  }
  // 2) /start — 체크가 하나씩
  {
    const [a, b] = [STAGES[1].from, STAGES[1].to];
    const items = ["도구 설치 — uv · Node · 필요하면 MySQL", "DB 3개 · Redis · 시크릿 생성", "이름 입히기 · git 새 기록", "PC 잠들지 않게 · 사용 한도 풀리면 이어 가기"];
    scenes.push(`<g ${show(a, b)}>${t(70, 200, "/start — 이 PC 에서 돌아가게, 묻지 않고", { size: 13, fill: c.muted })}</g>`);
    items.forEach((it, i) => {
      const at = a + 1.5 + i * 3;
      scenes.push(`<g ${show(at, b)}>${t(80, 235 + i * 28, "✓", { size: 16, w: 700, fill: c.ok })}${t(104, 235 + i * 28, it, { size: 15 })}</g>`);
    });
  }
  // 3) /plan — 6칸이 차례로
  {
    const [a, b] = [STAGES[2].from, STAGES[2].to];
    const names = ["브리프", "리서치", "PRD", "페이지 맵", "디자인", "개발 계획"];
    scenes.push(`<g ${show(a, b)}>${t(70, 200, "/plan — 리서치 5종(출처 URL 필수) → 기획서 → 화면 → 테마 → phase 계획", { size: 13, fill: c.muted })}</g>`);
    names.forEach((n, i) => {
      const x = 70 + i * 128;
      const at = a + 1.2 + i * 2.6;
      scenes.push(`<g ${show(a, b)}><rect x="${x}" y="222" width="116" height="52" rx="10" fill="${c.card}" stroke="${c.line}"/>${t(x + 58, 253, n, { size: 14, anchor: "middle", fill: c.muted })}</g>`);
      scenes.push(`<g ${show(at, b)}><rect x="${x}" y="222" width="116" height="52" rx="10" fill="${c.done}" stroke="${c.ok}"/>${t(x + 58, 253, `✅ ${n}`, { size: 14, w: 700, anchor: "middle" })}</g>`);
    });
    scenes.push(`<g ${show(a + 4, b)}>${t(70, 312, "검토에서 ❌ 가 나오면 한 번 다시 쓰고, 이유는 팀즈로", { size: 12, fill: c.muted })}</g>`);
    scenes.push(`<g ${show(a + 6, b)}>${t(70, 333, "돈 · 법 · 범위는 안전한 기본값 + 설정값 → DECISIONS.md", { size: 12, fill: c.muted })}</g>`);
  }
  // 4) /autopilot — phase 가 쌓이고, 팀즈 카드
  {
    const [a, b] = [STAGES[3].from, STAGES[3].to];
    const phases = [
      ["phase 1  디자인 기반", "✅", c.ok],
      ["phase 2  회원", "✅", c.ok],
      ["phase 3  예약", "❌ 기록하고 다음으로", c.bad],
      ["phase 4  결제 (테스트 키)", "✅", c.ok],
    ];
    scenes.push(`<g ${show(a, b)}>${t(70, 200, "/autopilot — 구현 → E2E → /verify → 커밋, phase 마다", { size: 13, fill: c.muted })}</g>`);
    phases.forEach(([n, mark, col], i) => {
      const at = a + 1.5 + i * 5;
      scenes.push(`<g ${show(at, b)}>${t(80, 236 + i * 28, n, { size: 15 })}${t(330, 236 + i * 28, mark, { size: 14, w: 700, fill: col })}</g>`);
    });
    // 팀즈 카드
    const at = a + 8;
    scenes.push(`<g ${show(at, b)}>
      <rect x="560" y="212" width="280" height="128" rx="10" fill="${c.card}" stroke="${c.teams}" stroke-width="1.5"/>
      <rect x="560" y="212" width="6" height="128" rx="3" fill="${c.teams}"/>
      ${t(578, 236, "Workflows · 팀즈", { size: 11, fill: c.muted })}
      ${t(578, 258, "[카운터]", { size: 14, w: 700 })}
      ${t(578, 280, "phase 2: 회원", { size: 15, w: 700 })}
      ${t(578, 302, "✅ 완료 · 완료 기준 3/3", { size: 12, fill: c.muted })}
      ${t(578, 326, "다음: phase 3 예약", { size: 13, w: 700 })}
    </g>`);
  }
  // 5) 아침 확인 — DECISIONS.md
  {
    const [a, b] = [STAGES[4].from, STAGES[4].to];
    scenes.push(`<g ${show(a, b)}>
      ${t(70, 200, "아침 — DECISIONS.md 맨 위와 휴대폰 페이지", { size: 13, fill: c.muted })}
      <rect x="70" y="214" width="470" height="122" rx="10" fill="${c.card}" stroke="${c.line}"/>
      ${t(90, 242, "🌙 무인 실행 결과", { size: 15, w: 700 })}
      ${t(90, 268, "phase ✅ 3 · ❌ 1 — 막힌 이유와 stash 이름", { size: 13 })}
      ${t(90, 292, "🔴 수수료율 기본값 3% — 값 하나로 바꾼다", { size: 13 })}
      ${t(90, 316, "🧑 PG 심사 신청 (사람이 할 일)", { size: 13 })}
    </g>`);
    scenes.push(`<g ${show(a + 3, b)}>
      ${t(580, 250, "화면 보고, 말로 고치고,", { size: 15 })}
      ${t(580, 276, "마음에 들면 push.", { size: 15, w: 700 })}
      ${t(580, 304, "배포는 \"배포해줘\" 한마디", { size: 13, fill: c.muted })}
    </g>`);
  }

  // ── 오른쪽 위: 밤 → 아침
  const sky = [
    `<g ${show(STAGES[1].from, STAGES[4].from)}>${t(W - 24, 28, "🌙 자는 동안", { size: 12, fill: c.muted, anchor: "end" })}</g>`,
    `<g ${show(STAGES[4].from, 100)}>${t(W - 24, 28, "☀️ 아침", { size: 12, fill: c.muted, anchor: "end" })}</g>`,
  ];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${font} role="img" aria-labelledby="ttl">
<title id="ttl">진행 방식 — 말하기 → /start → /plan → /autopilot → 아침 확인</title>
<style>
${css}@media (prefers-reduced-motion: reduce){*{animation:none!important;opacity:1!important}}
</style>
<rect width="${W}" height="${H}" rx="16" fill="${c.bg}"/>
${t(40, 30, "만들 걸 말하고 자러 가면", { size: 13, fill: c.muted })}
${sky.join("\n")}
${top.join("\n")}
${scenes.join("\n")}
</svg>
`;
};

for (const [name, c] of Object.entries(THEMES)) writeFileSync(`${OUT}/flow-${name}.svg`, svg(c));
console.log("ok");
