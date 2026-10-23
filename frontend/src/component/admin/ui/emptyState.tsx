import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

interface EmptyStateProps {
  /** lucide 아이콘 — 옅은 원 안에 들어간다. 안 주면 `Inbox` */
  icon?: ReactNode;
  /** 안 주면 "데이터가 없어요" */
  title?: ReactNode;
  description?: ReactNode;
  /** 다음 할 일 버튼 (예: `<Button size="sm">첫 상품 등록</Button>`) */
  action?: ReactNode;
  /**
   * 표 없이 페이지가 통째로 비었을 때 — 남는 높이를 차지하고, 내용은 **본문 전체의 가운데**에 둔다
   * (제목 줄을 뺀 남은 칸의 가운데가 아니라). 기준은 가장 가까운 relative 상자 = 관리자 레이아웃 본문.
   * 부모가 `flex flex-col` 이고 높이를 가져야 한다 — 페이지 맨 바깥이면 `flex-1 flex flex-col`.
   * 표 안의 빈 상태는 `Table` 이 그리고, 그건 표 상자의 가운데다
   */
  fill?: boolean;
  className?: string;
}

/**
 * 관리자 화면의 빈 목록 · 검색 결과 없음 — 아이콘 + 한 줄을 그 칸의 가운데에 (DESIGN.md 0장 "빈 값 · 빈 화면").
 * 글자 한 줄만 띄우지 않는다. 표는 `Table` 이 데이터가 없으면 이걸 그린다.
 * 로딩 중에는 그리지 않는다 — 그때는 Skeleton (빈 화면이 먼저 번쩍이면 오류로 보인다).
 */
const EmptyState = ({
  icon = <Inbox />,
  title = "데이터가 없어요",
  description,
  action,
  fill = false,
  className = "",
}: EmptyStateProps) => {
  const content = (
    <div className={["flex flex-col items-center justify-center text-center px-6 py-12", fill ? "pointer-events-auto" : className].join(" ")}>
      <div className="mb-3 w-11 h-11 rounded-full bg-bg-sub shadow-border flex items-center justify-center text-text-sub [&_svg]:w-5 [&_svg]:h-5">
        {icon}
      </div>
      <p className="text-[14px] font-medium tracking-tight text-text-sub">{title}</p>
      {/* 관리자는 PC 화면 — 설명 한 문장이 두 줄로 꺾이지 않게 넉넉히 (max-w-xs 면 40자 남짓에서 꺾였다) */}
      {description && <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-text-disabled">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );

  if (!fill) return content;

  // 자리는 흐름 안에서 차지하고(flex-1), 내용은 본문 전체에 깐 층의 가운데에. 층은 클릭을 통과시킨다 (제목 줄 버튼이 눌리게)
  return (
    <div className={["flex-1", className].join(" ")}>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">{content}</div>
    </div>
  );
};

export default EmptyState;
