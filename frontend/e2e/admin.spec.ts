import { expect, test } from "@playwright/test";
import { cookieNames, loginAdmin } from "./helpers";

test("관리자 로그인 → /admin, 새로고침해도 로그인이 유지된다", async ({ page }) => {
  await loginAdmin(page);
  await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();

  await page.reload();

  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();
});

test("로그아웃하면 세션 쿠키가 지워지고 /admin 에 다시 못 들어간다", async ({ page, context }) => {
  await loginAdmin(page);

  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.getByRole("alertdialog", { name: "로그아웃 하시겠습니까?" }).getByRole("button", { name: "로그아웃" }).click();

  await expect(page).toHaveURL(/\/admin\/login$/);
  const names = await cookieNames(context);
  for (const name of ["admin_access_token", "admin_refresh_token", "admin_user_info", "admin_refresh_exp"]) {
    expect(names, name).not.toContain(name);
  }

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test("우측 상단 토글로 다크/라이트가 바뀌고 새로고침해도 유지된다", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await loginAdmin(page);
  const isDark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
  const dark = page.getByRole("button", { name: "다크 모드" });
  const light = page.getByRole("button", { name: "라이트 모드" });
  expect(await isDark()).toBe(false);
  await expect(light).toHaveAttribute("aria-pressed", "true"); // 처음엔 OS 설정(light)을 따른다

  await dark.click();
  expect(await isDark()).toBe(true);
  await expect(dark).toHaveAttribute("aria-pressed", "true");

  await page.reload(); // index.html 의 첫 페인트 스크립트가 같은 값을 읽는다
  expect(await isDark()).toBe(true);

  await light.click();
  expect(await isDark()).toBe(false);
});

test("좁은 화면에서는 메뉴 버튼이 사이드바를 드로어로 연다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAdmin(page);

  const drawer = page.getByRole("dialog", { name: "관리자 메뉴" });
  await expect(drawer).toBeHidden();

  await page.getByRole("button", { name: "메뉴 열기" }).click();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: "대시보드" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  // 좁은 화면에서도 상단 바에 테마 토글이 있다
  await expect(page.getByRole("button", { name: "다크 모드" })).toBeVisible();
});

test("사이드바를 아이콘만 남게 접고, 새로고침해도 접힌 채로 남는다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAdmin(page);
  const sidebar = page.locator("aside").first();
  const width = () => sidebar.evaluate((el) => Math.round(el.getBoundingClientRect().width));

  await page.getByRole("button", { name: "사이드바 접기" }).click();
  await expect.poll(width).toBe(64);
  await expect(sidebar.getByRole("link", { name: "대시보드" })).toHaveAttribute("title", "대시보드"); // 이름은 마우스를 올리면

  await page.reload();
  await expect(page.getByRole("button", { name: "사이드바 펴기" })).toBeVisible();
  await expect.poll(width).toBe(64);

  await page.getByRole("button", { name: "사이드바 펴기" }).click();
  await expect.poll(width).toBe(240);
});

test("없는 관리자 경로는 사이드바가 있는 채로 404", async ({ page }) => {
  await loginAdmin(page);
  await page.goto("/admin/does-not-exist");

  await expect(page.getByText("페이지를 찾을 수 없어요")).toBeVisible();
  await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();
});
