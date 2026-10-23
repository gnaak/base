// scripts/dev.mjs — 빈 포트 고르기 · 패키지가 코드보다 오래됐는지. `node --test scripts/` (CI frontend 잡에서도 돈다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { depsStale, freePort, portBusy } from "./dev.mjs";

const occupy = () =>
  new Promise((done) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => done(server));
  });

test("쓰이고 있는 번호는 건너뛰고 +1 씩 비어 있는 첫 번호를 고른다", async (t) => {
  const server = await occupy();
  t.after(() => server.close());
  const { port } = server.address();

  assert.equal(await portBusy(port), true);
  const next = await freePort(port);
  assert.ok(next > port, `${next} 는 ${port} 보다 커야 한다`);
  assert.equal(await portBusy(next), false);
});

test("avoid 로 준 번호(방금 고른 다른 서버)는 고르지 않는다", async (t) => {
  const server = await occupy();
  t.after(() => server.close());
  const { port } = server.address();

  const first = await freePort(port);
  const second = await freePort(port, [first]);
  assert.notEqual(second, first);
  assert.ok(second > port);
});

test("받아 온 코드의 package-lock.json 이 마지막 설치보다 새것이면 다시 설치한다", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dev-deps-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = (f, sec) => utimesSync(join(dir, f), sec, sec);
  writeFileSync(join(dir, "package.json"), "{}");
  writeFileSync(join(dir, "package-lock.json"), "{}");
  assert.equal(depsStale(dir), true, "한 번도 설치하지 않았다 (node_modules 없음)");

  mkdirSync(join(dir, "node_modules"));
  writeFileSync(join(dir, "node_modules", ".package-lock.json"), "{}");
  at("package.json", 1000);
  at("package-lock.json", 1000);
  at("node_modules/.package-lock.json", 2000);
  assert.equal(depsStale(dir), false, "설치가 더 새것");

  at("package-lock.json", 3000); // git pull 이 lock 을 바꿨다
  assert.equal(depsStale(dir), true);

  at("package-lock.json", 1000);
  at("package.json", 3000); // package.json 만 고쳤다
  assert.equal(depsStale(dir), true);
});
