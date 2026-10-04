#!/usr/bin/env node
// 막 받은 템플릿의 git 기록을 끊고 새로 시작한다 — /start 0 단계.
//
//   node scripts/fresh-git.mjs
//
// | 지금                                   | 하는 일                                                       |
// | git 저장소가 아니다 (ZIP 으로 받음)     | git init (main) → 첫 커밋                                     |
// | 커밋이 하나뿐 ("Use this template")     | 그대로 — 원격은 이미 내 저장소다                              |
// | 커밋이 여럿 (base 를 그대로 받음)       | origin 을 떼고, 지금 파일 그대로 첫 커밋 하나만 남긴 main 으로 |
//
// 명령 하나로 끝내는 이유: git remote · git branch 를 하나씩 부르면 새로 받은 폴더(아직 신뢰 전)에서 확인 창이 뜬다.
// 임시 브랜치를 만들지 않는다 — 지금 파일로 부모 없는 커밋을 만들고(commit-tree) 지금 브랜치를 거기로 옮긴다(reset --soft).
// 옛 기록은 지우지 않는다 (어느 브랜치에서도 닿지 않게 될 뿐, `rm -rf .git` 없이).
// git 사용자 이름 · 이메일이 비어 있으면(처음 쓰는 PC) 이 폴더에만 임시로 `me` · `me@localhost` 를 둔다.

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const INIT_MESSAGE = "init: base 템플릿에서 시작";

/**
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, message?: string }} [options]
 * @returns {{ action: "init" | "kept" | "fresh", tempIdentity: boolean }}
 */
export const freshGit = ({ cwd = process.cwd(), env = process.env, message = INIT_MESSAGE } = {}) => {
  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const tryGit = (...args) => {
    try {
      return git(...args);
    } catch {
      return null;
    }
  };

  const ensureIdentity = () => {
    let temp = false;
    if (!tryGit("config", "user.name")) {
      git("config", "user.name", "me");
      temp = true;
    }
    if (!tryGit("config", "user.email")) {
      git("config", "user.email", "me@localhost");
      temp = true;
    }
    return temp;
  };

  if (tryGit("rev-parse", "--is-inside-work-tree") !== "true") {
    git("init", "-b", "main");
    const tempIdentity = ensureIdentity();
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return { action: "init", tempIdentity };
  }

  if (Number(tryGit("rev-list", "--count", "HEAD") ?? 0) <= 1) return { action: "kept", tempIdentity: false };

  if (git("remote").split("\n").includes("origin")) git("remote", "remove", "origin");
  const tempIdentity = ensureIdentity();
  git("add", "-A");
  const commit = git("commit-tree", git("write-tree"), "-m", message);
  git("reset", "-q", "--soft", commit);
  if (git("symbolic-ref", "--short", "HEAD") !== "main") git("branch", "-m", "main");
  return { action: "fresh", tempIdentity };
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { action, tempIdentity } = freshGit();
  const text = {
    init: "git 저장소를 새로 만들고 첫 커밋을 했어요 (main)",
    kept: "이미 내 저장소예요 (커밋 하나) — 그대로 둘게요",
    fresh: "템플릿 기록과 원격(origin)을 떼고 새로 시작했어요 (main · 커밋 하나)",
  }[action];
  console.log(text);
  if (tempIdentity) console.log("git 사용자 이름이 없어서 이 폴더에만 임시로 me · me@localhost 를 넣었어요");
}
