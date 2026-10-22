interface TabItem {
  value: string;
  label: string;
}

interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (value: string) => void;
  /** 접근성용 묶음 이름 (예: "상품 종류") */
  label: string;
}

/**
 * 종류 · 구역을 가르는 알약 탭 줄 (DESIGN-admin.md 0장 "관리자 화면 배치").
 * 분류로 거르는 탭이면 맨 앞은 "전체". 한 페이지의 여러 묶음도 위아래로 늘어놓지 말고 이 탭으로 하나씩.
 * 휴대폰에서 넘치면 가로로 밀린다.
 */
const Tabs = ({ items, value, onChange, label }: TabsProps) => (
  <div role="tablist" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto scrollbar-hide rounded-comfy bg-bg-sub p-1 w-fit">
    {items.map((item) => {
      const active = item.value === value;
      return (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(item.value)}
          className={[
            "shrink-0 whitespace-nowrap rounded px-3 h-7 text-[13px] font-medium transition-colors",
            active ? "bg-bg-card text-text-main shadow-border" : "text-text-sub hover:text-text-main",
          ].join(" ")}
        >
          {item.label}
        </button>
      );
    })}
  </div>
);

export default Tabs;
