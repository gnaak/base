import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ChartColumnIcon, Menu } from "lucide-react";

import AdminSidebar from "@/component/admin/layout/sideBar/sideBar";
import ThemeToggle from "@/component/common/themeToggle";
import { type AdminMenuItem } from "@/types/admin/sidebar";

/**
 * 관리자 메뉴 — **프로젝트마다 교체하는 자리다.**
 *
 * 단일 링크와 접히는 그룹 두 가지를 쓸 수 있다:
 *
 *   { type: "link",  label: "회원 목록", to: "/admin/users", icon: UsersIcon }
 *   { type: "group", title: "회원 관리", icon: UsersIcon, children: [
 *       { label: "전체", to: "/admin/users", icon: UsersIcon },
 *       { label: "탈퇴", to: "/admin/users/left", icon: UsersIcon },
 *   ]}
 *
 * `end: true` 는 정확히 그 경로일 때만 활성 표시한다 — `/admin` 처럼
 * 하위 경로를 여럿 가진 링크에 필요하다 (없으면 항상 활성으로 보인다).
 */
const adminMenu: AdminMenuItem[] = [
  {
    type: "link",
    label: "대시보드",
    to: "/admin",
    icon: ChartColumnIcon,
    end: true,
  },
];

/**
 * 관리자 레이아웃. **인증은 여기서 다루지 않는다.**
 *
 * 로그인 가드는 `App.tsx` 에서 이 컴포넌트를 감싸는 `<PrivateRoute authType="admin">`
 * 이 전담한다. 예전에는 같은 로직이 여기에도 인라인으로 있어서 두 곳을 같이 고쳐야 했다.
 *
 * `h-svh-safe` 를 쓰는 이유 — 모바일 브라우저의 주소창이 접히고 펴질 때 `100vh` 는
 * 화면 밖으로 삐져나가고, 맨 `h-svh` 는 body 의 safe-area 여백(노치 · 홈 바)만큼 넘쳐 화면 전체가 스크롤된다.
 *
 * 상단 바는 모든 폭에 있고 우측에 라이트/다크 토글을 둔다. md 미만에서는 사이드바가 숨는 대신
 * 상단 바 왼쪽의 메뉴 버튼이 같은 사이드바를 드로어로 연다. 페이지를 옮기면(경로가 바뀌면) 드로어는 저절로 닫힌다.
 */
const AdminLayout = () => {
  const [navOpen, setNavOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navOpen]);

  return (
    <div className="flex h-svh-safe overflow-hidden bg-bg text-text-main">
      <AdminSidebar adminMenu={adminMenu} />

      {navOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden" role="dialog" aria-modal="true" aria-label="관리자 메뉴">
          <div
            className="absolute inset-0 bg-overlay/40 animate-fade-in"
            onClick={() => setNavOpen(false)}
            aria-hidden="true"
          />
          <AdminSidebar adminMenu={adminMenu} mobile onClose={() => setNavOpen(false)} />
        </div>
      )}

      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <header className="h-14 shrink-0 flex items-center gap-2 px-3 md:px-6 border-b border-line bg-bg">
          {/* 워드마크는 md 이상에선 사이드바에 있다 */}
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="메뉴 열기"
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-full text-text-sub hover:text-text-main hover:bg-bg-hover"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="md:hidden font-mono text-[13px] font-medium tracking-tight text-text-main">
            base · admin
          </span>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>
        <div className="flex-1 overflow-y-auto scrollbar-hide">
          {/* 페이지네이션의 기준 상자 — 표가 짧으면 화면 맨 아래, 길면 표 끝 아래 15px 에 붙는다.
              아래 64px(페이지네이션 32px + 15px + 숨 쉴 틈)는 페이지네이션이 있는 화면만 비운다 (has-[[data-pagination]]) —
              설정 · 폼 화면 아래가 괜히 비지 않게.
              flex-col 이라 페이지 맨 바깥의 flex-1 이 남는 높이를 받는다. 페이지가 통째로 빈 EmptyState fill 은 이 상자 전체의 가운데에 온다 */}
          <div className="relative flex min-h-full flex-col has-[[data-pagination]]:pb-[64px]">
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  );
};

export default AdminLayout;
