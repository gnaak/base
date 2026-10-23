#!/usr/bin/env node
// 로컬 개발 서버 둘(백엔드 · 프론트)을 한 번에. 3000 · 8000 이 쓰이고 있으면 +1 씩 비어 있는 번호로 띄운다.
//
//   node scripts/dev.mjs            띄우기 — 이미 떠 있으면 주소만
//   node scripts/dev.mjs --open     띄우고 브라우저로 연다
//   node scripts/dev.mjs status     지금 주소 · 살아 있는지
//   node scripts/dev.mjs stop       둘 다 끈다
//
// /autopilot 이 개발을 시작할 때 부른다 — 사람이 자다 깨서(또는 옆에서) 화면이 바뀌는 걸 바로 본다.
// 백엔드는 --reload, 프론트는 Vite HMR 이라 코드가 바뀌면 화면도 바로 바뀐다.
// 서로의 주소를 맞춰서 띄운다: 프론트 → VITE_APP_PUBLIC_BASE_URL, 백엔드 → LOCAL_DOMAIN(CORS). .env 는 건드리지 않는다.
// E2E 는 따로 3100 · 8100 부터 빈 번호를 쓴다 (frontend/e2e/env.ts 가 이 파일의 freePort 로) — 겹치지 않는다.
// 띄우기 전에 이 PC 를 코드에 맞춘다 (prepare) — 다른 PC 에서 개발한 것을 받아 와도 패키지 · DB 표가 따라온다.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, ".claude", "autopilot"); // .gitignore 에 있다
const STATE = join(DIR, "dev.json");
const WIN = process.platform === "win32";

// ── 빈 포트 ────────────────────────────────────────────────

/** 누가 그 포트에서 받고 있나 (127.0.0.1 · ::1 둘 다 본다 — Vite 는 localhost 가 ::1 일 수 있다) */
export const portBusy = (port, host = "127.0.0.1") =>
  new Promise((done) => {
    const socket = net.connect({ port, host });
    const finish = (busy) => {
      socket.destroy();
      done(busy);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(500, () => finish(false));
  });

/** 둘 중 하나라도 받고 있으면 */
export const listening = async (port) => (await portBusy(port)) || (await portBusy(port, "::1"));

const canListen = (port) =>
  new Promise((done) => {
    const server = net.createServer();
    server.once("error", () => done(false));
    server.listen(port, "127.0.0.1", () => server.close(() => done(true)));
  });

/** start 부터 +1 씩 비어 있는 첫 번호. avoid 는 건너뛴다 (방금 고른 다른 서버 번호 등) */
export const freePort = async (start, avoid = [], tries = 50) => {
  for (let port = start; port < start + tries; port++) {
    if (avoid.includes(port)) continue;
    if (await listening(port)) continue;
    if (await canListen(port)) return port;
  }
  throw new Error(`${start}–${start + tries - 1} 에 빈 포트가 없다`);
};

// ── 프로세스 ───────────────────────────────────────────────

export const alive = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// Windows 는 PowerShell 의 Start-Process -WindowStyle Hidden 으로 cmd 를 띄우고 PowerShell 은 바로 끝난다.
// node 의 detached 는 콘솔 없는 cmd 를 만들어서, 그 아래 uv · npm 이 저마다 보이는 콘솔 창을 새로 연다.
// 숨긴 창의 콘솔을 자식들이 물려받으니 창이 하나도 안 뜨고, 이 스크립트(와 Claude Code 의 셸 명령)가 끝난 뒤에도 산다
export const launch = (command, env, logFile) => {
  if (WIN) {
    const script =
      "$p = Start-Process cmd.exe -ArgumentList '/d','/c',$env:DEV_COMMAND -WorkingDirectory $env:DEV_ROOT -WindowStyle Hidden -PassThru; $p.Id";
    const pid = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      env: { ...env, DEV_COMMAND: `${command} >> "${logFile}" 2>&1`, DEV_ROOT: ROOT },
      windowsHide: true,
      encoding: "utf8",
    });
    return Number(pid.trim()) || null;
  }
  const out = openSync(logFile, "a");
  const child = spawn("sh", ["-c", command], { cwd: ROOT, env, detached: true, stdio: ["ignore", out, out] });
  child.on("error", () => {});
  child.unref();
  return child.pid;
};

export const killTree = (pid) => {
  if (!alive(pid)) return;
  try {
    if (WIN) execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-pid); // detached 라 프로세스 그룹째
  } catch {
    /* 이미 끝났다 */
  }
};

export const waitFor = async (url, seconds) => {
  for (let i = 0; i < seconds; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.status < 500) return true;
    } catch {
      /* 아직 */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
};

export const tail = (file, lines = 15) => {
  try {
    return readFileSync(file, "utf8").trimEnd().split("\n").slice(-lines).join("\n");
  } catch {
    return "(로그 없음)";
  }
};

export const openBrowser = (url) => {
  try {
    if (WIN) spawn("cmd.exe", ["/d", "/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  } catch {
    /* 못 열면 주소만 */
  }
};

const loadState = () => {
  try {
    return JSON.parse(readFileSync(STATE, "utf8"));
  } catch {
    return null;
  }
};

const urls = (s) => `화면 http://localhost:${s.web}  ·  관리자 http://localhost:${s.web}/admin  ·  API 문서 http://localhost:${s.api}/docs`;

// ── 이 PC 를 코드에 맞추기 ───────────────────────────────────
// 다른 PC 에서 개발한 커밋을 받아 오면(GitHub 받아오기 · git pull) 코드는 새것인데 이 PC 의 패키지 · DB 표는 그대로다 —
// 화면은 "Cannot find package" 로 안 뜨고, API 는 "Table … doesn't exist" 를 낸다. 둘 다 이미 맞으면 금방 지나간다.
// 백엔드 패키지는 uv run 이 알아서 맞춘다

/** package.json · package-lock.json 이 마지막 설치(node_modules/.package-lock.json — npm 이 설치 때 쓴다)보다 새것이면 */
export const depsStale = (dir) => {
  const mtime = (f) => {
    try {
      return statSync(join(dir, f)).mtimeMs;
    } catch {
      return 0;
    }
  };
  const installed = mtime(join("node_modules", ".package-lock.json"));
  return !installed || Math.max(mtime("package.json"), mtime("package-lock.json")) > installed;
};

/** 설정 검사 오류가 "없다" 고 짚은 이름들 — pydantic 은 이름 한 줄, 그 아래 들여 쓴 "Field required" 로 찍는다 */
export const missingSettings = (out) => [...out.matchAll(/^([A-Za-z_][A-Za-z0-9_]*)\r?\n[ \t]+Field required/gm)].map((m) => m[1].toLowerCase());

/**
 * 그 이름들만 .env.example 의 줄 그대로 .env 에 더하고, 더한 이름을 돌려준다 — 받아 온 코드가 필수 설정을 새로 쓰기 시작하면
 * 백엔드가 "Field required" 로 멈췄다. 없다고 짚은 것만 — 기본값이 있는 설정까지 예시 값으로 채우면 동작이 바뀐다. 값은 찍지 않는다
 */
export const addEnvKeys = (dir, names) => {
  const keyOf = (line) => line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/)?.[1]?.toLowerCase();
  let example;
  let env;
  try {
    example = readFileSync(join(dir, ".env.example"), "utf8");
    env = readFileSync(join(dir, ".env"), "utf8");
  } catch {
    return [];
  }
  const have = new Set(env.split(/\r?\n/).map(keyOf).filter(Boolean));
  const add = example.split(/\r?\n/).filter((line) => names.includes(keyOf(line)) && !have.has(keyOf(line)));
  if (!add.length) return [];
  writeFileSync(join(dir, ".env"), `${env.replace(/\s*$/, "\n")}\n# 받아 온 코드에 새로 생긴 필수 설정 (.env.example 값 그대로)\n${add.join("\n")}\n`);
  return add.map(keyOf);
};

/** 끝날 때까지 기다린다. 출력은 로그 파일 뒤에 붙이고 돌려준다 */
const runLogged = (command, env, logFile, cwd) => {
  const r = spawnSync(command, { cwd, env, shell: true, windowsHide: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  appendFileSync(logFile, out);
  return { ok: r.status === 0, out, stdout: r.stdout ?? "" };
};

/** frontend/e2e/env.ts 의 E2E DB 이름(db_{slug}_e2e)에서 slug — 이 프로젝트 DB 이름의 뿌리 (/start 가 정해 둔다) */
export const dbSlug = (root) => {
  try {
    return readFileSync(join(root, "frontend", "e2e", "env.ts"), "utf8").match(/\bdb_([a-z0-9_]+?)_e2e\b/)?.[1] ?? "";
  } catch {
    return "";
  }
};

/**
 * .env 가 없을 때 이 PC 준비 — GitHub 에서 받아 온 프로젝트엔 없다 (git 에 안 올라간다). /start 의 이 PC 준비 중 사람이 필요 없는 것만:
 * .env.example 복사 · 비밀값 새로 · 이 PC 의 MySQL 접속값(~/.base/local.env) · 이 프로젝트 DB 이름 · Redis(없으면 메모리) · DB 만들기 · 로컬 관리자.
 * MySQL 에 못 붙거나(비밀번호를 물어야 한다) 같은 이름의 DB 에 이미 테이블이 있으면(다른 프로젝트일 수 있다) 멈추고 /start 에 넘긴다. 값은 찍지 않는다
 */
export const prepareEnv = (logFile, root = ROOT) => {
  const pp = (args) =>
    runLogged(`uv --directory backend run python -m scripts.prepare_local ${args}`, { ...process.env, APP_ENV: "local" }, logFile, root);
  const stop = (why) => `이 PC 준비를 다 못 했어요 (${why}) - 대표 책상에 /start 를 보내면 이어서 해요`;
  for (const side of ["backend", "frontend"]) {
    const example = join(root, side, ".env.example");
    if (!existsSync(join(root, side, ".env")) && existsSync(example)) copyFileSync(example, join(root, side, ".env"));
  }
  if (!existsSync(join(root, "backend", ".env"))) return stop("backend/.env.example 이 없어요");
  const slug = dbSlug(root);
  if (!slug || slug === "base") return stop("이 프로젝트 DB 이름을 못 정했어요"); // 템플릿 그대로면 이름부터 — /start 몫
  console.log("이 PC 준비가 아직이라 설정 · DB 를 만든다 (backend/.env) …");
  pp("secrets");
  pp("pc"); // ~/.base/local.env 가 없으면 예시 값 그대로 — 아래 check 가 알려 준다
  pp(`set local_mysql_db db_${slug}`);
  pp(`set test_mysql_db db_${slug}_test`);
  if (pp("check").ok) {
    const n = pp("redis-db").stdout.trim().split(/\s+/).pop();
    if (/^\d+$/.test(n ?? "")) pp(`set redis_db ${n}`);
  } else {
    pp("set local_redis_host memory"); // Redis 가 안 붙으면 로컬 전용 메모리 Redis (설치 없이)
    if (!pp("check").ok) return stop("MySQL 에 붙지 못했어요 - 비밀번호를 적어야 해요");
  }
  const db = pp(`databases db_${slug} db_${slug}_test db_${slug}_e2e`);
  if (!db.ok) return stop(db.out.includes("이미 있음") ? `같은 이름의 DB(db_${slug})에 이미 테이블이 있어요 - 다른 프로젝트 것일 수 있어요` : "DB 를 만들지 못했어요");
  return "";
};

/** 로컬 관리자 admin / 1234 · 테스트 고객 (키 없이 들어가는 개발용 로그인) — 표가 생긴 뒤에. 못 해도 화면은 뜬다 */
export const makeAdmin = (logFile, root = ROOT) =>
  runLogged("uv --directory backend run python -m scripts.prepare_local admin", { ...process.env, APP_ENV: "local" }, logFile, root).ok;

/** 프론트 패키지 (오래됐을 때만) — 못 하면 까닭 */
export const installDeps = (logFile, root = ROOT) => {
  if (!depsStale(join(root, "frontend"))) return "";
  console.log("프론트 패키지가 코드보다 오래돼 설치한다 (npm install) …");
  // --prefix 로 하면 install 은 맨 위 package.json 을 찾는다 (run 과 다르다) — frontend 안에서
  return runLogged("npm install", process.env, logFile, join(root, "frontend")).ok ? "" : `프론트 패키지를 설치하지 못했다 — 마지막 로그:\n${tail(logFile)}`;
};

/** DB 표를 최신 리비전으로 (로컬 DB). 필수 설정이 없어 멈추면 그것만 .env.example 값으로 채우고 한 번 더 — 못 하면 까닭 */
export const migrate = (logFile, root = ROOT) => {
  const run = () => runLogged("uv --directory backend run alembic upgrade head", { ...process.env, APP_ENV: "local" }, logFile, root);
  let r = run();
  if (!r.ok) {
    const added = addEnvKeys(join(root, "backend"), missingSettings(r.out));
    if (added.length) {
      console.log(`backend/.env 에 없던 필수 설정 ${added.length}개를 예시 값으로 더했다: ${added.join(", ")}`);
      r = run();
    }
  }
  return r.ok ? "" : `DB 표를 최신으로 맞추지 못했다 (alembic upgrade head) — 마지막 로그:\n${tail(logFile)}`;
};

// ── 명령 ───────────────────────────────────────────────────

export const up = async ({ open = false } = {}) => {
  mkdirSync(DIR, { recursive: true });
  const backendLog = join(DIR, "dev-backend.log");
  const frontendLog = join(DIR, "dev-frontend.log");
  const prev = loadState();
  const running = prev && alive(prev.backendPid) && alive(prev.frontendPid) && (await listening(prev.web)) && (await listening(prev.api));
  if (running && !depsStale(join(ROOT, "frontend"))) { // 떠 있으면 DB 표만 맞춘다 (새 패키지는 프론트를 다시 켜야 보여 아래로)
    const why = migrate(backendLog);
    if (why) console.log(why);
    console.log(`이미 떠 있다 — ${urls(prev)}`);
    if (open) openBrowser(`http://localhost:${prev.web}`);
    return 0;
  }
  if (prev) down({ quiet: true }); // 반쯤 죽은 것 · 패키지가 바뀐 것 정리

  // .env 는 git 에 안 올라가 GitHub 에서 받아 온 프로젝트엔 없다 — 그대로 띄우면 설정 검사가 "Field required" 로 멈췄다
  const fresh = !existsSync(join(ROOT, "backend", ".env"));
  const why = (fresh ? prepareEnv(backendLog) : "") || installDeps(frontendLog) || migrate(backendLog);
  if (why) {
    console.log(`${why}\n로그: ${backendLog} · ${frontendLog}`);
    return 1;
  }
  if (fresh) makeAdmin(backendLog);

  const api = await freePort(8000);
  const web = await freePort(3000, [api]);

  const backendPid = launch(
    `uv --directory backend run uvicorn app.main:app --reload --host 127.0.0.1 --port ${api}`,
    { ...process.env, APP_ENV: "local", LOCAL_DOMAIN: `localhost:${web},127.0.0.1:${web}` },
    backendLog,
  );
  const frontendPid = launch(
    `npm --prefix frontend run dev -- --port ${web} --strictPort`,
    { ...process.env, VITE_APP_PUBLIC_BASE_URL: `http://localhost:${api}` },
    frontendLog,
  );
  const state = { web, api, backendPid, frontendPid, startedAt: new Date().toISOString() };
  writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n", "utf8");

  const [backendOk, frontendOk] = await Promise.all([
    waitFor(`http://127.0.0.1:${api}/api/health`, 90),
    waitFor(`http://localhost:${web}/`, 90),
  ]);
  if (!backendOk || !frontendOk) {
    if (!backendOk) console.log(`백엔드가 ${api} 에서 뜨지 않았다 — 마지막 로그:\n${tail(backendLog)}`);
    if (!frontendOk) console.log(`프론트가 ${web} 에서 뜨지 않았다 — 마지막 로그:\n${tail(frontendLog)}`);
    console.log(`로그: ${backendLog} · ${frontendLog}  ·  끄기: node scripts/dev.mjs stop`);
    return 1;
  }
  const moved = web !== 3000 || api !== 8000;
  console.log(
    `${urls(state)}\n` +
      (moved ? `(3000 · 8000 이 쓰이고 있어 ${web} · ${api} 로 띄웠다 — 소셜 로그인은 콘솔에 등록한 3000 주소에서만 된다)\n` : "") +
      `끄기: node scripts/dev.mjs stop`,
  );
  if (open) openBrowser(`http://localhost:${web}`);
  return 0;
};

export const down = ({ quiet = false } = {}) => {
  const s = loadState();
  if (!s) {
    if (!quiet) console.log("떠 있는 개발 서버가 없다.");
    return 0;
  }
  killTree(s.backendPid);
  killTree(s.frontendPid);
  if (existsSync(STATE)) rmSync(STATE);
  if (!quiet) console.log(`껐다 — ${s.web} · ${s.api}`);
  return 0;
};

export const status = async () => {
  const s = loadState();
  if (!s) {
    console.log("떠 있는 개발 서버가 없다 — node scripts/dev.mjs");
    return 0;
  }
  const b = (await listening(s.api)) ? "켜짐" : "꺼짐";
  const f = (await listening(s.web)) ? "켜짐" : "꺼짐";
  console.log(`백엔드 ${s.api} ${b} · 프론트 ${s.web} ${f}\n${urls(s)}`);
  return 0;
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [command] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const open = process.argv.includes("--open");
  const run = { stop: () => down(), status: () => status() }[command] ?? (() => up({ open }));
  process.exitCode = await run();
}
