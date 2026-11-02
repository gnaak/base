import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import IconButton from "@/component/client/ui/iconButton";

interface ClientHeaderProps {
  /** 제목 (`<h1>`) — 뒤로 가기가 있으면 그 옆, 없으면 가운데. 길면 말줄임 */
  title?: ReactNode;
  /** 있으면 왼쪽에 뒤로 가기 버튼. 보통 `() => navigate(-1)` — 이동은 컨테이너가 정한다 */
  onBack?: () => void;
  backLabel?: string;
  /** 뒤로 가기 대신 왼쪽에 둘 것 (로고 · 워드마크) — 아이콘 단추가 아니라서 8px 안으로 넣어 본문 글자와 맞춘다 */
  left?: ReactNode;
  /** 오른쪽 (IconButton · ThemeModeSelect 등). 테두리가 보이는 것(ThemeModeSelect)은 `className="mr-2"` 로 본문 끝에 맞춘다 */
  right?: ReactNode;
  /** 스크롤해도 위에 붙어 있을지 (기본 true) */
  sticky?: boolean;
  /** 내용 기둥 폭 — 아래 본문 `PageContainer` 의 size 와 같게 (기본 md). 배경 · 아래 선은 화면 끝까지 */
  size?: "sm" | "md" | "lg";
  className?: string;
}

const widths = { sm: "max-w-md", md: "max-w-2xl", lg: "max-w-6xl" } as const;

/**
 * 고객 화면 상단 바 — 높이 48px(제목 14px), 왼쪽(뒤로/로고) · 제목 · 오른쪽 슬롯. 뒤로 가기가 있으면 제목은 그 옆, 없으면 가운데.
 * 내용은 본문과 같은 기둥 안에 — 아이콘 버튼(32px 칸에 16px 아이콘, 안쪽 8px)까지 더해 화살표가 본문 글자와 같은 줄에 온다
 * (좌우 8px + 8px = 본문 16px, sm 이상 16px + 8px = 24px). 넓은 화면에서 머리만 화면 양끝에 붙지 않게.
 *
 * sticky 일 때 노치(safe-area) 아래에 붙고, 그 위 띠는 배경색으로 덮어 스크롤되는 글자가 상태 표시줄에 비치지 않는다.
 * (body 가 이미 safe-area 만큼 안쪽 여백을 줘서, 처음 위치는 그대로 노치 아래다 — index.css)
 */
const ClientHeader = ({
  title,
  onBack,
  backLabel = "뒤로 가기",
  left,
  right,
  sticky = true,
  size = "md",
  className = "",
}: ClientHeaderProps) => (
  <header
    className={[
      "z-30 h-12 shrink-0 font-client",
      "bg-bg/90 backdrop-blur border-b border-line",
      sticky
        ? "sticky top-[env(safe-area-inset-top)] before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-bg"
        : "relative",
      className,
    ].join(" ")}
  >
    <div className={["relative mx-auto flex h-full w-full items-center justify-between gap-2 px-2 sm:px-4", widths[size]].join(" ")}>
      <div className="flex min-w-0 items-center">
        {onBack ? (
          <IconButton icon={<ChevronLeft />} label={backLabel} onClick={onBack} />
        ) : (
          left && <div className="flex min-w-0 items-center pl-2">{left}</div>
        )}
        {/* 뒤로 가기가 있으면 제목은 그 바로 옆 */}
        {onBack && title && (
          <h1 className="min-w-0 truncate text-[14px] font-semibold tracking-tight text-text-main">{title}</h1>
        )}
      </div>
      {title && !onBack && (
        <h1 className="absolute left-1/2 max-w-[60%] -translate-x-1/2 truncate text-[14px] font-semibold tracking-tight text-text-main">
          {title}
        </h1>
      )}
      <div className="flex items-center gap-1">{right}</div>
    </div>
  </header>
);

export default ClientHeader;
