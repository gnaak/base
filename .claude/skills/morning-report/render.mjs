#!/usr/bin/env node
// 아침 브리핑 — JSON 을 template.html 모양 그대로 미리 그린 HTML 로 (스크립트 없음).
// 사무실 서류함 "아침 보고" · 파일 더블클릭 · 휴대폰(건물)에서 그대로 열린다. 형식은 SKILL.md.
//   node .claude/skills/morning-report/render.mjs [report.json] [report.html]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const [src = ".morning-report/report.json", out = ".morning-report/report.html"] = process.argv.slice(2);
const d = JSON.parse(readFileSync(src, "utf8"));

// 속성값(title · class)에도 들어가므로 따옴표까지
const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// 짧은 강조만 — `코드` · **굵게**
const fmt = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
const PHASE = { ok: "완료", fail: "실패", skip: "건너뜀", todo: "대기" };

const side = [];
side.push(`<header class="top"><span class="eyebrow">${esc(d.eyebrow)}</span><h1>${fmt(d.headline)}</h1><p class="meta">${fmt(d.meta)}</p></header>`);
if (d.phases?.length) {
  side.push(`<section class="panel" aria-label="진행"><h2>진행</h2>
      <div class="phases">${d.phases.map((p) => `<div class="phase ${esc(p.status)}" title="${esc(p.name)}"><b>${esc(p.n)}</b>${PHASE[p.status] ?? ""}</div>`).join("")}</div>
      <div class="phase-list">${d.phases.map((p) => `<div><span>${esc(p.n)}</span>${fmt(p.name)}${p.why ? ` — ${fmt(p.why)}` : ""}</div>`).join("")}</div>
    </section>`);
}
if (d.checks?.length) {
  side.push(`<section class="panel" aria-label="검증"><h2>검증</h2><div class="checks">${d.checks
    .map((c) => `<div class="check"><span class="k">${esc(c.label)}</span><span class="v ${esc(c.tone)}">${fmt(c.value)}</span></div>`)
    .join("")}</div></section>`);
}
if (d.today?.length) {
  side.push(`<section class="panel today" aria-label="오늘 할 것"><h2>오늘 할 것</h2><ol>${d.today.map((t) => `<li>${fmt(t)}</li>`).join("")}</ol></section>`);
}

const section = ({ title, sub, count, tone, open, body }) =>
  `<details class="section ${tone ?? ""}"${open ? " open" : ""}><summary><h2>${esc(title)}${sub ? ` <span class="sub">${esc(sub)}</span>` : ""}</h2>${
    count != null ? `<span class="count">${esc(count)}</span>` : ""
  }<span class="chev" aria-hidden="true"></span></summary><div class="body">${body}</div></details>`;

const main = [];
const decide = d.decide ?? [];
if (decide.length) {
  main.push(section({
    title: "지금 정할 것", sub: "바꾸면 다시 개발해야 해요", count: decide.length, tone: "tone-bad", open: true,
    body: `<div class="cards">${decide.map((x) => `<article class="card"><h3>${fmt(x.title)}</h3><dl class="kv">
        <dt>지금</dt><dd class="now">${fmt(x.now)}</dd>
        ${x.alt ? `<dt>다른 길</dt><dd>${fmt(x.alt)}</dd>` : ""}
        ${x.why ? `<dt>영향</dt><dd>${fmt(x.why)}</dd>` : ""}</dl></article>`).join("")}</div>`,
  }));
}
const tasks = d.tasks ?? [];
if (tasks.length) {
  main.push(section({
    title: "사람이 할 일", sub: "오래 걸리는 순", count: tasks.length, tone: "tone-accent", open: true,
    body: `<ol class="tasks">${tasks.map((t) => `<li><span><strong>${fmt(t.title)}</strong>${t.detail ? fmt(t.detail) : ""}</span></li>`).join("")}</ol>`,
  }));
}
const blocked = d.blocked ?? [];
if (blocked.length) {
  main.push(section({ title: "막힌 곳", count: blocked.length, tone: "tone-bad", open: true, body: `<ul class="items">${blocked.map((b) => `<li>${fmt(b)}</li>`).join("")}</ul>` }));
}
const settings = d.settings ?? [];
if (settings.length) {
  main.push(section({
    title: "값만 바꾸면 되는 것", sub: "지금 기본값으로 돌아가요", count: settings.length,
    body: `<div class="rows">${settings.map((s) => `<div class="row"><span class="t">${fmt(s.title)}</span><span class="d">${fmt(s.now)}${s.how ? ` · ${fmt(s.how)}` : ""}</span></div>`).join("")}</div>`,
  }));
}
const review = d.review ?? [];
if (review.length) {
  main.push(section({
    title: "확인할 것", count: review.reduce((n, g) => n + (g.items?.length ?? 0), 0), tone: "tone-warn",
    body: `<div class="groups">${review.map((g) => `<div class="group"><h3>${esc(g.group)}</h3><ul>${(g.items ?? []).map((i) => `<li>${fmt(i)}</li>`).join("")}</ul></div>`).join("")}</div>`,
  }));
}
const fine = d.fine ?? [];
if (fine.length) {
  main.push(section({ title: "그대로 둬도 되는 것", sub: "되돌리기 쉬워요", count: fine.length, body: `<ul class="items">${fine.map((f) => `<li>${fmt(f)}</li>`).join("")}</ul>` }));
}

// 양식의 머리(제목 · 글꼴 · 스타일)는 template.html 그대로 — 모양은 거기서만 고친다
const template = readFileSync(join(HERE, "template.html"), "utf8");
const head = template.replace("PROJECT_NAME", esc(d.project ?? "")).replace(/<!-- 본문은[\s\S]*$/, "").trim();
const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${head}
</head>
<body>
<div class="wrap">
  <aside class="side">${side.join("")}</aside>
  <main class="main">${main.join("")}</main>
</div>
<footer>${fmt(d.footer ?? "원본은 저장소의 `DECISIONS.md`")}</footer>
</body>
</html>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html, "utf8");
console.log(out);
