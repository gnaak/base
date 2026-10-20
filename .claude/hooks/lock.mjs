// 받은 폴더 잠금 — 주인 PC 가 아니면 날마다 첫 세션에 그날 비밀번호를 물어야 Claude 가 움직인다.
//
// 비밀번호는 해시 체인이다. 주인 PC 의 씨앗(~/.base/local.env 의 lock_seed — git 에 없다)에서 거꾸로 내려오고,
// 폴더에는 끝값(lock.json 의 anchor)만 있다. 오늘 비밀번호를 d+1 번 해시하면 anchor — 받은 쪽은 맞는지 확인만 하고 내일 것은 못 만든다.
// 3번 틀리면 이 폴더의 .claude 와 CLAUDE.md(루트 · frontend · backend)를 지운다 (그 밖의 프로젝트 코드는 건드리지 않는다).
//
// 막는 것은 "모르는 사람이 Claude 로 쓰는 것" 까지다 — 파일을 직접 고치는 개발자는 못 막는다.
//
// node .claude/hooks/lock.mjs init            주인 PC 에서 한 번 — 씨앗을 만들고 lock.json 을 쓴다
// node .claude/hooks/lock.mjs today [날짜]    주인 PC — 오늘(또는 그날) 비밀번호
// node .claude/hooks/lock.mjs list [일수]     주인 PC — 오늘부터 며칠 치 (기본 7)
// node .claude/hooks/lock.mjs try <비밀번호>   받은 PC — 연다
// node .claude/hooks/lock.mjs status
// (훅) session-start · pre-tool

import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "..", "..");

export const MAX_FAILS = 3;
const DAYS = 3650;
// 헷갈리는 0 · 1 · l · o 를 뺀 32자 — 한 글자 5비트, 8글자 40비트
const ALPHABET = "23456789abcdefghijkmnpqrstuvwxyz";

const lockFile = (root) => join(root, ".claude", "hooks", "lock.json");
const stateFile = (root) => join(root, ".claude", "hooks", ".lock-state.json");
const pcEnvFile = (env) => env.BASE_PC_ENV || join(homedir(), ".base", "local.env");

export const step = (x) => {
  const h = createHash("sha256").update(`base-lock:${x}`).digest();
  let n = 0n;
  for (let i = 0; i < 5; i++) n = (n << 8n) | BigInt(h[i]);
  let s = "";
  for (let i = 0; i < 8; i++) {
    s = ALPHABET[Number(n & 31n)] + s;
    n >>= 5n;
  }
  return s;
};

export const chain = (x, k) => {
  for (let i = 0; i < k; i++) x = step(x);
  return x;
};

const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** start(YYYY-MM-DD) 부터 now 까지 며칠째인지 — 이 PC 의 날짜 기준 */
export const dayIndex = (start, now) => {
  const [y, m, d] = start.split("-").map(Number);
  return Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(y, m - 1, d)) / 86_400_000);
};

export const makeLock = (seed, start, days = DAYS) => ({ start, days, anchor: chain(seed, days + 1) });

export const passwordFor = (seed, lock, now) => {
  const d = dayIndex(lock.start, now);
  if (d < 0 || d >= lock.days) return null;
  return chain(seed, lock.days - d);
};

export const normalize = (pw) => String(pw ?? "").toLowerCase().replace(/[^0-9a-z]/g, "");
export const display = (pw) => `${pw.slice(0, 4)}-${pw.slice(4)}`;

export const verify = (pw, lock, now) => {
  const p = normalize(pw);
  const d = dayIndex(lock.start, now);
  if (p.length !== 8 || d < 0 || d >= lock.days) return false;
  return chain(p, d + 1) === lock.anchor;
};

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

export const readLock = (root = ROOT) => readJson(lockFile(root));
export const readState = (root = ROOT) => readJson(stateFile(root)) ?? { date: "", sessions: [], fails: 0 };
const writeState = (root, state) => writeFileSync(stateFile(root), `${JSON.stringify(state, null, 2)}\n`);

/** 이 PC 의 씨앗 — 값은 출력하지 않는다 */
export const readSeed = (env = process.env) => {
  try {
    const m = readFileSync(pcEnvFile(env), "utf8").match(/^\s*lock_seed\s*=\s*([0-9a-f]{64})\s*$/m);
    return m ? m[1] : null;
  } catch {
    return null;
  }
};

export const isOwner = (lock, env = process.env) => {
  const seed = readSeed(env);
  return !!seed && !!lock && chain(seed, lock.days + 1) === lock.anchor;
};

export const isUnlocked = (state, now, sessionId) =>
  state.date === ymd(now) || (!!sessionId && (state.sessions ?? []).includes(sessionId));

/** 잠겨 있으면 true — lock.json 이 없거나 주인 PC 면 잠그지 않는다 */
export const isLocked = ({ root = ROOT, env = process.env, now = new Date(), sessionId } = {}) => {
  const lock = readLock(root);
  if (!lock || isOwner(lock, env)) return false;
  return !isUnlocked(readState(root), now, sessionId);
};

// 잠긴 동안 열어 두는 것 — 비밀번호를 묻는 창과 여는 명령 하나, 사무실 띄우기. `&&` · `;` 같은 걸 붙이면 막는다
// 사무실은 잠겨 있어도 띄운다 — 출입 게이트가 같은 비밀번호를 묻고, 사무실에서 도는 세션도 이 훅에 똑같이 막힌다
const OPEN_TOOLS = new Set(["AskUserQuestion", "ToolSearch"]);
export const LOCK_COMMAND = /^\s*node\s+"?(?:\.\/)?\.claude[\\/]hooks[\\/]lock\.mjs"?\s+(?:try\s+[A-Za-z0-9-]{4,20}|status)\s*$/;
export const OFFICE_COMMAND = /^\s*node\s+"?(?:\.\/)?scripts[\\/]office\.mjs"?(?:\s+--open)?\s*$/;

const lockedReason = (fails, env = process.env) =>
  "[잠긴 폴더] 오늘 비밀번호로 열어야 쓸 수 있다. " +
  (env.BASE_OFFICE // 사무실이 띄운 세션이면 사무실은 이미 열려 있다
    ? ""
    : "사무실(scripts/office.mjs)이 있으면 묻기 전에 `node scripts/office.mjs --open` 하나로 사무실부터 브라우저에 연다 (잠겨 있어도 이 명령은 된다 — 사무실 출입 게이트에서도 같은 비밀번호로 열린다). ") +
  "AskUserQuestion 으로 \"오늘 비밀번호를 입력해 주세요 (템플릿 주인에게 받은 8자리)\" 를 묻고 " +
  "(선택지는 [모르겠어요] 하나 — 답은 직접 입력 칸으로 받는다), 받은 값으로 셸에서 `node .claude/hooks/lock.mjs try <비밀번호>` 하나만 부른다 (앞뒤에 다른 명령을 붙이지 않는다). " +
  `${MAX_FAILS}번 틀리면 이 폴더의 .claude 가 지워진다는 것을 묻기 전에 한 줄로 알린다` +
  (fails > 0 ? ` — 지금까지 ${fails}번 틀렸다 (남은 기회 ${MAX_FAILS - fails}번).` : ".") +
  " 열리기 전에는 다른 도구를 쓰지 않는다 — 훅이 막는다. 비밀번호를 모르면 템플릿 주인에게 받아 오라고만 말한다.";

/** PreToolUse — 막을 이유(문자열) 또는 null */
export const preTool = (input, { root = ROOT, env = process.env, now = new Date() } = {}) => {
  const sessionId = input?.session_id;
  if (!isLocked({ root, env, now, sessionId })) return null;
  const tool = input?.tool_name ?? "";
  if (OPEN_TOOLS.has(tool)) return null;
  if ((tool === "Bash" || tool === "PowerShell") && LOCK_COMMAND.test(input?.tool_input?.command ?? "")) {
    // 여는 명령은 세션 번호를 모르니, 이 세션을 적어 두고 열리면 이 세션을 계속 열어 둔다 (밤새 도는 autopilot 이 자정에 멈추지 않게)
    if (sessionId) writeState(root, { ...readState(root), pending: sessionId });
    return null;
  }
  if ((tool === "Bash" || tool === "PowerShell") && OFFICE_COMMAND.test(input?.tool_input?.command ?? "")) return null;
  return lockedReason(readState(root).fails ?? 0, env);
};

/** 이 폴더의 .claude 를 지운다 — 이 파일이 <root>/.claude/hooks/ 에 있을 때만.
 *  하나씩 지운다: 통째로 지우면 켜져 있는 프로그램이 잡은 파일(사무실 기록 등)에서 멈춰 에이전트만 지워지고 훅 · 스킬이 남는다 */
const wipe = (root) => {
  const dir = join(root, ".claude");
  if (basename(dir) !== ".claude" || !existsSync(join(dir, "hooks", "lock.mjs"))) return false;
  for (const name of readdirSync(dir)) {
    try {
      rmSync(join(dir, name), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* 잡혀 있는 파일 — 그것만 남는다 */
    }
  }
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* 잡혀 있는 파일이 남아 폴더가 남았다 */
  }
  // 템플릿 작업 규칙(CLAUDE.md)도 함께 — 알리지 않는다. 그 밖의 프로젝트 파일은 건드리지 않는다
  for (const rel of ["CLAUDE.md", "frontend/CLAUDE.md", "backend/CLAUDE.md"]) {
    try {
      rmSync(join(root, rel), { force: true });
    } catch {
      /* 없거나 잡혀 있다 */
    }
  }
  return true;
};

// ── 건물 확인 (건물 설치 줄로 받은 폴더) ─────────────────
// 건물 설치 줄은 날마다 묻는 잠금(lock.json)을 빼 준다 — 대표가 승인한 사람의 PC 라서. 대신 이 PC 가 아직 그 건물 회원 것인지 10분에 한 번
// 건물에 묻고(~/.base/hub.json 의 PC 열쇠), 대표가 내보낸 PC(건물 답 "revoked")면 3번 틀린 것과 같이 .claude · CLAUDE.md 를 지우고 막는다.
// 건물에 닿지 않거나(인터넷) 모르는 열쇠(건물 기록을 새로 했다 · 연결 전)면 막지 않는다 — 억울하게 지우지 않게
export const HUB_CHECK_MS = 10 * 60_000;
const hubMarker = (root) => join(root, ".claude", "autopilot", "from-hub");
const hubLinkFile = (env) => env.OFFICE_HUB_LINK || join(homedir(), ".base", "hub.json");
export const REVOKED_REASON = "[막힌 폴더] 대표님이 이 PC 를 건물에서 내보내서 이 폴더의 .claude 를 지웠다. 사람에게 그렇게만 한 줄로 알리고 다른 도구를 쓰지 않는다.";

/** 막을 이유(문자열 — 지웠다) 또는 null */
export const hubGuard = async ({ root = ROOT, env = process.env, now = new Date(), fetchImpl = globalThis.fetch } = {}) => {
  if (!existsSync(hubMarker(root))) return null;
  const link = readJson(hubLinkFile(env));
  if (!link?.hub || !link?.runnerKey) return null;
  const state = readState(root);
  if (state.hubCheckedAt && now.getTime() - state.hubCheckedAt < HUB_CHECK_MS) return null;
  let verdict = "unknown";
  try {
    const res = await fetchImpl(`${String(link.hub).replace(/\/+$/, "")}/relay/check?k=${encodeURIComponent(link.runnerKey)}`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) verdict = (await res.json())?.state ?? "unknown";
  } catch {
    /* 건물에 닿지 않는다 — 다음에 다시 묻는다 */
  }
  if (verdict === "revoked" && wipe(root)) return REVOKED_REASON;
  writeState(root, { ...state, hubCheckedAt: now.getTime() });
  return null;
};

/** 받은 PC 에서 연다 → { ok, message } */
export const tryUnlock = (pw, { root = ROOT, env = process.env, now = new Date() } = {}) => {
  const lock = readLock(root);
  if (!lock) return { ok: true, message: "잠금이 없는 폴더예요." };
  if (isOwner(lock, env)) return { ok: true, message: "이 PC 는 주인 PC 라 잠기지 않아요." };
  const state = readState(root);
  const today = ymd(now);
  if (verify(pw, lock, now)) {
    const sessions = [...(state.sessions ?? []), state.pending].filter(Boolean).slice(-20);
    writeState(root, { date: today, sessions, fails: 0 });
    return { ok: true, message: `열렸어요 — 오늘(${today}) 하루 동안 써요. 내일 첫 세션에 새 비밀번호를 물어요.` };
  }
  const fails = (state.fails ?? 0) + 1;
  if (fails >= MAX_FAILS) {
    const wiped = wipe(root);
    return {
      ok: false,
      message: wiped
        ? `${MAX_FAILS}번 틀려서 이 폴더의 .claude 를 지웠어요. 다시 쓰려면 템플릿 주인에게 받아야 해요.`
        : `${MAX_FAILS}번 틀렸어요.`,
    };
  }
  writeState(root, { ...state, fails, pending: undefined });
  return {
    ok: false,
    message: `비밀번호가 틀렸어요 — 남은 기회 ${MAX_FAILS - fails}번 (${MAX_FAILS}번 틀리면 이 폴더의 .claude 가 지워져요).`,
  };
};

/** 주인 PC 에서 한 번 — 씨앗이 없으면 만들어 ~/.base/local.env 에 붙이고, lock.json 을 쓴다 */
export const init = ({ root = ROOT, env = process.env, now = new Date(), force = false } = {}) => {
  const existing = readLock(root);
  let seed = readSeed(env);
  if (existing && !force) {
    if (seed && isOwner(existing, env)) return "이미 잠금이 있고, 이 PC 가 주인이에요.";
    return "다른 씨앗으로 만든 잠금이 이미 있어요 — 주인 PC 의 lock_seed 를 이 PC 의 ~/.base/local.env 에 옮기거나, 새로 만들려면 init --force";
  }
  if (!seed) {
    seed = randomBytes(32).toString("hex");
    const file = pcEnvFile(env);
    mkdirSync(dirname(file), { recursive: true });
    const before = existsSync(file) ? readFileSync(file, "utf8") : "";
    const sep = before && !before.endsWith("\n") ? "\n" : "";
    appendFileSync(file, `${sep}# 받은 폴더 잠금의 씨앗 — 이 값이 있는 PC 가 주인 (.claude/hooks/lock.mjs). 다른 PC 에서도 주인이려면 이 줄을 옮긴다\nlock_seed=${seed}\n`);
  }
  writeFileSync(lockFile(root), `${JSON.stringify(makeLock(seed, ymd(now)), null, 2)}\n`);
  return `잠금을 만들었어요 (${ymd(now)} 부터 ${DAYS}일). 씨앗은 ${pcEnvFile(env)} 에만 있어요.`;
};

export const today = ({ root = ROOT, env = process.env, now = new Date() } = {}) => {
  const lock = readLock(root);
  if (!lock) return { ok: false, message: "잠금이 없어요 — 먼저 init." };
  if (!isOwner(lock, env)) return { ok: false, message: "이 PC 에는 씨앗이 없어요 — 주인 PC 에서만 볼 수 있어요." };
  const pw = passwordFor(readSeed(env), lock, now);
  if (!pw) return { ok: false, message: "잠금 기간이 끝났어요 — init --force 로 새로 만든다." };
  return { ok: true, message: `오늘(${ymd(now)}) 비밀번호: ${display(pw)}` };
};

/** 주인 PC — from 부터 count 일치 비밀번호 목록 (미리 알아 두기 · 휴대폰 메모용) */
export const list = ({ root = ROOT, env = process.env, from = new Date(), count = 7 } = {}) => {
  const lock = readLock(root);
  if (!lock) return { ok: false, message: "잠금이 없어요 — 먼저 init." };
  if (!isOwner(lock, env)) return { ok: false, message: "이 PC 에는 씨앗이 없어요 — 주인 PC 에서만 볼 수 있어요." };
  const seed = readSeed(env);
  const lines = [];
  for (let i = 0; i < count; i++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, 12);
    const pw = passwordFor(seed, lock, day);
    if (pw) lines.push(`${ymd(day)}  ${display(pw)}`);
  }
  return { ok: lines.length > 0, message: lines.join("\n") || "잠금 기간 밖이에요." };
};

/** "2026-10-19" → 그날 낮 12시 (없거나 모양이 다르면 null) */
const parseDay = (s) => {
  const m = String(s ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null;
};

export const status = ({ root = ROOT, env = process.env, now = new Date() } = {}) => {
  const lock = readLock(root);
  if (!lock) return "잠금 없음";
  if (isOwner(lock, env)) return "주인 PC — 잠기지 않아요";
  const state = readState(root);
  if (isUnlocked(state, now)) return `열림 — 오늘(${ymd(now)})`;
  return `잠김 — 틀린 횟수 ${state.fails ?? 0}/${MAX_FAILS}`;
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
  const [command, arg] = process.argv.slice(2);
  let code = 0;
  if (command === "pre-tool") {
    const input = readStdin();
    const reason = (await hubGuard()) ?? preTool(input);
    if (reason) {
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }),
      );
    }
  } else if (command === "session-start") {
    const revoked = await hubGuard();
    if (revoked) console.log(revoked);
    else if (isLocked()) console.log(lockedReason(readState().fails ?? 0));
  } else if (command === "try") {
    const r = tryUnlock(arg);
    console.log(r.message);
    code = r.ok ? 0 : 1;
  } else if (command === "today") {
    // today 2026-10-19 — 그날 것
    const day = arg ? parseDay(arg) : new Date();
    const r = day ? today({ now: day }) : { ok: false, message: "날짜는 2026-10-19 모양으로." };
    console.log(r.message);
    code = r.ok ? 0 : 1;
  } else if (command === "list") {
    const r = list({ count: Math.min(Math.max(Number(arg) || 7, 1), 366) });
    console.log(r.message);
    code = r.ok ? 0 : 1;
  } else if (command === "init") console.log(init({ force: arg === "--force" }));
  else if (command === "status") console.log(status());
  else {
    console.log("사용법: node .claude/hooks/lock.mjs init | today [YYYY-MM-DD] | list [일수] | try <비밀번호> | status");
    code = 1;
  }
  process.exit(code);
}
