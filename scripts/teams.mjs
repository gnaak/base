#!/usr/bin/env node
// 팀즈 알림 — Workflows 의 웹후크(채팅: "채팅에 웹후크 알림 보내기" · 채널: "웹후크 요청이 수신되면 채널에 게시")로
// Adaptive Card 를 보낸다. 두 템플릿이 받는 모양이 같다.
// 주소는 환경변수 TEAMS_WEBHOOK_URL, 없으면 backend/.env 의 teams_webhook_url. 비어 있으면 아무것도 하지 않는다.
//
//   node scripts/teams.mjs phase <커밋>          phase 커밋 본문([v] · [ ] · 다음:)을 카드로
//   node scripts/teams.mjs plan "<한 줄 요약>"    /plan 진행 — PRD/ 파일이 있는지로 단계 체크리스트를 만든다
//   node scripts/teams.mjs text "<제목>" "<내용>"
//   node scripts/teams.mjs status                주소가 있는지만 — "있음" / "없음" (값은 찍지 않는다)
//
// /autopilot 게이트가 phase 커밋이 새로 생길 때마다, /plan 이 단계를 끝낼 때마다 부른다.
// 실패해도 조용히 끝난다 (알림 때문에 개발이 멈추지 않게).

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.env.AUTOPILOT_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** 웹후크 주소 — 값은 출력하지 않는다 */
export const webhookUrl = (root = ROOT, env = process.env) => {
  if (env.TEAMS_WEBHOOK_URL) return env.TEAMS_WEBHOOK_URL.trim();
  try {
    const line = readFileSync(join(root, "backend", ".env"), "utf8")
      .split(/\r?\n/)
      .find((l) => /^\s*teams_webhook_url\s*=/.test(l));
    return line ? line.split("=").slice(1).join("=").trim().replace(/^['"]|['"]$/g, "") : "";
  } catch {
    return "";
  }
};

/** phase 커밋 → { title, done[], todo[], next, failed } */
export const parsePhaseCommit = (subject, body = "") => {
  const done = [];
  const todo = [];
  let next = "";
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const item = line.match(/^\[\s*([vVxX✓✔]?)\s*\]\s*(.+)$/);
    if (item) (item[1] ? done : todo).push(item[2].trim());
    const n = line.match(/^다음\s*[:：]\s*(.+)$/);
    if (n) next = n[1].trim();
  }
  const title = subject.replace(/^\w+(\([^)]*\))?:\s*/, "").trim();
  return { title, done, todo, next, failed: /❌/.test(subject) };
};

const RESEARCH = ["competitors", "ux", "design", "integrations", "regulations"];

/** /plan 단계 — 산출물 파일이 있으면 끝난 것 */
export const planStages = (root = ROOT) => {
  const has = (...parts) => existsSync(join(root, ...parts));
  let research = [];
  try {
    research = readdirSync(join(root, "PRD", "01_research")).filter((f) => RESEARCH.some((t) => f === `${t}.md`));
  } catch {}
  return [
    { name: "브리프", done: has("PRD", "00_brief.md") },
    { name: "리서치", detail: `${research.length}/${RESEARCH.length}`, done: research.length > 0 },
    { name: "PRD", done: has("PRD", "02_PRD.md") },
    { name: "페이지 맵", done: has("PRD", "03_PAGE.md") },
    { name: "디자인", done: has("PRD", "04_DESIGN.md") },
    { name: "phase 계획 · 결정 목록", done: has("PROJECT.md") && has("DECISIONS.md") },
  ];
};

/** 단계 목록 → phaseCard 가 받는 모양 */
export const planInfo = (stages, summary = "") => {
  const label = (s) => (s.detail ? `${s.name} ${s.detail}` : s.name);
  const next = stages.find((s) => !s.done);
  const last = stages.findLast((s) => s.done);
  return {
    title: `기획: ${last ? last.name : "시작"}${summary ? ` - ${summary}` : ""}`,
    done: stages.filter((s) => s.done).map(label),
    todo: stages.filter((s) => !s.done).map(label),
    next: next ? next.name : "개발 (/autopilot)",
    failed: false,
    label: "기획",
  };
};

const text = (value, extra = {}) => ({ type: "TextBlock", text: value, wrap: true, ...extra });

/** Workflows 웹후크가 받는 모양 — attachments 안의 Adaptive Card */
export const card = (blocks) => ({
  type: "message",
  attachments: [
    {
      contentType: "application/vnd.microsoft.card.adaptive",
      content: {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        msteams: { width: "Full" },
        body: blocks,
      },
    },
  ],
});

export const phaseCard = (info, project) =>
  card([
    text(info.title, { weight: "Bolder", size: "Medium" }),
    text(`${project} · ${info.failed ? "❌ 실패" : "✅ 완료"} · ${info.label ?? "완료 기준"} ${info.done.length}/${info.done.length + info.todo.length}`, {
      isSubtle: true,
      spacing: "None",
    }),
    ...info.done.map((t) => text(`✅ ${t}`, { spacing: "Small" })),
    ...info.todo.map((t) => text(`⬜ ${t}`, { spacing: "Small" })),
    ...(info.next ? [text(`다음: ${info.next}`, { weight: "Bolder", separator: true })] : []),
  ]);

export const textCard = (title, body = "") =>
  card([text(title, { weight: "Bolder", size: "Medium" }), ...(body ? [text(body, { spacing: "Small" })] : [])]);

export const send = async (url, payload, timeoutMs = 10000) => {
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok;
  } catch {
    return false;
  }
};

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [command, ...args] = process.argv.slice(2);
  const url = webhookUrl();
  const project = basename(ROOT);
  let payload = null;
  if (command === "status") {
    console.log(url ? "있음" : "없음");
  } else if (command === "phase" && args[0]) {
    const [subject, ...body] = git("log", "-1", "--format=%s%n%b", args[0]).split("\n");
    payload = phaseCard(parsePhaseCommit(subject, body.join("\n")), project);
  } else if (command === "plan") {
    payload = phaseCard(planInfo(planStages(), args[0] ?? ""), project);
  } else if (command === "text" && args[0]) {
    payload = textCard(args[0], args[1] ?? "");
  } else {
    console.log('사용법: teams.mjs phase <커밋> | plan "<요약>" | text "<제목>" "<내용>" | status');
    process.exitCode = 1;
  }
  if (payload && url) process.exitCode = (await send(url, payload)) ? 0 : 2;
}
