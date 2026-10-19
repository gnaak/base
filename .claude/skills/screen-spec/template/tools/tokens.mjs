// 앱 토큰 → 시안 토큰. frontend/src/index.css 의 @layer base 에서 --변수 줄만 옮겨 assets/tokens.css 를 쓴다.
//
// node PRD/pages/tools/tokens.mjs        (저장소 루트에서 · 앱 토큰이 바뀌면 다시)
//
// 앱은 다크를 .dark 클래스로, 시안은 시스템 설정 · data-theme 로 고른다 — 다크 블록은 두 선택자로 나눠 쓴다.
// 옮기는 블록: :root · .dark · .theme-client[data-theme="x"] · .dark .theme-client[data-theme="x"]. 손으로 고치지 않는다.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PAGES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(PAGES, "..", "..");

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** 깊이 0 의 규칙 [{ selector, body }] — 중괄호 짝을 센다 */
export const rules = (css) => {
  const out = [];
  let depth = 0;
  let head = "";
  let body = "";
  for (const ch of css) {
    if (ch === "{") {
      if (depth > 0) body += ch;
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        out.push({ selector: head.trim().replace(/\s+/g, " "), body });
        head = "";
        body = "";
      } else body += ch;
    } else if (depth === 0) head += ch;
    else body += ch;
  }
  return out;
};

const vars = (body) => [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => `  ${m[1]}: ${m[2].replace(/\s+/g, " ").trim()};`);

const block = (selector, lines, extra = []) => `${selector} {\n${[...extra, ...lines].join("\n")}\n}`;
const indent = (s) => s.replace(/^/gm, "  ");
/** 다크 — 시스템 설정이 다크(라이트를 고르지 않았을 때) · 직접 고른 다크 */
const dark = (sel, lines) => {
  const extra = sel ? [] : ["  color-scheme: dark;"];
  return [
    `@media (prefers-color-scheme: dark) {\n${indent(block(`:root:not([data-theme="light"])${sel}`, lines, extra))}\n}`,
    block(`:root[data-theme="dark"]${sel}`, lines, extra),
  ].join("\n");
};

/** index.css 글 → tokens.css 글 */
export const toTokens = (css) => {
  const base = rules(stripComments(css)).find((r) => r.selector === "@layer base");
  if (!base) throw new Error("@layer base 를 못 찾았다");
  const out = [];
  for (const { selector, body } of rules(base.body)) {
    const lines = vars(body);
    if (!lines.length) continue;
    if (selector === ":root") out.push(block(":root", lines, ["  color-scheme: light;"]));
    else if (selector === ".dark") out.push(dark("", lines));
    else if (/^\.dark \.theme-client/.test(selector)) out.push(dark(selector.slice(".dark".length), lines));
    else if (/^\.theme-client/.test(selector)) out.push(block(selector, lines));
  }
  if (!out.length) throw new Error("옮길 토큰이 없다");
  return `/* 자동 생성 — node PRD/pages/tools/tokens.mjs (원본 frontend/src/index.css). 손으로 고치지 않는다 */\n\n${out.join("\n\n")}\n`;
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const src = resolve(ROOT, "frontend", "src", "index.css");
  const dest = resolve(PAGES, "assets", "tokens.css");
  const css = toTokens(readFileSync(src, "utf8"));
  writeFileSync(dest, css);
  console.log(`${dest} · 블록 ${css.match(/\{/g).length}개`);
}
