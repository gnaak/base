import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

/** 칸과 펼친 상자 사이 · 화면 가장자리와의 여백(px) */
const GAP = 8;

interface PopoverProps {
  open: boolean;
  /** 기준 칸(감싼 상자) — 이 옆에 붙고, 이 안을 누른 것은 바깥 클릭으로 보지 않는다 */
  anchorRef: RefObject<HTMLElement | null>;
  /** 바깥을 누르거나 ESC 일 때 */
  onClose: () => void;
  /** 붙는 쪽. bottom 인데 아래에 자리가 없으면 위로 연다 */
  position?: "top" | "bottom" | "left" | "right";
  /** 칸과의 간격(px) */
  gap?: number;
  /** 칸 폭에 맞춘다 — `min` 은 칸보다 좁아지지 않게, `exact` 는 칸과 같게 */
  matchWidth?: "min" | "exact";
  /** 테스트 · 읽기 도구가 찾는 이름 (`role="group"`) */
  label?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

/**
 * 관리자 킷의 펼침 상자 — 달력 · 고르기 상자 · 검색 고르기가 쓴다.
 * body 로 portal 해 화면 기준(fixed)으로 띄운다 — 모달 · 스크롤 상자 끝에 잘리지 않고 그 밖으로 나간다 (모달은 z-50, 이건 z-[60]).
 * 칸을 따라 스크롤 · 창 크기 변경에 맞춰 움직이고, 바깥을 누르면 닫힌다. ESC 는 이것만 닫는다 —
 * 모달은 window 에서 ESC 를 들으니 그 전에(capture) 멈춘다.
 */
const Popover = ({
  open,
  anchorRef,
  onClose,
  position = "bottom",
  gap = GAP,
  matchWidth,
  label,
  className = "",
  style,
  children,
}: PopoverProps) => {
  const popupRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const place = () => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    const popup = popupRef.current;
    if (!anchor || !popup) return;
    const w = popup.offsetWidth;
    const h = popup.offsetHeight;
    let top = anchor.bottom + gap;
    let left = anchor.left;
    if (position === "top") top = anchor.top - gap - h;
    if (position === "left") [top, left] = [anchor.top, anchor.left - gap - w];
    if (position === "right") [top, left] = [anchor.top, anchor.right + gap];
    if (position === "bottom" && top + h > window.innerHeight - GAP && anchor.top - gap - h >= GAP) {
      top = anchor.top - gap - h;
    }
    left = Math.max(GAP, Math.min(left, window.innerWidth - w - GAP));
    setPos((prev) =>
      prev && prev.top === top && prev.left === left && prev.width === anchor.width ? prev : { top, left, width: anchor.width },
    );
  };

  // 칠하기 전에 자리를 정한다 (0,0 에서 번쩍이지 않게). 내용이 바뀌어 높이가 달라져도(검색 결과) 다시 맞춘다
  useLayoutEffect(() => {
    if (open) place();
  });

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target) || popupRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    document.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
    // place 는 매 렌더 새로 만들어지지만 읽는 값(ref · position · gap)은 열려 있는 동안 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const width =
    matchWidth === "exact" ? { width: pos?.width } : matchWidth === "min" ? { minWidth: pos?.width } : {};

  return createPortal(
    <div
      ref={popupRef}
      role={label ? "group" : undefined}
      aria-label={label}
      style={{ ...style, ...width, top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}
      className={`fixed z-[60] ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
};

export default Popover;
