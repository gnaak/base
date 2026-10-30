import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import GroupLink from "./groupLink";
import SubLink from "./subLink";
import { usePost } from "@/hooks/common/useAPI";
import { type AdminSidebarProps } from "@/types/admin/sidebar";
import { useAuth } from "@/hooks/common/useAuth";
import ConfirmModal from "@/component/admin/ui/feedback/confirmModal";

/** 접힘 여부는 이 브라우저에 남긴다 — 다음에 열어도, 페이지를 옮겨도 그대로 */
const COLLAPSED_KEY = "admin-sidebar-collapsed";

const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
};

/**
 * 관리자 사이드바. md 이상에서는 머리의 버튼으로 아이콘만 남게 접는다 (`w-60` ↔ `w-16`) — 넓은 표에 자리를 준다.
 * 접으면 메뉴 이름은 마우스를 올렸을 때(title) 보이고, 그룹 제목 대신 그룹 사이에 선이 들어간다. 드로어(`mobile`)는 접지 않는다.
 */
const AdminSidebar = ({ adminMenu, mobile = false, onClose }: AdminSidebarProps) => {
  const navigate = useNavigate();
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [collapsedPref, setCollapsedPref] = useState(readCollapsed);
  const collapsed = !mobile && collapsedPref;
  const logoutMutation = usePost<void, void>("api/auth/logout_admin");
  const { admin, setAdmin } = useAuth();
  const name = admin?.user_nickname || "관리자";
  const initial = name.trim().charAt(0).toUpperCase();

  const handleToggleCollapse = () => {
    const next = !collapsedPref;
    setCollapsedPref(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      // 저장이 막힌 브라우저면 이번 화면에서만 접힌다
    }
  };

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        setAdmin(null);
        navigate("/admin/login", { replace: true });
      },
    });
  };

  return (
    <aside
      className={
        mobile
          ? "relative flex flex-col w-60 max-w-[85vw] h-full bg-bg shadow-card animate-drawer-in"
          : [
              "hidden md:flex flex-col shrink-0 h-svh-safe sticky top-0 border-r border-line bg-bg transition-[width] duration-200",
              collapsed ? "w-16" : "w-60",
            ].join(" ")
      }
    >
      <div
        className={[
          "h-14 shrink-0 flex items-center border-b border-line",
          collapsed ? "justify-center px-2" : "justify-between px-5",
        ].join(" ")}
      >
        {!collapsed && (
          <span className="font-mono text-[13px] font-medium tracking-tight text-text-main">
            base · admin
          </span>
        )}
        {mobile ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="메뉴 닫기"
            className="inline-flex items-center justify-center w-8 h-8 -mr-2 rounded-full text-text-sub hover:text-text-main hover:bg-bg-hover"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-label={collapsed ? "사이드바 펴기" : "사이드바 접기"}
            title={collapsed ? "사이드바 펴기" : "사이드바 접기"}
            aria-expanded={!collapsed}
            className={[
              "inline-flex items-center justify-center w-8 h-8 rounded-full text-text-sub hover:text-text-main hover:bg-bg-hover",
              collapsed ? "" : "-mr-2",
            ].join(" ")}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* 화면이 낮아도 항목은 줄지 않고(shrink-0 — flex 기본값이면 간격이 눌린다) 목록만 스크롤된다(min-h-0) */}
      <nav className="flex min-h-0 flex-col gap-1.5 px-2 py-3 overflow-y-auto [&>*]:shrink-0">
        {adminMenu.map((item, idx) =>
          item.type === "link" ? (
            <SubLink key={`${item.to}-${idx}`} {...item} collapsed={collapsed} />
          ) : (
            <GroupLink key={`${item.title}-${idx}`} item={item} collapsed={collapsed} />
          ),
        )}
      </nav>

      <div className="mt-auto px-3 py-3 border-t border-line">
        {/* 접히면 로그아웃 아이콘만 — 이름 · 머리글자는 뺀다 */}
        <div className={["flex items-center gap-2 py-1.5", collapsed ? "justify-center" : "px-2"].join(" ")}>
          {!collapsed && (
            <>
              <div className="w-7 h-7 rounded-full bg-bg-sub shadow-border flex items-center justify-center text-[11px] font-medium text-text-sub shrink-0">
                {initial}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-medium text-text-main truncate">
                  {name}
                </div>
                <div className="text-[11px] text-text-sub truncate">관리자</div>
              </div>
            </>
          )}
          <button
            type="button"
            onClick={() => setLogoutModalOpen(true)}
            aria-label="로그아웃"
            title="로그아웃"
            className="
              shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full
              text-text-sub hover:text-text-main
              hover:bg-bg-hover active:bg-bg-active
              transition-colors duration-150
            "
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      <ConfirmModal
        open={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleLogout}
        title="로그아웃 하시겠습니까?"
        description={
          <>
            현재 세션이 종료됩니다.
            <br />
            콘솔에 다시 접근하려면 로그인해야 합니다.
          </>
        }
        variant="danger"
        icon={<LogOut />}
        size="sm"
        confirmLabel="로그아웃"
        cancelLabel="취소"
      />
    </aside>
  );
};

export default AdminSidebar;
