import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/hooks/common/useTheme";
import type { ResolvedTheme } from "@/types/theme";
import { hitArea } from "./fieldStyle";

const OPTIONS: { value: ResolvedTheme; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "라이트", Icon: Sun },
  { value: "dark", label: "다크", Icon: Moon },
];

interface ThemeModeSelectProps {
  className?: string;
}

/**
 * 화면 모드 — 라이트 · 다크 **아이콘 두 칸** (글자 · "기기 설정대로" 칸 없음 — DESIGN-app.md 0장 "설정 화면"). 관리자 `ThemeToggle` 과 같은 동작:
 * 지금 적용된 쪽(`resolved`)이 눌려 있고, 고른 적이 없으면 기기 설정을 따른다. 한 번 고르면 ThemeProvider 가 기억한다
 * (localStorage "theme" — index.html 의 첫 페인트 스크립트와 같은 키). 이름은 aria-label · 마우스를 올리면 title.
 * 보이는 높이 32px, 누르는 칸은 44px (hitArea). 웹은 머리 오른쪽에: `<ClientHeader right={<ThemeModeSelect className="mr-2" />} />` (DESIGN-web.md 0장),
 * 앱은 설정 목록 한 줄 오른쪽에: `<ListRow title="화면 모드" trailing={<ThemeModeSelect />} />`
 */
const ThemeModeSelect = ({ className = "" }: ThemeModeSelectProps) => {
  const { resolved, setPreference } = useTheme();
  return (
    <div role="radiogroup" aria-label="화면 모드" className={["inline-flex h-control-sm gap-0.5 rounded-control bg-bg-sub p-0.5 font-client", className].join(" ")}>
      {OPTIONS.map(({ value, label, Icon }) => {
        const on = resolved === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            title={label}
            onClick={() => setPreference(value)}
            className={[
              "inline-flex w-9 items-center justify-center rounded-[calc(var(--radius-control)-2px)] transition-colors",
              "focus-visible:outline-none focus-visible:shadow-focus",
              hitArea(),
              on ? "bg-bg-card text-text-main shadow-border" : "text-text-sub hover:text-text-main",
            ].join(" ")}
          >
            <Icon className="h-4 w-4" />
          </button>
        );
      })}
    </div>
  );
};

export default ThemeModeSelect;
