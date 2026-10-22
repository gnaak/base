import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT_ITEMS, hasConsent, useConsentGate } from "@/hooks/auth/consent";
import ConsentSheet from "./consentSheet";

const renderSheet = (onAgree = vi.fn()) => {
  render(
    <MemoryRouter>
      <ConsentSheet open onClose={() => {}} onAgree={onAgree} />
    </MemoryRouter>,
  );
  return onAgree;
};
const agreeButton = () => screen.getByRole("button", { name: "동의하고 계속하기" });

beforeEach(() => localStorage.clear());

describe("ConsentSheet", () => {
  it("필수를 다 체크해야 '동의하고 계속하기' 가 눌린다", () => {
    const onAgree = renderSheet();
    expect(agreeButton()).toBeDisabled();

    for (const item of CONSENT_ITEMS.filter((i) => i.required)) {
      fireEvent.click(screen.getByLabelText(`(필수) ${item.label}`));
    }
    expect(agreeButton()).toBeEnabled();
    fireEvent.click(agreeButton());
    expect(onAgree).toHaveBeenCalledTimes(1);
  });

  it("전체 동의는 모든 줄을 켜고 끈다", () => {
    renderSheet();
    const all = screen.getByLabelText("전체 동의");

    fireEvent.click(all);
    for (const item of CONSENT_ITEMS) {
      expect(screen.getByLabelText(`(${item.required ? "필수" : "선택"}) ${item.label}`)).toBeChecked();
    }
    expect(agreeButton()).toBeEnabled();

    fireEvent.click(all);
    expect(agreeButton()).toBeDisabled();
  });

  it("받는 항목 · 보유 기간(detail)이 접히지 않고 보인다 — 카카오 심사가 캡처로 보는 자리", () => {
    renderSheet();
    for (const item of CONSENT_ITEMS.filter((i) => i.detail)) expect(screen.getByText(item.detail!)).toBeVisible();
  });
});

describe("useConsentGate", () => {
  it("시트가 꺼져 있으면(웹이 메인 · 템플릿 기본) 바로 시작한다", () => {
    const start = vi.fn();
    const { result } = renderHook(() => useConsentGate(false));

    act(() => result.current.guard(start));
    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBe(false);
  });

  it("켜져 있으면(앱) 처음엔 시트를 열고, 동의하면 기억한 뒤 로그인을 시작한다", () => {
    const start = vi.fn();
    const { result } = renderHook(() => useConsentGate(true));

    act(() => result.current.guard(start));
    expect(result.current.open).toBe(true);
    expect(start).not.toHaveBeenCalled();

    act(() => result.current.agree());
    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBe(false);
    expect(hasConsent(true)).toBe(true);
  });

  it("이 기기에서 이미 동의했으면 시트 없이 바로 시작한다", () => {
    localStorage.setItem("consent.v1", "1");
    const start = vi.fn();
    const { result } = renderHook(() => useConsentGate(true));

    act(() => result.current.guard(start));
    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBe(false);
  });

  it("닫으면 로그인을 시작하지 않는다", () => {
    const start = vi.fn();
    const { result } = renderHook(() => useConsentGate(true));

    act(() => result.current.guard(start));
    act(() => result.current.close());
    expect(start).not.toHaveBeenCalled();
    expect(hasConsent(true)).toBe(false);
  });
});
