import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Table, { type Column } from "./table";
import RowActions from "./rowActions";

type Row = { id: number; name: string };

const table = (actions: Partial<Parameters<typeof RowActions>[0]>, onRowClick = vi.fn()) => {
  const columns: Column<Row>[] = [
    { key: "id", header: "ID" },
    { key: "actions", header: "관리", render: () => <RowActions {...actions} /> },
  ];
  render(<Table columns={columns} data={[{ id: 1, name: "a" }]} onRowClick={onRowClick} />);
  return onRowClick;
};

describe("RowActions", () => {
  it("연필은 수정, 쓰레기통은 확인 창을 거쳐 삭제 — 행 클릭은 일어나지 않는다", async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onRowClick = table({ onEdit, onDelete, deleteTitle: "이 문구를 삭제할까요?" });

    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    expect(onEdit).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("이 문구를 삭제할까요?");

    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("지울 수 없으면 쓰레기통이 꺼지고 이유가 보인다", () => {
    table({ onEdit: vi.fn(), onDelete: vi.fn(), deleteBlockedReason: "제안서에서 쓰는 중이에요" });
    const trash = screen.getByRole("button", { name: "삭제" });
    expect(trash).toBeDisabled();
    expect(trash).toHaveAttribute("title", "제안서에서 쓰는 중이에요");
  });
});
