// scripts/fresh-git.mjs — /start 0 단계의 git 끊기. `node --test scripts/`
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { INIT_MESSAGE, PRIVATE, PRIVATE_INFRA, freshGit } from "./fresh-git.mjs";

// 이 PC 의 전역 git 설정(이름 · 이메일)을 안 보이게 — "처음 쓰는 PC" 를 흉내 낸다
const BARE_ENV = { ...process.env, GIT_CONFIG_GLOBAL: join(tmpdir(), "fresh-git-no-global"), GIT_CONFIG_NOSYSTEM: "1" };

const repo = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fresh-git-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir, env: BARE_ENV, encoding: "utf8" }).trim();
  return { dir, git };
};

const withHistory = (t, commits) => {
  const r = repo(t);
  r.git("init", "-q", "-b", "main");
  r.git("config", "user.name", "template");
  r.git("config", "user.email", "template@example.com");
  for (let i = 0; i < commits; i++) {
    writeFileSync(join(r.dir, `f${i}.txt`), String(i));
    r.git("add", "-A");
    r.git("commit", "-q", "-m", `c${i}`);
  }
  r.git("remote", "add", "origin", "https://github.com/gnaak/base.git");
  return r;
};

test("커밋이 여럿이면 origin 을 떼고 지금 파일 그대로 커밋 하나인 main 이 된다", (t) => {
  const r = withHistory(t, 3);
  writeFileSync(join(r.dir, "local.txt"), "아직 커밋 안 한 파일");

  assert.equal(freshGit({ cwd: r.dir, env: BARE_ENV }).action, "fresh");

  assert.equal(r.git("rev-list", "--count", "HEAD"), "1");
  assert.equal(r.git("log", "-1", "--format=%s"), INIT_MESSAGE);
  assert.equal(r.git("remote"), "");
  assert.equal(r.git("symbolic-ref", "--short", "HEAD"), "main");
  assert.equal(r.git("branch", "--format=%(refname:short)"), "main"); // 임시 브랜치가 남지 않는다
  assert.equal(r.git("status", "--porcelain"), "");
  assert.equal(readFileSync(join(r.dir, "local.txt"), "utf8"), "아직 커밋 안 한 파일");
  assert.deepEqual(r.git("ls-files").split("\n"), [".gitignore", "f0.txt", "f1.txt", "f2.txt", "local.txt"]);
});

test("GitHub 에서 받아온 팀원 폴더는 원격도 기록도 그대로 둔다", (t) => {
  const r = withHistory(t, 3);
  mkdirSync(join(r.dir, ".claude", "autopilot"), { recursive: true });
  writeFileSync(join(r.dir, ".claude", "autopilot", "imported"), '{"repo":"team/app"}');

  assert.equal(freshGit({ cwd: r.dir, env: BARE_ENV }).action, "kept");

  assert.equal(r.git("rev-list", "--count", "HEAD"), "3");
  assert.equal(r.git("remote"), "origin");
});

test("이미 시작한 프로젝트(.gitignore 에 .claude/)는 커밋이 여럿이어도 기록을 끊지 않는다", (t) => {
  const r = withHistory(t, 3);
  writeFileSync(join(r.dir, ".gitignore"), ".env\n.claude/\n");

  assert.equal(freshGit({ cwd: r.dir, env: BARE_ENV }).action, "kept");

  assert.equal(r.git("rev-list", "--count", "HEAD"), "3");
  assert.equal(r.git("remote"), "origin");
});

const writeTemplate = (dir) => {
  for (const [p, body] of [
    ["README.md", "# Base"],
    ["CHANGELOG.md", "# CHANGELOG"],
    ["need.md", "# need"],
    ["docs/img/flow.svg", "<svg/>"],
    ["docs/guides/02-tools.html", "<p>안내</p>"],
    ["tools/office/server.mjs", "// 사무실"],
    ["scripts/office.mjs", "// 사무실 띄우기"],
    ["scripts/office.test.mjs", "// 사무실 테스트 — office.mjs 가 빠지면 같이 빠져야 CI 가 안 깨진다"],
    ["scripts/dev.mjs", "// 개발 서버"],
    [".claude/skills/start/SKILL.md", "내 스킬"],
    [".claude/settings.json", "{}"],
    ["infra/main.tf", "# 테라폼"],
    ["infra/.terraform-version", "1.16.4"],
    ["infra/README.md", "# 인프라"],
    ["infra/bootstrap/main.tf", "# state 버킷"],
    ["infra/tests/deploy_smoke.sh", "# 스모크"],
    ["infra/server/deploy.sh", "# 서버가 돌린다"],
    [".gitignore", ".env\n.claude/settings.local.json"],
  ]) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
};

test("템플릿 문서는 지우고 만드는 도구(.claude/ · 사무실 · 안내 페이지 · infra 설정)는 git 에서만 뺀다 — 파일은 이 PC 에 남는다", (t) => {
  const r = withHistory(t, 2);
  writeTemplate(r.dir);
  r.git("add", "-A");
  r.git("commit", "-q", "-m", "template");

  freshGit({ cwd: r.dir, env: BARE_ENV });

  for (const p of ["README.md", "CHANGELOG.md", "need.md", "docs/img"]) assert.equal(existsSync(join(r.dir, p)), false, p);
  assert.equal(readFileSync(join(r.dir, ".claude/skills/start/SKILL.md"), "utf8"), "내 스킬");
  for (const p of ["tools/office/server.mjs", "scripts/office.mjs", "docs/guides/02-tools.html", "infra/main.tf", "infra/tests/deploy_smoke.sh"]) {
    assert.equal(existsSync(join(r.dir, p)), true, p);
  }
  // 서비스를 돌리는 데 쓰는 개발 서버 스크립트 · 서버가 배포 때 돌리는 infra/server/ 는 남는다
  assert.deepEqual(r.git("ls-files").split("\n"), [".gitignore", "f0.txt", "f1.txt", "infra/server/deploy.sh", "scripts/dev.mjs"]);
  assert.equal(r.git("status", "--porcelain"), "");
  const ignore = readFileSync(join(r.dir, ".gitignore"), "utf8").split("\n");
  assert.deepEqual(ignore.slice(0, 2), [".env", ".claude/settings.local.json"]); // 원래 줄은 그대로
  for (const p of [...PRIVATE, ...PRIVATE_INFRA]) assert.equal(ignore.filter((l) => l === p).length, 1, p);
  // 새 테라폼 파일을 만들어도 git 에 안 잡힌다 (소유자가 apply 하며 만드는 terraform.tfvars · backend.hcl)
  writeFileSync(join(r.dir, "infra/terraform.tfvars"), 'project = "x"');
  writeFileSync(join(r.dir, "infra/backend.hcl"), 'bucket = "x"');
  assert.equal(r.git("status", "--porcelain"), "");
});

test("ZIP 으로 받은 폴더도 같은 정리를 하고, .gitignore 에 이미 있는 줄은 다시 적지 않는다", (t) => {
  const r = repo(t);
  writeTemplate(r.dir);
  writeFileSync(join(r.dir, ".gitignore"), ".env\n.claude/\n");

  freshGit({ cwd: r.dir, env: BARE_ENV });

  assert.deepEqual(r.git("ls-files").split("\n"), [".gitignore", "infra/server/deploy.sh", "scripts/dev.mjs"]);
  const text = readFileSync(join(r.dir, ".gitignore"), "utf8");
  assert.ok(text.startsWith(".env\n.claude/\n"), "원래 줄은 그대로");
  for (const p of [...PRIVATE, ...PRIVATE_INFRA]) assert.equal(text.split("\n").filter((l) => l === p).length, 1, p);
});

test("커밋이 하나뿐인 내 저장소는 문서도 .claude/ 도 건드리지 않는다", (t) => {
  const r = withHistory(t, 0);
  writeTemplate(r.dir);
  r.git("add", "-A");
  r.git("commit", "-q", "-m", "Initial commit");

  assert.equal(freshGit({ cwd: r.dir, env: BARE_ENV }).action, "kept");

  assert.equal(existsSync(join(r.dir, "README.md")), true);
  assert.notEqual(r.git("ls-files", ".claude"), "");
});

test("다른 이름의 브랜치에서 받았어도 main 이 된다", (t) => {
  const r = withHistory(t, 2);
  r.git("branch", "-m", "master");

  freshGit({ cwd: r.dir, env: BARE_ENV });

  assert.equal(r.git("branch", "--format=%(refname:short)"), "main");
});

test("커밋이 하나뿐이면(내 저장소) 원격도 기록도 그대로 둔다", (t) => {
  const r = withHistory(t, 1);

  assert.equal(freshGit({ cwd: r.dir, env: BARE_ENV }).action, "kept");

  assert.equal(r.git("remote"), "origin");
  assert.equal(r.git("log", "-1", "--format=%s"), "c0");
});

test("git 저장소가 아니면 main 으로 만들고, 사용자 이름이 없으면 이 폴더에만 임시 이름을 둔다", (t) => {
  const r = repo(t);
  writeFileSync(join(r.dir, "a.txt"), "a");

  const result = freshGit({ cwd: r.dir, env: BARE_ENV });

  assert.deepEqual(result, { action: "init", tempIdentity: true });
  assert.equal(r.git("symbolic-ref", "--short", "HEAD"), "main");
  assert.equal(r.git("config", "--local", "user.name"), "me");
  assert.equal(r.git("rev-list", "--count", "HEAD"), "1");
});

test("다시 불러도 아무것도 바꾸지 않는다", (t) => {
  const r = withHistory(t, 3);
  freshGit({ cwd: r.dir, env: BARE_ENV });
  const head = r.git("rev-parse", "HEAD");

  assert.equal(freshGit({ cwd: r.dir, env: BARE_ENV }).action, "kept");
  assert.equal(r.git("rev-parse", "HEAD"), head);
});
