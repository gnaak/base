#!/usr/bin/env node
// 무인 실행(autopilot) 게이트. `/autopilot` 이 켜 둔 동안만 동작하고, 꺼져 있으면 아무것도 하지 않는다.
//
//   node .claude/hooks/autopilot-gate.mjs start      /autopilot 이 부른다 — 상태 파일을 만든다
//   node .claude/hooks/autopilot-gate.mjs status     지금 phase · 턴 · 상한
//   node .claude/hooks/autopilot-gate.mjs off        끄기 (/autopilot stop)
//   node .claude/hooks/autopilot-gate.mjs stop-hook  Stop 훅 — 남은 phase 가 있으면 멈추지 못하게 하고 다음 지시를 준다
//   node .claude/hooks/autopilot-gate.mjs pre-tool   PreToolUse 훅 — 무인 중 push · merge · 배포 명령을 막는다
//   node .claude/hooks/autopilot-gate.mjs stop-failure  StopFailure 훅 — 사용 한도 · API 오류로 멈춘 시각을 남기고, 풀리는 시각에 다시 이어 가기를 건다
//   node .claude/hooks/autopilot-gate.mjs resume     그 시각에 작업 스케줄러가 부른다 — 아무도 안 이어 갔으면 Claude 를 보이지 않게 띄워 /autopilot 이어서
//   node .claude/hooks/autopilot-gate.mjs awake on|off  잠자기 막기 — /start · /plan 이 켜고 autopilot 이 끝나면 꺼진다
//   node .claude/hooks/autopilot-gate.mjs auto-continue 사용 한도가 풀리면 알아서 이어 가게 (사용자 설정 한 줄)
//
// 예전 PowerShell 판(autopilot-gate.ps1)에서 배운 두 가지를 그대로 가져왔다:
// - 완료 판정은 표시가 아니라 근거로 한다 — ✅ 라고 적었어도 그 phase 의 커밋과 검증 줄이 없으면 안 넘어간다
// - 같은 단계에서 진전 없이 멈춘 횟수에 상한을 둔다 — 넘으면 그 phase 를 ❌ 로 기록하고 다음으로 (무한 루프 방지)
//
// 의존성 없이 Node 만 쓴다 — 프론트 때문에 어느 환경에나 있고, Windows · Linux 에서 같은 파일이 돈다.

import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.env.AUTOPILOT_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const STATE_DIR = join(ROOT, ".claude", "autopilot");
const STATE_FILE = join(STATE_DIR, "state.json");
// 사무실이 읽는 "다음은 새 대화로" 표시 — phase 커밋에서 대화를 끝낼 때 남긴다 (stopHook)
const RELAY_FILE = join(STATE_DIR, "relay.json");

const capFromEnv = (name, fallback) => {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// 상한. 환경변수는 테스트와 조정용.
export const CAPS = {
  stall: capFromEnv("AUTOPILOT_STALL_CAP", 3), //        아무것도 안 바뀐 채 연속으로 멈춘 횟수
  phaseTurns: capFromEnv("AUTOPILOT_PHASE_TURN_CAP", 40), // 한 phase 에서 멈춘 횟수 (바뀌고는 있는데 안 끝남)
  finishTurns: capFromEnv("AUTOPILOT_FINISH_TURN_CAP", 10),
  totalTurns: capFromEnv("AUTOPILOT_TOTAL_TURN_CAP", 400),
};

// ── 파일 · git ─────────────────────────────────────────────

const read = (rel) => {
  try {
    return readFileSync(join(ROOT, rel), "utf8");
  } catch {
    return null;
  }
};

const write = (rel, text) => writeFileSync(join(ROOT, rel), text, "utf8");

const git = (...args) => {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

// 상태 파일은 .gitignore 에 있지만, 혹시 빠져 있어도 지문·"깨끗한가" 판정에 끼지 않게 한 번 더 거른다
const STATE_PATH_IN_GIT = ".claude/autopilot/";
const porcelain = () =>
  git("status", "--porcelain=v1", "-uall")
    .split("\n")
    .filter((line) => line && !line.includes(STATE_PATH_IN_GIT));

export const loadState = () => {
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8"));
  } catch {
    return null;
  }
};

const saveState = (state) => {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n", "utf8");
};

// ── PROJECT.md · PROGRESS.md 읽기 ──────────────────────────

// "## phase 3: 주문" — phase 0 은 사람이 할 일(준비)이라 무인 실행이 건너뛴다
export const parsePhases = (projectMd) => {
  const phases = [];
  for (const m of (projectMd ?? "").matchAll(/^##\s*phase\s+(\d+)\s*[:：]\s*(.+?)\s*$/gim)) {
    const n = Number(m[1]);
    if (n >= 1 && !phases.some((p) => p.n === n)) phases.push({ n, name: m[2] });
  }
  return phases.sort((a, b) => a.n - b.n);
};

const STATUS_MARKS = ["⬜", "🔄", "✅", "❌"];

// "## phase 3: 주문" 또는 옛 양식 "## 3 단계: 주문" 아래의 "- 상태: ✅ 완료" · "- 검증: …"
// 양식의 안내 줄("⬜ 대기 / 🔄 진행중 / …")이 그대로면 맨 앞 표시(⬜)로 읽힌다
export const parseProgress = (progressMd) => {
  const entries = new Map();
  for (const section of (progressMd ?? "").split(/^(?=##\s)/m)) {
    const head = section.match(/^##\s*(?:phase\s+(\d+)|(\d+)\s*단계)/i);
    if (!head) continue;
    const n = Number(head[1] ?? head[2]);
    const statusLine = section.match(/^-\s*상태\s*:\s*(.*)$/m)?.[1] ?? "";
    let status = "⬜";
    let first = Infinity;
    for (const mark of STATUS_MARKS) {
      const i = statusLine.indexOf(mark);
      if (i !== -1 && i < first) [first, status] = [i, mark];
    }
    const verify = section.match(/^-\s*검증\s*:[ \t]*(\S.*)$/m)?.[1] ?? "";
    entries.set(n, { status, verify });
  }
  return entries;
};

// 단계 커밋 제목의 번호 — "[개발] 2단계 - 예약" · "[개발] 3단계 ❌ - 이유" (옛 양식 "feat: phase 2: 예약" 도). 아니면 NaN
export const phaseOfSubject = (subject = "") =>
  Number(subject.match(/^\[개발\]\s*(\d+)\s*단계/)?.[1] ?? subject.match(/\bphase\s*(\d+)/i)?.[1] ?? NaN);

const phaseCommitted = (n, since) => {
  const range = since ? [`${since}..HEAD`] : [];
  return git("log", "--format=%s", ...range)
    .split("\n")
    .some((subject) => phaseOfSubject(subject) === n);
};

// ── 결과 기록 ───────────────────────────────────────────────

const now = () => {
  const d = new Date();
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// 상한에 걸린 phase 를 ❌ 로 적는다 — 메인이 따르지 않아도 다음 phase 로 넘어가게 게이트가 직접 쓴다
const markFailed = (phase, why) => {
  const statusText = `- 상태: ❌ 실패 — autopilot: ${why} (${now()})`;
  const progress = read("PROGRESS.md") ?? "# PROGRESS\n";
  const sections = progress.split(/^(?=##\s)/m);
  let found = false;
  const updated = sections.map((section) => {
    const head = section.match(/^##\s*(?:phase\s+(\d+)|(\d+)\s*단계)/i);
    if (!head || Number(head[1] ?? head[2]) !== phase.n) return section;
    found = true;
    return /^-\s*상태\s*:.*$/m.test(section)
      ? section.replace(/^-\s*상태\s*:.*$/m, statusText)
      : section.replace(/\n*$/, `\n\n${statusText}\n\n`);
  });
  let next = updated.join("");
  if (!found) next = next.replace(/\n*$/, `\n\n## phase ${phase.n}: ${phase.name}\n\n${statusText}\n`);
  write("PROGRESS.md", next);

  const line = `- [${now()}] phase ${phase.n} 「${phase.name}」 — autopilot 이 ❌ 로 넘김: ${why}. 그때의 변경은 \`git stash list\` 의 "autopilot phase ${phase.n}"`;
  const decisions = read("DECISIONS.md") ?? "# 결정 필요\n";
  const heading = /^##\s*⛔.*$/m;
  if (heading.test(decisions)) {
    // ⛔ 절의 끝(다음 ## 앞)에 붙인다
    const start = decisions.search(heading);
    const rest = decisions.slice(start + 1);
    const nextHeading = rest.search(/^##\s/m);
    const end = nextHeading === -1 ? decisions.length : start + 1 + nextHeading;
    const before = decisions.slice(0, end).replace(/\n*$/, "\n");
    write("DECISIONS.md", `${before}${line}\n\n${decisions.slice(end)}`.replace(/\n*$/, "\n"));
  } else {
    write("DECISIONS.md", `${decisions.replace(/\n*$/, "\n")}\n## ⛔ 막힌 곳\n\n${line}\n`);
  }
};

// ❌ phase 를 마무리 전에 한 번 다시 연다 — 상태 줄을 🔄 로 바꾸고(처음 이유는 남긴다), 두 번 열지 않게 적어 둔다.
// 상태 줄에 적어 두면 사무실의 새 대화(`/autopilot 이어서`)도 PROGRESS.md 만 보고 이어 간다
const openRetry = (state, phase) => {
  const sections = (read("PROGRESS.md") ?? "# PROGRESS\n").split(/^(?=##\s)/m);
  let found = false;
  const updated = sections.map((section) => {
    const head = section.match(/^##\s*(?:phase\s+(\d+)|(\d+)\s*단계)/i);
    if (!head || Number(head[1] ?? head[2]) !== phase.n) return section;
    found = true;
    const first = (section.match(/^-\s*상태\s*:\s*(.*)$/m)?.[1] ?? "").replace(/^❌\s*(?:실패)?\s*(?:—\s*)?/, "").trim();
    const line =
      `- 상태: 🔄 다시 시도 — 처음 ❌: ${first || "이유 없음"} · ` +
      `그때 변경은 \`git stash list\` 의 "autopilot phase ${phase.n}" (${now()})`;
    return /^-\s*상태\s*:.*$/m.test(section)
      ? section.replace(/^-\s*상태\s*:.*$/m, () => line)
      : section.replace(/\n*$/, () => `\n\n${line}\n\n`);
  });
  if (found) write("PROGRESS.md", updated.join(""));
  state.retried = [...new Set([...(state.retried ?? []), phase.n])];
  state.failed = (state.failed ?? []).filter((n) => n !== phase.n);
};

// 마무리 요약 — DECISIONS.md 에 이번 run 의 절이 있고 "최종 검증" · "페이지" 줄이 채워져 있어야 끝난 것
const finishMissing = (state) => {
  const missing = [];
  if (porcelain().length) missing.push("커밋 안 된 변경");
  const decisions = read("DECISIONS.md") ?? "";
  const sectionStart = decisions.search(new RegExp(`^##.*무인 실행 결과.*run\\s+${state.runId}`, "m"));
  if (sectionStart === -1) {
    missing.push(`DECISIONS.md 의 "## 🌙 무인 실행 결과 — run ${state.runId}" 절`);
  } else {
    const rest = decisions.slice(sectionStart + 1);
    const nextHeading = rest.search(/^##\s/m);
    const section = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
    if (!/^-\s*최종 검증\s*:[ \t]*\S/m.test(section)) missing.push("그 절의 `- 최종 검증:` 줄 (/verify full 결과)");
    if (!/^-\s*페이지\s*:[ \t]*\S/m.test(section)) missing.push("그 절의 `- 페이지:` 줄 (아침 보고 파일 경로, 못 만들었으면 사유)");
  }
  return missing;
};

// ── 팀즈 알림 ───────────────────────────────────────────────
// 단계 커밋(제목 "[개발] N단계")이 새로 생기면 그 본문([v] · [ ] · 다음:)을 카드로 보낸다 — scripts/teams.mjs.
// 보내는 때는 Stop 훅 · 셸 호출 직전(PreToolUse) · off.
// 웹후크 주소(backend/.env 의 teams_webhook_url)가 없으면 스크립트가 아무것도 안 하고 끝난다. 보낸 커밋은 다시 안 보낸다

const TEAMS_SCRIPT = join(ROOT, "scripts", "teams.mjs");

export const newPhaseCommits = (state) => {
  if (!state.startHead) return [];
  return git("log", "--reverse", "--format=%H%x1f%s", `${state.startHead}..HEAD`)
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\x1f"))
    .filter(([sha, subject]) => Number.isInteger(phaseOfSubject(subject)) && !(state.notified ?? []).includes(sha))
    .map(([sha]) => sha);
};

const teams = (...args) => {
  if (!existsSync(TEAMS_SCRIPT)) return;
  spawnSync(process.execPath, [TEAMS_SCRIPT, ...args], {
    cwd: ROOT,
    stdio: "ignore",
    timeout: 15000,
    env: { ...process.env, AUTOPILOT_ROOT: ROOT },
  });
};

/** 안 보낸 phase 커밋을 보내고 state.notified 에 더한다. 보낸 개수를 돌려준다 (저장은 부른 쪽이). */
const notifyPhases = (state) => {
  const shas = newPhaseCommits(state);
  for (const sha of shas) teams("phase", sha);
  if (shas.length) state.notified = [...(state.notified ?? []), ...shas];
  return shas.length;
};

const notifyDone = () => {
  const progress = parseProgress(read("PROGRESS.md"));
  const phases = parsePhases(read("PROJECT.md"));
  const done = phases.filter((p) => progress.get(p.n)?.status === "✅").length;
  teams("text", `무인 개발 끝 — ✅ ${done} · ❌ ${phases.length - done}`, "아침 확인: DECISIONS.md 의 무인 실행 결과");
};

// ── 판정 ───────────────────────────────────────────────────

const RULES =
  "묻지 말 것 — 결정이 필요하면 더 안전한 기본값으로 가고 DECISIONS.md 에 적는다. push · merge · 배포는 하지 않는다. " +
  "하위 에이전트를 띄웠으면 기다리지 말고 턴을 끝낸다(완료 알림이 깨운다) · .claude/ 는 고치지 않는다 · " +
  "진행 보고는 사용자의 언어(한국어)로 — 에이전트 결과가 영어여도 따라가지 않는다.";

// 하위 에이전트는 늘 백그라운드로 돈다 — 띄운 뒤 턴이 끝나면 완료 알림(<task-notification>)이 세션을 다시 깨운다 (창 없는 -p 실행도).
// 그 사이의 Stop 을 막으면 기다리는 턴이 phase 턴 · 진전 없음으로 쌓이니, 일하는 에이전트가 있으면 세지 않고 멈추게 둔다.
// 알림이 끝내 안 오는 경우를 위해 띄운 지 AGENT_WAIT_MIN 이 지난 것은 일하는 중으로 보지 않는다
const AGENT_WAIT_MIN = 30;

/** 세션 기록(transcript)에서 띄웠는데 완료 알림이 아직 없는 에이전트 수. 기록을 못 읽으면 0 */
export const pendingAgents = (transcriptPath, at = Date.now()) => {
  let text;
  try {
    text = readFileSync(transcriptPath, "utf8");
  } catch {
    return 0;
  }
  const launched = new Map();
  const done = new Set();
  for (const line of text.split("\n")) {
    if (!line.includes("async_launched") && !line.includes("<task-notification>")) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.isSidechain) continue;
    const result = entry.toolUseResult;
    if (result?.status === "async_launched" && result.agentId) {
      launched.set(result.agentId, Date.parse(entry.timestamp ?? "") || at);
    }
    const content = entry.message?.content;
    const body = typeof content === "string" ? content : JSON.stringify(content ?? "");
    for (const m of body.matchAll(/<task-notification>[\s\S]*?<task-id>([^<]+)<\/task-id>/g)) done.add(m[1]);
  }
  return [...launched].filter(([id, t]) => !done.has(id) && at - t < AGENT_WAIT_MIN * 60000).length;
};

// 지금 해야 할 일 하나를 고른다: 근거 없는 ✅ → 진행할 phase → 마무리
export const decide = (state) => {
  const phases = parsePhases(read("PROJECT.md"));
  const progress = parseProgress(read("PROGRESS.md"));
  // 게이트가 ❌ 로 넘긴 phase 는 PROGRESS.md 가 되돌려져도(stash 등) ❌ 로 본다 — 같은 phase 로 돌아가 맴돌지 않게
  const statusOf = (n) => (state.failed?.includes(n) ? "❌" : (progress.get(n)?.status ?? "⬜"));
  const last = phases.at(-1)?.n ?? 0;

  for (const phase of phases) {
    if (statusOf(phase.n) !== "✅" || state.preDone?.includes(phase.n)) continue;
    const missing = [];
    if (!phaseCommitted(phase.n, state.startHead)) missing.push(`커밋 (제목 "[개발] ${phase.n}단계 - …")`);
    if (!progress.get(phase.n)?.verify) missing.push("PROGRESS.md 의 `- 검증:` 줄");
    if (missing.length) {
      return {
        kind: "evidence",
        stage: `evidence-${phase.n}`,
        phase,
        text:
          `phase ${phase.n} 「${phase.name}」 이 ✅ 인데 근거가 없다: ${missing.join(", ")}. ` +
          `빠른 검사(린트 · 타입 · 단위 테스트) 결과를 PROGRESS.md 의 \`- 검증:\` 줄에 적고 \`[개발] ${phase.n}단계 - ${phase.name}\` 으로 커밋하라. ` +
          `실제로 끝나지 않았으면 🔄 로 되돌리고 이어서 한다. ${RULES}`,
      };
    }
  }

  const current = phases.find((p) => !["✅", "❌"].includes(statusOf(p.n)));
  if (current) {
    const started = statusOf(current.n) === "🔄";
    const again = (state.retried ?? []).includes(current.n)
      ? ` — ❌ 였던 phase 를 마무리 전에 한 번 더 (SKILL.md 3 의 "다시 시도": 상태 줄의 처음 이유 · \`git stash list\` 의 "autopilot phase ${current.n}" 부터)`
      : "";
    return {
      kind: "phase",
      stage: `phase-${current.n}`,
      phase: current,
      text:
        `phase ${current.n}/${last} 「${current.name}」 을 ${started ? "이어서 한다" : "시작한다"}${again}. ` +
        "`.claude/skills/autopilot/SKILL.md` 의 \"phase 하나\" 순서대로: PROGRESS 🔄 → 구현(탐색 없이 · 백엔드 + 화면 병렬 · 테스트) → " +
        `빠른 검사(린트 · 타입 · 단위 테스트, /verify 스킬 없이 직접) → ❌ 고치기 → PROGRESS ✅ + \`- 검증:\` 줄 → 커밋 \`[개발] ${current.n}단계 - ${current.name}\` ` +
        `(본문: 완료 기준마다 [v] · [ ] 한 줄 + \`다음: …\` — 팀즈 카드가 된다). ${RULES}`,
    };
  }

  // 마무리 전에 이번 run 의 ❌ phase 를 한 번씩 다시 — 에이전트는 어려운 일을 일찍 포기한다. 새 문맥으로 이어 고치면 통과하는 일이 많다.
  // Stop 훅이 이 판정을 받으면 바로 상태 줄을 🔄 로 연다(openRetry). 이 글은 상한으로 ❌ 를 적은 그 턴에만 보인다
  const retry = phases.find(
    (p) => statusOf(p.n) === "❌" && !(state.retried ?? []).includes(p.n) && !(state.preFailed ?? []).includes(p.n),
  );
  if (retry) {
    return {
      kind: "retry",
      stage: `retry-${retry.n}`,
      phase: retry,
      text:
        `마무리 전에 ❌ 인 phase ${retry.n} 「${retry.name}」 을 한 번 더 한다 — 지금 할 일을 커밋까지 마치고 턴을 끝내면 ` +
        `게이트가 PROGRESS.md 의 그 phase 를 🔄 다시 시도 로 바꾸고 지시한다. ${RULES}`,
    };
  }

  const done = phases.filter((p) => statusOf(p.n) === "✅").length;
  const failed = phases.length - done;
  const missing = finishMissing(state);
  if (!missing.length) return { kind: "done" };
  return {
    kind: "finish",
    stage: "finish",
    text:
      `phase 가 전부 끝났다 (✅ ${done} · ❌ ${failed}). \`.claude/skills/autopilot/references/finish.md\` 의 "6. 마무리" 순서대로 하라. ` +
      `아직 없는 것: ${missing.join(", ")}. ${RULES}`,
  };
};

// 진전 판정용 지문 — 커밋 · 작업 트리 내용 · 새 파일이 하나라도 바뀌면 다른 값
const fingerprint = () => {
  const lines = porcelain();
  const untracked = lines
    .filter((l) => l.startsWith("??"))
    .map((l) => {
      const rel = l.slice(3).replace(/^"|"$/g, "");
      try {
        const s = statSync(join(ROOT, rel));
        return `${rel}:${s.size}:${s.mtimeMs}`;
      } catch {
        return rel;
      }
    });
  return createHash("sha1")
    .update([git("rev-parse", "HEAD"), lines.join("\n"), git("diff", "HEAD"), untracked.join("\n")].join("\0"))
    .digest("hex");
};

const block = (reason) => {
  process.stdout.write(JSON.stringify({ decision: "block", reason }));
};

// ── Stop 훅 ────────────────────────────────────────────────

export const stopHook = (input = {}) => {
  heartbeat();
  const state = loadState();
  if (!state?.active) return; // 꺼져 있으면 평소처럼 멈춘다
  if (pendingAgents(input.transcript_path)) return; // 에이전트를 기다리는 중 — 완료 알림이 다시 깨운다

  const finishRun = (message) => {
    saveState({ ...state, active: false, finishedAt: now() });
    awakeOff();
    teams("text", "무인 개발 중단", message.replace(/^\[[^\]]*\]\s*/, "").split(/\.\s/)[0]);
    block(message);
  };

  state.totalTurns = (state.totalTurns ?? 0) + 1;
  if (state.totalTurns > CAPS.totalTurns) {
    return finishRun(
      `[autopilot 중단] 총 ${CAPS.totalTurns}턴을 넘어 자동으로 껐다. PROGRESS.md · DECISIONS.md 에 지금 상태를 적고 사람에게 보고한 뒤 끝내라.`,
    );
  }
  if (read("PROJECT.md") === null || !parsePhases(read("PROJECT.md")).length) {
    return finishRun(
      "[autopilot 중단] PROJECT.md 가 없거나 phase(## phase N: 이름)가 없다. /plan 으로 먼저 만들어야 한다고 보고하고 끝내라.",
    );
  }

  notifyPhases(state);
  let decision = decide(state);
  if (decision.kind === "retry") {
    openRetry(state, decision.phase);
    decision = decide(state);
  }
  if (decision.kind === "done") {
    saveState({ ...state, active: false, finishedAt: now(), stage: "done" });
    awakeOff();
    notifyDone();
    return; // 다 끝났다 — 멈추게 둔다
  }

  // 사무실 세션(BASE_OFFICE)은 phase 커밋마다 대화를 끝낸다 — 사무실이 relay.json 을 보고 새 대화로 `/autopilot 이어서` 를 부른다.
  // 한 대화로 끝까지 가면 phase 가 갈수록 대화가 부풀어 토큰이 몇 배가 된다 (8단계 run 실측: 메인 평균 349k · 마지막 559k)
  if (process.env.BASE_OFFICE === "1" && decision.kind !== "evidence") {
    const head = git("rev-parse", "HEAD");
    const phaseCommit = head && head !== (state.relayHead ?? state.startHead) && /^\[개발\] \d+단계/.test(git("log", "-1", "--format=%s"));
    // 게이트를 켠 대화는 /start · /plan 이 쌓여 무겁다 — 첫 phase 도 새 대화에서 (아직 아무 커밋도 없을 때 한 번)
    const fromStart = !state.relayHead && !state.startRelayed && head === state.startHead;
    if (phaseCommit || fromStart) {
      saveState({ ...state, relayHead: phaseCommit ? head : state.relayHead, startRelayed: true, stage: decision.stage, stageTurns: 0, stalls: 0, fp: fingerprint() });
      const again = decision.phase && (state.retried ?? []).includes(decision.phase.n) ? " 다시 시도" : "";
      const next = decision.kind === "finish" ? "마무리" : `${decision.phase.n}단계 ${decision.phase.name}${again}`;
      writeFileSync(RELAY_FILE, JSON.stringify({ at: Date.now(), runId: state.runId, next, start: !phaseCommit }) + "\n", "utf8");
      return; // 멈추게 둔다
    }
  }

  const fp = fingerprint();
  if (decision.stage === state.stage) {
    state.stageTurns = (state.stageTurns ?? 0) + 1;
    state.stalls = fp === state.fp ? (state.stalls ?? 0) + 1 : 0;
  } else {
    state.stage = decision.stage;
    state.stageTurns = 1;
    state.stalls = 0;
  }
  state.fp = fp;

  const turnCap = decision.kind === "finish" ? CAPS.finishTurns : CAPS.phaseTurns;
  const stalled = state.stalls >= CAPS.stall;
  const exhausted = state.stageTurns > turnCap;

  if (stalled || exhausted) {
    const why = stalled ? `진전 없이 ${CAPS.stall}번 연속 멈춤` : `${turnCap}턴 안에 끝나지 않음`;
    if (decision.kind === "finish") {
      return finishRun(
        `[autopilot 끝 — 마무리 미완] ${why}. 남은 마무리를 할 수 있는 만큼 하고, 못 한 것을 사람에게 보고한 뒤 끝내라.`,
      );
    }
    markFailed(decision.phase, why);
    const failedPhase = decision.phase;
    teams("text", `${failedPhase.n}단계 - ${failedPhase.name} ❌`, `autopilot 이 넘김 - ${why}. 변경은 git stash list 의 "autopilot phase ${failedPhase.n}"`);
    state.failed = [...new Set([...(state.failed ?? []), failedPhase.n])];
    decision = decide(state);
    if (decision.kind === "done") {
      saveState({ ...state, active: false, finishedAt: now(), stage: "done" });
      awakeOff();
      notifyDone();
      return;
    }
    state.stage = decision.stage;
    state.stageTurns = 1;
    state.stalls = 0;
    state.fp = fingerprint();
    saveState(state);
    return block(
      `[autopilot] phase ${failedPhase.n} 「${failedPhase.name}」 을 ❌ 로 넘겼다 — ${why}. PROGRESS.md 와 DECISIONS.md ⛔ 에 적어 두었다. ` +
        `그 phase 의 변경은 \`git stash push -u -m "autopilot phase ${failedPhase.n}" -- . ":(exclude)PROGRESS.md" ":(exclude)DECISIONS.md"\` 로 치우고 ` +
        `(지우지 말 것 — 사람이 본다) PROGRESS.md · DECISIONS.md 를 \`[개발] ${failedPhase.n}단계 ❌ - ${why}\` 로 커밋해서 ` +
        `다음 phase 가 마지막 커밋 위에서 시작하게 하라. 그다음: ${decision.text}`,
    );
  }

  saveState(state);
  const label =
    decision.kind === "finish"
      ? `마무리 ${state.stageTurns}/${CAPS.finishTurns}`
      : `${state.stage} ${state.stageTurns}/${CAPS.phaseTurns}턴`;
  block(`[autopilot run ${state.runId} · ${label} · 진전 없음 ${state.stalls}/${CAPS.stall}] 아직 끝나지 않았다. ${decision.text}`);
};

// ── PreToolUse 훅 — 무인으로 넘지 않는 선 ──────────────────

// 명령의 시작 위치(맨 앞 · ; & | ( 뒤 · 줄 시작)에 올 때만 본다 — 커밋 메시지 안의 "git push" 같은 글자는 통과
const AT_COMMAND = String.raw`(?:^|[;&|(\n]\s*)`;
export const FORBIDDEN = [
  [new RegExp(`${AT_COMMAND}git\\s+push\\b`), "git push"],
  [new RegExp(`${AT_COMMAND}git\\s+merge\\b`), "git merge"],
  [new RegExp(`${AT_COMMAND}git\\s+(?:checkout|switch)\\s+(?:main|master)\\b`), "main 으로 전환"],
  [new RegExp(`${AT_COMMAND}gh\\s+pr\\s+(?:create|merge)\\b`), "PR 생성 · 머지"],
  [/\bterraform(?:\.exe)?\b[^\n;&|]*\b(?:apply|destroy|import)\b/, "terraform apply · destroy"],
  [/\btf\.ps1\b[^\n;&|]*\b(?:apply|destroy|import)\b/, "terraform apply · destroy"],
  [/\baws\s+(?:ssm\s+send-command|s3\s+(?:cp|sync|rm|mv))\b/, "AWS 배포 명령"],
  [/\b(?:deploy|rollback)\.sh\b/, "배포 스크립트"],
];

export const forbiddenReason = (command) => FORBIDDEN.find(([re]) => re.test(command ?? ""))?.[1] ?? null;

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/** 무인 실행을 확인 창에서 멈추게 하는 호출이면 이유를, 아니면 null. 확인 창 대신 거부해서 Claude 가 다른 길로 가게 한다. */
export const unattendedStopReason = (input, root = ROOT) => {
  const tool = input?.tool_name;
  const args = input?.tool_input ?? {};
  // .claude/ 아래 편집은 편집 자동 승인에서도 파일마다 묻는다 — 밤새 거기서 멈춘다
  if (EDIT_TOOLS.has(tool) && args.file_path) {
    const rel = relative(resolve(root), resolve(root, args.file_path)).replace(/\\/g, "/");
    if (rel === ".claude" || rel.startsWith(".claude/")) {
      return (
        `[autopilot] 무인 실행 중에는 .claude/ 아래(${rel})를 고치지 않는다 — 확인 창이 떠서 멈춘다. ` +
        "설명 문서에 남은 언급이면 그대로 두고 DECISIONS.md 🔍 에 \"사람이 있을 때 정리\" 한 줄을 적고 계속하라."
      );
    }
  }
  // 백그라운드 셸은 확인 창이 떠서 멈춘다
  if ((tool === "Bash" || tool === "PowerShell") && args.run_in_background === true) {
    return (
      "[autopilot] 무인 실행 중에는 셸 명령을 run_in_background 없이 부른다 — 확인 창이 떠서 멈춘다. " +
      "dev.mjs 처럼 스스로 띄우고 끝나는 명령은 그대로, 오래 걸리는 명령은 timeout 을 늘려서 같은 호출을 다시 하라."
    );
  }
  return null;
};

// 검사 설정 — 무인 실행이 린트 · CI · 테스트 설정을 고쳐서 통과하면 검사가 뜻이 없다 (심사받는 쪽이 기준을 고치지 못하게).
// 모듈 줄(`**모듈**: −upload`)이 있는 phase 는 레시피가 ci.yml · eslint.config.js 를 고치니 둔다. pyproject.toml 은 의존성을 더하는 파일이라 넣지 않는다
export const CHECK_CONFIGS = [
  /^\.github\/workflows\//,
  /^frontend\/eslint\.config\.[cm]?js$/,
  /^frontend\/playwright\.config\.ts$/,
  /^frontend\/vite\.config\.ts$/, // vitest 설정이 여기 있다
  /^frontend\/tsconfig[^/]*\.json$/,
];
const MODULE_LINE = /^[\s*_-]*모듈[\s*_]*[:：]/m;
const phaseSection = (projectMd, n) =>
  (projectMd ?? "").split(/^(?=##\s)/m).find((s) => Number(s.match(/^##\s*phase\s+(\d+)/i)?.[1]) === n) ?? "";

/** 무인 중 검사 설정 편집이면 거부 이유를, 아니면 null. phase 는 지금 phase 번호(또는 그걸 돌려주는 함수) — 설정 파일일 때만 계산한다 */
export const checkConfigReason = (input, { root = ROOT, projectMd, phase } = {}) => {
  const file = input?.tool_input?.file_path;
  if (!EDIT_TOOLS.has(input?.tool_name) || !file) return null;
  const rel = relative(resolve(root), resolve(root, file)).replace(/\\/g, "/");
  if (!CHECK_CONFIGS.some((re) => re.test(rel))) return null;
  const n = typeof phase === "function" ? phase() : phase;
  if (Number.isInteger(n) && MODULE_LINE.test(phaseSection(projectMd ?? read("PROJECT.md"), n))) return null;
  return (
    `[autopilot] 무인 실행 중에는 검사 설정(${rel})을 고치지 않는다 — 심사받는 쪽이 기준을 고치면 통과해도 뜻이 없다. ` +
    `코드를 검사에 맞춘다. 설정이 정말 틀렸으면 고치지 말고 DECISIONS.md 🔍 에 "검사 설정 확인 필요: ${rel} — {이유}" 한 줄을 적고 계속하라.`
  );
};

const deny = (reason) =>
  // 도구 호출을 막고 이유를 Claude 에게 보여 준다 (exit 2 + stderr 도 되지만 문서가 권하는 건 이 JSON)
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
    }),
  );

const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);

export const preToolHook = (input) => {
  heartbeat();
  const state = loadState();
  if (!state?.active) return;
  // phase 여럿을 한 턴에 끝내면 Stop 훅이 끝까지 안 불린다 — 커밋은 셸로 하니 셸 호출마다 새 phase 커밋을 보낸다
  if (SHELL_TOOLS.has(input?.tool_name) && notifyPhases(state)) saveState(state);
  const stop = unattendedStopReason(input);
  if (stop) return deny(stop);
  const config = checkConfigReason(input, { phase: () => decide(state).phase?.n });
  if (config) return deny(config);
  const hit = forbiddenReason(input?.tool_input?.command);
  if (!hit) return;
  deny(
    `[autopilot] 무인 실행 중에는 ${hit} 을(를) 하지 않는다 — 브랜치 · 테스트 키 · 로컬 DB 까지만. ` +
      "사람이 해야 하는 일이면 DECISIONS.md 의 🧑 사람이 할 일에 적고 계속하라.",
  );
};

// ── 잠자기 막기 — /start · /plan · /autopilot 동안 ──────────
//
// 자는 동안 기획 → 개발이 도는데 PC 가 절전에 들어가면 거기서 멈춘다. `awake on` 이 작은 프로세스를 따로 띄워
// "잠자지 마" 를 걸고, 그 프로세스는 1분마다 awake.json 을 보다가 아래 중 하나면 스스로 끝난다:
//   - active 가 false (autopilot 끝 · stop · `/plan` 이 "기획만" 으로 끝남 → `awake off`)
//   - 훅이 마지막으로 다녀간 지(seen) 6시간 — 세션이 죽었거나 사람이 창을 닫았다. 5시간 사용 한도를 기다리는 동안은
//     깨어 있어야 "Continue automatically at usage limit" 가 이어 가므로 5시간보다 길게 잡았다
//   - 띄운 지 48시간
// 관리자 권한이 필요 없다. 화면은 꺼질 수 있다 (시스템만 깨어 있게). ⚠️ 노트북 덮개를 닫으면 덮개 설정이 이긴다.

const AWAKE_FILE = join(STATE_DIR, "awake.json");
const AWAKE_IDLE_HOURS = 6;
const AWAKE_MAX_HOURS = 48;

const epoch = () => Math.floor(Date.now() / 1000);

export const loadAwake = () => {
  try {
    return JSON.parse(readFileSync(AWAKE_FILE, "utf8"));
  } catch {
    return null;
  }
};

const saveAwake = (awake) => {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(AWAKE_FILE, JSON.stringify(awake) + "\n", "utf8");
};

// Windows — SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED). PowerShell 5.1 의 16진 리터럴 0x8… 은
// 음수 Int32 라 uint 로 못 바뀐다 — 10진수로 쓴다 (2147483648 = ES_CONTINUOUS, +1 = ES_SYSTEM_REQUIRED)
const windowsScript = (file) => `
$k = Add-Type -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);' -Name K -Namespace AutopilotKeepAwake -PassThru
$end = (Get-Date).AddHours(${AWAKE_MAX_HOURS})
while ((Get-Date) -lt $end) {
  try { $s = Get-Content -Raw -LiteralPath '${file.replace(/'/g, "''")}' | ConvertFrom-Json } catch { break }
  if (-not $s.active) { break }
  if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - [int64]$s.seen -gt ${AWAKE_IDLE_HOURS * 3600}) { break }
  [void]$k::SetThreadExecutionState([uint32]2147483649)
  Start-Sleep -Seconds 60
}
[void]$k::SetThreadExecutionState([uint32]2147483648)
`;

const posixLoop = (file) => {
  const f = `'${file.replace(/'/g, "'\''")}'`;
  return (
    `end=$(( $(date +%s) + ${AWAKE_MAX_HOURS * 3600} )); ` +
    `while [ "$(date +%s)" -lt "$end" ]; do ` +
    `grep -q '"active":true' ${f} 2>/dev/null || break; ` +
    `seen=$(sed -n 's/.*"seen":\\([0-9]*\\).*/\\1/p' ${f}); ` +
    `[ $(( $(date +%s) - \${seen:-0} )) -gt ${AWAKE_IDLE_HOURS * 3600} ] && break; ` +
    `sleep 60; done`
  );
};

/** 플랫폼별 [명령, 인자]. 막을 방법이 없으면 null. 테스트가 명령 모양을 본다. */
export const keepAwakeCommand = (platform = process.platform, file = AWAKE_FILE) => {
  if (platform === "win32") {
    const encoded = Buffer.from(windowsScript(file), "utf16le").toString("base64");
    // 바깥 PowerShell 이 Start-Process -WindowStyle Hidden 으로 안쪽을 띄우고 pid 만 찍고 끝난다 (scripts/dev.mjs 와 같은 방식).
    // 창은 숨기고, 현재 폴더는 홈으로 (프로젝트 폴더를 물면 그 폴더를 지울 수 없다)
    const launcher =
      "$p = Start-Process powershell.exe -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand'," +
      `'${encoded}' -WindowStyle Hidden -WorkingDirectory $env:USERPROFILE -PassThru; $p.Id`;
    return ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", launcher]];
  }
  if (platform === "darwin") return ["caffeinate", ["-i", "sh", "-c", posixLoop(file)]];
  if (platform === "linux") {
    return ["systemd-inhibit", ["--what=sleep:idle", "--who=autopilot", "--why=무인 실행 중", "sh", "-c", posixLoop(file)]];
  }
  return null;
};

const alive = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** 잠자기 막기를 켠다. 이미 떠 있으면 표시만 새로. 못 띄우면 pid null — 그래도 일은 계속한다 (절전만 사람이 끈다). */
export const awakeOn = (why = "") => {
  const prev = loadAwake();
  const awake = { active: true, since: prev?.active ? prev.since : epoch(), seen: epoch(), why, pid: prev?.pid ?? null };
  saveAwake(awake); // 프로세스보다 먼저 — 첫 확인에서 active 를 봐야 한다
  if (process.env.AUTOPILOT_NO_KEEP_AWAKE || alive(awake.pid)) return awake;
  const cmd = keepAwakeCommand();
  if (!cmd) return awake;
  try {
    if (process.platform === "win32") {
      // 안쪽 PowerShell 의 pid 를 받는다 — 바깥은 띄우고 바로 끝난다
      const out = execFileSync(cmd[0], cmd[1], { cwd: homedir(), windowsHide: true, encoding: "utf8", timeout: 30000 });
      awake.pid = Number(out.trim()) || null;
    } else {
      const child = spawn(cmd[0], cmd[1], { cwd: homedir(), detached: true, stdio: "ignore" });
      child.on("error", () => {}); // 명령이 없으면(caffeinate · systemd-inhibit) 조용히 넘어간다
      child.unref();
      awake.pid = child.pid ?? null;
    }
    saveAwake(awake);
  } catch {
    /* 못 띄웠다 */
  }
  return awake;
};

export const awakeOff = () => {
  const awake = loadAwake();
  if (!awake) return;
  saveAwake({ ...awake, active: false });
  if (alive(awake.pid)) {
    // 1분 안에 스스로 끝나지만 바로 놓아 준다. Windows 는 cmd 아래 powershell 까지 트리째
    try {
      if (process.platform === "win32") {
        execFileSync("taskkill", ["/PID", String(awake.pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        process.kill(awake.pid);
      }
    } catch {
      /* 이미 끝났다 */
    }
  }
};

/** 훅이 돌 때마다 — "아직 일하는 중". 켜져 있을 때만 쓴다 (안 켰으면 아무것도 안 한다). */
const heartbeat = () => {
  const awake = loadAwake();
  if (awake?.active) saveAwake({ ...awake, seen: epoch() });
};

// ── 사용 한도에서 자동으로 이어 가기 ───────────────────────
// Claude Code 설정 `autoContinueAtUsageLimit` (사용자 설정 ~/.claude/settings.json) — 5시간 한도가 풀리면 알아서 이어 간다.
// 프로젝트 설정이 아니라 사용자 설정이라 /start 가 이걸로 켠다. 다른 키는 건드리지 않고, 파일이 깨져 있으면 손대지 않는다.

export const autoContinueOn = (file = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json")) => {
  let settings = {};
  try {
    settings = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    if (err?.code !== "ENOENT") return `${file} 를 읽지 못해 그대로 둔다 — /config 에서 "Continue automatically at usage limit" 를 켠다`;
  }
  // 스킬 사이를 잇는 Skill 호출(/plan → /autopilot)은 프로젝트 허용("Skill")으로는 확인 창이 뜬다 — 새 폴더는 프로젝트 설정을
  // 아직 안 믿고, 스킬의 allowed-tools 는 그 턴에서 끝난다. 그래서 사용자 설정에 이름째 허용한다
  const allow = settings.permissions?.allow ?? [];
  const missing = CHAIN_SKILLS.filter((rule) => !allow.includes(rule));
  if (settings.autoContinueAtUsageLimit === true && !missing.length) {
    return "이미 켜져 있다 (autoContinueAtUsageLimit · 커맨드 잇기 허용)";
  }
  mkdirSync(dirname(file), { recursive: true });
  const next = {
    ...settings,
    autoContinueAtUsageLimit: true,
    permissions: { ...settings.permissions, allow: [...allow, ...missing] },
  };
  writeFileSync(file, JSON.stringify(next, null, 2) + "\n", "utf8");
  return `켰다 — ${file} 의 autoContinueAtUsageLimit · ${CHAIN_SKILLS.join(" ")}`;
};

/** 무인으로 넘어가다 확인 창에서 멈추지 않게 — /start → /plan → /autopilot 이 서로를 부르는 커맨드 + 마무리의 휴대폰 페이지(비공개 Artifact) */
export const CHAIN_SKILLS = [
  "Skill(start)",
  "Skill(plan)",
  "Skill(autopilot)",
  "Skill(verify)",
  "Skill(test)",
  "Skill(artifact-design)",
  "Skill(morning-report)",
  "Artifact",
];

// ── StopFailure 훅 — 사용 한도 · API 오류로 턴이 끝났을 때 ─────
// 막을 수는 없다(이미 실패했다). 언제 무엇으로 멈췄는지 상태에 남겨 status · 아침 요약에 보이게 한다.
// 이어 가기는 둘이 맡는다: Claude Code 의 "Continue automatically at usage limit" 설정, 그리고 그게 못 이을 때를 위해
// (하위 에이전트가 일하던 중에 한도에 걸리면 메인 턴이 오류로 끝나 이어지지 않는다) 풀리는 시각에 `resume` 을 걸어 둔다.

// 다시 걸지 않는 오류 — 시간이 지나도 풀리지 않는다
const NO_RESUME = new Set(["authentication_failed", "billing_error", "account_on_hold", "invalid_request"]);
const RESUME_MAX_PER_DAY = 10;
const RESUME_BUFFER_MIN = 3; // 풀리는 시각 바로는 아직 막혀 있을 수 있다
const RESUME_RETRY_MIN = 60; // 풀리는 시각을 못 읽으면 — 아직이면 다시 실패하고 또 건다
const RESUME_QUIET_MIN = 10; // 이 안에 훅이 다녀갔으면 누가 이미 이어 가는 중

export const RESUME_PROMPT =
  "/autopilot 이어서 — 사용 한도로 멈췄던 무인 실행을 다시 잇는다. 게이트는 이미 켜져 있으니 2(시작)를 건너뛰고 3 부터, " +
  "작업 트리에 남은 커밋 안 된 변경은 멈춘 phase 의 것이니 그대로 이어서 그 phase 를 끝낸다.";

/** "resets 5:50am" · "resets 11pm" → 그다음 그 시각(이 PC 의 시간대). 못 읽으면 null */
export const parseReset = (text, from = new Date()) => {
  const m = /resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(text ?? "");
  if (!m) return null;
  const at = new Date(from);
  at.setHours((Number(m[1]) % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0), Number(m[2] ?? 0), 0, 0);
  if (at <= from) at.setDate(at.getDate() + 1);
  return at;
};

/** 언제 다시 이어 갈지 — 풀리는 시각 + 3분, 못 읽으면 1시간 뒤 */
export const resumeTime = (input, from = new Date()) => {
  const reset = parseReset(`${input?.error_message ?? ""} ${input?.message ?? ""}`, from);
  return new Date((reset ?? from).getTime() + (reset ? RESUME_BUFFER_MIN : RESUME_RETRY_MIN) * 60000);
};

const localStamp = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

export const resumeTaskName = (root = ROOT) => `claude-autopilot-${basename(root).replace(/[^\w.-]/g, "_")}`;

/** 작업 스케줄러에 한 번 도는 작업을 거는 [명령, 인자] (같은 이름이면 덮어쓴다). Windows 가 아니면 null — 테스트가 모양을 본다 */
export const scheduleResumeCommand = (at, platform = process.platform, root = ROOT, node = process.execPath) => {
  if (platform !== "win32") return null;
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  // 깨어난 작업은 보이지 않는 PowerShell 로 `node 게이트 resume` 만 부른다 — 따옴표가 겹치지 않게 안쪽은 EncodedCommand
  const inner = `& ${q(node)} ${q(join(root, ".claude", "hooks", "autopilot-gate.mjs"))} resume`;
  const encoded = Buffer.from(inner, "utf16le").toString("base64");
  const script = [
    `$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded}' -WorkingDirectory ${q(root)}`,
    `$t = New-ScheduledTaskTrigger -Once -At ([datetime]::ParseExact(${q(localStamp(at))}, 'yyyy-MM-ddTHH:mm:ss', $null))`,
    "$s = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries",
    `Register-ScheduledTask -TaskName ${q(resumeTaskName(root))} -Action $a -Trigger $t -Settings $s -Description 'autopilot - 사용 한도가 풀리면 이어 가기' -Force | Out-Null`,
  ].join("; ");
  return ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]];
};

const scheduleResume = (at) => {
  if (process.env.AUTOPILOT_NO_SCHEDULE) return true;
  const cmd = scheduleResumeCommand(at);
  if (!cmd) return false;
  try {
    execFileSync(cmd[0], cmd[1], { cwd: homedir(), windowsHide: true, stdio: "ignore", timeout: 30000 });
    return true;
  } catch {
    return false;
  }
};

const unscheduleResume = () => {
  if (process.env.AUTOPILOT_NO_SCHEDULE || process.platform !== "win32") return;
  try {
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", `Unregister-ScheduledTask -TaskName '${resumeTaskName()}' -Confirm:$false -ErrorAction SilentlyContinue`],
      { cwd: homedir(), windowsHide: true, stdio: "ignore", timeout: 30000 },
    );
  } catch {
    /* 없으면 그만 */
  }
};

export const stopFailureHook = (input, from = new Date()) => {
  heartbeat();
  const state = loadState();
  if (!state?.active) return;
  // 종류를 못 받으면 무엇이 왔는지라도 남긴다 — 사용 한도인지 다른 오류인지 나중에 가려 보게
  const detail = String(input?.error_message ?? input?.message ?? Object.keys(input ?? {}).join(",")).slice(0, 160);
  const failures = [...(state.failures ?? []), { at: now(), type: input?.error_type ?? "unknown", detail }].slice(-20);
  const next = { ...state, failures };
  const recent = (state.resumes ?? []).filter((t) => from.getTime() - Date.parse(t) < 24 * 3600 * 1000);
  if (!NO_RESUME.has(input?.error_type) && recent.length < RESUME_MAX_PER_DAY) {
    const at = resumeTime(input, from);
    if (scheduleResume(at)) {
      Object.assign(next, {
        resumeAt: localStamp(at).replace("T", " ").slice(0, 16),
        resumes: [...recent, from.toISOString()],
        // 깨어난 작업이 띄울 Claude — 훅은 그 실행 파일 경로를 받는다 (VS Code 확장은 PATH 에 claude 가 없다)
        claudePath: process.env.CLAUDE_CODE_EXECPATH || state.claudePath || null,
      });
    }
  }
  saveState(next);
};

/** 띄울 Claude 실행 파일 — 걸어 둘 때 받은 경로 → VS Code 확장 중 가장 새것 → PATH 의 claude */
const findClaude = (saved) => {
  if (saved && existsSync(saved)) return saved;
  const extDir = join(homedir(), ".vscode", "extensions");
  try {
    const exe = process.platform === "win32" ? "claude.exe" : "claude";
    const found = readdirSync(extDir)
      .filter((d) => d.startsWith("anthropic.claude-code-"))
      .map((d) => join(extDir, d, "resources", "native-binary", exe))
      .filter((p) => existsSync(p))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (found.length) return found[0];
  } catch {
    /* 확장이 없다 */
  }
  return "claude";
};

/** 작업 스케줄러가 부른다. 꺼져 있거나 누가 이미 이어 가면 아무것도 안 한다. 무엇을 했는지 resume.log 에 한 줄 */
export const resume = (from = new Date()) => {
  const say = (line) => {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(join(STATE_DIR, "resume.log"), `${now()} ${line}\n`, { flag: "a" });
    return line;
  };
  unscheduleResume(); // 한 번 쓰고 버린다 — 다음에 또 멈추면 그때 다시 건다
  const state = loadState();
  if (!state?.active) return say("autopilot 이 꺼져 있다 — 이어 갈 것 없음");
  const seen = loadAwake()?.seen ?? 0;
  if (Math.floor(from.getTime() / 1000) - seen < RESUME_QUIET_MIN * 60) return say("훅이 방금 다녀갔다 — 누가 이미 이어 가는 중");
  const log = join(STATE_DIR, `resume-${runId()}.log`);
  mkdirSync(STATE_DIR, { recursive: true });
  const out = openSync(log, "a");
  const args = [
    "-p", RESUME_PROMPT,
    "--output-format", "text",
    "--permission-mode", "acceptEdits",
    "--model", "sonnet", // 단계를 잇는 실장은 Sonnet — Opus 는 주간 사용량을 몇 배 빨리 쓴다 (사무실 이어 가기와 같다)
    "--allowedTools", "Bash PowerShell Skill Artifact Agent WebSearch WebFetch Read Write Edit Glob Grep",
  ];
  const child = spawn(findClaude(state.claudePath), args, { cwd: ROOT, detached: true, stdio: ["ignore", out, out], windowsHide: true });
  child.on("error", () => {});
  child.unref();
  awakeOn("resume"); // 보이지 않는 실행이 도는 동안 잠들지 않게
  saveState({ ...loadState(), resumedAt: now(), resumePid: child.pid ?? null, resumeLog: relative(ROOT, log).replace(/\\/g, "/"), resumeAt: null });
  return say(`Claude 를 띄웠다 — pid ${child.pid ?? "-"} · 로그 ${relative(ROOT, log)}`);
};

// ── start · status · off ───────────────────────────────────

const runId = () => now().replace(/[-:]/g, "").replace(" ", "-");

const phaseTable = () => {
  const phases = parsePhases(read("PROJECT.md"));
  const progress = parseProgress(read("PROGRESS.md"));
  return phases.map((p) => `  ${progress.get(p.n)?.status ?? "⬜"} phase ${p.n}: ${p.name}`).join("\n");
};

export const start = () => {
  if (!parsePhases(read("PROJECT.md")).length) {
    console.log("PROJECT.md 가 없거나 phase(## phase N: 이름)가 없다 — /plan 을 먼저 돌린다.");
    return 1;
  }
  // main 에서 바로 한다 — 로컬 커밋은 배포가 아니다 (넘지 않는 선은 push · 배포, PreToolUse 가 막는다).
  // 통째로 버릴 때를 위해 시작 지점에 태그를 남긴다: git reset --hard before-autopilot-{run id}
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  const dirty = porcelain();
  if (dirty.length) {
    console.log(
      `커밋 안 된 변경이 ${dirty.length}개 있다 — 커밋하거나 치우고 다시 시작한다 (진전 판정과 phase 근거가 커밋을 기준으로 한다).\n` +
        dirty.slice(0, 10).join("\n"),
    );
    return 1;
  }
  const previous = loadState();
  awakeOn("autopilot");
  if (previous?.active) {
    saveState({ ...previous, stage: null, stageTurns: 0, stalls: 0, fp: null });
    console.log(`이미 실행 중인 run ${previous.runId} 를 이어서 한다 (턴 카운터만 초기화).\n${phaseTable()}`);
    return 0;
  }
  const progress = parseProgress(read("PROGRESS.md"));
  const state = {
    active: true,
    runId: runId(),
    startedAt: now(),
    branch,
    startHead: git("rev-parse", "HEAD"),
    // 시작 전에 이미 ✅ 인 phase 는 근거(커밋 제목 · 검증 줄)를 따지지 않는다
    preDone: [...progress].filter(([, e]) => e.status === "✅").map(([n]) => n),
    // 시작 전에 이미 ❌ 인 phase(지난 run · 사람이 본 것)는 마무리 전 다시 시도에서 뺀다
    preFailed: [...progress].filter(([, e]) => e.status === "❌").map(([n]) => n),
    stage: null,
    stageTurns: 0,
    stalls: 0,
    totalTurns: 0,
    fp: null,
  };
  state.startTag = `before-autopilot-${state.runId}`;
  git("tag", "-f", state.startTag);
  saveState(state);
  console.log(
    `autopilot 켬 — run ${state.runId} · 브랜치 ${branch} · 되돌릴 자리 ${state.startTag}\n${phaseTable()}\n` +
      `상한: 진전 없이 ${CAPS.stall}번 · phase 당 ${CAPS.phaseTurns}턴 · 마무리 ${CAPS.finishTurns}턴 · 전체 ${CAPS.totalTurns}턴`,
  );
  return 0;
};

export const status = () => {
  const state = loadState();
  if (!state) {
    console.log("autopilot 을 돌린 적이 없다.");
    return 0;
  }
  console.log(
    `${state.active ? "켜짐" : "꺼짐"} — run ${state.runId} · 브랜치 ${state.branch} · 시작 ${state.startedAt}` +
      (state.finishedAt ? ` · 끝 ${state.finishedAt}` : "") +
      `\n단계 ${state.stage ?? "-"} · 이 단계 ${state.stageTurns ?? 0}턴 · 진전 없음 ${state.stalls ?? 0}/${CAPS.stall} · 전체 ${state.totalTurns ?? 0}턴\n${phaseTable()}` +
      `\n잠자기 막기: ${loadAwake()?.active ? "켜짐" : "꺼짐"}` +
      (state.failures?.length
        ? `\n멈춘 기록(사용 한도 · API 오류): ${state.failures.map((f) => `${f.at} ${f.type}`).join(" · ")}`
        : "") +
      (state.resumeAt ? `\n다시 이어 가기 예약: ${state.resumeAt} (작업 스케줄러 ${resumeTaskName()})` : "") +
      (state.resumedAt
        ? `\n보이지 않는 창에서 이어 가는 중일 수 있다: ${state.resumedAt} 에 띄움 · pid ${state.resumePid ?? "-"}` +
          `${alive(state.resumePid) ? " (살아 있음)" : " (끝남)"} · 로그 ${state.resumeLog ?? "-"}`
        : ""),
  );
  return 0;
};

export const off = () => {
  const state = loadState();
  if (state?.active) {
    notifyPhases(state);
    saveState({ ...state, active: false, finishedAt: now(), stage: "off" });
  }
  awakeOff();
  unscheduleResume();
  console.log(state?.active ? `autopilot 끔 — run ${state.runId}` : "이미 꺼져 있다.");
  return 0;
};

// ── 진입점 ─────────────────────────────────────────────────

const readStdin = () => {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const command = process.argv[2];
  let code = 0;
  try {
    if (command === "stop-hook") stopHook(readStdin()); else if (command === "pre-tool") preToolHook(readStdin());
    else if (command === "stop-failure") stopFailureHook(readStdin());
    else if (command === "resume") console.log(resume());
    else if (command === "auto-continue") console.log(autoContinueOn());
    else if (command === "awake") {
      if (process.argv[3] === "off") awakeOff();
      else console.log(`잠자기 막기 켬 — pid ${awakeOn(process.argv.slice(4).join(" ")).pid ?? "-"}`);
    }
    else if (command === "start") code = start();
    else if (command === "status") code = status();
    else if (command === "off") code = off();
    else {
      console.log("사용법: autopilot-gate.mjs start | status | off | awake [on|off] | auto-continue | stop-hook | pre-tool | stop-failure | resume");
      code = 1;
    }
  } catch (err) {
    // 게이트가 터져서 세션이 멈추지 못하거나 도구가 막히면 안 된다 — 훅이면 그냥 통과시킨다
    process.stderr.write(`[autopilot-gate] ${err?.stack ?? err}\n`);
    code = ["stop-hook", "pre-tool", "stop-failure", "awake"].includes(command) ? 0 : 1;
  }
  process.exitCode = code;
}
