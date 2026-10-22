import { useState, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";

import ConfirmModal from "@/component/admin/ui/feedback/confirmModal";

interface RowActionsProps {
  /** 수정 — 보통 FormModal 을 연다 */
  onEdit?: () => void;
  /** 삭제 — 확인 창에서 "삭제" 를 누르면 부른다. 실패하면(throw) 확인 창이 그대로 남는다 */
  onDelete?: () => void | Promise<unknown>;
  /** 확인 창 제목 — 무엇을 지우는지 (예: "이 문구를 삭제할까요?") */
  deleteTitle?: string;
  deleteDescription?: ReactNode;
  /** 지울 수 없으면 그 이유 — 쓰레기통이 흐려지고 마우스를 올리면 이유가 보인다 (다른 기록이 쓰는 중 등) */
  deleteBlockedReason?: string;
}

// 배경 없이 아이콘만 — 연필은 회색, 쓰레기통은 빨강 (DESIGN-admin.md 0장 "표")
const iconButton =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors " +
  "disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:h-4 [&_svg]:w-4";

/**
 * 표의 행 동작 — 연필(수정) · 쓰레기통(삭제) 아이콘 한 칸 (DESIGN-admin.md 0장 "표").
 * 열 이름은 "관리", 맨 오른쪽. 글자 버튼("수정")을 따로 두지 않는다. 삭제는 확인 창을 거친다.
 * 아이콘을 눌러도 행 클릭(onRowClick)은 일어나지 않는다.
 */
const RowActions = ({
  onEdit,
  onDelete,
  deleteTitle = "삭제할까요?",
  deleteDescription = "지우면 되돌릴 수 없어요.",
  deleteBlockedReason,
}: RowActionsProps) => {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleDelete = async () => {
    setBusy(true);
    try {
      await onDelete?.();
      setConfirming(false);
    } catch {
      // 실패 안내는 부른 쪽(API 훅의 토스트)이 한다 — 창은 남겨 다시 누를 수 있게
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
      {onEdit && (
        <button type="button" aria-label="수정" title="수정" onClick={onEdit} className={`${iconButton} text-text-sub hover:text-text-main`}>
          <Pencil />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          aria-label="삭제"
          title={deleteBlockedReason ?? "삭제"}
          disabled={!!deleteBlockedReason}
          onClick={() => setConfirming(true)}
          className={`${iconButton} text-point-red hover:text-point-red/70`}
        >
          <Trash2 />
        </button>
      )}
      <ConfirmModal
        open={confirming}
        variant="danger"
        icon={<Trash2 />}
        title={deleteTitle}
        description={deleteDescription}
        confirmLabel="삭제"
        confirmDisabled={busy}
        onCancel={() => setConfirming(false)}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export default RowActions;
