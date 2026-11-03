import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/context/ThemeProvider";
import { THEME_STORAGE_KEY } from "@/hooks/common/useTheme";
import ThemeModeToggle from "./themeModeToggle";

const renderToggle = () =>
  render(
    <ThemeProvider>
      <ThemeModeToggle />
    </ThemeProvider>,
  );

const mockSystemDark = (dark: boolean) =>
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: dark, addEventListener: () => {}, removeEventListener: () => {} })));

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ThemeModeToggle (고객)", () => {
  it("버튼 하나 — 고른 적이 없으면 기기 설정을 따르고, 이름은 반대 모드로 바꾸기", () => {
    mockSystemDark(true);
    renderToggle();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "라이트 모드로 바꾸기" })).toBeInTheDocument();
  });

  it("누를 때마다 라이트 · 다크가 바뀌고 기억한다", () => {
    mockSystemDark(false);
    renderToggle();
    fireEvent.click(screen.getByRole("button", { name: "다크 모드로 바꾸기" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "라이트 모드로 바꾸기" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });
});
