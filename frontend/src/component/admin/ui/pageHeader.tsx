import type { ReactNode } from "react";

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** 페이지의 주 동작 — 등록 · 기간 이동(이전 달 · 다음 달) · 내보내기. 제목 줄 오른쪽 끝에 놓인다 */
  actions?: ReactNode;
}

/**
 * 관리자 페이지 머리 — 제목 · 설명은 왼쪽, 주 동작은 오른쪽 끝 (DESIGN-admin.md 0장 "관리자 화면 배치").
 * 탭 · 필터 줄이나 표 위에 동작 버튼을 따로 두지 않는다. 좁으면 동작이 제목 아래로 내려간다.
 */
const PageHeader = ({ title, description, actions }: PageHeaderProps) => (
  <header className="flex flex-wrap items-start justify-between gap-3">
    <div className="flex min-w-0 flex-col gap-1">
      <h1 className="text-[16px] font-semibold tracking-title text-text-main">{title}</h1>
      {description && <p className="text-[13px] text-text-sub">{description}</p>}
    </div>
    {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
  </header>
);

export default PageHeader;
