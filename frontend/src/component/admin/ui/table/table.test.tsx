import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Table, { type Column } from "./table";

const columns: Column[] = [
  { key: "id", header: "ID" },
  { key: "memo", header: "메모" },
];

describe("Table (관리자)", () => {
  it("값이 없는 칸은 - 로 그린다 — 긴 줄표가 아니다", () => {
    render(<Table columns={columns} data={[{ id: 1, memo: null }, { id: 2, memo: "" }]} />);
    const cells = screen.getAllByRole("cell").map((cell) => cell.textContent);

    expect(cells).toEqual(["1", "-", "2", "-"]);
  });

  it("데이터가 없으면 아이콘과 함께 안내를 가운데에 둔다 — rowCount 줄만큼 높이는 지킨다", () => {
    render(<Table columns={columns} data={[]} rowCount={10} />);
    const cell = screen.getByRole("cell");

    expect(cell).toHaveTextContent("데이터가 없습니다");
    expect(cell).toHaveAttribute("colspan", "2");
    expect(cell.querySelector("svg")).not.toBeNull();
    expect(cell).toHaveStyle({ height: "400px" });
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
