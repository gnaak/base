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

import { parsePhaseCommit, phaseCard, planInfo, planStages, webhookUrl } from "./teams.mjs";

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

test("제목에 ❌ 가 있으면 실패 카드", () => {
  const info = parsePhaseCommit("docs: phase 3 ❌: 결제 키 없음", "[ ] F3-1 결제");
  assert.equal(info.failed, true);
  const lines = texts(phaseCard(info, "demo"));
  assert.match(lines[1], /demo · ❌ 실패 · 완료 기준 0\/1/);
  assert.equal(lines[2], "⬜ F3-1 결제");
});

test("phase 카드 — 제목 · 요약 줄 · ✅/⬜ 줄 · 다음", () => {
  const card = phaseCard(parsePhaseCommit("feat: phase 1: 회원", "[v] F1-1 가입\n[ ] F1-2 탈퇴\n다음: phase 2 주문"), "demo");
  assert.equal(card.type, "message");
  assert.equal(card.attachments[0].contentType, "application/vnd.microsoft.card.adaptive");
  assert.deepEqual(texts(card), ["phase 1: 회원", "demo · ✅ 완료 · 완료 기준 1/2", "✅ F1-1 가입", "⬜ F1-2 탈퇴", "다음: phase 2 주문"]);
});

test("기획 단계 — PRD/ 파일이 있는 데까지 끝난 것", (t) => {
  const root = tempDir(t);
  assert.equal(planInfo(planStages(root)).title, "기획: 시작");

  mkdirSync(join(root, "PRD", "01_research"), { recursive: true });
  writeFileSync(join(root, "PRD", "00_brief.md"), "");
  for (const topic of ["competitors", "ux", "design"]) writeFileSync(join(root, "PRD", "01_research", `${topic}.md`), "");
  writeFileSync(join(root, "PRD", "01_research", "notes.md"), ""); // 주제 밖 파일은 세지 않는다
  const info = planInfo(planStages(root), "경쟁 7곳");
  assert.equal(info.title, "기획: 리서치 - 경쟁 7곳");
  assert.deepEqual(info.done, ["브리프", "리서치 3/5"]);
  assert.equal(info.next, "PRD");

  for (const f of ["02_PRD.md", "03_PAGE.md", "04_DESIGN.md"]) writeFileSync(join(root, "PRD", f), "");
  writeFileSync(join(root, "PROJECT.md"), "");
  writeFileSync(join(root, "DECISIONS.md"), "");
  const done = planInfo(planStages(root));
  assert.equal(done.todo.length, 0);
  assert.equal(done.next, "개발 (/autopilot)");
  assert.match(texts(phaseCard(done, "demo"))[1], /기획 6\/6/);
});

test("주소 — 환경변수가 먼저, 없으면 backend/.env 의 teams_webhook_url (따옴표 벗김)", (t) => {
  const root = tempDir(t);
  assert.equal(webhookUrl(root, {}), "");
  mkdirSync(join(root, "backend"));
  writeFileSync(join(root, "backend", ".env"), "jwt_secret=x\r\nteams_webhook_url='https://a.example/hook?sig=1=2'\r\n");
  assert.equal(webhookUrl(root, {}), "https://a.example/hook?sig=1=2");
  assert.equal(webhookUrl(root, { TEAMS_WEBHOOK_URL: "https://b.example" }), "https://b.example");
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
  assert.deepEqual(texts(received[0].body), ["무인 개발 끝", "✅ 2 · ❌ 0"]);

  status = 500;
  await assert.rejects(run(process.execPath, [SCRIPT, "text", "x"], { env }), (e) => e.code === 2);
});
