// TextField · TextArea · Select 가 같이 쓰는 것 — 라벨·오류 연결(aria)과 입력칸 테두리 · 글자 크기.

/** `field.tsx` 가 실제로 보여 주는 쪽(오류 문구 > 도움말)의 id. 없으면 undefined */
export const describedBy = (id: string, hint: unknown, error: unknown) => {
  if (error && typeof error !== "boolean") return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
};

/** 입력칸 테두리 — 포커스는 진한 2px 선(주 색, 1px 테두리 + 1px 링 — RadioGroup 의 고른 카드와 같다). 퍼지는 그림자는 없다.
 *  오류는 빨강 (포커스 중에도). 둘 다 사람이 /dev/ui 를 보고 정했다 */
export const controlFrame = (invalid: boolean, disabled: boolean) =>
  [
    "rounded-control border bg-input-bg transition-colors",
    invalid
      ? "border-point-red focus-within:ring-1 focus-within:ring-point-red"
      : "border-input-border hover:border-line-strong focus-within:border-primary focus-within:ring-1 focus-within:ring-primary",
    disabled ? "opacity-50 cursor-not-allowed" : "",
  ].join(" ");

/** 컨트롤 높이 */
export const controlHeight = {
  sm: "h-control-sm",
  md: "h-control-md",
  lg: "h-control-lg",
} as const;

/** 입력 글자 — 14px, 손가락으로 쓰는 기기만 16px. iOS 사파리는 16px 미만 입력칸에 포커스하면 화면을 확대한다 */
export const controlText = "text-[14px] [@media(pointer:coarse)]:text-[16px]";

/**
 * 누르는 칸 44px — 보이는 크기는 sm(32px) 그대로 두고 투명한 ::after 로 위아래를 넓힌다 (손가락 기준 44px).
 * 사람이 sm 을 골랐고(DESIGN.md 0장) 접근성은 44px 를 요구한다 — 버튼을 키우지 않고 둘 다 지킨다.
 * `relative` 는 className 에 absolute · fixed · sticky 가 없을 때만 (있으면 그게 이미 기준 상자다).
 * `wide` 면 가로도 44px (아이콘 버튼처럼 폭이 좁을 때).
 */
export const hitArea = (className = "", wide = false) =>
  [
    /\b(absolute|fixed|sticky)\b/.test(className) ? "" : "relative",
    "after:absolute after:top-1/2 after:h-11 after:min-h-full after:-translate-y-1/2 after:content-['']",
    wide ? "after:left-1/2 after:w-11 after:min-w-full after:-translate-x-1/2" : "after:inset-x-0",
  ].join(" ");
