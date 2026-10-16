#!/usr/bin/env node
// 팀즈 알림 — Workflows 의 웹후크(채팅: "채팅에 웹후크 알림 보내기" · 채널: "웹후크 요청이 수신되면 채널에 게시")로
// Adaptive Card 를 보낸다. 두 템플릿이 받는 모양이 같다.
// 주소는 환경변수 TEAMS_WEBHOOK_URL, 없으면 backend/.env 의 teams_webhook_url. 비어 있으면 아무것도 하지 않는다.
//
//   node scripts/teams.mjs commits               이 PC 에서 새로 만든 커밋마다 카드 — 셸 호출이 끝날 때 훅(PostToolUse)이 부른다
//   node scripts/teams.mjs phase <커밋>          phase 커밋 본문([v] · [ ] · 다음:)을 카드로
//   node scripts/teams.mjs plan "<한 줄 요약>"    /plan 진행 — PRD/ 파일이 있는지로 진행 막대 한 줄
//   node scripts/teams.mjs retry "<단계>" "<n/최대>" "<고칠 것 | …>" ["<권고 | …>"]   /plan 검토 ❌ 로 다시 쓸 때
//   node scripts/teams.mjs text "<제목>" "<내용>"
//   node scripts/teams.mjs status                주소가 있는지만 — "있음" / "없음" (값은 찍지 않는다)
//   node scripts/teams.mjs to <이름> "<제목>" "<내용>"   이름 붙은 받는 사람(backend/.env 의 <이름>_webhook_url)에게 글 카드 한 장.
//                                                사람이 "○○ 한테 보내" 라고 할 때만 부른다 — 훅 · autopilot 은 부르지 않는다
//   node scripts/teams.mjs list                  받는 사람 이름 · 별명만 (<이름>_webhook_url 이 채워진 것, 별명은 <이름>_webhook_label)
//
// /autopilot 게이트가 phase 커밋이 새로 생길 때마다, /plan 이 단계를 끝낼 때마다 부른다.
// 보낸 커밋은 .claude/autopilot/teams-sent.json 에 적어 두 길(commits · phase)이 같은 커밋을 두 번 보내지 않는다.
// 실패해도 조용히 끝난다 (알림 때문에 개발이 멈추지 않게).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.env.AUTOPILOT_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), "..");

const readWebhook = (file, key = "teams_webhook_url") => {
  try {
    const line = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .find((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
    return line ? line.split("=").slice(1).join("=").trim().replace(/^['"]|['"]$/g, "") : "";
  } catch {
    return "";
  }
};

const pcEnvFile = (env) => env.BASE_PC_ENV || join(homedir(), ".base", "local.env");

/**
 * 웹후크 주소 — 값은 출력하지 않는다.
 * 환경변수(TEAMS_WEBHOOK_URL · 받는 사람이면 대문자 키, 빈 값이면 끔) → 프로젝트 backend/.env → 이 PC 기본값 ~/.base/local.env (BASE_PC_ENV 로 바꿀 수 있다).
 * 주소는 git 에 없어서 PC 마다 한 번 적는다 — PC 기본값에 있으면 그 PC 의 프로젝트가 다 받는다
 */
export const webhookUrl = (root = ROOT, env = process.env, key = "teams_webhook_url") => {
  const envKey = key.toUpperCase();
  if (env[envKey] !== undefined) return env[envKey].trim();
  return readWebhook(join(root, "backend", ".env"), key) || readWebhook(pcEnvFile(env), key);
};

/**
 * 이름 붙은 받는 사람 — `<이름>_webhook_url` 키의 이름과 별명(`<이름>_webhook_label`, 예: 기획자)만 돌려준다 (주소 값은 돌려주지 않는다).
 * teams 는 기본 알림이라 뺀다
 */
export const recipients = (root = ROOT, env = process.env) => {
  const names = new Map();
  for (const file of [join(root, "backend", ".env"), pcEnvFile(env)]) {
    try {
      for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
        const url = line.match(/^\s*([a-z0-9]+)_webhook_url\s*=\s*\S/);
        if (url && url[1] !== "teams" && !names.has(url[1])) names.set(url[1], "");
        const label = line.match(/^\s*([a-z0-9]+)_webhook_label\s*=\s*(.+?)\s*$/);
        if (label) names.set(label[1], label[2].replace(/^['"]|['"]$/g, ""));
      }
    } catch {}
  }
  return [...names].filter(([name]) => webhookUrl(root, env, `${name}_webhook_url`)).map(([name, label]) => ({ name, label })).sort((a, b) => a.name.localeCompare(b.name));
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
  // "[개발] 2단계 - 예약" → "2단계 - 예약" (옛 양식 "feat: phase 2: 예약" → "phase 2: 예약")
  const title = subject.replace(/^\[[^\]]+\]\s*/, "").replace(/^\w+(\([^)]*\))?:\s*/, "").trim();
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
    { name: "리서치", done: research.length > 0 },
    { name: "PRD", done: has("PRD", "02_PRD.md") },
    { name: "페이지 맵", done: has("PRD", "03_PAGE.md") },
    { name: "디자인", done: has("PRD", "04_DESIGN.md") },
    { name: "개발 계획", done: has("PROJECT.md") && has("DECISIONS.md") },
  ];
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

/** 서비스 이름 — 브리프 제목(`# 브리프: 카운터`), 없으면 폴더 이름 */
export const serviceName = (root = ROOT) => {
  try {
    const title = readFileSync(join(root, "PRD", "00_brief.md"), "utf8").match(/^#\s*브리프\s*[:：]\s*(.+?)\s*$/m)?.[1];
    if (title) return title.replace(/^\[|\]$/g, "");
  } catch {}
  return basename(root);
};

// 카드 머리 — [서비스](굵게) · 무엇(굵게, 크게)
const head = (service, title) => [
  text(`[**${service}**]`),
  text(title, { weight: "Bolder", size: "Medium", spacing: "Small" }),
];
const list = (s) => s.split(" | ").map((x) => x.trim()).filter(Boolean);

export const phaseCard = (info, service) =>
  card([
    ...head(service, info.title),
    text(`${info.failed ? "❌ 실패" : "✅ 완료"} · 완료 기준 ${info.done.length}/${info.done.length + info.todo.length}`, {
      isSubtle: true,
      spacing: "None",
    }),
    ...info.done.map((t) => text(`✅ ${t}`, { spacing: "Small" })),
    ...info.todo.map((t) => text(`⬜ ${t}`, { spacing: "Small" })),
    ...(info.next ? [text(`다음: ${info.next}`, { weight: "Bolder", separator: true })] : []),
  ]);

/** /plan 진행 — 끝난 단계가 제목, 그 단계 요약(` | ` 로 나누면 줄마다), 단계 줄, 다음 */
export const planCard = (stages, service, summary = "") => {
  const done = stages.filter((s) => s.done).length;
  const last = stages.findLast((s) => s.done);
  const next = stages.find((s) => !s.done);
  const points = list(summary);
  return card([
    ...head(service, `${last ? last.name : "기획 시작"} (기획 ${done}/${stages.length})`),
    ...points.map((p) => text(points.length > 1 ? `• ${p}` : p, { spacing: "Small" })),
    text(stages.map((s) => `${s.done ? "✅" : "⬜"} ${s.name}`).join("   "), { isSubtle: true, size: "Small", separator: true }),
    text(`다음: ${next ? next.name : "개발 (/autopilot)"}`, { weight: "Bolder", spacing: "Small" }),
  ]);
};

/** /plan 검토에서 ❌ 가 나와 다시 쓸 때 — 몇 번째인지(n/최대) · 고칠 것 · 권고 (각각 ` | ` 로 나눈다) */
export const retryCard = (stages, service, step, attempt, blockers = "", advice = "") => {
  const at = stages.findIndex((s) => s.name === step) + 1 || stages.filter((s) => s.done).length;
  const section = (label, items) =>
    items.length
      ? [text(`${label} ${items.length}개`, { weight: "Bolder", spacing: "Medium" }), ...items.map((p) => text(`• ${p}`, { spacing: "Small" }))]
      : [];
  return card([
    ...head(service, `${step} 다시 쓰기 ${attempt} (기획 ${at}/${stages.length})`),
    ...section("고칠 것", list(blockers)),
    ...section("권고", list(advice)),
    text("한 번 다시 쓰고 다음 단계로 가요", { isSubtle: true, size: "Small", separator: true }),
  ]);
};

export const textCard = (title, body = "", service = serviceName()) =>
  card([...head(service, title), ...(body ? [text(body, { spacing: "Small" })] : [])]);

/** 사람에게 보내는 글 — 본문은 줄마다 한 덩어리 (빈 줄은 문단 사이) */
export const messageCard = (title, body = "", service = serviceName()) => {
  const blocks = [];
  let gap = false;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) {
      gap = blocks.length > 0;
      continue;
    }
    blocks.push(text(line, { spacing: gap ? "Medium" : "Small" }));
    gap = false;
  }
  return card([...head(service, title), ...blocks]);
};

// ── 이 PC 에서 만든 커밋마다 ─────────────────────────────────

/** 단계 커밋인가 — "[개발] 2단계 - 예약" · 옛 양식 "feat: phase 2: 예약" (게이트의 phaseOfSubject 와 같다) */
export const isPhaseSubject = (subject = "") => /^\[개발\]\s*\d+\s*단계|\bphase\s*\d+/i.test(subject);

/** 일반 커밋 카드 — 제목 그대로, 본문 줄(꼬리 Co-Authored-By 는 빼고 12줄까지) */
export const commitCard = (subject, body, service) => {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^co-authored-by\s*:/i.test(l))
    .slice(0, 12);
  return card([...head(service, subject), ...lines.map((l) => text(l, { spacing: "Small", size: "Small" }))]);
};

/** `git reflog --format=%H%x1f%gs` → 최신순 [{ sha, local }]. local = 이 저장소에서 커밋으로 만든 것 (pull · rebase · reset 은 아님) */
export const parseReflog = (out) =>
  out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [sha, action = ""] = line.split("\x1f");
      return { sha, local: /^commit\b/.test(action) };
    });

/**
 * 아직 안 보낸 새 커밋(오래된 것부터)과 다음 상태. 시각은 보지 않는다 — 커밋 시각을 바꿔 적는 일이 있다.
 * 상태가 없으면(처음) 기준만 잡는다 — 지금 reflog 의 커밋은 보낸 것으로 치고 아무것도 보내지 않는다.
 */
export const pendingCommits = (entries, state) => {
  const local = [...new Set(entries.filter((e) => e.local).map((e) => e.sha))];
  if (!state) return { shas: [], state: { sent: local } };
  const sent = new Set(state.sent ?? []);
  return { shas: local.filter((sha) => !sent.has(sha)).reverse(), state: { sent: [...(state.sent ?? [])] } };
};

const sentFile = (root) => join(root, ".claude", "autopilot", "teams-sent.json");
export const readSent = (root = ROOT) => {
  try {
    return JSON.parse(readFileSync(sentFile(root), "utf8"));
  } catch {
    return null;
  }
};
export const writeSent = (root, state) => {
  mkdirSync(dirname(sentFile(root)), { recursive: true });
  writeFileSync(sentFile(root), JSON.stringify({ ...state, sent: (state.sent ?? []).slice(-300) }, null, 2) + "\n", "utf8");
};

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
  const project = serviceName();
  let payload = null;
  const cardFor = (sha) => {
    const [subject, ...body] = git("log", "-1", "--format=%s%n%b", sha).split("\n");
    return isPhaseSubject(subject)
      ? phaseCard(parsePhaseCommit(subject, body.join("\n")), project)
      : commitCard(subject, body.join("\n"), project);
  };
  if (command === "status") {
    console.log(url ? "있음" : "없음");
  } else if (command === "list") {
    const names = recipients();
    console.log(names.length ? names.map((r) => (r.label ? `${r.name} · ${r.label}` : r.name)).join("\n") : "없음");
  } else if (command === "to" && args[0] && args[1]) {
    const to = webhookUrl(ROOT, process.env, `${args[0].toLowerCase()}_webhook_url`);
    if (!to) {
      console.log(`주소 없음: backend/.env 의 ${args[0].toLowerCase()}_webhook_url`);
      process.exitCode = 1;
    } else {
      const ok = await send(to, messageCard(args[1], args[2] ?? "", project));
      console.log(ok ? "보냄" : "실패 — 팀즈가 받지 않았다 (주소가 잘렸거나 흐름이 꺼졌다)");
      process.exitCode = ok ? 0 : 2;
    }
  } else if (command === "commits") {
    // 주소가 없으면 기준도 안 잡는다 — 주소를 넣은 뒤 처음 부를 때 기준을 잡는다
    if (url) {
      try {
        const entries = parseReflog(git("reflog", "-n", "50", "--format=%H%x1f%gs"));
        const { shas, state } = pendingCommits(entries, readSent());
        for (const sha of shas) {
          await send(url, cardFor(sha));
          state.sent.push(sha);
        }
        writeSent(ROOT, state);
      } catch {}
    }
  } else if (command === "phase" && args[0]) {
    const sha = git("rev-parse", args[0]).trim();
    const state = readSent();
    if (!state?.sent?.includes(sha)) {
      payload = cardFor(sha);
      if (url && state) writeSent(ROOT, { ...state, sent: [...state.sent, sha] });
    }
  } else if (command === "plan") {
    payload = planCard(planStages(), project, args[0] ?? "");
  } else if (command === "retry" && args[0]) {
    payload = retryCard(planStages(), project, args[0], args[1] ?? "", args[2] ?? "", args[3] ?? "");
  } else if (command === "text" && args[0]) {
    payload = textCard(args[0], args[1] ?? "", project);
  } else {
    console.log('사용법: teams.mjs commits | to <이름> "<제목>" "<내용>" | list | phase <커밋> | plan "<요약>" | retry "<단계>" "<n/최대>" "<고칠 것 | …>" ["<권고 | …>"] | text "<제목>" "<내용>" | status');
    process.exitCode = 1;
  }
  if (payload && url) process.exitCode = (await send(url, payload)) ? 0 : 2;
}
