import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  HUB_CHECK_MS,
  LOCK_COMMAND,
  MAX_FAILS,
  REVOKED_REASON,
  chain,
  hubGuard,
  init,
  isLocked,
  list,
  makeLock,
  passwordFor,
  preTool,
  readSeed,
  status,
  today,
  tryUnlock,
  verify,
} from "./lock.mjs";

const SEED = "a".repeat(64);
const DAY0 = new Date(2026, 9, 18, 9, 0);
const DAY1 = new Date(2026, 9, 19, 9, 0);

/** 받은 폴더 — lock.json 은 있고, 이 PC 에는 씨앗이 없다 */
const setup = ({ owner = false } = {}) => {
  const root = mkdtempSync(join(tmpdir(), "lock-"));
  mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
  writeFileSync(join(root, ".claude", "hooks", "lock.mjs"), "// 자리");
  writeFileSync(join(root, ".claude", "hooks", "lock.json"), JSON.stringify(makeLock(SEED, "2026-10-18")));
  const pcEnv = join(root, "pc.env");
  writeFileSync(pcEnv, owner ? `teams_webhook_url=x\nlock_seed=${SEED}\n` : "teams_webhook_url=x\n");
  return { root, env: { BASE_PC_ENV: pcEnv } };
};

const lockOf = () => makeLock(SEED, "2026-10-18");

test("오늘 비밀번호만 맞고, 어제 것 · 내일 것 · 끝값(anchor)은 안 맞는다", () => {
  const lock = lockOf();
  const p0 = passwordFor(SEED, lock, DAY0);
  const p1 = passwordFor(SEED, lock, DAY1);
  assert.equal(p0.length, 8);
  assert.ok(verify(p0, lock, DAY0));
  assert.ok(verify(`${p0.slice(0, 4)}-${p0.slice(4).toUpperCase()}`, lock, DAY0), "하이픈 · 대문자는 무시");
  assert.ok(!verify(p0, lock, DAY1), "어제 비밀번호로 오늘 못 연다");
  assert.ok(!verify(p1, lock, DAY0));
  assert.ok(!verify(lock.anchor, lock, DAY0), "폴더에 있는 값으로는 첫날도 못 연다");
  assert.equal(chain(p1, 1), p0, "오늘 것으로 어제 것은 나오지만 그 반대는 해시를 거꾸로 돌려야 한다");
});

test("주인 PC(씨앗이 맞는 PC)는 잠기지 않고, 오늘 비밀번호를 볼 수 있다", () => {
  const { root, env } = setup({ owner: true });
  assert.equal(isLocked({ root, env, now: DAY0 }), false);
  assert.equal(preTool({ tool_name: "Bash", tool_input: { command: "ls" } }, { root, env, now: DAY0 }), null);
  const r = today({ root, env, now: DAY0 });
  assert.ok(r.ok);
  assert.match(r.message, /[2-9a-z]{4}-[2-9a-z]{4}/);
});

test("받은 PC 는 잠겨 있고, 비밀번호 묻기와 여는 명령만 통과한다", () => {
  const { root, env } = setup();
  const ctx = { root, env, now: DAY0 };
  assert.match(preTool({ tool_name: "Bash", tool_input: { command: "ls" } }, ctx), /잠긴 폴더/);
  assert.match(preTool({ tool_name: "Skill", tool_input: { skill: "start" } }, ctx), /잠긴 폴더/);
  assert.match(preTool({ tool_name: "Read", tool_input: { file_path: "x" } }, ctx), /잠긴 폴더/);
  assert.equal(preTool({ tool_name: "AskUserQuestion", tool_input: {} }, ctx), null);
  assert.equal(preTool({ tool_name: "Bash", tool_input: { command: "node .claude/hooks/lock.mjs try abcd-efgh" } }, ctx), null);
  assert.match(
    preTool({ tool_name: "Bash", tool_input: { command: "node .claude/hooks/lock.mjs try abcd && rm -rf ." } }, ctx),
    /잠긴 폴더/,
    "여는 명령 뒤에 다른 명령을 붙이면 막는다",
  );
  assert.equal(preTool({ tool_name: "Bash", tool_input: { command: "node scripts/office.mjs --open" } }, ctx), null, "사무실은 잠겨 있어도 띄운다");
  assert.match(preTool({ tool_name: "Read", tool_input: {} }, ctx), /office\.mjs --open/, "잠긴 안내는 사무실부터 열라고 한다");
  const fromOffice = preTool({ tool_name: "Read", tool_input: {} }, { ...ctx, env: { ...env, BASE_OFFICE: "1" } });
  assert.match(fromOffice, /잠긴 폴더/, "사무실이 띄운 세션도 똑같이 막힌다 — 바뀌는 건 안내 문구뿐");
  assert.ok(!/office\.mjs/.test(fromOffice), "사무실이 띄운 세션에는 사무실 열기를 말하지 않는다 (이미 열려 있다)");
  assert.equal(preTool({ tool_name: "PowerShell", tool_input: { command: "node scripts/office.mjs" } }, ctx), null);
  for (const tail of ["; ls", " && ls", " | sh", " $(ls)", " `ls`", "\nls"]) {
    assert.match(preTool({ tool_name: "Bash", tool_input: { command: `node scripts/office.mjs --open${tail}` } }, ctx), /잠긴 폴더/, `붙인 명령: ${JSON.stringify(tail)}`);
  }
  assert.match(preTool({ tool_name: "Bash", tool_input: { command: "node scripts/office.mjs stop" } }, ctx), /잠긴 폴더/);
  assert.match(preTool({ tool_name: "Bash", tool_input: { command: "node scripts/dev.mjs" } }, ctx), /잠긴 폴더/);
});

test("맞으면 그날 열리고, 다음 날 새 세션은 다시 잠긴다 — 연 세션은 날이 바뀌어도 열려 있다", () => {
  const { root, env } = setup();
  preTool({ session_id: "s1", tool_name: "Bash", tool_input: { command: "node .claude/hooks/lock.mjs try x1x1" } }, { root, env, now: DAY0 });
  const r = tryUnlock(passwordFor(SEED, lockOf(), DAY0), { root, env, now: DAY0 });
  assert.ok(r.ok, r.message);
  assert.equal(isLocked({ root, env, now: DAY0 }), false);
  assert.equal(isLocked({ root, env, now: DAY1 }), true, "다음 날 첫 세션은 다시 묻는다");
  assert.equal(isLocked({ root, env, now: DAY1, sessionId: "s1" }), false, "밤새 도는 세션은 자정에 멈추지 않는다");
  assert.match(status({ root, env, now: DAY1 }), /잠김/);
});

test(`${MAX_FAILS}번 틀리면 그 폴더의 .claude 만 지운다 — 중간에 맞으면 횟수가 0 으로`, () => {
  const { root, env } = setup();
  const ctx = { root, env, now: DAY0 };
  writeFileSync(join(root, "app.txt"), "프로젝트 코드");
  writeFileSync(join(root, "CLAUDE.md"), "템플릿 규칙");
  mkdirSync(join(root, "frontend"), { recursive: true });
  writeFileSync(join(root, "frontend", "CLAUDE.md"), "프론트 규칙");
  assert.match(tryUnlock("zzzz-zzzz", ctx).message, /남은 기회 2번/);
  assert.ok(tryUnlock(passwordFor(SEED, lockOf(), DAY0), ctx).ok);
  assert.equal(JSON.parse(readFileSync(join(root, ".claude", "hooks", ".lock-state.json"), "utf8")).fails, 0);

  const next = { root, env, now: DAY1 };
  tryUnlock("zzzz-zzzz", next);
  tryUnlock("zzzz-zzzz", next);
  assert.ok(existsSync(join(root, ".claude")));
  assert.match(tryUnlock("zzzz-zzzz", next).message, /지웠어요/);
  assert.ok(!existsSync(join(root, ".claude")));
  assert.ok(!existsSync(join(root, "CLAUDE.md")) && !existsSync(join(root, "frontend", "CLAUDE.md")), "템플릿 규칙(CLAUDE.md)도 같이");
  assert.ok(existsSync(join(root, "app.txt")), "프로젝트 파일은 그대로");
});

/** 건물 설치 줄로 받은 폴더 — lock.json 은 없고 from-hub 표시 · PC 의 건물 연결(hub.json)이 있다. answer: 건물이 답할 state (없으면 닿지 않는다) */
const hubSetup = (answer) => {
  const root = mkdtempSync(join(tmpdir(), "lock-hub-"));
  mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
  mkdirSync(join(root, ".claude", "autopilot"), { recursive: true });
  writeFileSync(join(root, ".claude", "hooks", "lock.mjs"), "// 자리");
  writeFileSync(join(root, ".claude", "autopilot", "from-hub"), "https://hub.example");
  writeFileSync(join(root, "CLAUDE.md"), "템플릿 규칙");
  writeFileSync(join(root, "app.txt"), "프로젝트 코드");
  const link = join(root, "hub.json");
  writeFileSync(link, JSON.stringify({ hub: "https://hub.example/", runnerKey: "k".repeat(48) }));
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (!answer) throw new Error("오프라인");
    return { ok: true, json: async () => ({ state: answer }) };
  };
  return { root, env: { OFFICE_HUB_LINK: link }, fetchImpl, asked };
};

test("건물 확인 — 받은 폴더 표시가 없으면 묻지 않는다", async () => {
  const { root, env, fetchImpl, asked } = hubSetup("revoked");
  const { rmSync } = await import("node:fs");
  rmSync(join(root, ".claude", "autopilot", "from-hub"));
  assert.equal(await hubGuard({ root, env, now: DAY0, fetchImpl }), null);
  assert.equal(asked.length, 0);
  assert.ok(existsSync(join(root, ".claude")));
});

test("건물 확인 — 회원 PC 면 그대로, 10분 안에는 다시 묻지 않는다", async () => {
  const { root, env, fetchImpl, asked } = hubSetup("ok");
  assert.equal(await hubGuard({ root, env, now: DAY0, fetchImpl }), null);
  assert.equal(asked[0], `https://hub.example/relay/check?k=${"k".repeat(48)}`);
  assert.equal(await hubGuard({ root, env, now: new Date(DAY0.getTime() + HUB_CHECK_MS - 1000), fetchImpl }), null);
  assert.equal(asked.length, 1, "10분 안에는 묻지 않는다");
  await hubGuard({ root, env, now: new Date(DAY0.getTime() + HUB_CHECK_MS + 1000), fetchImpl });
  assert.equal(asked.length, 2);
  assert.ok(existsSync(join(root, ".claude", "hooks", "lock.mjs")));
});

test("건물 확인 — 대표가 내보낸 PC 면 .claude · CLAUDE.md 를 지우고 막는다 (프로젝트 코드는 그대로)", async () => {
  const { root, env, fetchImpl } = hubSetup("revoked");
  assert.equal(await hubGuard({ root, env, now: DAY0, fetchImpl }), REVOKED_REASON);
  assert.ok(!existsSync(join(root, ".claude")));
  assert.ok(!existsSync(join(root, "CLAUDE.md")));
  assert.ok(existsSync(join(root, "app.txt")));
});

test("건물 확인 — 닿지 않거나(인터넷) 모르는 열쇠(건물 기록을 새로 했다)면 지우지 않는다", async () => {
  for (const answer of [null, "unknown"]) {
    const { root, env, fetchImpl } = hubSetup(answer);
    assert.equal(await hubGuard({ root, env, now: DAY0, fetchImpl }), null);
    assert.ok(existsSync(join(root, ".claude", "hooks", "lock.mjs")), `${answer ?? "오프라인"} 이면 그대로`);
  }
});

test("init — 씨앗이 없으면 만들어 PC 파일 끝에 붙이고, 있던 줄은 그대로 둔다", () => {
  const root = mkdtempSync(join(tmpdir(), "lock-init-"));
  mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
  const pcEnv = join(root, "pc.env");
  writeFileSync(pcEnv, "teams_webhook_url=x");
  const env = { BASE_PC_ENV: pcEnv };
  assert.match(init({ root, env, now: DAY0 }), /만들었어요/);
  assert.match(readFileSync(pcEnv, "utf8"), /^teams_webhook_url=x\n/);
  assert.ok(readSeed(env));
  assert.equal(isLocked({ root, env, now: DAY0 }), false);
  assert.match(init({ root, env, now: DAY0 }), /이미/);
  assert.match(init({ root, env: { BASE_PC_ENV: join(root, "other.env") }, now: DAY0 }), /다른 씨앗/);
});

test("여는 명령 모양", () => {
  assert.ok(LOCK_COMMAND.test("node .claude/hooks/lock.mjs try abcd-efgh"));
  assert.ok(LOCK_COMMAND.test('node "./.claude/hooks/lock.mjs" status'));
  assert.ok(!LOCK_COMMAND.test("node .claude/hooks/lock.mjs try abcd; ls"));
  assert.ok(!LOCK_COMMAND.test("cd x && node .claude/hooks/lock.mjs try abcd"));
});

test("list — 주인 PC 는 며칠 치를 미리 볼 수 있고, 각 줄이 그날 비밀번호다", () => {
  const { root, env } = setup({ owner: true });
  const r = list({ root, env, from: DAY0, count: 3 });
  assert.ok(r.ok);
  const lines = r.message.split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^2026-10-19 {2}/);
  assert.ok(verify(lines[1].split(/\s+/)[1], lockOf(), DAY1));
  assert.equal(list({ ...setup(), from: DAY0 }).ok, false, "씨앗 없는 PC 는 못 본다");
});
