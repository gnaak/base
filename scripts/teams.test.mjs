// teams.mjs 테스트 — `node --test scripts/teams.test.mjs`
//
// 카드 모양은 함수로, 보내기는 진짜 프로세스로 띄워 로컬 HTTP 서버가 받게 해서 본다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

import {
  commitCard,
  isPhaseSubject,
  parsePhaseCommit,
  parseReflog,
  pendingCommits,
  phaseCard,
  planCard,
  planStages,
  retryCard,
  serviceName,
  webhookUrl,
} from "./teams.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "teams.mjs");
const run = promisify(execFile);

const tempDir = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "teams-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const texts = (payload) => payload.attachments[0].content.body.map((b) => b.text);

test("phase 커밋 본문 — [v] 는 끝난 것, [ ] 는 남은 것, 다음: 은 다음 phase", () => {
  const info = parsePhaseCommit(
    "feat: phase 2: 예약",
    "[v] F2-1 빈 시간대만 고른다\n[x] F2-2 확인 메일\n[ ] F2-3 노쇼 3회 차단 (테스트 없음)\n\n다음: phase 3 결제\n\nCo-Authored-By: x",
  );
  assert.equal(info.title, "phase 2: 예약");
  assert.deepEqual(info.done, ["F2-1 빈 시간대만 고른다", "F2-2 확인 메일"]);
  assert.deepEqual(info.todo, ["F2-3 노쇼 3회 차단 (테스트 없음)"]);
  assert.equal(info.next, "phase 3 결제");
  assert.equal(info.failed, false);
});

test("단계 커밋 '[개발] N단계 - 이름' — 태그를 떼고 제목으로", () => {
  assert.equal(parsePhaseCommit("[개발] 2단계 - 예약", "[v] F2-1 빈 시간대").title, "2단계 - 예약");
  const failed = parsePhaseCommit("[개발] 3단계 ❌ - 결제 키 없음", "[ ] F3-1 결제");
  assert.equal(failed.title, "3단계 ❌ - 결제 키 없음");
  assert.equal(failed.failed, true);
});

test("reflog — 이 PC 에서 만든 커밋만 local (pull · rebase · reset 은 아님)", () => {
  const out = ["c3\x1fcommit: [수정] 표 - 빈 줄", "b2\x1fpull: Fast-forward", "a1\x1fcommit (amend): [문서] x", "z0\x1frebase (pick): y", "y9\x1freset: moving to HEAD~1"].join("\n");
  assert.deepEqual(
    parseReflog(out).map((e) => [e.sha, e.local]),
    [["c3", true], ["b2", false], ["a1", true], ["z0", false], ["y9", false]],
  );
});

test("새 커밋 — 처음엔 기준만 잡고, 그 뒤엔 안 보낸 이 PC 커밋만 오래된 것부터", () => {
  const first = pendingCommits(parseReflog("a1\x1fcommit: 옛것\nb0\x1fpull: Fast-forward"), null);
  assert.deepEqual(first.shas, []);
  assert.deepEqual(first.state.sent, ["a1"]);

  const later = pendingCommits(
    parseReflog(["d4\x1fcommit: 둘째", "c3\x1fcommit: 첫째", "x9\x1fpull: Fast-forward", "a1\x1fcommit: 옛것"].join("\n")),
    first.state,
  );
  assert.deepEqual(later.shas, ["c3", "d4"]);
});

test("일반 커밋 카드 — 제목 그대로 · 본문 줄 · Co-Authored-By 는 뺀다", () => {
  const lines = texts(commitCard("[수정] 디자인 - 표 빈 줄", "짧은 표 아래 빈 줄을 없앴다\n\n- rowCount 는 빈 데이터 때만\n\nCo-Authored-By: x <y>", "demo"));
  assert.deepEqual(lines, ["[**demo**]", "[수정] 디자인 - 표 빈 줄", "짧은 표 아래 빈 줄을 없앴다", "- rowCount 는 빈 데이터 때만"]);
  assert.equal(isPhaseSubject("[수정] 디자인 - 표 빈 줄"), false);
  assert.equal(isPhaseSubject("[개발] 2단계 - 예약"), true);
  assert.equal(isPhaseSubject("feat: phase 2: 예약"), true);
});

test("제목에 ❌ 가 있으면 실패 카드", () => {
  const info = parsePhaseCommit("docs: phase 3 ❌: 결제 키 없음", "[ ] F3-1 결제");
  assert.equal(info.failed, true);
  const lines = texts(phaseCard(info, "demo"));
  assert.deepEqual(lines.slice(0, 4), ["[**demo**]", "phase 3 ❌: 결제 키 없음", "❌ 실패 · 완료 기준 0/1", "⬜ F3-1 결제"]);
});

test("phase 카드 — 제목 · 요약 줄 · ✅/⬜ 줄 · 다음", () => {
  const card = phaseCard(parsePhaseCommit("feat: phase 1: 회원", "[v] F1-1 가입\n[ ] F1-2 탈퇴\n다음: phase 2 주문"), "demo");
  assert.equal(card.type, "message");
  assert.equal(card.attachments[0].contentType, "application/vnd.microsoft.card.adaptive");
  assert.deepEqual(texts(card), ["[**demo**]", "phase 1: 회원", "✅ 완료 · 완료 기준 1/2", "✅ F1-1 가입", "⬜ F1-2 탈퇴", "다음: phase 2 주문"]);
});

test("기획 카드 — PRD/ 파일이 있는 데까지 끝난 것을 막대 한 줄로", (t) => {
  const root = tempDir(t);
  const steps = (marks) => ["브리프", "리서치", "PRD", "페이지 맵", "디자인", "개발 계획"].map((n, i) => `${marks[i] ? "✅" : "⬜"} ${n}`).join("   ");
  assert.deepEqual(texts(planCard(planStages(root), "demo")), ["[**demo**]", "기획 시작 (기획 0/6)", steps([]), "다음: 브리프"]);

  mkdirSync(join(root, "PRD", "01_research"), { recursive: true });
  writeFileSync(join(root, "PRD", "00_brief.md"), "");
  writeFileSync(join(root, "PRD", "01_research", "notes.md"), ""); // 주제 밖 파일은 리서치로 치지 않는다
  assert.deepEqual(texts(planCard(planStages(root), "demo", "웹 카운터 한 페이지")), [
    "[**demo**]",
    "브리프 (기획 1/6)",
    "웹 카운터 한 페이지",
    steps([1]),
    "다음: 리서치",
  ]);

  writeFileSync(join(root, "PRD", "01_research", "competitors.md"), "");
  const research = texts(planCard(planStages(root), "demo", "경쟁 7곳 | PG 심사 2–4주"));
  assert.deepEqual(research.slice(1, 4), ["리서치 (기획 2/6)", "• 경쟁 7곳", "• PG 심사 2–4주"]);

  for (const f of ["02_PRD.md", "03_PAGE.md", "04_DESIGN.md"]) writeFileSync(join(root, "PRD", f), "");
  writeFileSync(join(root, "PROJECT.md"), "");
  writeFileSync(join(root, "DECISIONS.md"), "");
  const lines = texts(planCard(planStages(root), "demo"));
  assert.equal(lines[1], "개발 계획 (기획 6/6)");
  assert.equal(lines.at(-1), "다음: 개발 (/autopilot)");
});

test("다시 쓰기 카드 — 단계 · 고칠 것 개수 · 이유 줄 · 덧붙임", (t) => {
  const root = tempDir(t);
  mkdirSync(join(root, "PRD"));
  writeFileSync(join(root, "PRD", "00_brief.md"), "# 브리프: 카운터\n");
  writeFileSync(join(root, "PRD", "02_PRD.md"), "");
  const lines = texts(retryCard(planStages(root), serviceName(root), "PRD", "1/1", "F5-2 화면 크기 없음 | U5 미완성 문장", "U6 브리프와 다름"));
  assert.deepEqual(lines, [
    "[**카운터**]",
    "PRD 다시 쓰기 1/1 (기획 3/6)",
    "고칠 것 2개",
    "• F5-2 화면 크기 없음",
    "• U5 미완성 문장",
    "권고 1개",
    "• U6 브리프와 다름",
    "한 번 다시 쓰고 다음 단계로 가요",
  ]);
});

test("주소 — 환경변수 → backend/.env → 이 PC 기본값 순 (따옴표 벗김), 환경변수가 빈 값이면 끔", (t) => {
  const root = tempDir(t);
  const pc = join(root, "pc.env");
  assert.equal(webhookUrl(root, { BASE_PC_ENV: pc }), "");

  writeFileSync(pc, "local_mysql_user=root\nteams_webhook_url=https://pc.example/hook\n");
  assert.equal(webhookUrl(root, { BASE_PC_ENV: pc }), "https://pc.example/hook", "프로젝트에 없으면 PC 기본값");

  mkdirSync(join(root, "backend"));
  writeFileSync(join(root, "backend", ".env"), "jwt_secret=x\r\nteams_webhook_url=\r\n");
  assert.equal(webhookUrl(root, { BASE_PC_ENV: pc }), "https://pc.example/hook", "빈 줄은 없는 것으로");

  writeFileSync(join(root, "backend", ".env"), "jwt_secret=x\r\nteams_webhook_url='https://a.example/hook?sig=1=2'\r\n");
  assert.equal(webhookUrl(root, { BASE_PC_ENV: pc }), "https://a.example/hook?sig=1=2");
  assert.equal(webhookUrl(root, { BASE_PC_ENV: pc, TEAMS_WEBHOOK_URL: "https://b.example" }), "https://b.example");
  assert.equal(webhookUrl(root, { BASE_PC_ENV: pc, TEAMS_WEBHOOK_URL: "" }), "");
});

test("주소가 없으면 아무것도 안 하고 0 으로 끝난다", async (t) => {
  const root = tempDir(t);
  const r = await run(process.execPath, [SCRIPT, "text", "제목"], {
    env: { ...process.env, AUTOPILOT_ROOT: root, TEAMS_WEBHOOK_URL: "" },
  });
  assert.equal(r.stdout, "");
});

test("status — 주소가 있는지만 찍고 값은 찍지 않는다", async (t) => {
  const root = tempDir(t);
  const status = (url) =>
    run(process.execPath, [SCRIPT, "status"], { env: { ...process.env, AUTOPILOT_ROOT: root, TEAMS_WEBHOOK_URL: url } });
  assert.equal((await status("")).stdout.trim(), "없음");
  const r = await status("https://a.example/hook?sig=secret");
  assert.equal(r.stdout.trim(), "있음");
  assert.doesNotMatch(r.stdout, /secret/);
});

test("commits — 처음엔 기준만, 새 커밋은 한 번씩, phase 로 다시 불러도 두 번 안 보낸다", async (t) => {
  const received = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push(JSON.parse(body));
      res.writeHead(202).end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const root = tempDir(t);
  const git = (...args) =>
    run("git", args, { cwd: root, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  await git("init", "-q", "-b", "main");
  await git("commit", "-q", "--allow-empty", "-m", "[시작] base 템플릿에서 시작");
  const env = { ...process.env, AUTOPILOT_ROOT: root, TEAMS_WEBHOOK_URL: `http://127.0.0.1:${server.address().port}/hook` };
  const commits = () => run(process.execPath, [SCRIPT, "commits"], { env });

  await commits();
  assert.equal(received.length, 0, "처음엔 기준만 잡는다");

  await git("commit", "-q", "--allow-empty", "-m", "[수정] 표 - 빈 줄\n\n짧은 표 아래 빈 줄을 없앴다");
  await commits();
  await commits();
  assert.equal(received.length, 1);
  assert.deepEqual(texts(received[0]).slice(1), ["[수정] 표 - 빈 줄", "짧은 표 아래 빈 줄을 없앴다"]);

  await git("commit", "-q", "--allow-empty", "-m", "[개발] 2단계 - 예약\n\n[v] F2-1 빈 시간대");
  await commits();
  await run(process.execPath, [SCRIPT, "phase", "HEAD"], { env }); // 게이트가 같은 커밋을 불러도
  assert.equal(received.length, 2);
  assert.match(texts(received[1])[2], /완료 기준 1\/1/);
});

test("to — 이름 붙은 받는 사람 주소로만 글 카드, 주소가 없으면 1 · list 는 이름만", async (t) => {
  const received = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ path: req.url, body: JSON.parse(body) });
      res.writeHead(202).end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const root = tempDir(t);
  mkdirSync(join(root, "backend"));
  writeFileSync(join(root, "backend", ".env"), `teams_webhook_url=${base}/teams\nplanner_webhook_url=${base}/secret-path\nplanner_webhook_label=기획자\nempty_webhook_url=\n`);
  const env = { ...process.env, AUTOPILOT_ROOT: root, BASE_PC_ENV: join(root, "none.env") };
  delete env.TEAMS_WEBHOOK_URL;

  const listed = await run(process.execPath, [SCRIPT, "list"], { env });
  assert.equal(listed.stdout.trim(), "planner · 기획자");
  assert.doesNotMatch(listed.stdout, /secret-path/);

  const r = await run(process.execPath, [SCRIPT, "to", "planner", "기획서 공유", "화면 허브 정리했어요\n\n링크: https://example.com/plan"], { env });
  assert.equal(r.stdout.trim(), "보냄");
  assert.equal(received.length, 1);
  assert.equal(received[0].path, "/secret-path", "기본 팀즈 주소가 아니라 그 사람 주소로");
  assert.deepEqual(texts(received[0].body).slice(1), ["기획서 공유", "화면 허브 정리했어요", "링크: https://example.com/plan"]);

  await assert.rejects(run(process.execPath, [SCRIPT, "to", "nobody", "x"], { env }), (e) => e.code === 1 && /nobody_webhook_url/.test(e.stdout));
  assert.equal(received.length, 1);
});

test("주소가 있으면 카드를 POST 하고, 받는 쪽이 실패하면 2 로 끝난다", async (t) => {
  const received = [];
  let status = 202;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ type: req.headers["content-type"], body: JSON.parse(body) });
      res.writeHead(status).end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const env = { ...process.env, AUTOPILOT_ROOT: tempDir(t), TEAMS_WEBHOOK_URL: `http://127.0.0.1:${server.address().port}/hook` };

  await run(process.execPath, [SCRIPT, "text", "무인 개발 끝", "✅ 2 · ❌ 0"], { env });
  assert.equal(received.length, 1);
  assert.equal(received[0].type, "application/json");
  assert.deepEqual(texts(received[0].body).slice(1), ["무인 개발 끝", "✅ 2 · ❌ 0"]);

  status = 500;
  await assert.rejects(run(process.execPath, [SCRIPT, "text", "x"], { env }), (e) => e.code === 2);
});
