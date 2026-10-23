import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/context/ThemeProvider";
import { THEME_STORAGE_KEY } from "@/hooks/common/useTheme";
import ThemeModeSelect from "./themeModeSelect";

const renderSelect = () =>
  render(
    <ThemeProvider>
      <ThemeModeSelect />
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

describe("ThemeModeSelect (고객)", () => {
  it("글자 없이 라이트 · 다크 아이콘 둘 — 고른 적이 없으면 기기 설정 쪽이 눌려 있다", () => {
    mockSystemDark(true);
    renderSelect();
    expect(screen.getByRole("radiogroup", { name: "화면 모드" })).not.toHaveTextContent(/\S/);
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: "다크" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "라이트" })).toHaveAttribute("aria-checked", "false");
  });

  it("라이트 · 다크를 누르면 그 모드가 켜지고 기억한다", () => {
    mockSystemDark(false);
    renderSelect();
    fireEvent.click(screen.getByRole("radio", { name: "다크" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByRole("radio", { name: "다크" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("radio", { name: "라이트" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });
});
