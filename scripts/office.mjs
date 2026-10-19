#!/usr/bin/env node
// 사무실(tools/office) 띄우기 — 직원(에이전트)들이 일하는 도트 화면. 8888 이 쓰이고 있으면 +1 씩 비어 있는 번호로.
//
//   node scripts/office.mjs            띄우기 — 이미 떠 있으면 주소만
//   node scripts/office.mjs --open     띄우고 브라우저로 연다
//   node scripts/office.mjs status     지금 주소 · 살아 있는지
//   node scripts/office.mjs stop       끈다
//
// /start 가 첫 인사 때 부른다. 처음이면 tools/office 의 패키지부터 받는다 (npm ci, 십몇 초).
// 창 없이 뒤에서 돌고, 이 스크립트(와 Claude Code 의 셸 명령)가 끝나도 산다 — 띄우기 · 끄기는 dev.mjs 와 같다.

import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { alive, freePort, killTree, launch, listening, openBrowser, tail, waitFor } from "./dev.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OFFICE = join(ROOT, "tools", "office");
const DIR = join(ROOT, ".claude", "autopilot"); // .gitignore 에 있다
const STATE = join(DIR, "office.json");
const LOG = join(DIR, "office.log");

const loadState = () => {
  try {
    return JSON.parse(readFileSync(STATE, "utf8"));
  } catch {
    return null;
  }
};

export const up = async ({ open = false } = {}) => {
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
  if (!existsSync(join(OFFICE, "node_modules"))) {
    console.log("사무실 패키지를 받는다 (처음 한 번)…");
    execSync("npm --prefix tools/office ci --ignore-scripts --no-audit --no-fund", { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] }); // 설치 스크립트가 필요한 패키지가 없다
  }
  const port = await freePort(8888);
  mkdirSync(DIR, { recursive: true });
  const pid = launch("node tools/office/server.mjs", { ...process.env, OFFICE_PORT: String(port) }, LOG);
  writeFileSync(STATE, JSON.stringify({ port, pid, startedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
  if (!(await waitFor(`http://127.0.0.1:${port}/`, 30))) {
    console.log(`사무실이 ${port} 에서 뜨지 않았다 — 마지막 로그:\n${tail(LOG)}\n로그: ${LOG}`);
    return 1;
  }
  console.log(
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

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [command] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const open = process.argv.includes("--open");
  const run = { stop: () => down(), status: () => status() }[command] ?? (() => up({ open }));
  process.exitCode = await run();
}
