/* =====================================================================
   app.js — 이 프로젝트의 시안 껍데기. screen.js 보다 먼저 부른다

   menu  : frontend/src/container/admin/layout.tsx 의 adminMenu 그대로 (순서 · 묶음 · 이름).
           href 는 시안 파일 이름(screens/admin/ 안), icon 은 lucide 이름을 kebab-case 로 (ChartColumnIcon → chart-column)
   init  : 여러 화면에 똑같이 반복되는 이 프로젝트만의 부품(상세 화면 머리 · 단계 줄 등)을 [data-*] 자리에 그린다.
           한 화면에만 있는 것은 그 화면에 둔다. 없으면 비워 둔다
   ===================================================================== */
window.APP = {
  brand: "base · admin",
  user: { initial: "관", name: "관리자" },
  loginHref: "login.html",
  menu: [
    { type: "link", label: "대시보드", href: "home.html", icon: "chart-column" }
    // { type: "group", title: "회원 관리", icon: "users", children: [
    //   { label: "전체", href: "users.html", icon: "users" }
    // ] }
  ],
  init: function (UI) { /* 예: document.querySelectorAll("[data-order-head]").forEach(function (box) { box.innerHTML = "..."; }); */ }
};
