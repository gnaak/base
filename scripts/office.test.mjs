import { strict as assert } from "node:assert";
import { test } from "node:test";
import { beforeBoot, startupEntry } from "./office.mjs";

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
