// 첫 페인트 전에 다크모드를 정한다 — index.html 의 <head> 가 동기(async · defer 없이)로 부른다.
// React 가 뜬 뒤에 .dark 를 붙이면 흰 화면이 한 번 번쩍인다.
// 규칙은 src/context/ThemeProvider.tsx 와 같다 (localStorage "theme": light | dark, 없으면 OS 설정).
// 인라인이 아니라 파일인 이유: CSP(deploy/site.conf)의 script-src 'self' 만으로 돌게 — 인라인이면 내용이 바뀔 때마다 해시를 맞춰야 한다
(function () {
  try {
    var saved = localStorage.getItem("theme");
    var dark = saved === "dark" || (saved !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
  } catch (e) {}
})();
