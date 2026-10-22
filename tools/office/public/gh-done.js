// GitHub 승인 창 — 건물이 연 작은 창이면 닫고, 닫을 수 없으면(새 탭으로 열었다) 건물 첫 화면으로
setTimeout(() => {
  window.close();
  setTimeout(() => location.replace('/'), 400);
}, 1200);
