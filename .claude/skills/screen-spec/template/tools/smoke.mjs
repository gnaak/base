// 묶은 기획서를 브라우저로 열어 화면마다 본다 — 스크립트 오류 · 빈 화면 · 가로 넘침(휴대폰 폭). build.mjs 다음에.
//
// node PRD/pages/tools/smoke.mjs [묶은.html]     (기본: PRD/export 의 가장 최근 파일)
//
// Playwright 는 frontend 의 것을 쓴다 (E2E 와 같은 브라우저). 화면 하나에 2초 안팎.

import { readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const { chromium } = createRequire(join(ROOT, "frontend", "package.json"))("@playwright/test");

const latest = () => {
  const dir = join(ROOT, "PRD", "export");
  const list = readdirSync(dir).filter((f) => f.endsWith(".html")).map((f) => join(dir, f));
  return list.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
};
const file = process.argv[2] ? resolve(process.argv[2]) : latest();
const url = pathToFileURL(file).href;

const browser = await chromium.launch();
const problems = [];
let checked = 0;
for (const width of [1280, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  let errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  const keys = await page.evaluate(() => window.SPEC.pages.map((p) => [p[2], p[3], p[0]]));
  for (const [id, key, zone] of keys) {
    // 휴대폰 폭은 고객 화면 · 꼬리표 "모바일" 만
    if (width < 800 && zone !== "client" && !(await page.evaluate((k) => window.SPEC.pages.find((p) => p[3] === k)[7].includes("모바일"), key))) continue;
    errors = [];
    await page.evaluate((k) => { location.hash = k.replace("/", "~"); }, key);
    await page.waitForTimeout(900);
    const info = await page.evaluate(() => {
      const d = document.getElementById("frame").contentDocument;
      const body = d && d.body;
      return {
        text: body ? body.innerText.trim().length : 0,
        overflow: d ? d.documentElement.scrollWidth > d.documentElement.clientWidth + 1 : false,
      };
    });
    const where = `${id} ${key}${width < 800 ? " (휴대폰)" : ""}`;
    for (const e of errors) problems.push(`${where} — 스크립트 오류: ${e}`);
    if (info.text < 20) problems.push(`${where} — 거의 빈 화면 (글자 ${info.text})`);
    if (info.overflow) problems.push(`${where} — 가로로 넘친다`);
    checked += 1;
  }
  await page.close();
}
await browser.close();
for (const p of problems) console.log(`❌ ${p}`);
console.log(`화면 ${checked}번 열어 봄 · 문제 ${problems.length}`);
process.exit(problems.length ? 1 : 0);
