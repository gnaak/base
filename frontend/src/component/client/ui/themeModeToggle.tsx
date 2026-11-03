import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/hooks/common/useTheme";
import IconButton from "./iconButton";

interface ThemeModeToggleProps {
  className?: string;
}

const iconMotion = "absolute inset-0 h-full w-full transition-[transform,opacity] duration-150";

/**
 * 화면 모드 — **아이콘 버튼 하나**. 지금 적용된 모드(`resolved`)의 아이콘이 보이고(라이트 = 해, 다크 = 달), 누르면 반대 모드로 바뀐다.
 * 고른 적이 없으면 기기 설정을 따르고, 한 번 누르면 ThemeProvider 가 기억한다 (localStorage "theme" — index.html 의 첫 페인트 스크립트와 같은 키).
 * 이름은 누르면 일어날 일 ("다크 모드로 바꾸기"). 테두리 없는 아이콘 단추라 머리 오른쪽에 그대로 둔다:
 * 웹은 `<ClientHeader right={<ThemeModeToggle />} />` (DESIGN-web.md 0장), 앱은 `<ListRow title="화면 모드" trailing={<ThemeModeToggle />} />`
 */
const ThemeModeToggle = ({ className = "" }: ThemeModeToggleProps) => {
  const { resolved, setPreference } = useTheme();
  const dark = resolved === "dark";
  return (
    <IconButton
      label={dark ? "라이트 모드로 바꾸기" : "다크 모드로 바꾸기"}
      onClick={() => setPreference(dark ? "light" : "dark")}
      className={className}
      icon={
        <span className="relative">
          <Sun className={[iconMotion, dark ? "-rotate-90 scale-75 opacity-0" : "rotate-0 scale-100 opacity-100"].join(" ")} aria-hidden="true" />
          <Moon className={[iconMotion, dark ? "rotate-0 scale-100 opacity-100" : "rotate-90 scale-75 opacity-0"].join(" ")} aria-hidden="true" />
        </span>
      }
    />
  );
};

export default ThemeModeToggle;
