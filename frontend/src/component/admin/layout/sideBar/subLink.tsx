import { NavLink } from "react-router-dom";
import { type SubLinkProps } from "@/types/admin/sidebar";

const SubLink = ({ to, label, icon: Icon, end = false, collapsed = false }: SubLinkProps) => {
  return (
    <NavLink
      to={to}
      end={end}
      // 접힌 사이드바에서는 이름이 화면에서 빠지니 마우스를 올리면 보이게 (읽기 도구에는 sr-only 이름이 남는다)
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        [
          "group flex items-center gap-2.5 h-9 rounded-full",
          collapsed ? "w-10 mx-auto justify-center" : "px-3",
          "text-[13px] font-medium transition-colors duration-150",
          isActive
            ? "bg-bg-hover text-text-main"
            : "text-text-sub hover:text-text-main hover:bg-bg-hover",
        ].join(" ")
      }
    >
      {Icon ? <Icon className="w-4 h-4 shrink-0" /> : null}
      <span className={collapsed ? "sr-only" : "truncate"}>{label}</span>
    </NavLink>
  );
};

export default SubLink;
