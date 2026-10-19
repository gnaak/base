// 화면 기획서를 HTML 파일 하나로 — 더블클릭으로 열어 본다 (서버 · 로그인 없이). 묶기 전에 빠진 파일 · 깨진 링크 · 고정색을 본다.
//
// node PRD/pages/tools/build.mjs              → PRD/export/<서비스>_화면기획서_<기준일>.html
// node PRD/pages/tools/build.mjs --check      검사만
// node PRD/pages/tools/build.mjs <출력.html>
//
// - 화면은 목차의 iframe srcdoc 로 연다. tokens.css · common.css · app.js · screen.js 는 화면마다 넣고, 예시 데이터는 목차 것을 같이 쓴다
// - 시안 안 링크 · UI.go 는 목차가 받아 그 화면을 연다 (screen.js). 주소의 ?id= 같은 값은 쓰지 않는다 — 기본 상태로 열린다
// - assets/ 아래 이미지는 data: 로 넣는다. 아이콘 · 글꼴 · 마크다운 라이브러리는 CDN 이라 인터넷이 필요하다

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const PAGES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(PAGES, "..", "..");
const ZONES = ["admin", "client"];
const TC_FIELDS = ["id", "cat", "title", "pre", "steps", "expect"];
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".gif": "image/gif" };

// 메모장 등이 붙이는 BOM 은 뗀다 — JSON 이 깨진다
const read = (p) => readFileSync(join(PAGES, p), "utf8").replace(/^﻿/, "");
const has = (p) => existsSync(join(PAGES, p));
const files = (dir) => {
  const abs = join(PAGES, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs).flatMap((n) => (statSync(join(abs, n)).isDirectory() ? files(`${dir}/${n}`) : [`${dir}/${n}`]));
};

const loadSpec = () => {
  const sandbox = { window: {} };
  vm.runInNewContext(read("pages.js"), sandbox);
  return sandbox.window.SPEC;
};

// ── 검사 ─────────────────────────────────────────────────

const check = (spec) => {
  const errors = [];
  const warns = [];
  const keys = spec.pages.map((p) => p[3]);
  const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  if (dup.length) errors.push(`pages.js 의 key 가 겹친다: ${[...new Set(dup)].join(", ")}`);
  if (spec.pages.filter((p) => (p[7] || []).includes("기준 시안")).length !== 1) warns.push('pages.js 에 "기준 시안" 꼬리표가 하나가 아니다');

  for (const [zone, , id, key] of spec.pages) {
    if (!ZONES.includes(zone) || !key.startsWith(`${zone}/`)) errors.push(`${id} ${key} — zone 은 admin · client, key 는 "zone/이름"`);
    for (const p of [`screens/${key}.html`, `specs/${key}.md`, `specs/${key}.tc.json`]) if (!has(p)) errors.push(`${id} 없음: ${p}`);
    if (has(`specs/${key}.tc.json`)) {
      try {
        const list = JSON.parse(read(`specs/${key}.tc.json`));
        if (!Array.isArray(list) || !list.length) errors.push(`${id} 테스트케이스가 비었다`);
        else {
          const ids = list.map((t) => t.id);
          if (new Set(ids).size !== ids.length) errors.push(`${id} 테스트케이스 id 가 겹친다`);
          list.forEach((t, i) => {
            const miss = TC_FIELDS.filter((f) => typeof t[f] !== "string" || !t[f].trim());
            if (miss.length) errors.push(`${id} 테스트케이스 ${t.id || i + 1} 칸 빠짐: ${miss.join(", ")}`);
          });
        }
      } catch (e) {
        errors.push(`${id} tc.json 이 JSON 이 아니다 — ${e.message}`);
      }
    }
  }

  const listed = new Set(keys.map((k) => `screens/${k}.html`));
  for (const f of files("screens")) if (f.endsWith(".html") && !listed.has(f)) warns.push(`pages.js 에 없는 시안: ${f}`);

  for (const f of [...files("screens").filter((x) => x.endsWith(".html")), ...["design-guide.html", "ui-components.html"].filter(has)]) {
    const html = read(f);
    const zone = f.split("/")[1];
    if (f.startsWith("screens/")) {
      for (const need of ["assets/tokens.css", "assets/common.css", "assets/app.js", "assets/screen.js"])
        if (!html.includes(need)) errors.push(`${f} — ${need} 를 부르지 않는다`);
      if (/location\.href\s*=/.test(html)) warns.push(`${f} — location.href 대신 UI.go("x.html") (묶은 파일에서 안 간다)`);
    }
    for (const m of html.matchAll(/href="([^"#?:]+\.html)/g)) {
      const target = f.startsWith("screens/") ? join(dirname(f), m[1]) : m[1];
      if (!has(target.replace(/\\/g, "/"))) warns.push(`${f} — 없는 화면으로 가는 링크: ${m[1]}`);
    }
    for (const m of html.matchAll(/(?:\.\.\/)*assets\/([\w./-]+\.(?:png|jpe?g|svg|webp|gif))/g))
      if (!has(`assets/${m[1]}`)) warns.push(`${f} — 없는 이미지: assets/${m[1]}`);
    // 고정색 — <style> 과 style="" 의 값에서 #hex · white · black (선택자 #id 는 건너뛴다)
    const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).concat([...html.matchAll(/style="([^"]*)"/g)].map((m) => m[1]));
    const fixed = styles.flatMap((s) => [...s.matchAll(/:\s*[^;{}]*?(#[0-9a-fA-F]{3,8}\b|\b(?:white|black)\b)/g)].map((m) => m[1]));
    if (fixed.length) warns.push(`${f} — 고정색 ${[...new Set(fixed)].slice(0, 4).join(" ")} (토큰 rgb(var(--x)) 로)`);
    if (zone === "client" && !/class="theme-client"/.test(html)) warns.push(`${f} — 고객 화면은 <div class="theme-client" data-theme="…"> 안에`);
  }
  for (const p of ["assets/tokens.css", "assets/dummy.js", "assets/app.js", "design-guide.html", "ui-components.html"])
    if (!has(p)) (p === "assets/tokens.css" || p === "assets/app.js" ? errors : warns).push(`없음: ${p}`);
  return { errors, warns };
};

// ── 묶기 ─────────────────────────────────────────────────

const scriptSafe = (s) => s.replace(/<\/script/gi, "<\\/script");
const jsonSafe = (o) => JSON.stringify(o).replace(/<\//g, "<\\/");
const dataUri = (p) => `data:${MIME[extname(p).toLowerCase()]};base64,${readFileSync(join(PAGES, p)).toString("base64")}`;
const inlineImages = (html) =>
  html.replace(/(?:\.\.\/)*assets\/([\w./-]+\.(?:png|jpe?g|svg|webp|gif))/g, (all, rel) => (has(`assets/${rel}`) ? dataUri(`assets/${rel}`) : all));

// 시안은 목차의 예시 데이터를 같이 쓴다 — 다른 스크립트보다 먼저
const SHIM = '<script>try { if (parent && parent.DUMMY) window.DUMMY = parent.DUMMY; } catch (e) { /* 목차 밖이면 없음 */ }</script>';

const buildScreen = (path, zone, parts) => {
  let html = read(path);
  html = html.replace(/<link[^>]*href="(?:\.\.\/)*assets\/(tokens|common)\.css"[^>]*>/g, (_, n) => `<style>\n${parts[n]}\n</style>`);
  html = html.replace(/<script[^>]*src="(?:\.\.\/)*assets\/(dummy|app|screen)\.js"[^>]*><\/script>/g, (_, n) =>
    n === "dummy" ? "" : `<script>\n${scriptSafe(parts[n])}\n</script>`,
  );
  html = inlineImages(html);
  if (zone && !/<body[^>]*data-zone=/.test(html)) html = html.replace(/<body/, `<body data-zone="${zone}"`);
  return html.replace(/(<body[^>]*>)/, `$1${SHIM}`);
};

const build = (spec, out) => {
  const parts = { tokens: read("assets/tokens.css"), common: read("assets/common.css"), app: read("assets/app.js"), screen: read("assets/screen.js") };
  const bundle = { screens: {}, refs: {}, specs: {}, logo: spec.logo && has(`assets/${spec.logo}`) ? dataUri(`assets/${spec.logo}`) : "" };
  for (const [zone, , , key] of spec.pages) if (has(`screens/${key}.html`)) bundle.screens[key] = buildScreen(`screens/${key}.html`, zone, parts);
  for (const name of ["design-guide", "ui-components"]) if (has(`${name}.html`)) bundle.refs[name] = buildScreen(`${name}.html`, null, parts);
  for (const f of files("specs")) bundle.specs[f] = read(f);

  const dummy = has("assets/dummy.js") ? read("assets/dummy.js") : "";
  const boot = `<script>\n${scriptSafe(read("pages.js"))}\n${scriptSafe(dummy)}\nwindow.__BUNDLE = ${jsonSafe(bundle)};\n</script>`;
  const note =
    '<div class="bundle-note">파일로 받은 화면 기획서예요. 시안은 클릭해 볼 수 있지만 저장되지 않고, 아이콘 · 글꼴은 인터넷에서 받아 와요.' +
    (spec.date ? ` 기준일 ${spec.date}` : "") + "</div>";
  let page = read("index.html");
  if (!page.includes('<script src="pages.js"></script>')) throw new Error('index.html 에서 <script src="pages.js"> 자리를 못 찾았다');
  page = page.replace('<script src="pages.js"></script>', () => boot).replace(/(<body[^>]*>)/, (m) => m + note);
  page = page.replace(/<title>[^<]*<\/title>/, `<title>${spec.service} 화면 기획서</title>`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, page);
  return { screens: Object.keys(bundle.screens).length, refs: Object.keys(bundle.refs).length, specs: Object.keys(bundle.specs).length };
};

// ── 진입점 ─────────────────────────────────────────────────

const arg = process.argv[2];
const spec = loadSpec();
const { errors, warns } = check(spec);
for (const w of warns) console.log(`⚠️ ${w}`);
for (const e of errors) console.log(`❌ ${e}`);
console.log(`검사: 화면 ${spec.pages.length} · 오류 ${errors.length} · 주의 ${warns.length}`);
if (errors.length) process.exit(1);
if (arg !== "--check") {
  const safe = (s) => String(s || "화면").replace(/[\\/:*?"<>|\s]+/g, "");
  const out = arg ? resolve(arg) : join(ROOT, "PRD", "export", `${safe(spec.service)}_화면기획서_${spec.date || "날짜없음"}.html`);
  const n = build(spec, out);
  console.log(`${relative(ROOT, out)} · ${(statSync(out).size / 1024 / 1024).toFixed(1)}MB · 화면 ${n.screens} · 참조 ${n.refs} · 문서 ${n.specs}`);
}
