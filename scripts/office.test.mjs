import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { beforeBoot, refreshable, startupEntry, untar } from "./office.mjs";

// tar 한 덩어리: 512 머리(이름 0 · 크기 124 · 종류 156 · 앞이름 345) + 512 단위로 채운 내용
const entry = (name, body = "", type = "0", prefix = "") => {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, "utf8");
  h.write(Buffer.byteLength(body).toString(8).padStart(11, "0"), 124, "ascii");
  h.write(type, 156, "ascii");
  if (prefix) h.write(prefix, 345, 155, "utf8");
  const data = Buffer.alloc(Math.ceil(Buffer.byteLength(body) / 512) * 512);
  data.write(body, "utf8");
  return Buffer.concat([h, data]);
};
const pax = (path) => {
  const rec = (n) => `${n} path=${path}\n`;
  let n = Buffer.byteLength(rec(0));
  while (Buffer.byteLength(rec(n)) !== n) n = Buffer.byteLength(rec(n));
  return entry("PaxHeader", rec(n), "x");
};

test("새 단장할 파일 — 사무실 · 직원 · 이 스크립트만, 받은 폴더 잠금 · 프로젝트 코드는 아니다", () => {
  for (const ok of ["tools/office/server.mjs", "tools/office/public/office.js", ".claude/agents/plan/cs-writer.md", ".claude/hooks/lock.mjs", ".claude/README.md", "scripts/office.mjs", "scripts/dev.mjs"]) {
    assert.equal(refreshable(ok), true, ok);
  }
  for (const no of [".claude/hooks/lock.json", ".claude/settings.json", "CLAUDE.md", "backend/app/main.py", "scripts/teams.mjs", "tools/office/../../CLAUDE.md", "tools/officeX/a.js"]) {
    assert.equal(refreshable(no), false, no);
  }
});

test("압축본 풀기 — 고른 파일만, 앞이름(prefix) · 긴 이름(pax) 도", () => {
  const root = mkdtempSync(join(tmpdir(), "refresh-"));
  const long = `.claude/skills/${"a".repeat(90)}/${"b".repeat(40)}.md`;
  const gz = gzipSync(Buffer.concat([
    entry("pax_global_header", "52 comment=0123456789abcdef0123456789abcdef01234567\n", "g"),
    entry("tools/office/", "", "5"),
    entry("tools/office/staff.json", '{"staff":[]}'),
    entry("server.mjs", "// 새 서버", "0", "tools/office"),
    pax(long),
    entry(long.slice(0, 99), "긴 이름"),
    entry(".claude/hooks/lock.json", '{"locked":true}'),
    entry("backend/app/main.py", "print(1)"),
    Buffer.alloc(1024),
  ]));
  const written = untar(gz, root, refreshable);
  assert.deepEqual(written.sort(), [long, "tools/office/server.mjs", "tools/office/staff.json"].sort());
  assert.equal(readFileSync(join(root, "tools/office/server.mjs"), "utf8"), "// 새 서버");
  assert.equal(readFileSync(join(root, ...long.split("/")), "utf8"), "긴 이름");
  assert.ok(!existsSync(join(root, ".claude/hooks/lock.json")), "받은 폴더 잠금은 다시 들어오지 않는다");
  assert.ok(!existsSync(join(root, "backend")));
});

const HOUR = 3_600_000;

test("켜기 전 기록 — PC 를 켠 것보다 앞이면 버리고, 켠 뒤면 둔다", () => {
  const now = Date.UTC(2026, 9, 21, 9);
  const up = 2 * 3600; // 두 시간 전에 켰다
  const at = (ms) => ({ startedAt: new Date(now - ms).toISOString() });
  assert.equal(beforeBoot(at(5 * HOUR), now, up), true); // 어제 켠 사무실
  assert.equal(beforeBoot(at(1 * HOUR), now, up), false); // 오늘 켠 사무실
  assert.equal(beforeBoot(at(2 * HOUR + 5 * 60_000), now, up), false); // 켜진 직후 시계가 맞춰지며 몇 분 앞으로 보여도 둔다
  assert.equal(beforeBoot({}, now, up), true);
  assert.equal(beforeBoot(null, now, up), true);
});

test("Windows — 시작프로그램 폴더에 창 없이 켜는 .vbs (UTF-16 · 한글 폴더)", () => {
  const root = "C:\\Users\\김\\Desktop\\습관정원";
  const e = startupEntry(root, { platform: "win32", node: "C:\\Program Files\\nodejs\\node.exe", appData: "C:\\Users\\김\\AppData\\Roaming" });
  assert.match(e.path, /Microsoft[\\/]Windows[\\/]Start Menu[\\/]Programs[\\/]Startup[\\/]개미AI 사무실 - 습관정원\.vbs$/);
  assert.equal(e.encoding, "utf16le");
  assert.ok(e.content.startsWith("\ufeff"));
  assert.ok(e.content.includes('Run """C:\\Program Files\\nodejs\\node.exe"" ""C:\\Users\\김\\Desktop\\습관정원'), "따옴표 두 겹으로 공백 있는 경로를 감싼다");
  assert.ok(e.content.includes('office.mjs""", 0, False'), "창 없이(0) · 기다리지 않고");
});

test("Mac — LaunchAgents plist, 폴더마다 다른 이름 · 경로의 & 는 풀어 쓴다", () => {
  const a = startupEntry("/Users/kim/Desktop/R&D", { platform: "darwin", node: "/opt/homebrew/bin/node", home: "/Users/kim" });
  const b = startupEntry("/Users/kim/Desktop/other", { platform: "darwin", node: "/opt/homebrew/bin/node", home: "/Users/kim" });
  assert.match(a.path, /^\/Users\/kim\/Library\/LaunchAgents\/kr\.antai\.office\.[0-9a-f]{10}\.plist$/);
  assert.notEqual(a.path, b.path);
  assert.ok(a.content.includes("<string>/Users/kim/Desktop/R&amp;D/scripts/office.mjs</string>"));
  assert.ok(a.content.includes("<key>RunAtLoad</key><true/>"));
  assert.ok(a.content.includes("<string>/opt/homebrew/bin:"), "node 가 있는 폴더를 PATH 앞에");
});

test("그 밖의 운영체제는 등록하지 않는다", () => {
  assert.equal(startupEntry("/home/kim/x", { platform: "linux" }), null);
});
