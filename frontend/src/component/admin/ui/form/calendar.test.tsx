import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Calendar from "./calendar";

describe("Calendar (관리자)", () => {
  it("single — 날짜 하나를 고르면 그날로 확정하고 닫힌다", () => {
    const onChange = vi.fn();
    const day = new Date(2026, 9, 15);
    render(<Calendar single value={{ start: day, end: day }} onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /2026-10-15/ }));
    fireEvent.click(screen.getByRole("button", { name: "20" }));

    expect(onChange).toHaveBeenCalledWith({ start: new Date(2026, 9, 20), end: new Date(2026, 9, 20) });
    expect(screen.queryByRole("button", { name: "20" })).toBeNull();
  });

  it("single — 값이 없으면 '날짜 선택', 기간 표시(~)를 하지 않는다", () => {
    render(<Calendar single />);
    expect(screen.getByRole("button", { name: /날짜 선택/ })).not.toHaveTextContent("~");
  });

  it("기간 — 값이 없으면 '기간 선택', 예시 날짜를 보여 주지 않는다", () => {
    render(<Calendar />);
    const input = screen.getByRole("button", { name: /기간 선택/ });
    expect(input).not.toHaveTextContent(/\d{4}-\d{2}-\d{2}/);
  });

  it("기간 — 두 날짜를 고르고 확인해야 확정된다", () => {
    const onChange = vi.fn();
    const day = new Date(2026, 9, 1);
    render(<Calendar value={{ start: day, end: day }} onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: /~/ }));
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    fireEvent.click(screen.getByRole("button", { name: "7" }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    expect(onChange).toHaveBeenCalledWith({ start: new Date(2026, 9, 3), end: new Date(2026, 9, 7) });
  });
});
