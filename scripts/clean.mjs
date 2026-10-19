#!/usr/bin/env node
// 다시 만들어지는 캐시 · 빌드 결과물만 지운다 — 청소개미(.claude/agents/ops/cleaner.md)가 쓴다.
//
//   node scripts/clean.mjs          지울 것만 보여 준다
//   node scripts/clean.mjs --yes    지운다
//
// `rm -rf` 는 위험 명령 금지 목록(.claude/settings.json 의 deny)이라 Claude 가 못 쓴다. 금지를 풀지 않고
// 지울 곳을 아래 목록으로 못박은 이 스크립트만 쓰게 한다 — 저장소 밖 · 바로가기(심볼릭 링크)는 건드리지 않는다.
//
// | 지우는 것                                  | 다시 만드는 법                     |
// | backend 아래 `__pycache__` (`.venv` 빼고)  | 파이썬을 돌리면                     |
// | backend/.pytest_cache · backend/.ruff_cache | pytest · ruff 를 돌리면             |
// | frontend/dist                              | npm run build                      |
// | frontend/test-results · playwright-report  | npm run e2e                        |

import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
export const FIXED = ["backend/.pytest_cache", "backend/.ruff_cache", "frontend/dist", "frontend/test-results", "frontend/playwright-report"];
const SKIP = new Set([".venv", "node_modules", ".git"]);

/** 지울 폴더 목록 (저장소 기준 경로) */
export const targets = (root = ROOT) => {
  const out = FIXED.filter((p) => isDir(join(root, p)));
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (SKIP.has(name)) continue;
      const full = join(dir, name);
      if (!isDir(full)) continue;
      if (name === "__pycache__") out.push(relative(root, full).split(sep).join("/"));
      else walk(full);
    }
  };
  if (isDir(join(root, "backend"))) walk(join(root, "backend"));
  return out;
};

// 바로가기는 따라가지 않는다 — 진짜 폴더만
const isDir = (p) => {
  try {
    const st = lstatSync(p);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
};

/** 지운다 — 목록에 있고 저장소 안에 있는 것만 */
export const clean = (root = ROOT) => {
  const done = [];
  for (const rel of targets(root)) {
    const full = resolve(root, rel);
    if (!full.startsWith(resolve(root) + sep)) continue;
    rmSync(full, { recursive: true, force: true });
    if (!existsSync(full)) done.push(rel);
  }
  return done;
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const yes = process.argv.includes("--yes");
  const list = yes ? clean() : targets();
  if (!list.length) console.log("지울 캐시가 없어요");
  else {
    const pycache = list.filter((p) => p.endsWith("__pycache__")).length;
    const rest = list.filter((p) => !p.endsWith("__pycache__"));
    console.log(`${yes ? "지웠어요" : "지울 것 (--yes 로 지운다)"}: ${[...rest, ...(pycache ? [`__pycache__ ${pycache}개`] : [])].join(" · ")}`);
  }
}
