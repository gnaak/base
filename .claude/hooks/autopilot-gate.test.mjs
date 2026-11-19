// autopilot-gate.mjs 테스트 — `node --test .claude/hooks/` (CI frontend 잡에서도 돈다)
//
// 임시 git 저장소에 PROJECT.md · PROGRESS.md · DECISIONS.md 를 만들고, 진짜 훅처럼 별도 프로세스로 불러서
// stdout(JSON) · 상태 파일 · 게이트가 고친 파일을 본다. AUTOPILOT_ROOT 로 저장소 위치를 바꾼다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CHAIN_SKILLS,
  autoContinueOn,
  checkConfigReason,
  forbiddenReason,
  keepAwakeCommand,
  parsePhases,
  parseProgress,
  parseReset,
  pendingAgents,
  phaseOfSubject,
  resumeTime,
  scheduleResumeCommand,
  unattendedStopReason,
} from "./autopilot-gate.mjs";

const GATE = join(dirname(fileURLToPath(import.meta.url)), "autopilot-gate.mjs");

const PROJECT = `# PROJECT

## phase 0: 준비

사람이 할 일

## phase 1: 회원

**완료 기준**: - [ ] F1-1 ...

## phase 2: 주문

**완료 기준**: - [ ] F2-1 ...
`;

const progress = ({ p1 = "⬜ 대기", v1 = "", p2 = "⬜ 대기", v2 = "" } = {}) => `# PROGRESS

## phase 0: 준비

- 상태: ⬜ 대기

## phase 1: 회원

- 상태: ${p1}
- 검증: ${v1}

## phase 2: 주문

- 상태: ${p2}
- 검증: ${v2}
`;

const DECISIONS = `# 결정 필요

## 🔴 돈 · 법 · 범위

## ⛔ 막힌 곳

## 🔍 검토 필요
`;

const makeRepo = (t, { branch = "auto/test", env = {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })); // 띄운 프로세스가 늦게 놓아도
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" });
  git("init", "-q", "-b", branch);
  git("config", "user.email", "autopilot@example.com");
  git("config", "user.name", "autopilot");
  git("config", "commit.gpgsign", "false");

  const repo = {
    dir,
    git,
    write: (rel, text) => writeFileSync(join(dir, rel), text, "utf8"),
    read: (rel) => readFileSync(join(dir, rel), "utf8"),
    remove: (rel) => unlinkSync(join(dir, rel)),
    commit: (message) => {
      git("add", "-A");
      git("commit", "-q", "--allow-empty", "-m", message);
    },
    awake: () => {
      try {
        return JSON.parse(readFileSync(join(dir, ".claude", "autopilot", "awake.json"), "utf8"));
      } catch {
        return null;
      }
    },
    state: () => {
      try {
        return JSON.parse(readFileSync(join(dir, ".claude", "autopilot", "state.json"), "utf8"));
      } catch {
        return null;
      }
    },
    run: (command, input = {}, extra = {}) => {
      const r = spawnSync(process.execPath, [GATE, ...command.split(" ")], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: {
          ...process.env,
          AUTOPILOT_ROOT: dir,
          AUTOPILOT_NO_KEEP_AWAKE: "1", // 진짜 절전 막기 프로세스를 띄우지 않는다 (임시 폴더를 잡아 지우지 못한다)
          AUTOPILOT_NO_SCHEDULE: "1", // 작업 스케줄러에 진짜 작업을 걸지 않는다
          AUTOPILOT_STALL_CAP: "3",
          AUTOPILOT_PHASE_TURN_CAP: "6",
          AUTOPILOT_FINISH_TURN_CAP: "4",
          BASE_OFFICE: "", // 사무실에서 돌려도 VS Code 세션처럼 (사무실 동작은 그 테스트가 켠다)
          ...env,
          ...extra,
        },
      });
      let json = null;
      try {
        json = r.stdout ? JSON.parse(r.stdout) : null;
      } catch {
        // start · status 는 사람이 읽는 글이다
      }
      return { code: r.status, stdout: r.stdout, stderr: r.stderr, json };
    },
  };

  repo.write(".gitignore", ".claude/autopilot/\n");
  repo.write("PROJECT.md", PROJECT);
  repo.write("PROGRESS.md", progress());
  repo.write("DECISIONS.md", DECISIONS);
  repo.commit("chore: 기획");
  return repo;
};

const started = (t, options) => {
  const repo = makeRepo(t, options);
  const r = repo.run("start");
  assert.equal(r.code, 0, r.stdout + r.stderr);
  return repo;
};

const finishPhases = (repo) => {
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "/verify phase 1 — 통과", p2: "✅ 완료", v2: "/verify phase 2 — 통과" }));
  repo.commit("feat: phase 1: 회원");
  repo.commit("feat: phase 2 — 주문");
};

const summary = (runId, { page = "https://claude.ai/artifact/x" } = {}) =>
  `\n## 🌙 무인 실행 결과 — run ${runId}\n\n- phase: ✅ 1, 2\n- 최종 검증: /verify full — 통과\n- 페이지: ${page}\n`;

// ── 꺼져 있을 때 ────────────────────────────────────────────

test("꺼져 있으면 Stop 도 도구도 건드리지 않는다", (t) => {
  const repo = makeRepo(t);
  assert.equal(repo.run("stop-hook").stdout, "");
  assert.equal(repo.run("pre-tool", { tool_name: "Bash", tool_input: { command: "git push origin main" } }).stdout, "");
});

// ── start ──────────────────────────────────────────────────

test("start: main 에서 바로 하고, 되돌릴 자리를 태그로 남긴다", (t) => {
  const repo = makeRepo(t, { branch: "main" });
  repo.write("PROJECT.md", "## phase 1: 회원\n");
  repo.commit("docs: 기획");
  const r = repo.run("start");
  assert.equal(r.code, 0, r.stdout);
  const state = repo.state();
  assert.equal(state.branch, "main");
  assert.match(state.startTag, /^before-autopilot-/);
  assert.equal(repo.git("rev-parse", state.startTag).trim(), repo.git("rev-parse", "HEAD").trim());
});

test("start: 커밋 안 된 변경이 있으면 시작하지 않는다", (t) => {
  const repo = makeRepo(t);
  repo.write("scratch.txt", "x");
  assert.equal(repo.run("start").code, 1);
  assert.equal(repo.state(), null);
});

test("start: PROJECT.md 에 phase 가 없으면 시작하지 않는다", (t) => {
  const repo = makeRepo(t);
  repo.write("PROJECT.md", "# PROJECT\n\n아직 없음\n");
  repo.commit("chore: 비움");
  assert.equal(repo.run("start").code, 1);
});

test("start: 이미 ✅ 인 phase 는 근거를 따지지 않는다", (t) => {
  const repo = makeRepo(t);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료" })); // 손으로 끝낸 phase — 검증 줄도 phase 커밋도 없다
  repo.commit("chore: 손으로 한 것");
  assert.equal(repo.run("start").code, 0);
  assert.deepEqual(repo.state().preDone, [1]);
  assert.match(repo.run("stop-hook").json.reason, /phase 2\/2 「주문」/);
});

// ── phase 진행 ─────────────────────────────────────────────

test("phase 0(준비)은 건너뛰고 phase 1 부터 지시한다", (t) => {
  const repo = started(t);
  const { json } = repo.run("stop-hook");
  assert.equal(json.decision, "block");
  assert.match(json.reason, /phase 1\/2 「회원」 을 시작한다/);
  assert.match(json.reason, /\[개발\] 1단계 - 회원/);
});

test("🔄 이면 이어서 한다고 지시한다", (t) => {
  const repo = started(t);
  repo.write("PROGRESS.md", progress({ p1: "🔄 진행중" }));
  assert.match(repo.run("stop-hook").json.reason, /phase 1\/2 「회원」 을 이어서 한다/);
});

test("✅ 라고 적었어도 phase 커밋과 검증 줄이 없으면 넘어가지 않는다", (t) => {
  const repo = started(t);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료" }));
  repo.commit("chore: 표시만 바꿈");
  const { reason } = repo.run("stop-hook").json;
  assert.match(reason, /phase 1 「회원」 이 ✅ 인데 근거가 없다/);
  assert.match(reason, /커밋/);
  assert.match(reason, /검증:/);
});

test("phase 커밋과 검증 줄이 있으면 다음 phase 로 간다", (t) => {
  const repo = started(t);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "/verify phase 1 — 기계 ✅ · 보안 ❌0 · 완료 기준 3/3" }));
  repo.commit("feat: phase 1: 회원");
  assert.match(repo.run("stop-hook").json.reason, /phase 2\/2 「주문」 을 시작한다/);
});

test("사무실 세션은 단계 커밋에서 대화를 끝내게 두고 relay.json 에 다음 단계를 남긴다 (새 대화로 잇게)", (t) => {
  const repo = started(t);
  const office = { BASE_OFFICE: "1" };
  // 게이트를 켠 대화(/start · /plan 이 쌓인 대화)는 첫 멈춤에서 끝내게 두고 1단계부터 새 대화로
  assert.equal(repo.run("stop-hook", {}, office).stdout, "", "시작한 대화는 막지 않는다");
  const first = JSON.parse(repo.read(".claude/autopilot/relay.json"));
  assert.equal(first.next, "1단계 회원");
  assert.equal(first.start, true);
  // 새 대화가 아직 커밋 전에 멈추면 같은 대화로 이어 가게 막는다 (시작 넘기기는 한 번뿐)
  assert.match(repo.run("stop-hook", {}, office).json.reason, /phase 1\/2 「회원」/);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "/verify phase 1 quick — 기계 ✅" }));
  repo.commit("[개발] 1단계 - 회원");
  const r = repo.run("stop-hook", {}, office);
  assert.equal(r.stdout, "", "막지 않는다");
  const relay = JSON.parse(repo.read(".claude/autopilot/relay.json"));
  assert.equal(relay.next, "2단계 주문");
  assert.equal(relay.runId, repo.state().runId);
  // 새 대화가 아직 커밋 전에 멈추면 다시 막는다 (같은 커밋으로 두 번 넘기지 않는다)
  assert.match(repo.run("stop-hook", {}, office).json.reason, /phase 2\/2 「주문」/);
});

test("VS Code 세션은 단계 커밋 뒤에도 같은 대화로 다음 단계를 지시한다", (t) => {
  const repo = started(t);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "/verify phase 1 quick — 기계 ✅" }));
  repo.commit("[개발] 1단계 - 회원");
  assert.match(repo.run("stop-hook").json.reason, /phase 2\/2 「주문」 을 시작한다/);
});

test("단계 커밋 제목 '[개발] N단계 - 이름' 도 근거다 — '[수정] N단계 회귀' 는 아니다", (t) => {
  const repo = started(t);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "/verify phase 1 quick — 기계 ✅" }));
  repo.commit("[수정] 1단계 회귀 - 로그인 버튼");
  assert.match(repo.run("stop-hook").json.reason, /phase 1 「회원」 이 ✅ 인데 근거가 없다: 커밋/);
  repo.commit("[개발] 1단계 - 회원");
  assert.match(repo.run("stop-hook").json.reason, /phase 2\/2 「주문」 을 시작한다/);
});

test("커밋 제목에서 단계 번호를 읽는다", () => {
  assert.equal(phaseOfSubject("[개발] 2단계 - 예약"), 2);
  assert.equal(phaseOfSubject("[개발] 12 단계 ❌ - 결제 키 없음"), 12);
  assert.equal(phaseOfSubject("feat: phase 3: 결제"), 3);
  assert.ok(Number.isNaN(phaseOfSubject("[수정] 2단계 회귀 - 요약")));
  assert.ok(Number.isNaN(phaseOfSubject("[문서] 무인 실행 결과 - run 1")));
});

test("시작 전 커밋의 'phase 1' 은 근거로 치지 않는다", (t) => {
  const repo = makeRepo(t);
  repo.commit("feat: phase 1 — 예전 시도");
  assert.equal(repo.run("start").code, 0);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "통과" }));
  repo.commit("chore: 표시");
  assert.match(repo.run("stop-hook").json.reason, /근거가 없다: 커밋/);
});

// ── 상한 ───────────────────────────────────────────────────

test("진전 없이 3번 멈추면 그 phase 를 ❌ 로 적고 다음 phase 를 지시한다", (t) => {
  const repo = started(t);
  for (let i = 0; i < 3; i += 1) {
    const { reason } = repo.run("stop-hook").json;
    assert.match(reason, new RegExp(`진전 없음 ${i}/3`));
  }
  const { reason } = repo.run("stop-hook").json; // 4번째 — 3번 연속 그대로
  assert.match(reason, /phase 1 「회원」 을 ❌ 로 넘겼다 — 진전 없이 3번 연속 멈춤/);
  assert.match(reason, /git stash push -u -m "autopilot phase 1" -- \. ":\(exclude\)PROGRESS\.md"/);
  assert.match(reason, /phase 2\/2 「주문」 을 시작한다/);

  const entries = parseProgress(repo.read("PROGRESS.md"));
  assert.equal(entries.get(1).status, "❌");
  assert.equal(entries.get(2).status, "⬜");
  // ⛔ 절 안에 들어가야 한다 — 🔍 절 앞
  const decisions = repo.read("DECISIONS.md");
  const line = decisions.indexOf("phase 1 「회원」 — autopilot 이 ❌ 로 넘김");
  assert.ok(line > decisions.indexOf("## ⛔") && line < decisions.indexOf("## 🔍"), decisions);
});

test("게이트가 ❌ 로 넘긴 phase 는 PROGRESS.md 가 되돌려져도 다시 잡지 않는다", (t) => {
  const repo = started(t);
  for (let i = 0; i < 4; i += 1) repo.run("stop-hook"); // 4번째에 phase 1 ❌
  repo.write("PROGRESS.md", progress({ p1: "🔄 진행중" })); // stash 가 게이트의 표시까지 치운 경우
  assert.match(repo.run("stop-hook").json.reason, /phase 2\/2 「주문」/);
  assert.deepEqual(repo.state().failed, [1]);
});

test("파일이 바뀌고 있으면 진전으로 보지만, phase 턴 상한을 넘으면 ❌", (t) => {
  const repo = started(t);
  for (let i = 1; i <= 6; i += 1) {
    repo.write("work.txt", `step ${i}`);
    const { reason } = repo.run("stop-hook").json;
    assert.match(reason, /진전 없음 0\/3/);
    assert.match(reason, new RegExp(`phase-1 ${i}/6턴`));
  }
  repo.write("work.txt", "step 7");
  assert.match(repo.run("stop-hook").json.reason, /❌ 로 넘겼다 — 6턴 안에 끝나지 않음/);
});

test("phase 가 다 끝나면 ❌ phase 를 마무리 전에 한 번 더 연다 — 또 ❌ 면 마무리로", (t) => {
  const repo = started(t);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "통과", p2: "🔄 진행중" }));
  repo.commit("feat: phase 1: 회원");
  for (let i = 0; i < 3; i += 1) repo.run("stop-hook");
  assert.match(repo.run("stop-hook").json.reason, /phase 2 「주문」 을 ❌ 로 넘겼다.*마무리 전에 ❌ 인 phase 2 「주문」 을 한 번 더 한다/s);
  repo.commit("[개발] 2단계 ❌ - 진전 없음"); // 메인이 변경을 stash 하고 ❌ 를 커밋했다

  assert.match(repo.run("stop-hook").json.reason, /phase 2\/2 「주문」 을 이어서 한다 — ❌ 였던 phase 를 마무리 전에 한 번 더/);
  assert.equal(parseProgress(repo.read("PROGRESS.md")).get(2).status, "🔄");
  assert.match(repo.read("PROGRESS.md"), /- 상태: 🔄 다시 시도 — 처음 ❌: autopilot: 진전 없이 3번 연속 멈춤/);
  assert.deepEqual(repo.state().retried, [2]);
  assert.deepEqual(repo.state().failed, []);

  for (let i = 0; i < 2; i += 1) repo.run("stop-hook"); // 다시 해도 진전이 없다 — 한 번만 다시 연다
  assert.match(repo.run("stop-hook").json.reason, /❌ 로 넘겼다.*phase 가 전부 끝났다 \(✅ 1 · ❌ 1\)/s);
});

test("시작 전에 이미 ❌ 인 phase(지난 run)는 다시 열지 않고 마무리로 간다", (t) => {
  const repo = makeRepo(t);
  repo.write("PROGRESS.md", progress({ p1: "❌ 실패 — 지난 run", p2: "✅ 완료", v2: "통과" }));
  repo.commit("[개발] 2단계 - 주문");
  assert.equal(repo.run("start").code, 0);
  assert.match(repo.run("stop-hook").json.reason, /phase 가 전부 끝났다 \(✅ 1 · ❌ 1\)/);
  assert.equal(parseProgress(repo.read("PROGRESS.md")).get(1).status, "❌");
});

test("사무실: ❌ phase 다시 시도도 새 대화로 넘긴다 (relay 에 '다시 시도')", (t) => {
  const repo = started(t);
  const office = { BASE_OFFICE: "1" };
  repo.run("stop-hook", {}, office); // 게이트를 켠 대화는 넘긴다
  repo.write("PROGRESS.md", progress({ p1: "❌ 실패 — 2라운드 뒤에도 pytest 빨강", p2: "✅ 완료", v2: "기계 ✅" }));
  repo.commit("[개발] 1단계 ❌ - pytest 빨강");
  repo.commit("[개발] 2단계 - 주문");
  assert.equal(repo.run("stop-hook", {}, office).stdout, "", "막지 않는다");
  assert.equal(JSON.parse(repo.read(".claude/autopilot/relay.json")).next, "1단계 회원 다시 시도");
  assert.match(repo.read("PROGRESS.md"), /- 상태: 🔄 다시 시도 — 처음 ❌: 2라운드 뒤에도 pytest 빨강 · /);
});

test("전체 턴 상한을 넘으면 끄고 보고하라고 한다", (t) => {
  const repo = started(t, { env: { AUTOPILOT_TOTAL_TURN_CAP: "2" } });
  repo.run("stop-hook");
  repo.run("stop-hook");
  assert.match(repo.run("stop-hook").json.reason, /\[autopilot 중단\] 총 2턴/);
  assert.equal(repo.state().active, false);
  assert.equal(repo.run("stop-hook").stdout, "");
});

test("PROJECT.md 가 사라지면 끄고 보고하라고 한다", (t) => {
  const repo = started(t);
  repo.remove("PROJECT.md");
  assert.match(repo.run("stop-hook").json.reason, /PROJECT\.md 가 없거나/);
  assert.equal(repo.state().active, false);
});

// ── 마무리 ─────────────────────────────────────────────────

test("phase 가 다 끝나면 마무리(요약 · 최종 검증 · 페이지)를 요구한다", (t) => {
  const repo = started(t);
  finishPhases(repo);
  const { reason } = repo.run("stop-hook").json;
  assert.match(reason, /phase 가 전부 끝났다 \(✅ 2 · ❌ 0\)/);
  assert.match(reason, new RegExp(`무인 실행 결과 — run ${repo.state().runId}`));
});

test("요약에 페이지 줄이 비어 있으면 아직 안 끝났다", (t) => {
  const repo = started(t);
  finishPhases(repo);
  repo.write("DECISIONS.md", DECISIONS + summary(repo.state().runId, { page: "" }));
  repo.commit("docs: 요약");
  const { reason } = repo.run("stop-hook").json;
  assert.match(reason, /`- 페이지:` 줄/);
  assert.doesNotMatch(reason, /최종 검증:` 줄/);
});

test("지난 run 의 요약으로는 끝나지 않는다", (t) => {
  const repo = started(t);
  finishPhases(repo);
  repo.write("DECISIONS.md", DECISIONS + summary("20000101-0000"));
  repo.commit("docs: 옛 요약");
  assert.match(repo.run("stop-hook").json.reason, /무인 실행 결과 — run .*" 절/);
});

test("커밋 안 된 변경이 있으면 끝나지 않는다", (t) => {
  const repo = started(t);
  finishPhases(repo);
  repo.write("DECISIONS.md", DECISIONS + summary(repo.state().runId));
  assert.match(repo.run("stop-hook").json.reason, /커밋 안 된 변경/);
});

test("요약까지 커밋되면 autopilot 을 끄고 멈추게 둔다", (t) => {
  const repo = started(t);
  finishPhases(repo);
  repo.write("DECISIONS.md", DECISIONS + summary(repo.state().runId));
  repo.commit("docs: 무인 실행 결과");
  const r = repo.run("stop-hook");
  assert.equal(r.stdout, "");
  assert.equal(repo.state().active, false);
  assert.equal(repo.state().stage, "done");
});

test("마무리가 상한 안에 안 끝나면 끄고 못 한 것을 보고하라고 한다", (t) => {
  const repo = started(t);
  finishPhases(repo);
  let last;
  for (let i = 0; i < 4; i += 1) {
    repo.write("note.txt", String(i)); // 진전은 있지만 끝나지 않는다
    last = repo.run("stop-hook").json.reason;
  }
  assert.match(last, /마무리 4\/4/);
  repo.write("note.txt", "5");
  assert.match(repo.run("stop-hook").json.reason, /\[autopilot 끝 — 마무리 미완\]/);
  assert.equal(repo.state().active, false);
});

// ── 팀즈 알림 ───────────────────────────────────────────────
// 저장소의 scripts/teams.mjs 를 부른다 — 가짜를 두고 받은 인자를 .claude/autopilot/teams.log 에 적게 한다

const withTeams = (t) => {
  const repo = makeRepo(t);
  mkdirSync(join(repo.dir, "scripts"));
  repo.write(
    "scripts/teams.mjs",
    'import { appendFileSync, mkdirSync } from "node:fs";\n' +
      'const dir = process.env.AUTOPILOT_ROOT + "/.claude/autopilot";\n' +
      "mkdirSync(dir, { recursive: true });\n" +
      'appendFileSync(dir + "/teams.log", JSON.stringify(process.argv.slice(2)) + "\\n");\n',
  );
  repo.commit("feat: phase 1 — 시작 전 커밋은 알리지 않는다");
  assert.equal(repo.run("start").code, 0);
  repo.teams = () => {
    try {
      return repo.read(".claude/autopilot/teams.log").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  };
  return repo;
};

test("팀즈: 새 phase 커밋마다 한 번씩 그 커밋으로 알린다", (t) => {
  const repo = withTeams(t);
  repo.write("PROGRESS.md", progress({ p1: "✅ 완료", v1: "통과" }));
  repo.commit("feat: phase 1: 회원\n\n[v] F1-1 가입\n\n다음: phase 2 주문");
  const sha = repo.git("rev-parse", "HEAD").trim();
  repo.run("stop-hook");
  repo.run("stop-hook");
  assert.deepEqual(repo.teams(), [["phase", sha]]);
  assert.deepEqual(repo.state().notified, [sha]);
});

test("팀즈: '[개발] N단계' 커밋도 알리고, '[수정]' · '[문서]' 커밋은 알리지 않는다", (t) => {
  const repo = withTeams(t);
  repo.commit("[개발] 1단계 - 회원\n\n[v] F1-1 가입");
  const sha = repo.git("rev-parse", "HEAD").trim();
  repo.commit("[수정] 1단계 회귀 - 로그인 버튼");
  repo.commit("[문서] 무인 실행 결과 - run 1");
  repo.run("stop-hook");
  assert.deepEqual(repo.teams(), [["phase", sha]]);
});

test("팀즈: 한 턴에 phase 를 이어 가도 다음 셸 호출에서 알린다 (Stop 훅을 기다리지 않는다)", (t) => {
  const repo = withTeams(t);
  repo.commit("feat: phase 1: 회원\n\n[v] F1-1 가입");
  const sha = repo.git("rev-parse", "HEAD").trim();
  repo.run("pre-tool", { tool_name: "Edit", tool_input: { file_path: join(repo.dir, "a.txt") } });
  assert.deepEqual(repo.teams(), [], "커밋은 셸로 한다 — 편집 호출에서는 git 을 안 본다");
  repo.run("pre-tool", { tool_name: "Bash", tool_input: { command: "git status" } });
  repo.run("pre-tool", { tool_name: "PowerShell", tool_input: { command: "git status" } });
  repo.run("stop-hook");
  assert.deepEqual(repo.teams(), [["phase", sha]]);
  assert.deepEqual(repo.state().notified, [sha]);
});

test("팀즈: off 로 끄면 못 보낸 phase 커밋을 보내고 끈다", (t) => {
  const repo = withTeams(t);
  repo.commit("feat: phase 1: 회원");
  const sha = repo.git("rev-parse", "HEAD").trim();
  repo.run("off");
  assert.deepEqual(repo.teams(), [["phase", sha]]);
  assert.equal(repo.state().active, false);
});

test("팀즈: 게이트가 ❌ 로 넘긴 phase 도 알린다", (t) => {
  const repo = withTeams(t);
  for (let i = 0; i < 4; i += 1) repo.run("stop-hook");
  const [kind, title, body] = repo.teams().at(-1);
  assert.equal(kind, "text");
  assert.match(title, /1단계 - 회원 ❌/);
  assert.match(body, /진전 없이 3번 연속 멈춤/);
});

test("팀즈: 다 끝나면 결과를 한 번 알린다", (t) => {
  const repo = withTeams(t);
  finishPhases(repo);
  repo.write("DECISIONS.md", DECISIONS + summary(repo.state().runId));
  repo.commit("docs: 무인 실행 결과");
  repo.run("stop-hook");
  const sent = repo.teams();
  assert.equal(sent.filter(([kind]) => kind === "phase").length, 2);
  assert.match(sent.at(-1)[1], /무인 개발 끝 — ✅ 2 · ❌ 0/);
});

// ── off · status ──────────────────────────────────────────

test("off 로 끄면 다음 Stop 은 그대로 멈춘다", (t) => {
  const repo = started(t);
  assert.match(repo.run("off").stdout, /autopilot 끔/);
  assert.equal(repo.run("stop-hook").stdout, "");
  assert.match(repo.run("status").stdout, /꺼짐/);
});

test("start 를 다시 부르면 같은 run 을 이어서 한다", (t) => {
  const repo = started(t);
  const { runId } = repo.state();
  repo.run("stop-hook");
  assert.match(repo.run("start").stdout, /이어서 한다/);
  assert.equal(repo.state().runId, runId);
  assert.equal(repo.state().stageTurns, 0);
});

// ── 넘지 않는 선 (PreToolUse) ─────────────────────────────

test("켜져 있으면 push 를 막고 이유를 돌려준다", (t) => {
  const repo = started(t);
  const { json } = repo.run("pre-tool", { tool_name: "Bash", tool_input: { command: "git push -u origin auto/test" } });
  assert.equal(json.hookSpecificOutput.permissionDecision, "deny");
  assert.match(json.hookSpecificOutput.permissionDecisionReason, /git push/);
  assert.equal(repo.run("pre-tool", { tool_name: "Bash", tool_input: { command: "git status" } }).stdout, "");
});

test("막는 명령과 통과시키는 명령", () => {
  const blocked = [
    "git push origin auto/x",
    "cd backend && git push",
    "git merge main",
    "git switch main",
    "git checkout master",
    "gh pr create --fill",
    "./infra/tf.ps1 apply",
    "./infra/.bin/1.9.0/terraform -chdir=infra apply -auto-approve",
    "aws ssm send-command --document-name x",
    "aws s3 sync dist s3://bucket",
    "bash infra/server/deploy.sh",
    "sudo /srv/app/rollback.sh",
  ];
  const allowed = [
    "git status",
    "git commit -m \"docs: git push 는 사람이 한다\"",
    "git switch -c auto/20261003-0100",
    "git stash push -u -m \"autopilot phase 3\"",
    "./infra/.bin/1.9.0/terraform -chdir=infra test",
    "bash -n infra/server/deploy_check.txt",
    "npm run e2e",
  ];
  for (const command of blocked) assert.ok(forbiddenReason(command), `막아야 함: ${command}`);
  for (const command of allowed) assert.equal(forbiddenReason(command), null, `통과해야 함: ${command}`);
});

// ── 읽기 ───────────────────────────────────────────────────

test("PROJECT.md: phase 0 은 빼고 번호순으로", () => {
  const phases = parsePhases("## phase 2: 주문\n## Phase 0: 준비\n## phase 1：회원\n## phase 10: 정산\n");
  assert.deepEqual(
    phases.map((p) => [p.n, p.name]),
    [
      [1, "회원"],
      [2, "주문"],
      [10, "정산"],
    ],
  );
});

test("PROGRESS.md: 옛 양식 '## N 단계' 와 양식 안내 줄도 읽는다", () => {
  const entries = parseProgress(
    "## 1 단계: 회원\n\n- 상태: ✅ 완료\n- 검증: 통과\n\n## phase 2: 주문\n\n- 상태: ⬜ 대기 / 🔄 진행중 / ✅ 완료 / ❌ 실패\n- 검증:\n",
  );
  assert.deepEqual(entries.get(1), { status: "✅", verify: "통과" });
  assert.deepEqual(entries.get(2), { status: "⬜", verify: "" });
});

// ── 잠자기 막기 · StopFailure ─────────────────────────────

test("awake on · off — 켜면 active, 끄면 내려간다 (훅이 다녀가면 seen 이 갱신된다)", (t) => {
  const repo = makeRepo(t);
  repo.run("awake on start");
  const on = repo.awake();
  assert.equal(on.active, true);
  assert.equal(on.why, "start");
  assert.ok(on.seen >= on.since);

  repo.write(".claude/autopilot/awake.json", JSON.stringify({ ...on, seen: 1 }));
  repo.run("pre-tool", { tool_name: "Bash", tool_input: { command: "git status" } });
  assert.ok(repo.awake().seen > 1, "PreToolUse 가 seen 을 갱신해야 한다");

  repo.run("awake off");
  assert.equal(repo.awake().active, false);
});

test("autopilot 이 켜면 잠자기 막기도 켜지고, off · 끝나면 꺼진다", (t) => {
  const repo = started(t);
  assert.equal(repo.awake().active, true);
  repo.run("off");
  assert.equal(repo.awake().active, false);
});

test("요약까지 끝나면 잠자기 막기를 놓는다", (t) => {
  const repo = started(t);
  finishPhases(repo);
  repo.write("DECISIONS.md", DECISIONS + summary(repo.state().runId));
  repo.commit("docs: 무인 실행 결과");
  repo.run("stop-hook");
  assert.equal(repo.state().stage, "done");
  assert.equal(repo.awake().active, false);
});

test("StopFailure — 켜져 있을 때만 멈춘 시각 · 종류를 남기고 status 에 보인다", (t) => {
  const repo = started(t);
  repo.run("stop-failure", { hook_event_name: "StopFailure", error_type: "rate_limit", error_message: "limit" });
  assert.deepEqual(repo.state().failures.map((f) => f.type), ["rate_limit"]);
  assert.match(repo.run("status").stdout, /멈춘 기록.*rate_limit/);

  repo.run("off");
  repo.run("stop-failure", { error_type: "overloaded" });
  assert.equal(repo.state().failures.length, 1, "꺼진 뒤에는 남기지 않는다");
});

test("사용 한도 — 풀리는 시각을 읽어 그 3분 뒤에 다시 이어 가기를 걸고 status 에 보인다", (t) => {
  const repo = started(t);
  repo.run("stop-failure", { error_type: "rate_limit", error_message: "You've hit your session limit · resets 5:50am (Asia/Seoul)" });

  const state = repo.state();
  assert.match(state.resumeAt, / 05:53$/);
  assert.equal(state.resumes.length, 1);
  assert.match(repo.run("status").stdout, /다시 이어 가기 예약: .* 05:53/);
});

test("사용 한도 — 인증 · 결제처럼 시간이 지나도 안 풀리는 오류는 다시 걸지 않고, 하루 10번까지만 건다", (t) => {
  const repo = started(t);
  repo.run("stop-failure", { error_type: "billing_error", error_message: "billing" });
  assert.equal(repo.state().resumeAt, undefined);

  for (let i = 0; i < 11; i++) repo.run("stop-failure", { error_type: "unknown" });
  assert.equal(repo.state().resumes.length, 10);
});

test("resume — 꺼져 있거나 훅이 방금 다녀갔으면(누가 이미 이어 감) 아무것도 띄우지 않는다", (t) => {
  const repo = started(t);
  repo.write(".claude/autopilot/awake.json", JSON.stringify({ active: true, seen: Math.floor(Date.now() / 1000) }));
  repo.run("resume");
  assert.match(repo.read(".claude/autopilot/resume.log"), /누가 이미 이어 가는 중/);
  assert.equal(repo.state().resumedAt, undefined);

  repo.run("off");
  repo.run("resume");
  assert.match(repo.read(".claude/autopilot/resume.log"), /꺼져 있다/);
});

test("resume — 아무도 안 이어 갔으면 Claude 를 띄우고 pid · 로그를 남긴다", (t) => {
  const repo = started(t);
  // 진짜 Claude 대신 node — 모르는 옵션이라 바로 끝난다
  repo.write(".claude/autopilot/state.json", JSON.stringify({ ...repo.state(), claudePath: process.execPath }));
  repo.write(".claude/autopilot/awake.json", JSON.stringify({ active: true, seen: 1 }));
  repo.run("resume");

  const state = repo.state();
  assert.ok(state.resumedAt);
  assert.match(state.resumeLog, /^\.claude\/autopilot\/resume-.*\.log$/);
  assert.match(repo.read(".claude/autopilot/resume.log"), /Claude 를 띄웠다/);

  // 띄운 프로세스가 임시 폴더를 현재 폴더로 물고 있으면 지울 수 없다 — 끝날 때까지 기다린다
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    try {
      process.kill(state.resumePid, 0);
    } catch {
      break;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
});

test("다시 이어 가기 — 시각 읽기와 작업 스케줄러 명령 모양", () => {
  const from = new Date(2026, 9, 5, 4, 28);
  assert.equal(parseReset("resets 5:50am (Asia/Seoul)", from).getHours(), 5);
  assert.equal(parseReset("resets 3am", from).getDate(), 6, "이미 지난 시각이면 다음 날");
  assert.equal(parseReset("resets 11pm", from).getHours(), 23);
  assert.equal(parseReset("no time", from), null);
  assert.equal(resumeTime({}, from).getTime() - from.getTime(), 60 * 60000, "못 읽으면 1시간 뒤");

  const [cmd, args] = scheduleResumeCommand(new Date(2026, 9, 5, 5, 53), "win32", "C:/x/todeul", "C:/node.exe");
  assert.equal(cmd, "powershell.exe");
  const script = args.at(-1);
  assert.match(script, /Register-ScheduledTask -TaskName 'claude-autopilot-todeul'/);
  assert.match(script, /-WakeToRun/);
  assert.match(script, /'2026-10-05T05:53:00'/);
  const inner = Buffer.from(/-EncodedCommand (\S+)'/.exec(script)[1], "base64").toString("utf16le");
  assert.match(inner, /'C:\/node\.exe' '.*autopilot-gate\.mjs' resume$/);
  assert.equal(scheduleResumeCommand(new Date(), "linux"), null, "Windows 만");
});

test("잠자기 막기 명령 — 플랫폼마다 관리자 권한 없이", () => {
  const [win, winArgs] = keepAwakeCommand("win32", "C:/repo/.claude/autopilot/awake.json");
  assert.equal(win, "powershell.exe");
  // 창은 숨기고, 현재 폴더는 홈으로 (프로젝트 폴더를 물면 지울 수 없다)
  assert.match(winArgs.at(-1), /-WindowStyle Hidden -WorkingDirectory \$env:USERPROFILE -PassThru/);
  const script = Buffer.from(winArgs.at(-1).match(/'([A-Za-z0-9+/=]{40,})'/)[1], "base64").toString("utf16le");
  assert.match(script, /SetThreadExecutionState\(\[uint32\]2147483649\)/); // ES_CONTINUOUS | ES_SYSTEM_REQUIRED
  assert.match(script, /SetThreadExecutionState\(\[uint32\]2147483648\)/); // 끝날 때 풀기
  assert.match(script, /-not \$s\.active/);
  assert.match(script, /21600/); // 훅이 6시간 안 오면 끝 — 5시간 사용 한도를 기다리는 동안은 깨어 있게

  const [mac, macArgs] = keepAwakeCommand("darwin", "/r/awake.json");
  assert.equal(mac, "caffeinate");
  assert.match(macArgs.at(-1), /"active":true/);
  assert.equal(keepAwakeCommand("linux", "/r/awake.json")[0], "systemd-inhibit");
  assert.equal(keepAwakeCommand("aix", "/r/awake.json"), null);
});

test("auto-continue — 사용자 설정에 한 줄만 더하고, 깨진 파일은 건드리지 않는다", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "autocontinue-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "settings.json");

  assert.match(autoContinueOn(file), /켰다/); // 없으면 만든다
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
    autoContinueAtUsageLimit: true,
    permissions: { allow: CHAIN_SKILLS },
  });

  // 커맨드 잇기 허용 — "Use skill /autopilot?" 에서 밤새 멈추지 않게. 남의 규칙은 그대로 두고 빠진 것만 더한다
  writeFileSync(
    file,
    JSON.stringify({ model: "opus", permissions: { allow: ["Bash", "Skill(plan)"], deny: ["Bash(rm -rf *)"] } }),
  );
  autoContinueOn(file);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
    model: "opus",
    permissions: {
      allow: ["Bash", "Skill(plan)", ...CHAIN_SKILLS.filter((r) => r !== "Skill(plan)")],
      deny: ["Bash(rm -rf *)"],
    },
    autoContinueAtUsageLimit: true,
  });
  assert.match(autoContinueOn(file), /이미 켜져/);

  writeFileSync(file, "{ 깨진 json");
  assert.match(autoContinueOn(file), /그대로 둔다/);
  assert.equal(readFileSync(file, "utf8"), "{ 깨진 json");
});

test("무인 중 확인 창에서 멈추는 호출은 거부한다 — .claude 편집 · 백그라운드 셸", (t) => {
  const root = join(tmpdir(), "repo"); // Windows · Linux(CI) 둘 다 맞는 절대 경로
  const at = (...parts) => ({ tool_name: "Edit", tool_input: { file_path: join(root, ...parts) } });
  assert.match(unattendedStopReason(at(".claude", "agents", "x.md"), root), /\.claude\/agents\/x\.md/);
  assert.ok(unattendedStopReason({ tool_name: "Write", tool_input: { file_path: ".claude/skills/deploy/SKILL.md" } }, root));
  assert.equal(unattendedStopReason(at("backend", "app", "main.py"), root), null);
  assert.equal(unattendedStopReason(at(".claudeignore"), root), null);
  assert.equal(unattendedStopReason({ tool_name: "Agent", tool_input: { prompt: "x" } }, root), null, "에이전트는 늘 백그라운드다");
  assert.match(unattendedStopReason({ tool_name: "Bash", tool_input: { command: "node scripts/dev.mjs --open", run_in_background: true } }, root), /timeout/);
  assert.ok(unattendedStopReason({ tool_name: "PowerShell", tool_input: { command: "npm run e2e", run_in_background: true } }, root));
  assert.equal(unattendedStopReason({ tool_name: "Bash", tool_input: { command: "node scripts/dev.mjs --open" } }, root), null);

  const repo = started(t);
  const { json } = repo.run("pre-tool", { tool_name: "Edit", tool_input: { file_path: join(repo.dir, ".claude", "agents", "a.md") } });
  assert.equal(json.hookSpecificOutput.permissionDecision, "deny");
  repo.run("off");
  assert.equal(repo.run("pre-tool", { tool_name: "Edit", tool_input: { file_path: join(repo.dir, ".claude", "agents", "a.md") } }).stdout, "", "꺼져 있으면 사람이 고치는 거다");
});

test("무인 중 검사 설정(린트 · CI · Playwright · tsconfig) 편집은 거부한다 — 모듈 줄이 있는 phase 는 둔다", (t) => {
  const root = join(tmpdir(), "repo");
  const at = (...parts) => ({ tool_name: "Edit", tool_input: { file_path: join(root, ...parts) } });
  const projectMd = "# PROJECT\n\n## phase 1: 정리\n\n**모듈**: −upload · −oauth\n\n## phase 2: 주문\n\n**완료 기준**: - [ ] F2-1 ...\n";
  const configs = [[".github", "workflows", "ci.yml"], ["frontend", "eslint.config.js"], ["frontend", "playwright.config.ts"], ["frontend", "vite.config.ts"], ["frontend", "tsconfig.app.json"]];
  for (const parts of configs) assert.match(checkConfigReason(at(...parts), { root, projectMd, phase: 2 }) ?? "", /검사 설정/, parts.join("/"));
  assert.equal(checkConfigReason(at("frontend", "eslint.config.js"), { root, projectMd, phase: 1 }), null, "모듈 레시피가 고친다");
  assert.ok(checkConfigReason(at("frontend", "eslint.config.js"), { root, projectMd }), "마무리(phase 없음)도 거부한다");
  assert.equal(checkConfigReason(at("frontend", "src", "App.tsx"), { root, projectMd, phase: 2 }), null);
  assert.equal(checkConfigReason(at("backend", "pyproject.toml"), { root, projectMd, phase: 2 }), null, "의존성을 더하는 파일이다");
  assert.equal(checkConfigReason({ tool_name: "Read", tool_input: { file_path: join(root, "frontend", "eslint.config.js") } }, { root, projectMd, phase: 2 }), null);

  const repo = started(t);
  const edit = { tool_name: "Edit", tool_input: { file_path: join(repo.dir, "frontend", "eslint.config.js") } };
  assert.equal(repo.run("pre-tool", edit).json.hookSpecificOutput.permissionDecision, "deny");
  repo.run("off");
  assert.equal(repo.run("pre-tool", edit).stdout, "", "꺼져 있으면 사람이 고치는 거다");
});

// ── 하위 에이전트 기다리기 ──────────────────────────────────

const launchLine = (agentId, at, extra = {}) =>
  JSON.stringify({ type: "user", timestamp: at, ...extra, toolUseResult: { isAsync: true, status: "async_launched", agentId } });
const notifyLine = (agentId) =>
  JSON.stringify({
    type: "user",
    message: { role: "user", content: `<task-notification>\n<task-id>${agentId}</task-id>\n<status>completed</status>\n</task-notification>` },
  });

test("pendingAgents: 띄웠는데 완료 알림이 없는 에이전트만 센다", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "transcript-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "t.jsonl");
  const now = Date.parse("2026-11-03T05:00:00Z");
  writeFileSync(
    file,
    [
      launchLine("a1", "2026-11-03T04:50:00Z"),
      launchLine("a2", "2026-11-03T04:55:00Z"),
      notifyLine("a1"),
      launchLine("old", "2026-11-03T04:00:00Z"), // 한 시간 전 — 알림이 끝내 안 온 것으로 본다
      launchLine("side", "2026-11-03T04:58:00Z", { isSidechain: true }), // 하위 에이전트 안의 기록
      "깨진 줄 async_launched",
    ].join("\n"),
  );
  assert.equal(pendingAgents(file, now), 1);
  assert.equal(pendingAgents(join(dir, "없음.jsonl"), now), 0);
});

test("Stop: 에이전트를 기다리는 중이면 막지도 세지도 않는다", (t) => {
  const repo = started(t);
  const transcript = join(repo.dir, "t.jsonl");
  writeFileSync(transcript, launchLine("a1", new Date().toISOString()));
  assert.equal(repo.run("stop-hook", { transcript_path: transcript }).stdout, "");
  assert.equal(repo.state().totalTurns, 0);

  writeFileSync(transcript, [launchLine("a1", new Date().toISOString()), notifyLine("a1")].join("\n"));
  assert.equal(repo.run("stop-hook", { transcript_path: transcript }).json.decision, "block");
  assert.equal(repo.state().totalTurns, 1);
});
