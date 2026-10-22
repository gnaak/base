import { useTheme } from "@/hooks/common/useTheme";
import type { ThemePreference } from "@/types/theme";
import Select from "./select";

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "기기 설정대로" },
  { value: "light", label: "라이트" },
  { value: "dark", label: "다크" },
];

interface ThemeModeSelectProps {
  className?: string;
}

/**
 * 화면 모드 고르기 — 기기 설정대로 · 라이트 · 다크. 고객 앱 설정(내 정보) 화면에 기본으로 둔다 (DESIGN-app.md 0장 "설정 화면").
 * 값은 ThemeProvider 가 저장한다 (localStorage "theme" — index.html 의 첫 페인트 스크립트와 같은 키).
 * 설정 목록의 한 줄 오른쪽에 넣기 좋게 폭이 좁다: `<ListRow title="화면 모드" trailing={<ThemeModeSelect />} />`
 */
const ThemeModeSelect = ({ className = "w-[140px]" }: ThemeModeSelectProps) => {
  const { preference, setPreference } = useTheme();
  return (
    <Select
      size="sm"
      full={false}
      className={className}
      options={OPTIONS}
      value={preference}
      onChange={(v) => setPreference(v as ThemePreference)}
    />
  );
};

export default ThemeModeSelect;
