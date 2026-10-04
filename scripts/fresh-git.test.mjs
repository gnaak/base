// scripts/fresh-git.mjs — /start 0 단계의 git 끊기. `node --test scripts/`
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { INIT_MESSAGE, freshGit } from "./fresh-git.mjs";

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
  assert.equal(r.git("ls-files").split("\n").length, 4);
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
