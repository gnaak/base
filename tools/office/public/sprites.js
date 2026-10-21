// 위에서 내려다본 도트 직원과 자리.
// cubicle: 40×44 (칸막이 · 책상 · 모니터 · 의자 · 직원), seat: 20×22 (회의 의자 · 직원)
// mode: idle(쉬는 중) · work(일하는 중) · sleep(휴직) · empty(빈자리)
const OUT = '#1b1d24';
const SKINS = [['#f7d7bb', '#e7b996'], ['#efc29d', '#d9a37c'], ['#d9a17a', '#bf835e'], ['#b97c55', '#9a623f'], ['#8d5a3b', '#714529']];
const HAIRS = [['#2b2420', '#4a3b33'], ['#3d2c22', '#5c4434'], ['#6b4a2f', '#8a6544'], ['#a07850', '#c09a6c'], ['#1f2430', '#3a4152'], ['#8a8f99', '#adb2bb']];
const STYLES = ['short', 'bob', 'long', 'bun', 'buzz', 'side'];
const ACCESSORIES = ['mug', 'plant', 'papers'];

function hash(text) {
  let h = 2166136261;
  for (const ch of text) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amount)).toString(16).padStart(2, '0');
  return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

export function lookFor(person, shirt, overrides = {}) {
  const h = hash(person.id);
  return {
    skin: SKINS[h % SKINS.length],
    hair: HAIRS[(h >>> 3) % HAIRS.length],
    style: STYLES[(h >>> 7) % STYLES.length],
    accessory: ACCESSORIES[(h >>> 11) % ACCESSORIES.length],
    shirt,
    dual: Boolean(person.lead),
    ...overrides,
  };
}

const pen = (ctx) => (color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };

// 뒤에서 본 머리 (cx: 머리 왼쪽 x, cy: 머리 위 y)
function head(p, look, x, y) {
  const [hair, light] = look.hair;
  const [skin] = look.skin;
  if (look.style === 'bun') { p(OUT, x + 3, y - 3, 4, 4); p(hair, x + 4, y - 2, 2, 2); }
  p(OUT, x + 1, y, 8, 9); p(OUT, x, y + 1, 10, 7);
  if (look.style !== 'long' && look.style !== 'bob') { p(skin, x, y + 4, 1, 2); p(skin, x + 9, y + 4, 1, 2); }
  p(look.style === 'buzz' ? light : hair, x + 1, y + 1, 8, 7);
  p(look.style === 'buzz' ? hair : light, x + 2, y + 1, 4, 1);
  if (look.style === 'side') p(light, x + 6, y + 1, 1, 4);
  if (look.style === 'long' || look.style === 'bob') {
    p(OUT, x - 1, y + 3, 12, look.style === 'long' ? 8 : 5);
    p(hair, x, y + 3, 10, look.style === 'long' ? 7 : 4);
  }
  if (look.headset) { p(HEADSET, x + 1, y + 2, 8, 1); p(HEADSET_CUP, x - 1, y + 3, 2, 4); p(HEADSET_CUP, x + 9, y + 3, 2, 4); p(HEADSET_LIGHT, x - 1, y + 4, 1, 1); } // 머리띠 · 양쪽 귀
}

// 헤드셋 (고객센터) — 밝은 머리띠(검은 머리에도 보이게) · 진한 귀 · 마이크 끝은 파랑
const HEADSET = '#d4d8df';
const HEADSET_CUP = '#3a404d';
const HEADSET_LIGHT = '#5b8cff';

function monitorScreen(p, x, y, w, h, mode, frame) {
  if (mode === 'work') {
    p('rgba(120,170,255,0.22)', x - 2, y - 1, w + 4, h + 3);
    p('#4f8ef7', x, y, w, h);
    p('#cfe0ff', x + 1, y + 1, w - 3 - (frame % 3), 1);
    p('#a9c6ff', x + 1, y + 3, 3 + ((frame * 2) % (w - 4)), 1);
    if (h > 4) p('#cfe0ff', x + 1, y + 5 - (h > 6 ? 0 : 1), w - 5, 1);
  } else if (mode === 'empty' || mode === 'sleep') {
    p('#1f2430', x, y, w, h);
  } else {
    p('#4a5a7a', x, y, w, h);
    p('#5d6f92', x + 1, y + 1, w - 4, 1);
  }
}

// opts.flip: 위아래를 뒤집는다 — 마주 보는 두 줄 자리의 윗줄(사람이 아래를 보고, 칸막이가 가운데)
export function drawCubicle(ctx, look, mode = 'idle', frame = 0, opts = {}) {
  ctx.save();
  ctx.clearRect(0, 0, 40, 44);
  if (opts.flip) { ctx.translate(0, 44); ctx.scale(1, -1); }
  cubicle(pen(ctx), look, mode, frame, opts);
  ctx.restore();
}

function cubicle(p, look, mode, frame, opts) {
  // 칸막이
  if (opts.partition !== false) {
    p('#a4acb7', 0, 0, 40, 4); p('#d3d8df', 0, 0, 40, 3); p('#f1f3f6', 0, 0, 40, 1);
    if (opts.color) p(opts.color, 1, 1, 38, 1);
    p('#a4acb7', 0, 0, 3, 30); p('#d3d8df', 0, 0, 2, 29); p('#f1f3f6', 0, 0, 1, 29);
    p('#a4acb7', 37, 0, 3, 30); p('#d3d8df', 38, 0, 2, 29); p('#f1f3f6', 38, 0, 1, 29);
  }

  // 책상
  p('#8f7a5a', 3, 3, 34, 16); p('#dcc9a6', 3, 3, 34, 13); p('#e6d6b8', 3, 3, 34, 1); p('#c4ad86', 3, 16, 34, 2);

  // 모니터
  if (look.dual) {
    for (const mx of [6, 21]) {
      p('#262a31', mx, 3, 13, 9);
      monitorScreen(p, mx + 1, 4, 11, 6, mode, frame + mx);
      p('#3a3f48', mx + 6, 12, 2, 1);
    }
  } else {
    p('#262a31', 13, 3, 14, 9);
    monitorScreen(p, 14, 4, 12, 6, mode, frame);
    p('#3a3f48', 19, 12, 2, 1);
  }

  // 키보드 · 마우스
  p('#cfd3da', 14, 14, 12, 3); p('#e8eaee', 14, 14, 12, 2);
  for (let i = 0; i < 5; i += 1) p('#bfc4cc', 15 + i * 2, 15);
  p('#e8eaee', 28, 14, 2, 3); p('#bfc4cc', 28, 14, 2, 1);

  // 소품
  if (look.deskPhone) { // 전화기 (통화 중이면 수화기는 손에)
    p('#2b2f36', 4, 12, 7, 5); p('#3a3f48', 5, 13, 5, 3); p('#8f97a3', 6, 14, 1, 1); p('#8f97a3', 8, 14, 1, 1);
    if (mode === 'work' && look.onCall) p('#1b1d24', 10, 13, 3, 1);
    else { p('#1b1d24', 4, 11, 7, 2); p('#3a3f48', 5, 11, 5, 1); }
  } else if (look.can) { // 에너지 음료 캔
    p('#1f2430', 5, 11, 4, 6); p('#4ccb7a', 5, 13, 4, 2); p('#c0c6cf', 5, 11, 4, 1);
  } else {
    p('#f1f1f1', 5, 12, 4, 4); p('#6b4226', 6, 13, 2, 2); p('#f1f1f1', 9, 13, 1, 2); // 머그
  }
  if (!look.dual && look.accessory === 'plant') {
    p('#c0663a', 31, 8, 4, 4); p('#9e4f2a', 31, 11, 4, 1);
    p('#3f8f4f', 30, 4, 6, 5); p('#5cb06b', 32, 3, 2, 2); p('#2f7a3f', 31, 7, 4, 1);
  } else if (!look.dual && look.accessory === 'papers') {
    p('#fafafa', 5, 4, 7, 6); p('#d4d4d8', 6, 5, 5, 1); p('#d4d4d8', 6, 7, 4, 1); p('#e4e4e7', 6, 9, 6, 1);
  } else if (!look.dual) {
    p('#3d5a80', 30, 5, 6, 2); p('#c0392b', 30, 7, 6, 2); p('#e0a63f', 31, 9, 5, 2); // 책 더미
  }

  // 의자
  p('#3f4450', 13, 23, 14, 11); p('#5c6270', 14, 23, 12, 9); p('#6f7685', 15, 23, 10, 1);
  p('#3f4450', 12, 32, 16, 4); p('#525866', 13, 32, 14, 2); p('#6f7685', 13, 32, 14, 1);
  p('#3f4450', 19, 36, 2, 2); p('#2c3039', 15, 38, 2, 1); p('#2c3039', 23, 38, 2, 1); p('#2c3039', 19, 39, 2, 1);

  cubiclePerson(p, look, mode, frame);
}

// 책상 앞 사람만 (같은 40×44 자리에). 마우스를 올렸을 때 테두리를 그리는 데도 쓴다
export function drawCubiclePerson(ctx, look, mode = 'idle', frame = 0, flip = false) {
  ctx.save();
  ctx.clearRect(0, 0, 40, 44);
  if (flip) { ctx.translate(0, 44); ctx.scale(1, -1); }
  cubiclePerson(pen(ctx), look, mode, frame);
  ctx.restore();
}

function cubiclePerson(p, look, mode, frame) {
  const { shirt } = look;
  const dark = shade(shirt, -26);
  const [skin] = look.skin;
  if (mode === 'empty') return;

  if (mode === 'sleep') {
    p(OUT, 12, 18, 16, 9); p(shirt, 13, 19, 14, 7); p(dark, 13, 25, 14, 1);
    p(OUT, 11, 12, 18, 6); p(dark, 12, 13, 16, 4); // 팔을 베고
    head(p, look, 15, 8);
    return;
  }

  // 몸 (뒤에서)
  p(OUT, 12, 22, 16, 8); p(shirt, 13, 23, 14, 6); p(shade(shirt, 18), 13, 23, 14, 1); p(dark, 13, 28, 14, 1);
  if (mode === 'work' && look.onCall) { // 통화: 왼손 수화기를 귀에, 오른손은 메모
    p('#fafafa', 23, 10, 8, 5); p('#d4d4d8', 24, 11, 6, 1); p('#d4d4d8', 24, 13, 5, 1); // 메모지
    p(OUT, 11, 15, 4, 9); p(dark, 12, 16, 2, 7); // 들어 올린 왼팔
    p('#1b1d24', 12, 12, 3, 8); p('#3a3f48', 13, 13, 1, 6); // 수화기
    const hand = frame % 2 === 0 ? 14 : 15;
    p(OUT, 24, hand, 4, 24 - hand); p(dark, 25, hand + 1, 2, 22 - hand); p(skin, 25, hand, 2, 1); p('#3d5a80', 27, hand - 2, 1, 3);
    p(look.skin[1], 18, 23, 4, 1);
    head(p, look, 15, 15);
    return;
  }
  // 팔과 손
  const typing = mode === 'work';
  const left = typing && frame % 2 === 0 ? 15 : 16;
  const right = typing && frame % 2 === 1 ? 15 : 16;
  p(OUT, 12, left, 4, 24 - left); p(dark, 13, left + 1, 2, 22 - left);
  p(OUT, 24, right, 4, 24 - right); p(dark, 25, right + 1, 2, 22 - right);
  p(skin, 13, left, 2, 1); p(skin, 25, right, 2, 1);
  // 머리
  p(look.skin[1], 18, 23, 4, 1);
  head(p, look, 15, 15);
}

// 임원 책상 48×44. 사람이 책상 뒤에 앉아 아래(문 쪽)를 본다. 모니터는 뒷면이 보인다
export function drawExecDesk(ctx, look, mode = 'idle', frame = 0) {
  const p = pen(ctx);
  ctx.clearRect(0, 0, 48, 44);
  // 등받이 높은 가죽 의자
  p('#1f1612', 14, 0, 20, 6); p('#3b2a22', 15, 1, 18, 4); p('#4f3a2e', 16, 1, 16, 1);
  p('#2b1f1a', 13, 5, 22, 12); p('#3b2a22', 14, 6, 20, 10);
  // 책상
  p('#3e2c22', 0, 17, 48, 19); p('#7a5a43', 1, 18, 46, 15); p('#8d6a50', 1, 18, 46, 1); p('#5e4433', 1, 33, 46, 3);
  p('#d4b04a', 19, 34, 10, 1); // 명패
  // 모니터 뒷면과 받침
  if (mode === 'work') p('rgba(120,170,255,0.35)', 13, 24, 22, 2);
  p('#262a31', 14, 25, 20, 6); p('#353a44', 15, 26, 18, 4); p('#2b2f36', 22, 31, 4, 2);
  // 키보드
  p('#cfd3da', 17, 21, 14, 3); p('#e8eaee', 17, 21, 14, 1);
  // 스탠드 · 서류 · 찻잔
  p('#2b2f36', 4, 19, 5, 5); p('#f2d27a', 5, 20, 3, 3);
  p('#fafafa', 37, 19, 8, 10); p('#d4d4d8', 38, 21, 6, 1); p('#d4d4d8', 38, 23, 5, 1); p('#e4e4e7', 38, 25, 6, 1);
  p('#f1f1f1', 6, 27, 5, 4); p('#8a5a3a', 7, 28, 3, 2);
  execPerson(p, look, mode, frame);
}

// 임원 책상의 사람만 (같은 48×44 자리에). 마우스 테두리용
export function drawExecPerson(ctx, look, mode = 'idle', frame = 0) {
  ctx.clearRect(0, 0, 48, 44);
  execPerson(pen(ctx), look, mode, frame);
}

// 오른쪽을 보는 세로로 긴 임원 책상 44×len (len 80 이상). 왼쪽 가운데에 등받이 높은 의자와 사람, 책상 위 듀얼 모니터(화면이 사람 쪽)
export function drawExecSide(ctx, look, mode = 'idle', frame = 0, len = 96) {
  const p = pen(ctx);
  ctx.clearRect(0, 0, 44, len);
  const c = Math.round(len / 2);
  // 의자
  p('#1f1612', 0, c - 10, 6, 20); p('#3b2a22', 1, c - 9, 4, 18); p('#4f3a2e', 1, c - 8, 1, 16);
  p('#2b1f1a', 5, c - 11, 12, 22); p('#3b2a22', 6, c - 10, 10, 20);
  // 책상
  p('#3e2c22', 17, 2, 19, len - 4); p('#7a5a43', 18, 3, 15, len - 6); p('#8d6a50', 18, 3, 1, len - 6); p('#5e4433', 33, 3, 3, len - 6);
  p('#d4b04a', 34, c - 5, 1, 10); // 명패
  // 듀얼 모니터
  for (const my of [c - 21, c + 2]) {
    if (mode === 'work') p('rgba(120,170,255,0.35)', 24, my, 3, 19);
    p('#262a31', 27, my, 5, 19); p('#353a44', 28, my + 1, 3, 17); p('#2b2f36', 31, my + 7, 2, 5);
  }
  // 키보드 · 마우스
  p('#cfd3da', 21, c - 7, 3, 14); p('#e8eaee', 21, c - 7, 1, 14); p('#e8eaee', 22, c + 10, 2, 3);
  // 양끝: 스탠드 · 찻잔 / 서류
  p('#2b2f36', 20, 5, 5, 5); p('#f2d27a', 21, 6, 3, 3);
  if (look.deskPhone) { p('#2b2f36', 26, 4, 7, 8); p('#3a3f48', 27, 5, 5, 6); p('#1b1d24', 26, 4, 2, 8); p('#8f97a3', 29, 6, 1, 1); p('#8f97a3', 29, 8, 1, 1); p('#d64545', 31, 6, 1, 1); } // 전화기 (누르면 부르기 메뉴)
  else { p('#f1f1f1', 27, 6, 4, 4); p('#8a5a3a', 28, 7, 2, 2); }
  p('#fafafa', 20, len - 15, 10, 8); p('#d4d4d8', 21, len - 13, 7, 1); p('#d4d4d8', 21, len - 11, 6, 1); p('#e4e4e7', 21, len - 9, 7, 1);
  sidePerson(ctx, look, mode, frame, c);
}

// 같은 자리의 사람만. 마우스 테두리용
export function drawExecSidePerson(ctx, look, mode = 'idle', frame = 0, len = 96) {
  ctx.clearRect(0, 0, 44, len);
  sidePerson(ctx, look, mode, frame, Math.round(len / 2));
}

// 앞을 보는 임원 사람을 90도 돌려 의자 위에 앉힌다 (머리가 왼쪽, 손이 키보드)
function sidePerson(ctx, look, mode, frame, c) {
  if (mode === 'empty') return;
  ctx.save();
  ctx.translate(0, c + 24);
  ctx.rotate(-Math.PI / 2);
  execPerson(pen(ctx), look, mode, frame);
  ctx.restore();
}

function execPerson(p, look, mode, frame) {
  if (mode === 'empty') return;
  const { shirt } = look;
  const dark = shade(shirt, -26);
  const [skin, skinDark] = look.skin;
  const [hair, light] = look.hair;
  if (mode === 'sleep') { // 책상에 엎드려
    p(OUT, 15, 9, 18, 10); p(shirt, 16, 10, 16, 8);
    p(OUT, 13, 17, 22, 5); p(dark, 14, 18, 20, 3);
    p(OUT, 19, 12, 10, 9); p(hair, 20, 13, 8, 7); p(light, 22, 13, 3, 1);
    return;
  }
  // 몸 (앞에서 위로 내려다본 모습)
  p(OUT, 15, 9, 18, 10); p(shirt, 16, 10, 16, 8); p(shade(shirt, 18), 16, 10, 16, 1);
  p('#f4f4f5', 22, 10, 4, 2); // 깃
  if (look.tie) { p('#b8322a', 23, 11, 2, 5); p('#8e241e', 23, 11, 2, 1); }
  // 팔과 손 (키보드 위)
  const typing = mode === 'work';
  const left = typing && frame % 2 === 0 ? 1 : 0;
  const right = typing && frame % 2 === 1 ? 1 : 0;
  p(OUT, 13, 12, 4, 10 - left); p(dark, 14, 13, 2, 8 - left); p(skin, 14, 21 - left, 3, 1);
  p(OUT, 31, 12, 4, 10 - right); p(dark, 32, 13, 2, 8 - right); p(skin, 31, 21 - right, 3, 1);
  // 머리 (얼굴이 아래를 본다)
  p(OUT, 19, 0, 10, 11); p(OUT, 18, 1, 12, 9);
  p(skin, 19, 4, 10, 6); p(hair, 19, 1, 10, 4); p(light, 21, 1, 4, 1);
  if (look.style === 'long' || look.style === 'bob') { p(hair, 18, 3, 2, 6); p(hair, 28, 3, 2, 6); }
  else { p(hair, 19, 4, 1, 2); p(hair, 28, 4, 1, 2); }
  if (look.style === 'bun') { p(OUT, 22, 0, 4, 2); p(hair, 23, 0, 2, 1); }
  p('#2b2226', 21, 6, 1, 2); p('#2b2226', 26, 6, 1, 2); p(skinDark, 23, 9, 2, 1);
}

// 회의 의자. dir: 'up'(테이블이 위) · 'down'(테이블이 아래). chair: false면 의자 없이 사람만(소파 · 빈백)
export function drawSeat(ctx, look, mode = 'idle', frame = 0, dir = 'up', opts = {}) {
  const p = pen(ctx);
  ctx.save();
  ctx.clearRect(0, 0, 20, 22);
  if (dir === 'down') { ctx.translate(0, 22); ctx.scale(1, -1); }
  const { shirt } = look;
  const dark = shade(shirt, -26);
  // 의자
  if (opts.chair !== false) { p('#3f4450', 3, 9, 14, 9); p('#5c6270', 4, 9, 12, 7); p('#3f4450', 2, 16, 16, 4); p('#6f7685', 3, 16, 14, 1); }
  if (mode !== 'empty') {
    p(OUT, 2, 8, 16, 8); p(shirt, 3, 9, 14, 6); p(shade(shirt, 18), 3, 9, 14, 1); p(dark, 3, 14, 14, 1);
    const up = mode === 'work' ? frame % 2 : -1;
    p(OUT, 2, up === 0 ? 1 : 2, 4, 9); p(dark, 3, up === 0 ? 2 : 3, 2, 7);
    p(OUT, 14, up === 1 ? 1 : 2, 4, 9); p(dark, 15, up === 1 ? 2 : 3, 2, 7);
    p(look.skin[0], 3, up === 0 ? 1 : 2, 2, 1); p(look.skin[0], 15, up === 1 ? 1 : 2, 2, 1);
    head(p, look, 5, 1);
  }
  ctx.restore();
}

// 걷는 사람 16×22 (대표 캐릭터, 쉬는 직원). dir: down · up · left · right, step: -1(서 있음) · 0 · 1
export function drawWalker(ctx, look, dir = 'down', step = -1, carry = false) { // carry: 보고서(서류 묶음)를 들고 간다
  const p = pen(ctx);
  ctx.save();
  ctx.clearRect(0, 0, 16, 22);
  if (dir === 'right') { ctx.translate(16, 0); ctx.scale(-1, 1); }
  const side = dir === 'left' || dir === 'right';
  const { shirt } = look;
  const dark = shade(shirt, -26);
  const [skin] = look.skin;
  const [hair, light] = look.hair;
  const lift = (n) => (step === n ? 1 : 0);

  p('rgba(0,0,0,0.25)', 3, 20, 10, 2); // 그림자
  // 다리
  p('#14161c', 4, 15, 4, 6); p('#14161c', 8, 15, 4, 6);
  p('#2b2f3a', 5, 15, 2, 4 - lift(0)); p('#2b2f3a', 9, 15, 2, 4 - lift(1));
  p('#0e0f13', 5, 19 - lift(0), 2, 1); p('#0e0f13', 9, 19 - lift(1), 2, 1);
  // 몸과 팔
  p(OUT, 3, 9, 10, 7); p(shirt, 4, 10, 8, 5); p(dark, 4, 14, 8, 1);
  if (side) {
    p(OUT, 6, 10 + lift(0), 4, 6); p(dark, 7, 11 + lift(0), 2, 4); p(skin, 7, 15 + lift(0), 2, 1);
  } else {
    p(OUT, 1, 10 + lift(0), 3, 6); p(dark, 2, 10 + lift(0), 1, 4); p(skin, 2, 14 + lift(0), 1, 1);
    p(OUT, 12, 10 + lift(1), 3, 6); p(dark, 13, 10 + lift(1), 1, 4); p(skin, 13, 14 + lift(1), 1, 1);
    if (dir === 'down') {
      p('#f4f4f5', 6, 10, 4, 1);
      if (look.tie) { p('#b8322a', 7, 10, 2, 4); p('#8e241e', 7, 10, 2, 1); }
    }
  }
  if (carry && dir === 'down') { p(OUT, 3, 11, 10, 6); p('#f4f4f5', 4, 12, 8, 4); p('#c9ced6', 5, 13, 6, 1); p('#c9ced6', 5, 14, 4, 1); p(skin, 3, 13, 1, 2); p(skin, 12, 13, 1, 2); } // 가슴 앞에 든 서류 · 양손
  else if (carry && side) { p(OUT, 0, 11, 6, 5); p('#f4f4f5', 1, 12, 4, 3); p('#c9ced6', 1, 13, 3, 1); } // 앞으로 내민 서류
  else if (carry) { p('#f4f4f5', 1, 13, 2, 3); p(OUT, 1, 12, 2, 1); } // 뒷모습: 옆으로 삐죽 보이는 서류
  // 머리
  p(OUT, 3, 0, 10, 10); p(OUT, 2, 1, 12, 8);
  const long = look.style === 'long';
  const soft = long || look.style === 'bob'; // 긴머리 · 단발: 볼터치
  if (dir === 'up') {
    p(hair, 3, 1, 10, 8); p(light, 5, 1, 4, 1);
    if (long) p(hair, 4, 9, 8, 4); // 등까지 내려온 머리
  } else if (side) {
    p(skin, 3, 3, 7, 6); p(hair, 3, 1, 10, 3); p(hair, 9, 3, 4, 5); p(light, 5, 1, 3, 1);
    if (long) p(hair, 9, 8, 4, 5);
    p('#2b2226', 4, 5, 1, 2); p(look.skin[1], 3, 7, 2, 1);
    if (soft) p('#e8a0a8', 5, 7, 1, 1);
  } else {
    p(skin, 3, 3, 10, 6); p(hair, 3, 1, 10, 3); p(hair, 3, 3, 1, 3); p(hair, 12, 3, 1, 3); p(light, 5, 1, 4, 1);
    if (long) { p(OUT, 1, 3, 3, 11); p(OUT, 12, 3, 3, 11); p(hair, 2, 3, 2, 10); p(hair, 12, 3, 2, 10); p('#f2a3ad', 11, 1, 2, 1); } // 어깨 아래까지 · 머리핀
    else if (look.style === 'bob') { p(hair, 2, 3, 2, 6); p(hair, 12, 3, 2, 6); }
    p('#2b2226', 6, 5, 1, 2); p('#2b2226', 9, 5, 1, 2); p(look.skin[1], 7, 8, 2, 1);
    if (soft) { p('#e8a0a8', 4, 7, 1, 1); p('#e8a0a8', 11, 7, 1, 1); }
  }
  if (look.headset) { // 머리띠 · 귀 · (앞 · 옆이면) 입가로 오는 마이크
    if (side) { p(HEADSET, 8, 0, 3, 1); p(HEADSET, 10, 1, 1, 2); p(HEADSET_CUP, 9, 3, 3, 4); p(HEADSET_CUP, 6, 7, 3, 1); p(HEADSET_LIGHT, 5, 7, 1, 1); }
    else {
      p(HEADSET, 3, 0, 10, 1); p(HEADSET, 2, 1, 1, 2); p(HEADSET, 13, 1, 1, 2); p(HEADSET_CUP, 1, 3, 2, 4); p(HEADSET_CUP, 13, 3, 2, 4);
      if (dir === 'down') { p(HEADSET_CUP, 3, 7, 2, 1); p(HEADSET_LIGHT, 5, 8, 1, 1); }
    }
  }
  ctx.restore();
}
