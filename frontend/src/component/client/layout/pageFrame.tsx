import type { ReactNode } from "react";

type Size = "sm" | "md" | "lg";

interface PageFrameProps {
  /** 위에 고정되는 머리 — 제목 · 보기 전환 · 늘 보여야 하는 요약 */
  header: ReactNode;
  /** 아래 스크롤되는 본문 (`<main>`) */
  children: ReactNode;
  /** 최대 폭 — `PageContainer` 와 같다 */
  size?: Size;
  /** 하단 메뉴(`BottomTab`)가 있는 화면 — 본문 끝이 메뉴에 가리지 않게 아래를 비운다 */
  bottomTab?: boolean;
  /** 본문 아래 여백 클래스 — 주면 기본(메뉴 pb-24 · 없으면 pb-4) 대신 이걸 쓴다 (메뉴 위 배너가 있는 화면) */
  bottomPadding?: string;
}

const sizes: Record<Size, string> = {
  sm: "max-w-md",
  md: "max-w-2xl",
  lg: "max-w-6xl",
};

/**
 * 머리 고정 화면 틀 — 화면을 꽉 채우고, 위 `<header>` 는 제자리에 있고 아래 `<main>` 만 스크롤된다.
 * 하단 메뉴가 있는 탭 화면처럼 제목 · 요약은 늘 보이고 목록만 밀려야 할 때 쓴다. 폭 · 좌우 여백은 `PageContainer` 와 같다.
 *
 * 화면에 붙여(fixed) 둔다 — body 의 safe-area 여백 때문에 흐름 안에서 높이를 계산하면 그만큼 body 가 스크롤돼
 * 머리가 밀린다. 대신 safe-area 를 여기서 비우고, 본문 끝에서 스크롤이 body 로 넘어가지 않게 막는다.
 */
const PageFrame = ({ header, children, size = "md", bottomTab = false, bottomPadding }: PageFrameProps) => (
  <div className="fixed inset-0 flex flex-col bg-bg pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] font-client">
    <header className={["mx-auto w-full shrink-0 px-4 pb-3 pt-4 sm:px-6", sizes[size]].join(" ")}>{header}</header>
    <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {/* 본문 위 4px — 첫 카드의 테두리(바깥 1px 링 · 그림자)가 스크롤 영역 밖으로 나가 잘리지 않게. 머리 아래 12px 와 합쳐 16px
          (12px 면 머리 오른쪽 버튼과 첫 카드가 붙어 보였다) */}
      <div
        className={[
          "mx-auto flex min-h-full w-full flex-col px-4 pt-1 sm:px-6",
          bottomPadding ?? (bottomTab ? "pb-24" : "pb-4"),
          sizes[size],
        ].join(" ")}
      >
        {children}
      </div>
    </main>
  </div>
);

export default PageFrame;
