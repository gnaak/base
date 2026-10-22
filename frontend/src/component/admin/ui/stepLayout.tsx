import type { ReactNode } from "react";

interface StepLayoutProps {
  /** 머리 — 지금 다루는 건의 제목 · 단계 표시 */
  header: ReactNode;
  /** 맨 아래 버튼 줄 왼쪽 — 보조 동작 */
  footerLeft?: ReactNode;
  /** 맨 아래 버튼 줄 오른쪽 — 다시 만들기 · 다음. '다음' 은 늘 맨 오른쪽. 둘 다 없으면 버튼 줄이 없다 (마지막 단계) */
  footerRight?: ReactNode;
  /**
   * 가운데를 통째로 스크롤할지. 기본은 통째로.
   * false 면 가운데가 남은 높이만 받고, 안쪽 칸들이 각자 스크롤한다 (원문 · 정리 결과를 나란히 볼 때)
   */
  scrollBody?: boolean;
  children: ReactNode;
}

/**
 * 단계를 밟는 화면(입력 → 확인 → 다음)의 공통 틀 (DESIGN-admin.md 0장 "흐름 · 기다림").
 * 넓은 화면(lg)에서는 페이지를 스크롤 영역 높이에 딱 맞춘다 (absolute inset-0 — 레이아웃의 relative min-h-full 기준).
 * 그래서 머리는 위, 버튼 줄은 늘 화면 맨 아래 같은 자리 — '다음' 이 단계마다 같은 곳에 있고 가운데만 스크롤한다.
 * 좁은 화면은 위에서 아래로 쌓인다.
 */
const StepLayout = ({ header, footerLeft, footerRight, scrollBody = true, children }: StepLayoutProps) => (
  <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8 lg:absolute lg:inset-0">
    {header}
    <div
      className={[
        "flex flex-col gap-6 lg:min-h-0 lg:flex-1",
        // 카드 그림자가 잘리지 않게 안쪽 여백 1 을 두고 그만큼 바깥으로 당긴다
        scrollBody ? "lg:-m-1 lg:overflow-y-auto lg:p-1" : "",
      ].join(" ")}
    >
      {children}
    </div>
    {(footerLeft || footerRight) && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">{footerLeft}</div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">{footerRight}</div>
      </div>
    )}
  </div>
);

export default StepLayout;
