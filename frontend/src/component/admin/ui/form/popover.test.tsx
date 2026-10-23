import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ComboBox from "./comboBox";
import SelectBox from "./selectBox";

// 실제 클릭처럼 mousedown → click — 목록이 body 에 있어도 "바깥 클릭"으로 닫히지 않고 골라져야 한다
const press = (el: HTMLElement) => {
  fireEvent.mouseDown(el);
  fireEvent.click(el);
};

describe("펼침 상자 (Popover) — 고르기 상자 · 검색 고르기", () => {
  it("SelectBox — 목록은 잘리는 상자 밖(body)에 뜨고, 누르면 골라진다", () => {
    const Wrap = () => {
      const [v, setV] = useState<string | number | null>(null);
      return (
        <div data-testid="box" style={{ overflow: "hidden", height: 40 }}>
          <SelectBox value={v} onChange={setV} options={[{ label: "생산처", value: "a" }, { label: "원단", value: "b" }]} />
        </div>
      );
    };
    render(<Wrap />);
    press(screen.getByRole("button", { name: "선택하세요" }));

    const list = screen.getByRole("group", { name: "선택지" });
    expect(screen.getByTestId("box")).not.toContainElement(list);
    press(screen.getByRole("button", { name: "원단" }));

    expect(screen.queryByRole("group", { name: "선택지" })).toBeNull();
    expect(screen.getByRole("button", { name: "원단" })).toBeInTheDocument();
  });

  it("ComboBox — 입력하면 걸러진 목록이 body 에 뜨고, 누르면 그 값이 들어간다", () => {
    const Wrap = () => {
      const [v, setV] = useState("");
      return <ComboBox value={v} onChange={setV} options={["A-100 셔츠", "B-200 바지"]} />;
    };
    render(<Wrap />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "B" } });

    const list = screen.getByRole("group", { name: "선택지" });
    expect(list.parentElement).toBe(document.body);
    press(screen.getByRole("button", { name: "B-200 바지" }));

    expect(screen.getByRole("textbox")).toHaveValue("B-200 바지");
  });

  it("바깥을 누르면 닫히고, ESC 는 목록만 닫는다", () => {
    render(<SelectBox options={[{ label: "생산처", value: "a" }]} />);
    press(screen.getByRole("button", { name: "선택하세요" }));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "선택지" })).toBeNull();

    press(screen.getByRole("button", { name: "선택하세요" }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("group", { name: "선택지" })).toBeNull();
  });
});
