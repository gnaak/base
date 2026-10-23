// scripts/dev.mjs — 빈 포트 고르기 · 패키지가 코드보다 오래됐는지. `node --test scripts/` (CI frontend 잡에서도 돈다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { addEnvKeys, dbSlug, depsStale, freePort, missingSettings, portBusy } from "./dev.mjs";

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

test("받아 온 프로젝트의 DB 이름 뿌리는 e2e/env.ts 의 db_{slug}_e2e 에서", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dev-slug-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(dbSlug(dir), "", "파일이 없으면 빈 값 (/start 에 넘긴다)");
  mkdirSync(join(dir, "frontend", "e2e"), { recursive: true });
  writeFileSync(join(dir, "frontend", "e2e", "env.ts"), 'export const E2E_DB = process.env.E2E_DB ?? "db_my_shop_e2e";\n');
  assert.equal(dbSlug(dir), "my_shop");
});

test("설정 검사 오류(pydantic)에서 없다고 짚은 이름을 뽑는다", () => {
  const out = [
    "pydantic_core._pydantic_core.ValidationError: 2 validation errors for RawEnv",
    "prod_redis_port",
    "  Field required [type=missing, input_value={}, input_type=dict]",
    "    For further information visit https://errors.pydantic.dev/2.13/v/missing",
    "new_secret_key\r",
    "  Field required [type=missing, input_value={}, input_type=dict]",
    "local_mysql_port",
    "  Input should be a valid integer [type=int_parsing]",
  ].join("\n");
  assert.deepEqual(missingSettings(out), ["prod_redis_port", "new_secret_key"], "형식이 틀린 것(local_mysql_port)은 아니다");
  assert.deepEqual(missingSettings("Table 'db.tb' doesn't exist"), []);
});

test("없다고 짚은 설정만 .env.example 의 줄로 .env 에 더한다 (기본값이 있는 다른 설정 · 있는 값은 그대로)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dev-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".env.example"), "# prod_redis_port=주석\nlocal_mysql_db=db_example\nprod_redis_port=6379\ntryon_provider=mock\n");
  writeFileSync(join(dir, ".env"), "local_mysql_db=db_mine\r\nJWT_SECRET=s3cret\r\n");

  assert.deepEqual(addEnvKeys(dir, ["prod_redis_port", "jwt_secret", "not_in_example"]), ["prod_redis_port"]);
  const env = readFileSync(join(dir, ".env"), "utf8");
  assert.match(env, /local_mysql_db=db_mine/, "있는 값은 그대로");
  assert.match(env, /\nprod_redis_port=6379\n$/);
  assert.doesNotMatch(env, /tryon_provider/, "짚지 않은 설정은 더하지 않는다 (예시 값이 기본값과 다를 수 있다)");
  assert.deepEqual(addEnvKeys(dir, ["prod_redis_port"]), [], "두 번째는 더할 게 없다");

  rmSync(join(dir, ".env"));
  assert.deepEqual(addEnvKeys(dir, ["prod_redis_port"]), [], ".env 가 없으면 만들지 않는다 (그건 /start)");
});
