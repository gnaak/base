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
//
// 첫 커밋을 새로 만들 때(init · fresh) 템플릿 정리도 같이 한다:
// - 템플릿 문서(소개 README · CHANGELOG · need.md · README 그림)는 지운다 — 새 프로젝트의 것이 아니다
// - 만드는 데만 쓰는 도구(PRIVATE — `.claude/` 스킬 · 직원 · 훅, 사무실 `tools/office/` · `scripts/office.mjs`, base 안내 페이지 `docs/guides/`)는
//   .gitignore 에 넣고 git 에서만 뺀다 — 새 저장소로 새지 않게. 서비스가 돌아가는 데 필요한 것(앱 · infra · deploy · `scripts/dev.mjs`)은 남긴다.
//   파일은 그대로라 이 PC 에서는 그대로 돈다 (Claude Code 는 디스크를 읽지 git 을 보지 않는다). 다른 PC 에서는 설치 줄이 건물 템플릿에서 입힌다
// "Use this template" 저장소(kept)는 첫 커밋에 이미 들어 있어 여기서 빼도 기록에 남는다 — 건드리지 않는다.
// 이미 시작한 프로젝트도 그대로 둔다(kept) — GitHub 에서 받아온 팀원 폴더(.claude/autopilot/imported) 거나 `.claude/` 를 git 에서 뺀
// 저장소면 원격 · 기록이 같이 일하는 사람들 것이다. 템플릿(base)은 .claude 를 추적하니 .gitignore 에 `.claude/` 가 없다.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const INIT_MESSAGE = "[시작] base 템플릿에서 시작";
export const TEMPLATE_ONLY = ["README.md", "CHANGELOG.md", "need.md", "docs/img"];
export const PRIVATE_DIR = ".claude/";
export const PRIVATE = [PRIVATE_DIR, "tools/office/", "scripts/office.mjs", "docs/guides/"];

// 이미 시작한 프로젝트인가 — 받아온 표시가 있거나 .gitignore 에 `.claude/` 줄이 있다
export const started = (cwd) => {
  if (existsSync(join(cwd, ".claude", "autopilot", "imported"))) return true;
  const ignore = join(cwd, ".gitignore");
  return existsSync(ignore) && readFileSync(ignore, "utf8").split(/\r?\n/).includes(PRIVATE_DIR);
};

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

  const stripTemplate = () => {
    for (const p of TEMPLATE_ONLY) rmSync(join(cwd, p), { recursive: true, force: true });
    const ignore = join(cwd, ".gitignore");
    const text = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
    const missing = PRIVATE.filter((p) => !text.split(/\r?\n/).includes(p));
    if (missing.length) {
      const gap = text && !text.endsWith("\n") ? "\n\n" : text ? "\n" : "";
      appendFileSync(ignore, `${gap}# 내 Claude Code 작업 도구(스킬 · 사무실 · 안내 페이지) — 이 PC 에만 두고 저장소에는 올리지 않는다 (/start 가 넣었다)\n${missing.join("\n")}\n`);
    }
    git("rm", "-r", "-q", "--cached", "--ignore-unmatch", ...PRIVATE);
  };

  if (tryGit("rev-parse", "--is-inside-work-tree") !== "true") {
    git("init", "-b", "main");
    const tempIdentity = ensureIdentity();
    stripTemplate();
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return { action: "init", tempIdentity };
  }

  if (Number(tryGit("rev-list", "--count", "HEAD") ?? 0) <= 1) return { action: "kept", tempIdentity: false };
  if (started(cwd)) return { action: "kept", tempIdentity: false };

  if (git("remote").split("\n").includes("origin")) git("remote", "remove", "origin");
  const tempIdentity = ensureIdentity();
  stripTemplate();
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
  if (action !== "kept") console.log("템플릿 문서(README · CHANGELOG · need.md)를 지우고, .claude/ · 사무실 · 안내 페이지는 git 에서 뺐어요 — 이 PC 에서는 그대로 써요");
  if (tempIdentity) console.log("git 사용자 이름이 없어서 이 폴더에만 임시로 me · me@localhost 를 넣었어요");
}
