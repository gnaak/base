#!/usr/bin/env node
// 사무실(tools/office) 띄우기 — 직원(에이전트)들이 일하는 도트 화면. 8888 이 쓰이고 있으면 +1 씩 비어 있는 번호로.
//
//   node scripts/office.mjs            띄우기 — 이미 떠 있으면 주소만
//   node scripts/office.mjs --open     띄우고 브라우저로 연다
//   node scripts/office.mjs status     지금 주소 · 살아 있는지
//   node scripts/office.mjs stop       끈다
//   node scripts/office.mjs connect <코드> --hub <건물 주소>   건물(같이 쓰는 사무실 서버)에 이 PC 를 붙인다 (PC 에 한 번 — 프로젝트 사무실마다 저절로)
//   node scripts/office.mjs disconnect 이 PC 의 건물 연결을 끊는다
//   node scripts/office.mjs autostart [off]   PC 를 켜면(로그인하면) 이 사무실을 저절로 켠다 · off 로 끈다 (connect 가 붙고 나서 켠다)
//   node scripts/office.mjs refresh [--file <tar.gz>] [--no-restart]   사무실 새 단장 — 건물의 템플릿에서 사무실 · 직원을 받아 덮고 다시 켠다
//
// /start 가 첫 인사 때 부른다. 처음이면 tools/office 의 패키지부터 받는다 (npm ci, 300MB 쯤 — 캐시가 있으면 수십 초, 처음 PC 는 몇 분).
// 창 없이 뒤에서 돌고, 이 스크립트(와 Claude Code 의 셸 명령)가 끝나도 산다 — 띄우기 · 끄기는 dev.mjs 와 같다.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, uptime } from "node:os";
import { dirname, join, posix, resolve, win32 } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { alive, freePort, killTree, launch, listening, openBrowser, tail, waitFor } from "./dev.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OFFICE = join(ROOT, "tools", "office");
const DIR = join(ROOT, ".claude", "autopilot"); // .gitignore 에 있다
const STATE = join(DIR, "office.json");
const LOG = join(DIR, "office.log");

// PC 를 껐다 켜기 전에 남은 기록이면 버린다 — 그 번호 · 프로세스 번호는 이제 다른 사무실(먼저 켜진 다른 프로젝트)이나 다른 프로그램 것일 수 있다.
// 켜진 직후 시계가 맞춰지며 몇 분 움직여도 지금 켜져 있는 사무실을 버리지 않게 10분 여유
export const beforeBoot = (s, now = Date.now(), up = uptime()) => !s?.startedAt || new Date(s.startedAt).getTime() < now - up * 1000 - 10 * 60_000;
const loadState = () => {
  try {
    const s = JSON.parse(readFileSync(STATE, "utf8"));
    if (!beforeBoot(s)) return s;
    rmSync(STATE);
  } catch {
    /* 기록이 없다 */
  }
  return null;
};

// 설치 줄(install.ps1 · install.sh)이 이 스크립트를 부르니 같은 모양으로 — 단계는 하늘색 "> ", 기다리는 동안의 한 줄은 회색.
// 색은 사람이 보는 창에서만 (Claude Code 의 셸 명령으로 돌 때는 글자만)
const TTY = process.stdout.isTTY;
const say = (text) => console.log(TTY ? `\n\x1b[36m> ${text}\x1b[0m` : `\n> ${text}`);
const aside = (text) => console.log(TTY ? `\x1b[90m  ${text}\x1b[0m` : `  ${text}`);
const took = (ms) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ""}`;
};
const CHORES = [
  "개미들이 책상을 나르는 중",
  "모니터 선을 꽂는 중",
  "의자 높이를 맞추는 중",
  "커피 머신에 원두를 채우는 중",
  "화이트보드를 닦는 중",
  "직원 명찰을 만드는 중",
  "화분에 물을 주는 중",
  "결재판을 정리하는 중",
  "형광등을 갈아 끼우는 중",
  "와이파이 비밀번호를 붙이는 중",
];

// 건물 화면의 '내 PC 연결' 창에도 같은 단계(key · pack · light · link)를 알린다 — connect 가 건물 주소 · 코드로 켠다 (그 밖에는 아무 일도 안 한다).
// 차례대로 보낸다 (늦게 간 '하는 중' 이 '끝' 을 덮지 않게). 못 보내도 그대로 간다
let tell = async () => {};
let told = Promise.resolve();
const report = (step, state, note = "") => (told = told.then(() => tell(step, state, note)).catch(() => {}));

// 사무실 패키지는 300MB 쯤이다 (Agent SDK 가 Claude 실행 파일을 품고 있다) — 처음 PC 에서는 몇 분 걸려서,
// 멈춘 줄 알고 창을 닫지 않게 15초마다 한 줄(하는 일 · 지난 시간)을 찍는다
const npmCi = () =>
  new Promise((done) => {
    const started = Date.now();
    let n = 0;
    const tick = setInterval(() => {
      const chore = `${CHORES[n++ % CHORES.length]}… (${took(Date.now() - started)})`;
      aside(chore);
      report("pack", "doing", chore);
    }, 15_000);
    const child = spawn("npm --prefix tools/office ci --ignore-scripts --no-audit --no-fund", { cwd: ROOT, shell: true, stdio: ["ignore", "ignore", "inherit"] }); // 설치 스크립트가 필요한 패키지가 없다
    const end = (ok) => {
      clearInterval(tick);
      if (ok) {
        aside(`짐을 다 풀었어요 (${took(Date.now() - started)})`);
        report("pack", "done", `${took(Date.now() - started)} 걸렸어요`);
      }
      done(ok);
    };
    child.on("error", () => end(false));
    child.on("close", (code) => end(code === 0));
  });

// steps: 설치 줄(connect)에서 부를 때 — 단계 글로 찍고, 개발자용 주소 줄 대신 짧은 소식만
export const up = async ({ open = false, steps = false } = {}) => {
  if (!existsSync(join(OFFICE, "server.mjs"))) {
    console.log("tools/office 가 없다 — 사무실을 뺀 프로젝트다.");
    return 0;
  }
  const prev = loadState();
  if (prev && alive(prev.pid) && (await listening(prev.port))) {
    console.log(`이미 떠 있다 — 사무실 http://localhost:${prev.port}`);
    if (open) openBrowser(`http://localhost:${prev.port}`);
    return 0;
  }
  if (prev) await down({ quiet: true }); // 반쯤 죽은 것 정리
  // 다 받았는지는 npm 이 설치를 끝까지 마쳐야 남기는 node_modules/.package-lock.json 으로 본다 — npm ci 는 처음에 node_modules 를 비우니,
  // 받다가 끊긴 폴더(창을 닫았다 · 인터넷이 끊겼다)에는 이 파일이 없다. 패키지 폴더 몇 개만 보면 끊긴 채로 켜진다
  const deps = Object.keys(JSON.parse(readFileSync(join(OFFICE, "package.json"), "utf8")).dependencies ?? {});
  const installed = existsSync(join(OFFICE, "node_modules", ".package-lock.json")) && deps.every((d) => existsSync(join(OFFICE, "node_modules", d, "package.json")));
  if (!installed) {
    say("사무실 짐 푸는 중 - 처음 한 번, 300MB 쯤이라 몇 분 걸려요. 창을 닫지 말아 주세요");
    report("pack", "doing", "처음 한 번, 300MB 쯤이라 몇 분 걸려요");
    if (!(await npmCi())) {
      console.log("사무실 짐을 다 풀지 못했어요 (패키지 받기 실패) — 인터넷을 확인하고 같은 명령을 다시 실행해 주세요");
      report("pack", "failed", "패키지를 다 받지 못했어요. 인터넷을 확인하고 같은 줄을 다시 붙여 넣어 주세요");
      return 1;
    }
  } else report("pack", "done", "이미 받아 둔 짐이 있어요");
  if (steps) say("사무실 불 켜는 중");
  report("light", "doing");
  const port = await freePort(8888);
  mkdirSync(DIR, { recursive: true });
  const pid = launch("node tools/office/server.mjs", { ...process.env, OFFICE_PORT: String(port) }, LOG);
  writeFileSync(STATE, JSON.stringify({ port, pid, startedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
  if (!(await waitFor(`http://127.0.0.1:${port}/`, 30))) {
    console.log(`사무실이 ${port} 에서 뜨지 않았다 — 마지막 로그:\n${tail(LOG)}\n로그: ${LOG}`);
    report("light", "failed", `사무실이 켜지지 않았어요 — ${tail(LOG, 2).replace(/\s+/g, " ")}`);
    return 1;
  }
  report("light", "done");
  if (steps) aside(`불 켰어요 — 이 PC 에서만 볼 때는 http://localhost:${port}`);
  else console.log(
    `사무실 http://localhost:${port}` +
      (port !== 8888 ? `  (8888 이 쓰이고 있어 ${port} 로 띄웠다)` : "") +
      `  ·  끄기: node scripts/office.mjs stop`,
  );
  if (open) openBrowser(`http://localhost:${port}`);
  return 0;
};

export const down = async ({ quiet = false } = {}) => {
  const s = loadState();
  if (!s) {
    if (!quiet) console.log("떠 있는 사무실이 없다.");
    return 0;
  }
  // 포트가 열려 있을 때만 끈다 — 재부팅 뒤 남은 기록의 번호를 다른 프로그램이 받았을 수 있다 (그건 건드리지 않고 기록만 지운다)
  const on = await listening(s.port);
  if (on) killTree(s.pid);
  if (existsSync(STATE)) rmSync(STATE);
  if (!quiet) console.log(on ? `껐다 — ${s.port}` : "이미 꺼져 있었다 — 기록만 지웠다");
  return 0;
};

export const status = async () => {
  const s = loadState();
  if (!s) {
    console.log("떠 있는 사무실이 없다 — node scripts/office.mjs --open");
    return 0;
  }
  console.log(`사무실 http://localhost:${s.port} ${(await listening(s.port)) ? "켜짐" : "꺼짐"}`);
  return 0;
};

// 건물에 연결 — 건물(여러 사람이 같이 쓰는 사무실 서버)에서 받은 코드로 이 PC 를 붙인다. PC 에 한 번이면 된다:
// 건물이 PC 열쇠를 주면 ~/.base/hub.json 에 두고 이 사무실을 다시 켠다. 이 PC 에서 켜는 다른 프로젝트 사무실도 그 파일을 보고 저절로 붙는다
const HUB_FILE = process.env.OFFICE_HUB_LINK || join(homedir(), ".base", "hub.json"); // 시험은 따로 (사무실 서버와 같은 변수)
export const connect = async (code, hub) => {
  if (!code || !/^https?:\/\/[^\s/]+/.test(hub ?? "")) {
    console.log("사용법: node scripts/office.mjs connect <코드> --hub <건물 주소>  (건물의 '내 PC' 창에 그대로 나온다)");
    return 1;
  }
  const base = hub.replace(/\/+$/, "");
  tell = async (step, state, note) => {
    await fetch(`${base}/i/${encodeURIComponent(code)}/progress`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, state, note }), signal: AbortSignal.timeout(5000),
    });
  };
  const result = await connectSteps(code, base);
  await told; // 마지막 소식까지 건물에 보내고 끝낸다
  return result;
};
async function connectSteps(code, base) {
  say("건물에서 출입증 받는 중");
  report("key", "doing");
  let res;
  try {
    res = await fetch(`${base}/relay/claim`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
  } catch (err) {
    console.log(`건물에 닿지 못했어요 — ${base} (${err?.cause?.code ?? err?.message ?? err})`);
    report("key", "failed", "건물에 닿지 못했어요");
    return 1;
  }
  if (!res.ok) {
    const why = await res.text();
    console.log(`출입증을 못 받았어요 — ${why}`);
    report("key", "failed", why);
    return 1;
  }
  const { runnerKey } = await res.json();
  mkdirSync(dirname(HUB_FILE), { recursive: true });
  writeFileSync(HUB_FILE, JSON.stringify({ hub: base, runnerKey, at: new Date().toISOString() }, null, 2) + "\n", "utf8");
  unforget();
  aside(`출입증 받았어요 — 이 PC 에서 켜는 다른 프로젝트 사무실도 이 건물(${base})에 저절로 붙어요`);
  report("key", "done");
  await down({ quiet: true });
  const from = logSize();
  const started = await up({ steps: true });
  if (started !== 0) return started;
  say("건물과 내 사무실을 잇는 중");
  report("link", "doing");
  const done = await linked(from);
  if (done === 0 && (await autostart("on", ROOT, { quiet: true }))) aside("PC 를 켜면 이 사무실이 저절로 켜져 건물에 붙어요");
  return done;
}

// PC 를 켜면(로그인하면) 이 프로젝트 사무실을 창 없이 켠다 — 건물 열쇠(~/.base/hub.json)가 있으면 사무실이 켜지면서 저절로 건물에 붙는다.
// Windows: 시작프로그램 폴더의 .vbs (창 없이 · UTF-16 이라 한글 경로도). Mac: ~/Library/LaunchAgents 의 plist. 프로젝트 폴더마다 하나
export const startupEntry = (root = ROOT, { platform = process.platform, node = process.execPath, home = homedir(), appData = process.env.APPDATA } = {}) => {
  const { basename, dirname, join } = platform === "win32" ? win32 : posix; // 그 운영체제의 경로 모양으로 (시험은 한 PC 에서 둘 다 본다)
  const script = join(root, "scripts", "office.mjs");
  if (platform === "win32") {
    const startup = join(appData || join(home, "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
    const content = [
      `' 개미AI 사무실 - 로그인하면 ${root} 의 사무실을 창 없이 켠다. 끄기: 그 폴더에서 node scripts/office.mjs autostart off`,
      `CreateObject("WScript.Shell").Run """${node}"" ""${script}""", 0, False`,
    ].join("\r\n");
    return { path: join(startup, `개미AI 사무실 - ${basename(root)}.vbs`), content: `﻿${content}\r\n`, encoding: "utf16le" };
  }
  if (platform === "darwin") {
    const label = `kr.antai.office.${createHash("sha1").update(root).digest("hex").slice(0, 10)}`;
    const x = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array><string>${x(node)}</string><string>${x(script)}</string></array>
  <key>WorkingDirectory</key><string>${x(root)}</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${x(dirname(node))}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>AbandonProcessGroup</key><true/>
</dict>
</plist>
`;
    return { path: join(home, "Library", "LaunchAgents", `${label}.plist`), content, encoding: "utf8" };
  }
  return null;
};

export const autostart = async (mode = "on", root = ROOT, { quiet = false } = {}) => {
  const entry = startupEntry(root);
  if (!entry) {
    if (!quiet) console.log("이 운영체제는 PC 를 켤 때 저절로 켜기를 아직 못 한다 — 켤 때 node scripts/office.mjs 를 한 번 실행한다");
    return false;
  }
  if (mode === "off") {
    if (existsSync(entry.path)) rmSync(entry.path);
    if (!quiet) console.log("PC 를 켜도 이 사무실을 저절로 켜지 않는다");
    return true;
  }
  try {
    mkdirSync(dirname(entry.path), { recursive: true });
    writeFileSync(entry.path, entry.content, entry.encoding);
  } catch (err) {
    if (!quiet) console.log(`저절로 켜기를 등록하지 못했다 — ${entry.path} (${err.message})`);
    return false;
  }
  if (!quiet) console.log(`PC 를 켜면 이 사무실을 저절로 켠다 (건물 연결이 있으면 붙는다) — ${entry.path}`);
  return true;
};

// 건물에서 뺀 폴더(내 프로젝트 칩의 ×)도 그 폴더에서 다시 connect 하면 다시 붙는다 — server.mjs 의 OFF_FILE 에서 이 폴더를 지운다
const unforget = () => {
  const file = `${(process.env.OFFICE_PROJECTS_FILE || join(homedir(), ".base", "projects.json")).replace(/\.json$/, "")}-off.json`;
  const id = createHash("sha1").update(ROOT.toLowerCase()).digest("hex").slice(0, 12); // server.mjs projectInfo 와 같은 id
  try {
    const off = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(off) && off.some((p) => p?.id === id)) writeFileSync(file, `${JSON.stringify(off.filter((p) => p?.id !== id), null, 2)}\n`, "utf8");
  } catch {
    /* 뺀 적이 없다 */
  }
};

// 사무실이 뜬 것과 건물에 붙은 것은 다르다 — 사무실 로그(server.mjs runRelay)에 이번에 새로 찍힌 줄로 건물과의 긴 연결이 걸렸는지 본다.
// 여기서 확인하지 않으면 설치 줄은 "끝" 을 찍는데 건물 화면은 그대로라, 무엇이 막혔는지 아무도 모른다
const logSize = () => (existsSync(LOG) ? statSync(LOG).size : 0);
export const linked = async (from, seconds = 30) => {
  for (let i = 0; i < seconds; i++) {
    let added = "";
    try {
      added = readFileSync(LOG).subarray(from).toString("utf8");
    } catch {
      /* 아직 로그가 없다 */
    }
    if (added.includes("건물에 붙었다")) {
      aside("건물에 붙었어요 — 건물 화면이 이 PC 사무실로 바뀌어요");
      report("link", "done");
      return 0;
    }
    if (added.includes("건물 연결이 풀렸다")) {
      console.log("건물이 이 PC 출입증을 받지 않았어요 — 건물에서 새 코드를 받아 다시 붙여 넣어 주세요");
      report("link", "failed", "건물이 이 PC 출입증을 받지 않았어요. 새 코드로 다시 붙여 넣어 주세요");
      return 1;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log(`사무실은 켜졌는데 건물에 붙지 못했어요 — 마지막 로그:\n${tail(LOG)}\n로그: ${LOG}`);
  report("link", "failed", `사무실은 켜졌는데 건물에 붙지 못했어요 — ${tail(LOG, 1)}`);
  return 1;
};

// ── 사무실 새 단장 ──────────────────────────────────────
// 건물의 템플릿(여왕개미가 올린 base 압축본)에서 사무실 · 직원(.claude 의 에이전트 · 스킬 · 훅 · 명령) · 이 스크립트를 받아 덮고 사무실을 다시 켠다.
// 프로젝트 코드(backend · frontend · CLAUDE.md · PRD …)와 받은 폴더 잠금(.claude/hooks/lock.json)은 건드리지 않는다. 건물 설치 줄로 받은 폴더만.
// 건물 화면의 "사무실 새 단장"(server.mjs 가 일이 끝난 뒤 부른다) · 이미 받은 폴더에 설치 줄을 다시 붙여 넣을 때(--file --no-restart)
export const REFRESH = ["tools/office/", ".claude/agents/", ".claude/skills/", ".claude/hooks/", ".claude/commands/", ".claude/README.md", "scripts/office.mjs", "scripts/dev.mjs"];
export const refreshable = (name) =>
  !name.split("/").includes("..") && name !== ".claude/hooks/lock.json" && REFRESH.some((p) => (p.endsWith("/") ? name.startsWith(p) : name === p));

// git archive 의 tar.gz 에서 keep 이 고른 파일만 root 에 쓴다 — 운영체제 tar 는 Windows · Mac · git bash 가 서로 달라 직접 읽는다
export const untar = (gz, root, keep) => {
  const tar = gunzipSync(gz);
  const written = [];
  let paxPath = null;
  for (let off = 0; off + 512 <= tar.length; ) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const field = (at, len) => h.subarray(at, at + len).toString("utf8").replace(/\0[\s\S]*$/, "");
    const size = parseInt(field(124, 12).trim() || "0", 8);
    const type = h[156] ? String.fromCharCode(h[156]) : "0";
    const body = tar.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") { // 긴 이름은 바로 앞의 pax 머리에 있다
      paxPath = body.toString("utf8").match(/^\d+ path=(.*)$/m)?.[1] ?? null;
      continue;
    }
    const prefix = field(345, 155);
    const name = paxPath ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    paxPath = null;
    if (type !== "0" || !keep(name)) continue; // 폴더 · 링크 · 전체 머리(g)는 건너뛴다 — 폴더는 파일을 쓸 때 만든다
    const dest = join(root, ...name.split("/"));
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, body);
    if (process.platform !== "win32") chmodSync(dest, parseInt(field(100, 8).trim() || "644", 8) & 0o777);
    written.push(name);
  }
  return written;
};

const hashOf = (file) => (existsSync(file) ? createHash("sha1").update(readFileSync(file)).digest("hex") : "");
const staffNames = () => {
  try {
    const org = JSON.parse(readFileSync(join(OFFICE, "staff.json"), "utf8"));
    return new Map(org.staff.filter((s) => !s.human).map((s) => [s.id, s.name]));
  } catch {
    return new Map();
  }
};

// 프로젝트가 git 이면 새 단장한 것만 따로 커밋한다 — 하던 일(다른 파일의 변경)은 섞지 않는다.
// .claude 와 (새 프로젝트면) 사무실도 git 밖이라(fresh-git PRIVATE) git 이 추적하는 것만 — 예전에 시작한 프로젝트는 사무실이 git 안에 있다
const commitOffice = () => {
  const git = (...a) => spawnSync("git", a, { cwd: ROOT, encoding: "utf8", windowsHide: true });
  if (git("rev-parse", "--is-inside-work-tree").stdout?.trim() !== "true") return false;
  const paths = ["tools/office", "scripts/office.mjs", "scripts/dev.mjs"].filter((p) => git("ls-files", "--error-unmatch", "--", p).status === 0);
  if (!paths.length) return false;
  git("add", "--", ...paths);
  if (git("diff", "--cached", "--quiet", "--", ...paths).status === 0) return false;
  return git("commit", "-q", "-m", "[기타] 사무실 - 새 단장", "--", ...paths).status === 0;
};

// 떠 있으면 사무실이 스스로 다시 켜게 한다 (화면의 ↻ 와 같다 — 같은 번호, 기록을 쓰고). 꺼져 있으면 켠다
const restartOffice = async () => {
  const s = loadState();
  if (!s || !(await listening(s.port))) return up({});
  try {
    const html = await (await fetch(`http://127.0.0.1:${s.port}/`)).text();
    const token = html.match(/name="office-token" content="([^"]+)"/)?.[1] ?? "";
    const r = await fetch(`http://127.0.0.1:${s.port}/restart`, { method: "POST", headers: { "Content-Type": "application/json", "X-Office-Token": token }, body: "{}" });
    if (r.status === 409) {
      console.log("일하는 중이라 다시 켜지 않았다 — 일이 끝나면 화면의 ↻ 로 다시 켠다");
      return 0;
    }
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return 0;
  } catch (err) {
    console.log(`사무실을 다시 켜지 못했다 — ${err.message} · 직접: node scripts/office.mjs stop 다음 node scripts/office.mjs`);
    return 1;
  }
};

export const refresh = async ({ file = "", restart = true } = {}) => {
  if (!existsSync(join(DIR, "from-hub"))) {
    console.log("건물 설치 줄로 받은 폴더만 새 단장한다 — 이 폴더는 직접 고친다");
    return 1;
  }
  let gz;
  if (file) gz = readFileSync(file);
  else {
    let link;
    try {
      link = JSON.parse(readFileSync(HUB_FILE, "utf8"));
    } catch {
      console.log("건물에 연결돼 있지 않다 — 건물의 '내 PC 연결' 로 먼저 붙인다");
      return 1;
    }
    let res;
    try {
      res = await fetch(`${link.hub}/relay/template?k=${encodeURIComponent(link.runnerKey)}`);
    } catch (err) {
      console.log(`건물에 닿지 못했다 — ${link.hub} (${err?.cause?.code ?? err?.message ?? err})`);
      return 1;
    }
    if (!res.ok) {
      console.log(`건물에서 템플릿을 받지 못했다 — ${await res.text()}`);
      return 1;
    }
    gz = Buffer.from(await res.arrayBuffer());
  }
  const lock = join(OFFICE, "package-lock.json");
  const before = { lock: hashOf(lock), staff: staffNames() };
  const files = untar(gz, ROOT, refreshable);
  if (!files.length) {
    console.log("템플릿에 사무실 파일이 없다");
    return 1;
  }
  if (hashOf(lock) !== before.lock && !(await npmCi())) {
    console.log("사무실 짐(패키지)을 다시 받지 못했다 — 인터넷을 확인하고 다시 한다");
    return 1;
  }
  const committed = commitOffice();
  const after = staffNames();
  const added = [...after].filter(([id]) => !before.staff.has(id)).map(([, name]) => name);
  mkdirSync(DIR, { recursive: true });
  writeFileSync(join(DIR, "refreshed.json"), JSON.stringify({ at: new Date().toISOString(), files: files.length, added, committed }) + "\n", "utf8");
  console.log(`새 단장 — 파일 ${files.length}개${added.length ? ` · 새 직원 ${added.join(" · ")}` : ""}${committed ? " · 커밋했다" : ""}`);
  return restart ? restartOffice() : 0;
};

export const disconnect = async () => {
  if (!existsSync(HUB_FILE)) {
    console.log("건물에 연결돼 있지 않다.");
    return 0;
  }
  rmSync(HUB_FILE);
  console.log("건물 연결을 끊었다. 사무실을 다시 켠다");
  await down({ quiet: true });
  return up({});
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const valueOf = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] ?? "" : "");
  const hub = valueOf("--hub");
  const file = valueOf("--file");
  const [command, arg] = args.filter((a, i) => !a.startsWith("--") && !["--hub", "--file"].includes(args[i - 1]));
  const open = args.includes("--open");
  const run = {
    stop: () => down(),
    status: () => status(),
    connect: () => connect(arg, hub),
    disconnect: () => disconnect(),
    autostart: async () => ((await autostart(arg === "off" ? "off" : "on")) ? 0 : 1),
    refresh: () => refresh({ file, restart: !args.includes("--no-restart") }),
  }[command] ?? (() => up({ open }));
  process.exitCode = await run();
}
