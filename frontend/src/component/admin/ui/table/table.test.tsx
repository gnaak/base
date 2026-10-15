import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Table, { type Column } from "./table";

const columns: Column[] = [
  { key: "id", header: "ID" },
  { key: "memo", header: "메모" },
];

describe("Table (관리자)", () => {
  it("한 칸은 한 줄 — 넘치면 말줄임, 기본 칸은 마우스를 올리면 전체", () => {
    const long = "가격 변경: 유효기간이 지나거나 세트 수 · 구성 · 납기 · 수령 방식이 바뀌면 금액이 달라질 수 있습니다";
    render(<Table columns={columns} data={[{ id: 1, memo: long }, { id: 2, memo: null }]} />);
    const [, memo, , empty] = screen.getAllByRole("cell");

    expect(memo).toHaveClass("whitespace-nowrap", "overflow-hidden", "text-ellipsis");
    expect(memo).toHaveAttribute("title", long);
    expect(empty).not.toHaveAttribute("title");
  });

  it("값이 없는 칸은 - 로 그린다 — 긴 줄표가 아니다", () => {
    render(<Table columns={columns} data={[{ id: 1, memo: null }, { id: 2, memo: "" }]} />);
    const cells = screen.getAllByRole("cell").map((cell) => cell.textContent);

    expect(cells).toEqual(["1", "-", "2", "-"]);
  });

  it("데이터가 없으면 머리줄 아래 상자가 남는 높이를 채우고 가운데에 안내 — rowCount 줄은 최소 높이", () => {
    render(<Table columns={columns} data={[]} rowCount={10} emptyTitle="아직 등록한 문구가 없어요" />);
    const box = screen.getByTestId("table-empty");

    // 빈 상태는 표 안의 행이 아니라 머리줄 아래 상자 — 부모가 flex 높이를 주면 화면 끝까지 늘어난다
    expect(screen.queryAllByRole("cell")).toHaveLength(0);
    expect(screen.getAllByRole("row")).toHaveLength(1);
    expect(box).toHaveTextContent("아직 등록한 문구가 없어요");
    expect(box).toHaveClass("flex-1");
    expect(box.querySelector("svg")).not.toBeNull();
    expect(box).toHaveStyle({ minHeight: "400px" });
  });

  it("열 폭이 전부 px 면 그 합보다 좁아지지 않는다 — 표만 가로로 넘친다", () => {
    render(
      <Table
        aria-label="주문 목록"
        columns={[
          { key: "id", header: "ID", width: "72px" },
          { key: "memo", header: "메모", width: "300px" },
        ]}
        data={[{ id: 1, memo: "a" }]}
      />,
    );
    expect(screen.getByRole("table", { name: "주문 목록" })).toHaveStyle({ minWidth: "372px" });
  });

  it("데이터가 rowCount 보다 적으면 있는 줄만 그린다 — 선만 있는 빈 줄을 깔지 않는다", () => {
    render(<Table columns={columns} data={[{ id: 1, memo: "a" }, { id: 2, memo: "b" }]} rowCount={10} />);

    expect(screen.getAllByRole("row")).toHaveLength(1 + 2);
  });

  it("로딩 중에는 빈 안내 대신 스켈레톤이다 — 데이터가 오기 전에 '없음' 이 번쩍이지 않게", () => {
    render(<Table columns={columns} data={[]} loading rowCount={3} />);

    expect(screen.queryByText("데이터가 없습니다")).toBeNull();
    expect(screen.getAllByRole("row")).toHaveLength(1 + 3);
  });
});
