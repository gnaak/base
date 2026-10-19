/* =====================================================================
   screen.js — 화면 시안 공통 동작 (프로젝트마다 같다 · 고치지 않는다)

   시안 HTML 이 </body> 바로 앞에서 이 순서로 부른다:
     <script src="https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js"></script>
     <script src="../../assets/dummy.js"></script>    예시 데이터 window.DUMMY
     <script src="../../assets/app.js"></script>      이 프로젝트의 메뉴 · 공통 부품 window.APP
     <script src="../../assets/screen.js"></script>

   1) 관리자 껍데기 — <body data-shell="admin" data-active="users.html"> 면 사이드바(APP.menu) + 상단 바(테마 토글)를 그리고
      body 의 원래 내용을 본문 자리(.admin-page)로 옮긴다
   2) APP.init(UI) — 여러 화면이 같이 쓰는 이 프로젝트만의 부품을 그린다 (app.js)
   3) 부품 동작 (속성만 달면 된다)
      data-open="모달id" · data-close · data-toast="문구" · .tabs 안 .tab(data-tab · data-tab-panel) · .toggle
      · .chip(data-multi 없는 .chips 는 하나만) · .radio-cards 안 .radio-card · data-manual(자동 동작 끄기)
   4) 전역 UI — UI.toast(msg) · UI.open(id) · UI.close(id) · UI.loading(title, seconds, done) · UI.pagination(total, current)
      · UI.go("x.html") · UI.icons() · UI.esc(s)
      스크립트로 다른 화면에 갈 때는 location.href 대신 UI.go — 파일 하나로 묶으면 시안이 about:srcdoc 이라 주소로는 못 간다

   시안은 화면 확인용이다 — 저장 · 서버 호출은 없고, 바뀐 값은 새로고침하면 처음으로 돌아간다.
   ===================================================================== */
(function () {
  "use strict";

  var APP = window.APP || {};

  function el(html) { var t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function icons() { if (window.lucide) window.lucide.createIcons(); }

  /* ---------- 1) 관리자 껍데기 ---------- */
  function buildAdminShell() {
    var body = document.body;
    if (body.getAttribute("data-shell") !== "admin") return;
    var active = body.getAttribute("data-active") || "";
    var brand = APP.brand || "admin";
    var user = APP.user || { initial: "관", name: "관리자" };

    function link(item) {
      return '<a class="side-link' + (item.href === active ? " active" : "") + '" href="' + item.href + '" title="' + esc(item.label) + '">' +
        '<i data-lucide="' + (item.icon || "circle") + '"></i><span>' + esc(item.label) + "</span></a>";
    }
    var nav = (APP.menu || []).map(function (m) {
      if (m.type !== "group") return link(m);
      return '<div class="side-group"><div class="side-group-title"><i data-lucide="' + (m.icon || "folder") + '"></i>' + esc(m.title) +
        '<i data-lucide="chevron-down" class="chev"></i></div><div class="side-group-items">' + (m.children || []).map(link).join("") + "</div></div>";
    }).join("");

    var shell = el(
      '<div class="admin">' +
        '<aside class="admin-side">' +
          '<div class="side-head"><span class="wordmark">' + esc(brand) + "</span>" +
            '<button type="button" class="icon-btn" data-collapse aria-label="사이드바 접기" title="사이드바 접기"><i data-lucide="panel-left-close"></i></button></div>' +
          '<nav class="side-nav">' + nav + "</nav>" +
          '<div class="side-foot"><span class="avatar">' + esc(user.initial) + '</span><div class="grow t-13 fw-500 truncate">' + esc(user.name) + "</div>" +
            '<button type="button" class="icon-btn" data-open="ui-logout" aria-label="로그아웃" title="로그아웃"><i data-lucide="log-out"></i></button></div>' +
        "</aside>" +
        '<div class="admin-main">' +
          '<header class="admin-top">' +
            '<button type="button" class="icon-btn menu-btn" data-nav-open aria-label="메뉴 열기"><i data-lucide="menu"></i></button>' +
            '<span class="wordmark">' + esc(brand) + "</span>" +
            '<div class="ml-auto theme-toggle" role="group" aria-label="화면 모드">' +
              '<button type="button" data-mode="light" aria-label="라이트"><i data-lucide="sun"></i></button>' +
              '<button type="button" data-mode="dark" aria-label="다크"><i data-lucide="moon"></i></button>' +
            "</div>" +
          "</header>" +
          '<div class="admin-scroll"><div class="admin-page"></div></div>' +
        "</div>" +
      "</div>"
    );
    var page = shell.querySelector(".admin-page");
    // 시안 본문(스크립트 · 모달 · 토스트 · 덮개 제외)을 본문 자리로 옮긴다
    Array.prototype.slice.call(body.childNodes).forEach(function (n) {
      if (n.nodeType === 1 && (n.tagName === "SCRIPT" || n.classList.contains("modal-backdrop") || n.classList.contains("toast") || n.classList.contains("loading-overlay"))) return;
      page.appendChild(n);
    });
    body.insertBefore(shell, body.firstChild);
    body.appendChild(el(
      '<div class="modal-backdrop" id="ui-logout" hidden><div class="modal sm" role="dialog" aria-modal="true">' +
        '<div class="confirm"><span class="confirm-icon danger"><i data-lucide="log-out"></i></span>' +
        '<div class="modal-title">로그아웃할까요?</div><div class="modal-desc">이 기기에서 로그아웃돼요.</div></div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-sub2" data-close>취소</button><a class="btn btn-danger" href="' + (APP.loginHref || "login.html") + '">로그아웃</a></div>' +
      "</div></div>"
    ));
    syncModeButtons();
  }

  /* 테마 토글 — 시안 문서의 data-theme 만 바꾼다 (목차가 넘겨 준 값 위에) */
  function currentMode() {
    var t = document.documentElement.getAttribute("data-theme");
    if (t) return t;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function syncModeButtons() {
    var mode = currentMode();
    document.querySelectorAll("[data-mode]").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-mode") === mode); });
  }
  new MutationObserver(syncModeButtons).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  /* ---------- 3) 부품 동작 ---------- */
  var toastTimer;
  function toast(msg) {
    var t = document.getElementById("ui-toast");
    if (!t) { t = el('<div class="toast" id="ui-toast" role="status" aria-live="polite"><i data-lucide="check"></i><span></span></div>'); document.body.appendChild(t); icons(); }
    t.querySelector("span").textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }
  function open(id) { var m = document.getElementById(id); if (m) { m.hidden = false; icons(); } }
  function close(id) { var m = typeof id === "string" ? document.getElementById(id) : id; if (m) m.hidden = true; }
  function loading(title, seconds, done) {
    var o = el('<div class="loading-overlay" role="alertdialog" aria-live="polite"><div class="loading-box"><span class="spinner"></span>' +
      '<div class="t-15 fw-600">' + esc(title) + '</div><div class="t-13 t-sub">약 ' + (seconds || 30) + '초 걸려요 · <span class="num" data-el>0</span>초 지남</div></div></div>');
    document.body.appendChild(o);
    var s = 0, iv = setInterval(function () { s += 1; o.querySelector("[data-el]").textContent = s; }, 1000);
    // 시안은 1.6초 뒤 끝난다
    setTimeout(function () { clearInterval(iv); o.remove(); if (done) done(); }, 1600);
  }
  function pagination(total, current) {
    var page = document.querySelector(".admin-page") || document.body;
    var old = page.querySelector(":scope > .pagination"); if (old) old.remove();
    total = Math.max(1, total || 1); current = current || 1;
    var html = '<nav class="pagination" aria-label="페이지"><button type="button" aria-label="이전 페이지 묶음"' + (current <= 5 ? " disabled" : "") + '><i data-lucide="chevron-left"></i></button>';
    for (var p = 1; p <= Math.min(total, 5); p++) html += '<button type="button" class="' + (p === current ? "active" : "") + '"' + (p === current ? ' aria-current="page"' : "") + ">" + p + "</button>";
    html += '<button type="button" aria-label="다음 페이지 묶음"' + (total <= 5 ? " disabled" : "") + '><i data-lucide="chevron-right"></i></button></nav>';
    page.appendChild(el(html));
    icons();
  }

  /* 다른 화면으로 — 묶은 파일(about:srcdoc)이면 목차가 그 화면을 연다 */
  var bundled = location.protocol === "about:";
  function go(href) {
    var m = String(href).match(/^(?:\.\.\/(admin|client)\/)?([\w-]+)\.html(?:[?#].*)?$/);
    if (bundled && m) {
      try { parent.__openScreen(m[1] || document.body.getAttribute("data-zone") || "admin", m[2]); } catch (e) { /* 목차 밖에서 열었으면 그대로 둔다 */ }
      return;
    }
    location.href = href;
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target : e.target.parentElement;
    var a;
    // 토스트는 먼저 — 모달의 '저장'처럼 닫기와 같이 달린다
    if ((a = t.closest("[data-toast]"))) { toast(a.getAttribute("data-toast")); }
    if ((a = t.closest("[data-open]"))) { e.preventDefault(); open(a.getAttribute("data-open")); return; }
    if (bundled && (a = t.closest("a[href]")) && /\.html(?:[?#].*)?$/.test(a.getAttribute("href")) && !/^[a-z]+:/i.test(a.getAttribute("href"))) {
      e.preventDefault(); go(a.getAttribute("href")); return;
    }
    if ((a = t.closest("[data-close]"))) { e.preventDefault(); close(a.closest(".modal-backdrop")); return; }
    if (t.classList && t.classList.contains("modal-backdrop")) { close(t); return; }
    if ((a = t.closest("[data-mode]"))) { document.documentElement.setAttribute("data-theme", a.getAttribute("data-mode")); return; }
    if ((a = t.closest("[data-collapse]"))) {
      var adm = a.closest(".admin"); adm.classList.toggle("collapsed");
      a.innerHTML = '<i data-lucide="' + (adm.classList.contains("collapsed") ? "panel-left-open" : "panel-left-close") + '"></i>'; icons(); return;
    }
    if ((a = t.closest("[data-nav-open]"))) { a.closest(".admin").classList.add("nav-open"); return; }
    if (t.closest(".admin.nav-open") && !t.closest(".admin-side")) { document.querySelector(".admin").classList.remove("nav-open"); }
    if ((a = t.closest(".tabs:not(nav) > .tab")) && !a.hasAttribute("data-manual")) {
      a.parentElement.querySelectorAll(".tab").forEach(function (b) { b.classList.toggle("active", b === a); b.setAttribute("aria-selected", b === a ? "true" : "false"); });
      var target = a.getAttribute("data-tab");
      var group = a.parentElement.getAttribute("data-tab-group");
      if (target) document.querySelectorAll("[data-tab-panel]").forEach(function (p) {
        if ((p.getAttribute("data-tab-group") || null) === (group || null)) p.hidden = p.getAttribute("data-tab-panel") !== target;
      });
    }
    if ((a = t.closest(".toggle")) && !a.hasAttribute("data-manual")) { a.classList.toggle("on"); a.setAttribute("aria-checked", a.classList.contains("on") ? "true" : "false"); }
    if ((a = t.closest(".chip")) && !a.hasAttribute("data-manual")) {
      var chips = a.closest(".chips");
      if (chips && !chips.hasAttribute("data-multi")) chips.querySelectorAll(".chip").forEach(function (c) { if (c !== a) c.classList.remove("on"); });
      a.classList.toggle("on");
    }
    if ((a = t.closest(".radio-card")) && !a.hasAttribute("data-manual")) {
      a.parentElement.querySelectorAll(".radio-card").forEach(function (c) { c.classList.toggle("on", c === a); });
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") document.querySelectorAll(".modal-backdrop:not([hidden])").forEach(close);
  });

  /* ---------- 끌어서 옮기기 — data-draggable 이 붙은 떠 있는 요소 (위치는 이 브라우저에 기억) ---------- */
  function makeDraggable(node, key) {
    var start = null, moved = false;
    function store(v) { try { if (v === undefined) return localStorage.getItem(key); localStorage.setItem(key, v); } catch (e) { return null; } }
    function clamp(x, y) {
      var w = node.offsetWidth || 160, h = node.offsetHeight || 40;
      return { x: Math.min(Math.max(8, x), window.innerWidth - w - 8), y: Math.min(Math.max(8, y), window.innerHeight - h - 8) };
    }
    function place(p) { node.style.left = p.x + "px"; node.style.top = p.y + "px"; node.style.right = "auto"; node.style.bottom = "auto"; }
    try { var saved = JSON.parse(store() || "null"); if (saved) place(clamp(saved.x, saved.y)); } catch (e) { /* 저장값이 깨졌으면 기본 자리 */ }
    node.style.touchAction = "none";
    if (!node.title) node.title = "끌어서 옮길 수 있어요";
    // 누른 뒤의 움직임은 창 전체에서 받는다 — 빨리 끌어 요소 밖으로 나가도 놓치지 않게
    function move(e) {
      if (!start) return;
      var dx = e.clientX - start.px, dy = e.clientY - start.py;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!moved) { moved = true; node.classList.add("dragging"); }
      place(clamp(start.x + dx, start.y + dy));
    }
    function end() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (start && moved) { var r = node.getBoundingClientRect(); store(JSON.stringify({ x: r.left, y: r.top })); node.classList.remove("dragging"); }
      start = null;
    }
    node.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      var r = node.getBoundingClientRect();
      start = { px: e.clientX, py: e.clientY, x: r.left, y: r.top }; moved = false;
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    });
    // 끌고 난 뒤의 클릭은 버튼 동작으로 치지 않는다
    node.addEventListener("click", function (e) { if (moved) { e.preventDefault(); e.stopImmediatePropagation(); moved = false; } }, true);
    window.addEventListener("resize", function () { if (node.style.left) place(clamp(parseFloat(node.style.left), parseFloat(node.style.top))); });
  }

  var UI = window.UI = { toast: toast, open: open, close: close, loading: loading, pagination: pagination, go: go, icons: icons, esc: esc, draggable: makeDraggable };

  /* ---------- 시작 ---------- */
  buildAdminShell();
  if (typeof APP.init === "function") APP.init(UI);
  document.querySelectorAll("[data-draggable]").forEach(function (node, i) {
    makeDraggable(node, "ui-drag:" + location.pathname + ":" + (node.id || node.getAttribute("data-draggable") || i));
  });
  icons();
})();
