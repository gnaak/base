// 그리기 전에 밝기부터 — office.js(모듈)는 화면을 한 번 그린 뒤에 돌아서, 라이트를 고른 사람도 새로고침마다 다크로 깜빡였다.
// head 에서 바로 읽어 <html data-theme> 을 정한다 (키는 office.js 의 THEME_KEY 와 같다)
try {
  if (localStorage.getItem('office-theme') === 'light') document.documentElement.dataset.theme = 'light';
} catch { /* 저장소를 못 쓰면 다크 */ }
