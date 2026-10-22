/* =====================================================================
   pages.js — 목차가 그리는 화면 목록. index.html 이 읽는다 (index.html 은 고치지 않는다)

   pages 한 줄 = 화면 하나: [zone, 묶음, ID, key, 이름, 설명, 기능, 꼬리표]
     zone  : "admin" · "client"
     묶음  : 목차의 소제목 (관리자는 사이드바 메뉴 순서)
     ID    : PRD/03_PAGE.md 의 P 번호 (없으면 앱 라우트 순서로 새로)
     key   : "admin/users" → screens/admin/users.html · specs/admin/users.md · specs/admin/users.tc.json
     설명  : 이 화면에서 무엇을 하는지 한두 문장 (목차 카드에 3줄까지)
     기능  : PRD 의 F-ID 들
     꼬리표: "기준 시안"(하나만 — 다른 시안이 따라 그린 화면) · "모바일" · "비로그인" · "메뉴 밖" · "전제" 등
   ===================================================================== */
window.SPEC = {
  service: "서비스 이름",
  tagline: "한 줄 소개",
  desc: "무엇을 하는 서비스인지 두 문장. 누가 어떤 화면에서 무엇을 하는지.",
  logo: "",
  features: { count: 0, label: "" },
  date: "2026-01-01",
  basis: "PRD/02_PRD.md · PRD/03_PAGE.md · DESIGN*.md · 실제 앱 frontend/src",
  zones: {
    admin: { label: "관리자 화면", tag: "PC 웹" },
    client: { label: "고객 화면", tag: "휴대폰" }
  },
  pages: [
    ["admin", "시작", "P1", "admin/login", "로그인", "이메일 · 비밀번호로 로그인.", ["F1"], ["모바일"]]
  ],
  removed: []
};
