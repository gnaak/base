import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { clean, targets } from "./clean.mjs";

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), "clean-"));
  for (const d of ["backend/app/__pycache__", "backend/app/core/__pycache__", "backend/.venv/lib/__pycache__", "backend/.pytest_cache", "frontend/dist", "frontend/src"]) {
    mkdirSync(join(root, d), { recursive: true });
  }
  writeFileSync(join(root, "backend/app/main.py"), "print(1)");
  writeFileSync(join(root, "frontend/src/main.tsx"), "x");
  return root;
};

test("목록 — 정해진 캐시와 backend 의 __pycache__ 만, .venv 안은 빼고", () => {
  const root = repo();
  assert.deepEqual(targets(root).sort(), ["backend/.pytest_cache", "backend/app/__pycache__", "backend/app/core/__pycache__", "frontend/dist"].sort());
});

test("지우기 — 캐시만 지우고 코드 · .venv 는 그대로", () => {
  const root = repo();
  const done = clean(root);
  assert.equal(done.length, 4);
  assert.ok(!existsSync(join(root, "backend/app/__pycache__")));
  assert.ok(!existsSync(join(root, "frontend/dist")));
  assert.ok(existsSync(join(root, "backend/app/main.py")));
  assert.ok(existsSync(join(root, "frontend/src/main.tsx")));
  assert.ok(existsSync(join(root, "backend/.venv/lib/__pycache__")), ".venv 는 건드리지 않는다");
  assert.deepEqual(targets(root), [], "두 번째엔 지울 게 없다");
});

test("바로가기로 된 캐시 폴더는 따라가지 않는다", (t) => {
  const root = repo();
  const outside = mkdtempSync(join(tmpdir(), "clean-outside-"));
  writeFileSync(join(outside, "keep.txt"), "keep");
  try {
    symlinkSync(outside, join(root, "frontend/test-results"), "junction");
  } catch {
    t.skip("이 PC 는 바로가기를 만들 권한이 없다");
    return;
  }
  clean(root);
  assert.ok(existsSync(join(outside, "keep.txt")), "저장소 밖 파일이 남아 있어야 한다");
});
