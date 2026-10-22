// 소개 페이지의 움직임 — 칸막이에서 일하는 개미 직원 · 상자를 들고 지나가는 직원(사무실과 같은 그림), 설치 줄 타자, 대표 책상 대화, 단계 불빛.
// 움직임 줄이기를 켰거나 스크립트가 안 돌면 글은 처음부터 다 보인다 (HTML 그대로) — 여기서는 보이는 글을 바꾸지 않고 나타나는 순서만 바꾼다
import { drawCubicle, drawWalker, lookFor } from '/sprites.js';

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SHIRTS = ['#2f3340', '#b0476a', '#3d6fe0', '#2e7d57', '#8a5a2b', '#5b4bb7', '#9a3b3b'];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const someone = () => lookFor({ id: String(Math.random()) }, pick(SHIRTS), Math.random() < 0.5 ? { style: 'long', tie: false } : { tie: Math.random() < 0.5 });

// 화면에 보일 때만 돈다 (탭이 숨겨져도 멈춘다)
function whenVisible(node, on, off = () => {}) {
  new IntersectionObserver(([e]) => (e.isIntersecting ? on() : off()), { threshold: 0.25 }).observe(node);
}

// ── 첫 화면 거리: 위에 칸막이(일하는 직원) 한 줄, 아래로 상자를 든 직원이 오른쪽으로 지나간다 ──
function street() {
  const canvas = document.getElementById('street');
  if (!canvas) return;
  const SCALE = 2;
  const H = 66;
  const ctx = canvas.getContext('2d');
  const cell = Object.assign(document.createElement('canvas'), { width: 40, height: 44 });
  const body = Object.assign(document.createElement('canvas'), { width: 16, height: 22 });
  let W = 0;
  let desks = [];
  let ants = [];
  const layout = () => {
    W = Math.max(160, Math.round(canvas.clientWidth / SCALE));
    canvas.width = W;
    canvas.height = H;
    desks = Array.from({ length: Math.ceil(W / 46) + 1 }, (_, i) => ({ x: i * 46 + 3, look: someone(), busy: Math.random() < 0.75, frame: Math.floor(Math.random() * 4) }));
    ants = Array.from({ length: Math.max(3, Math.round(W / 90)) }, () => ({ x: Math.random() * W, speed: 10 + Math.random() * 12, look: someone(), box: Math.random() < 0.75, step: 0 }));
  };
  const draw = () => {
    ctx.clearRect(0, 0, W, H);
    for (const d of desks) {
      drawCubicle(cell.getContext('2d'), d.look, d.busy ? 'work' : 'idle', d.frame);
      ctx.drawImage(cell, d.x, 0);
    }
    for (const a of ants) {
      drawWalker(body.getContext('2d'), a.look, 'right', a.step, false);
      const x = Math.round(a.x);
      ctx.drawImage(body, x, 44);
      if (a.box) { // 가슴 앞의 상자 (사무실 설치 진행 그림과 같다)
        ctx.fillStyle = '#5a3d20'; ctx.fillRect(x + 12, 53, 11, 9);
        ctx.fillStyle = '#c8955a'; ctx.fillRect(x + 13, 54, 9, 7);
        ctx.fillStyle = '#e8c48c'; ctx.fillRect(x + 13, 56, 9, 1);
      }
    }
  };
  let timer = 0;
  let last = 0;
  let tick = 0;
  const loop = (now) => {
    timer = requestAnimationFrame(loop);
    if (now - last < 80) return; // 도트답게 초당 12장쯤
    const dt = Math.min(0.2, (now - last) / 1000);
    last = now;
    tick += 1;
    for (const d of desks) if (d.busy && tick % 2 === 0) d.frame += 1;
    for (const a of ants) {
      a.x += a.speed * dt;
      if (a.x > W + 4) { a.x = -26; a.look = someone(); a.box = Math.random() < 0.75; }
      if (tick % 2 === 0) a.step = (a.step + 1) % 2;
    }
    draw();
  };
  layout();
  draw();
  if (still) return;
  addEventListener('resize', () => { layout(); draw(); });
  whenVisible(canvas, () => { if (!timer) { last = performance.now(); timer = requestAnimationFrame(loop); } }, () => { cancelAnimationFrame(timer); timer = 0; });
}

// ── 설치 줄: 붙여 넣은 PowerShell 처럼 한 줄씩 ──
function terminal() {
  const pre = document.getElementById('term');
  if (!pre) return;
  const lines = pre.textContent.split('\n');
  const kind = (l) => (l.startsWith('>') ? 'say' : l.startsWith('입주 완료') ? 'done' : 'aside');
  const paint = (n, caret) => { // 아직 안 친 줄도 자리는 차지한다 (상자 높이가 늘지 않게)
    pre.replaceChildren(...lines.flatMap((l, i) => {
      const span = Object.assign(document.createElement('span'), { className: i < n ? kind(l) : `${kind(l)} later`, textContent: l });
      const out = [span];
      if (caret && i === n - 1) out.push(Object.assign(document.createElement('span'), { className: 'caret' }));
      if (i < lines.length - 1) out.push('\n');
      return out;
    }));
  };
  if (still) { paint(lines.length, false); return; }
  let timer = 0;
  const play = (n = 1) => {
    paint(n, true);
    timer = setTimeout(() => (n < lines.length ? play(n + 1) : (timer = setTimeout(() => play(1), 3500))), n === 1 ? 700 : 520);
  };
  whenVisible(pre, () => { if (!timer) play(); }, () => { clearTimeout(timer); timer = 0; paint(lines.length, false); });
}

// ── 대표 책상: 말 한 줄 → 직원들의 보고가 차례로 ──
function desk() {
  const log = document.getElementById('desk-log');
  const state = document.getElementById('desk-state');
  if (!log || still) return;
  const msgs = [...log.children];
  let timers = [];
  const reset = () => { timers.forEach(clearTimeout); timers = []; };
  const play = () => { // 아직 안 온 말풍선도 자리는 차지한다 (상자 높이가 늘지 않게)
    reset();
    msgs.forEach((m) => { m.classList.add('wait'); m.classList.remove('pop'); });
    state.textContent = '일하는 중';
    state.classList.remove('done');
    msgs.forEach((m, i) => timers.push(setTimeout(() => { m.classList.remove('wait'); m.classList.add('pop'); }, 300 + i * 1100)));
    timers.push(setTimeout(() => { state.textContent = '다 했어요'; state.classList.add('done'); }, 300 + msgs.length * 1100));
  };
  whenVisible(log, play, () => { reset(); msgs.forEach((m) => { m.classList.remove('wait'); }); });
}

// ── 단계: 지금 하는 단계에 불이 옮겨 간다 ──
function pipeline() {
  const steps = [...document.querySelectorAll('.pipe-step')];
  if (!steps.length || still) return;
  let i = 0;
  let timer = 0;
  const step = () => { steps.forEach((s, k) => s.classList.toggle('on', k === i)); i = (i + 1) % steps.length; };
  whenVisible(steps[0].parentElement, () => { if (!timer) { step(); timer = setInterval(step, 1200); } }, () => { clearInterval(timer); timer = 0; });
}

// ── 스크롤하면 하나씩: 화면에 들어온 것부터 떠오르고, 한 번 보이면 그대로 (같은 줄의 형제끼리 조금씩 늦게) ──
function reveal() {
  if (still || !('IntersectionObserver' in window)) return; // 처음부터 다 보인다
  document.documentElement.classList.add('js');
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -6% 0px' });
  for (const node of document.querySelectorAll('.reveal')) {
    const row = [...node.parentElement.children].filter((c) => c.classList.contains('reveal'));
    node.style.setProperty('--d', `${row.indexOf(node) * 70}ms`);
    io.observe(node);
  }
}

// ── 화면 밝기: 다크(기본) · 라이트. 사무실과 같은 키에 기억한다 (theme.js 가 그리기 전에 읽는다) ──
function themeToggle() {
  const btn = document.getElementById('theme-btn');
  if (!btn) return;
  const root = document.documentElement;
  const label = () => { const tip = root.dataset.theme === 'light' ? '다크 모드로' : '라이트 모드로'; btn.title = tip; btn.setAttribute('aria-label', tip); };
  btn.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('office-theme', root.dataset.theme); } catch { /* 저장소를 못 쓰면 이번 화면만 */ }
    label();
  });
  label();
}

themeToggle();
reveal();
street();
terminal();
desk();
pipeline();
