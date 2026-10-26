import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';
import { drawCubicle, drawCubiclePerson, drawExecDesk, drawExecPerson, drawExecSide, drawExecSidePerson, drawSeat, drawWalker, lookFor } from '/sprites.js';
import { makeLayout, makeLobby, makeOutside, drawScene, drawOutside, drawTvScreen, drawBall, drawLive } from '/scene.js';

// 취소선은 ~~두 개~~ 만 — "08~20시 · 00~55분" 처럼 범위에 쓴 물결 하나가 취소선이 되지 않게
marked.use({ tokenizer: { del(src) { return src.startsWith('~~') ? false : undefined; } } });
// 굵게는 한 줄 안의 **별표 둘 사이** 면 된다 — 표준 규칙은 "**검사(full)**로" 처럼 닫는 별표 앞이 문장부호고 뒤에 조사가 붙으면 굵게로 안 쳐서 별표가 그대로 보였다
// 여기서 못 잡은 것(여러 줄 · 띄어 쓴 별표)은 원래 규칙이 본다
marked.use({
  extensions: [{
    name: 'strongKo',
    level: 'inline',
    start: (src) => src.indexOf('**'),
    tokenizer(src) {
      const m = /^\*\*(?=\S)([^\n]*?\S)\*\*(?!\*)/.exec(src);
      return m ? { type: 'strong', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) } : undefined;
    },
  }],
});

const token = document.querySelector('meta[name="office-token"]').content;
const $ = (id) => document.getElementById(id);

let org = null;
// 층이 하나면 사무실 입구 → 1층 로비(층 0) → 정문 밖(흡연 구역 · 층 -1). 층 번호가 하나씩 이어져야 직원 길 찾기가 층을 건넌다
const LOBBY = 0;
const OUT = -1;
let floorNo = 1; // 보고 있는 층
let aspect = 0;
let scale = 2;
let meetingOn = false;
let founderBusyUntil = 0;
let connected = false;
let busy = false;
let busySince = 0;
let queued = 0;
let lastFail = ''; // 마지막 턴이 실패로 끝난 이유 — 일이 끝났다는 알림 대신 "멈췄어요" 로
let usage = { today: {}, total: {} };
let usageRange = 'today';
let limits = null; // Claude Code 사용량 — { session: {u, resetsAt}, week: {u, resetsAt}, status } (채팅창 아래 작게)
const layouts = new Map(); // 층 -> 배치
const backgrounds = new Map(); // 층 -> 배경 캔버스
const people = new Map(); // 직원 id -> 상태 (place: desk · rest · meeting · board, at: 서 있던 곳)
const spots = new Map(); // 직원 id -> 자기 자리
const meetSeats = new Map(); // 직원 id -> 회의실 자리 (주간회의)
const boardSeats = new Map(); // 직원 id -> 이사회실 자리 (심사부가 일할 때)
const visits = new Map(); // 쉬러 간 직원 id -> { floor, idx, until }
const trips = new Map(); // 걷는 중인 직원 id -> 길
const errands = new Map(); // 다른 직원 자리에 들른 직원 id -> { floor, x, y, dir, to, kind, lines, until }
const finished = new Map(); // 방금 일을 끝낸 직원 id -> 시각 (다음 직원에게 일을 넘기러 간다)
const restSprites = new Map(); // 직원 id -> { key, canvas }
const floatTags = new Map(); // 걷거나 쉬는 직원 이름표
let overlayItems = [];

// 대표 캐릭터
const player = { floor: 1, x: 0, y: 0, dir: 'up', seated: true, moving: false, walk: 0, placed: false, target: null, canvas: null, drawn: '' };
let devServer = { up: false, web: 0 }; // scripts/dev.mjs 가 띄운 화면 — 떠 있으면 대표 자리 모니터에 불
let github = null; // { git, remote, repoUrl, branch, dirty, hasCommit, placeholder, slug } — 내 PC 사무실의 git 상태 (hello 로 옴). GitHub 올리기 버튼 · 모달
let gp = { list: '', note: '', repos: [], me: '', owner: null, page: 0, filter: '', pick: '', open: false }; // 건물의 GitHub 로그인으로 받은 내 레포 (연결 창 — 내 PC 사무실이 없어도)
let gpRender = null; // 연결 창이 떠 있으면 그 고르기 칸을 다시 그린다
// 대표실 퍼팅 (미니게임) — 아래 "미니게임: 퍼팅"
const putt = { on: false, phase: '', t: 0, aim: 0, power: 0, ball: null, mat: null, brk: 0, streak: 0, best: 0, msg: '' };
try { putt.best = Number(localStorage.getItem('office-putt-best')) || 0; } catch { /* 기억 못 하면 0 부터 */ }
const keys = new Set();

// 요청 머리: 토큰 + (건물 서버면) 나 · 내 열쇠 · 여왕개미 열쇠
const officeHeaders = () => ({
  'X-Office-Token': token,
  ...(me ? { 'X-Office-Me': me.id, 'X-Office-Key': me.key } : {}),
  ...(adminKey ? { 'X-Office-Admin': adminKey } : {}),
  ...(myProject ? { 'X-Office-Project': myProject } : {}),
});
// project: 건물에서 보고 있는 프로젝트가 아닌 다른 내 프로젝트로 보낼 때 (층별 안내에서 지우기)
const api = (path, body, project) =>
  fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...officeHeaders(), ...(project ? { 'X-Office-Project': project } : {}) },
    body: JSON.stringify(body ?? {}),
  });

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function offscreen(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}
player.canvas = offscreen(16, 22);

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 화면은 돈다 */ } },
};

// ── 나 · 같이 있는 사람 ───────────────────────────────
// 처음 들어올 때 남/여와 이름을 고른다(이 브라우저에 둔다). 나는 내 사무실의 대표 — 대표 자리 · 걷는 모습이 고른 캐릭터가 된다.
// 로비 · 밖에서는 같은 서버에 들어온 사람끼리 서로 보인다 (사무실 안은 각자 것)
let me = (() => {
  try {
    const v = JSON.parse(store.get('office.me') ?? 'null');
    return v?.id && v?.name ? v : null;
  } catch { return null; }
})();
const others = new Map(); // 같이 있는 사람 id -> 서버가 보낸 자리 + { dx, dy(그리는 자리), look, canvas, drawn, walk, tag }
let hub = false; // 건물 서버 — 일 맡기기 · 결재 같은 주인 기능이 없다
// 건물 입장: 내 비밀 열쇠(key — id 는 남에게 보이니 따로), 입장 상태(pending · approved · denied), 여왕개미 열쇠(#admin=… 로 한 번 연 브라우저)
const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
if (me && !me.key) { me.key = randomKey(); store.set('office.me', JSON.stringify(me)); }
let myStatus = '';
let hubRoom = null; // 건물: 보고 있는 방 { online(그 프로젝트 사무실이 붙어 있나), project }
let myProject = store.get('office.project') ?? ''; // 건물: 보고 있는 내 프로젝트 id
let myProjects = []; // 건물: 내 프로젝트 칩 [{ id, name, online, busy }]
let directory = []; // 건물: 층별 안내 — 켜진 방들 [{ owner, project, busy, working }]
let install = null; // 건물: 내 PC 에서 도는 설치 줄 { code, steps: { 단계: { state, note } }, at, dismissed(닫았다), closed(끝나 닫았다) }
let adminKey = store.get('office.admin') ?? '';
{
  const m = location.hash.match(/admin=([0-9a-f]{16,80})/i);
  if (m) {
    adminKey = m[1];
    store.set('office.admin', adminKey);
    history.replaceState(null, '', location.pathname + location.search); // 열쇠를 주소창에 남기지 않는다
  }
}
const lookOf = (id, gender) => lookFor({ id }, gender === 'f' ? '#b0476a' : '#2f3340', gender === 'f' ? { style: 'long', tie: false } : { style: 'short', tie: true });

const deptOf = (person) => org.depts.find((d) => d.id === person.dept);
const label = (person) => (person.title && !person.name.endsWith(person.title) ? `${person.name} ${person.title}` : person.name);
const whoName = (id) => (id === 'ceo' ? '대표' : people.get(id) ? label(people.get(id).person) : id);
const colorOf = (id) => {
  const state = people.get(id);
  return state ? state.look.shirt : '#9aa0a6';
};
const floorOf = (id) => spots.get(id)?.floor ?? 1;
const restSpot = (v) => (v ? layouts.get(v.floor)?.rest[v.idx] : undefined);
const atPlace = (id, place) => people.get(id)?.place === place && !trips.has(id);

// ── 세계 만들기 ───────────────────────────────────
function buildPeople() {
  people.clear();
  for (const person of org.staff) {
    const extra = person.look ?? {};
    // 팀 티 내기: 리서치 책상엔 전화기(work 'phone' 은 일할 때 수화기), 개발은 듀얼 모니터 · 에너지 음료, 기획은 서류 더미
    const theme = deptOf(person)?.theme;
    const habits = { deskPhone: theme === 'research', onCall: person.work === 'phone' };
    if (theme === 'dev') Object.assign(habits, { dual: true, can: true });
    if (theme === 'plan') habits.accessory = 'papers';
    people.set(person.id, {
      person,
      look: lookFor(person, extra.shirt ?? deptOf(person)?.shirt ?? '#9aa0a6', { ...habits, ...extra }),
      working: false, waiting: false, activity: '', word: '', wordUntil: 0, place: 'desk', at: null,
      talking: false, facing: false, greet: '', greetUntil: 0, greetAt: 0, line: '', lineUntil: 0, chatAt: 0,
    });
  }
}

function layoutWorld(asp) {
  aspect = asp;
  layouts.clear();
  backgrounds.clear();
  navs.clear();
  spots.clear();
  meetSeats.clear();
  boardSeats.clear();
  for (const floor of org.floors) {
    const L = makeLayout(org, floor.no, asp);
    layouts.set(floor.no, L);
    const bg = offscreen(L.W, L.H);
    drawScene(bg.getContext('2d'), L);
    backgrounds.set(floor.no, bg);
    for (const pod of L.pods) { // 마주 앉는 윗줄은 뒤집힌 자리(flip), 팀장은 왼쪽 끝 세로 책상
      for (const d of pod.desks) spots.set(d.id, { floor: floor.no, kind: 'cubicle', x: d.x, y: d.y, color: pod.color, partition: true, flip: d.face === 'down', canvas: offscreen(40, 44), drawn: '' });
      if (pod.lead) spots.set(pod.lead.id, { floor: floor.no, kind: 'exec', dir: 'right', len: pod.lead.len, x: pod.lead.x, y: pod.lead.y, canvas: offscreen(44, pod.lead.len), drawn: '' });
    }
    for (const room of L.rooms) {
      for (const d of room.desks) {
        spots.set(d.id, d.exec // dir 'right' 면 세로로 긴 책상 44×len
          ? { floor: floor.no, kind: 'exec', dir: d.dir ?? 'down', len: d.len ?? 96, x: d.x, y: d.y, canvas: d.dir === 'right' ? offscreen(44, d.len ?? 96) : offscreen(48, 44), drawn: '' }
          : { floor: floor.no, kind: 'cubicle', x: d.x, y: d.y, partition: false, canvas: offscreen(40, 44), drawn: '' });
      }
      for (const s of room.seats) {
        const seat = { floor: floor.no, kind: 'seat', x: s.x, y: s.y, dir: s.dir, canvas: offscreen(20, 22), drawn: '' };
        if (room.kind === 'meeting') meetSeats.set(s.id, seat);
        else if (room.kind === 'board') boardSeats.set(s.id, seat);
        else spots.set(s.id, seat);
      }
    }
  }
  const ground = layouts.get(1);
  if (ground?.single) { // 1층 로비, 그 밖: 건물 앞 보도 · 흡연 부스 · 차도
    const lobby = makeLobby(org, ground, OUT);
    layouts.set(LOBBY, lobby);
    for (const s of lobby.seats ?? []) spots.set(s.id, { floor: LOBBY, kind: s.stand ? 'stand' : 'seat', x: s.x, y: s.y, dir: s.dir, canvas: s.stand ? offscreen(16, 22) : offscreen(20, 22), drawn: '' });
    const lb = offscreen(lobby.W, lobby.H);
    drawScene(lb.getContext('2d'), lobby);
    backgrounds.set(LOBBY, lb);
    const O = makeOutside(org, ground);
    O.floorNo = OUT;
    O.links = { [LOBBY]: O.stairs };
    ground.links = { [LOBBY]: ground.stairs };
    layouts.set(OUT, O);
    for (const s of O.seats ?? []) spots.set(s.id, { floor: OUT, kind: 'seat', x: s.x, y: s.y, dir: s.dir, bench: s.bench, hidden: s.hidden, canvas: offscreen(20, 22), drawn: '' });
    const bg = offscreen(O.W, O.H);
    drawOutside(bg.getContext('2d'), O);
    backgrounds.set(OUT, bg);
  }
  for (const [id, v] of visits) if (!restSpot(v)) visits.delete(id);
  errands.clear(); // 들를 자리 좌표가 바뀌었다
  buildNpcs();
  snapAll();
  if (player.seated || !player.placed) seatPlayer();
  else if (blocked(player.x, player.y, player.floor, true)) placeAtStairs(player.floor);
  player.placed = true;
}

// 걷던 사람은 가던 곳에 바로 놓는다(처음 열 때, 배치가 바뀔 때)
function snapAll() {
  trips.clear();
  for (const [id, state] of people) {
    if (state.person.human) continue;
    state.place = wantPlace(id);
    state.at = standPoint(id, state.place);
  }
}

// ── 대표 캐릭터 ───────────────────────────────────
// 옆으로 놓인 임원 책상(대표)의 의자 아래쪽 곁 — 아래에서도 앉고, 그러면 아래로 일어난다
const chairBelow = (spot) => (spot.kind === 'exec' && spot.dir === 'right' ? { x: spot.x + 12, y: spot.y + spot.len / 2 + 16 } : null);

function seatPlayer(fromY = null) {
  const desk = spots.get('founder');
  if (!desk) return;
  const below = chairBelow(desk);
  const side = below && fromY != null && fromY > desk.y + desk.len / 2 ? below : chairPoint(desk); // 일어나면 앉으러 온 쪽 의자 곁에 선다
  player.floor = desk.floor;
  player.x = side.x;
  player.y = side.y;
  player.dir = desk.kind === 'exec' && desk.dir === 'right' ? 'down' : 'up';
  player.seated = true;
}

// no 층의, from 층에서 들어오는 문 앞에 선다 (로비: 엘리베이터에서 내리거나 정문으로 들어온다)
function moveTo(no, from) {
  const r = layouts.get(no).links?.[from] ?? layouts.get(no).stairs;
  player.floor = no;
  player.x = r.x + r.w / 2;
  player.y = r.y + r.h / 2;
  player.seated = false;
  showFloor(no);
}

function placeAtStairs(no) {
  const st = layouts.get(no).stairs;
  player.floor = no;
  player.x = st.x + st.w / 2;
  player.y = st.y + st.h / 2;
  player.seated = false;
}

// 문 (대표실 · 실장실 · 화장실). 처음엔 닫혀 있고 E 로 열고 닫는다. 직원은 지나갈 때 스스로 열고 지나간다
const doorState = new Map(); // '층:x:y' -> 열림
const doorKey = (floor, d) => `${floor}:${d.x}:${d.y}`;
const doorOpen = (floor, d) => doorState.get(doorKey(floor, d)) === true;

// 로비 출입 게이트: 오늘 비밀번호로 한 번 확인하면(gatePass) 그날은 E 로 찍고 지나간다. 나갈 때(위 → 아래)는 그냥 열린다.
// 직원은 출입증이 있어 막지 않는다 (길 찾기 격자에 넣지 않는다)
let gatePass = false;
let gateStrict = false; // 받은 PC — 게이트에서 틀린 것도 3번이면 .claude 삭제
let gateOpenUntil = 0;
const gateOpen = (g) => performance.now() < gateOpenUntil || player.y < g.y; // 안쪽(위)에 있으면 나가는 길

// doors: 닫힌 문도 막는다 (나만 — 직원 길 찾기 격자에는 넣지 않는다)
function blocked(x, y, floor, doors = false) {
  const L = layouts.get(floor);
  if (!L) return true;
  const box = { x: x - 5, y: y - 3, w: 10, h: 4 };
  if (box.x < L.left || box.x + box.w > L.right || box.y < L.top || box.y + box.h > L.H - 18) return true;
  const hits = (b) => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y;
  if (doors && (L.doors ?? []).some((d) => !doorOpen(floor, d) && hits(d))) return true;
  if (doors && (L.gates ?? []).some((g) => !gateOpen(g) && hits(g))) return true;
  return L.blockers.some(hits);
}

const inside = (x, y, r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

function approachPoint(spot) {
  if (spot.kind === 'point') return { x: spot.x, y: spot.y + 6 };
  if (spot.kind === 'stand') return { x: spot.x + 8, y: spot.y + 52 }; // 카운터 앞에서 말을 건다
  if (spot.kind === 'exec') return spot.dir === 'right' ? { x: spot.x + 46, y: spot.y + spot.len / 2 } : { x: spot.x + 24, y: spot.y + 46 }; // 책상 앞에서 마주 본다
  if (spot.kind === 'cubicle') return spot.flip ? { x: spot.x + 20, y: spot.y } : { x: spot.x + 20, y: spot.y + 44 };
  return spot.dir === 'down' ? { x: spot.x + 10, y: spot.y - 6 } : { x: spot.x + 10, y: spot.y + 28 };
}

// 두 점 사이에 벽이나 닫힌 문이 있나 (2칸마다 짚어 본다). 가구는 넘어가 앉으니 보지 않는다 — 벽 너머 변기를 쓰지 않게
function wallBetween(floor, x0, y0, x1, y1) {
  const L = layouts.get(floor);
  const walls = [...(L?.walls ?? []), ...(L?.doors ?? []).filter((d) => !doorOpen(floor, d))];
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
  for (let k = 0; k <= n; k += 1) {
    const x = x0 + ((x1 - x0) * k) / n;
    const y = y0 + ((y1 - y0) * k) / n;
    if (walls.some((w) => x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h)) return true;
  }
  return false;
}

function findTarget() {
  if (player.seated) return phoneBox(player.floor) ? { kind: 'phone' } : null; // 앉아 있으면 E 는 전화
  if (player.using) return { kind: 'use', i: player.using.i, s: player.using.s };
  const L = layouts.get(player.floor);
  for (const [to, r] of Object.entries(L.links ?? {})) if (L.lobby && inside(player.x, player.y, r)) return { kind: 'link', to: Number(to) };
  for (const g of L.gates ?? []) if (player.y > g.y && inside(player.x, player.y, { x: g.x - 4, y: g.y, w: g.w + 8, h: 22 })) return { kind: 'gate' };
  for (const t of L.tenants ?? []) if (inside(player.x, player.y, t.zone)) return { kind: 'tenant', tenant: t };
  if (!L.lobby && inside(player.x, player.y, L.stairs)) return { kind: 'stairs' };
  if (L.smokeArea && inside(player.x, player.y, L.smokeArea)) return { kind: 'smoke' };
  const board = player.floor === LOBBY ? L.furniture.find((f) => f.type === 'directory') : null; // 로비의 층별 안내판 앞
  if (board && Math.hypot(player.x - (board.x + board.w / 2), player.y - (board.y + board.h + 14)) < 28) return { kind: 'directory' };
  const phone = phoneBox(player.floor);
  if (phone && Math.hypot(player.x - (phone.x + 5), player.y - (phone.y + 5)) < 18) return { kind: 'phone' };
  const docs = docsBox(player.floor);
  if (docs && Math.hypot(player.x - (docs.x + docs.w / 2), player.y - (docs.y + docs.h / 2)) < 18) return { kind: 'docs' };
  for (const d of L.doors ?? []) { // 문 칸 앞뒤 14 안
    if (inside(player.x, player.y, { x: d.x - 4, y: d.y - 14, w: d.w + 8, h: d.h + 28 })) return { kind: 'door', door: d };
  }
  const tee = puttZone(player.floor);
  if (tee && inside(player.x, player.y, tee)) return { kind: 'putt' }; // 대표실 퍼팅 매트 위쪽(공 있는 곳)
  let best = null;
  let bestD = 22;
  const consider = (id, spot, pt = approachPoint(spot)) => {
    const d = Math.hypot(pt.x - player.x, pt.y - player.y);
    if (d < bestD && !wallBetween(player.floor, player.x, player.y, pt.x, pt.y)) { bestD = d; best = { kind: id === 'founder' ? 'sit' : 'talk', id }; }
  };
  for (const [id, spot] of spots) {
    if (spot.floor !== player.floor) continue;
    if ((['barista', 'lobby'].includes(people.get(id)?.person.post) && !people.get(id)?.person.talk) || spot.hidden) continue; // 바리스타 · 숨은 청소개미는 말 걸기 대상이 아니다 (talk 가 있으면 된다 — 안내개미)
    if (id === 'founder') { // 내 자리는 의자 곁(위 · 아래)에서 앉는다
      consider(id, spot, chairPoint(spot));
      const below = chairBelow(spot);
      if (below) consider(id, spot, below);
    }
    else if (atPlace(id, 'desk')) consider(id, spot);
  }
  for (const [id, seat] of meetSeats) if (seat.floor === player.floor && atPlace(id, 'meeting')) consider(id, seat);
  for (const [id, seat] of boardSeats) if (seat.floor === player.floor && atPlace(id, 'board')) consider(id, seat);
  for (const [id, v] of visits) {
    const s = restSpot(v);
    if (s && v.floor === player.floor && atPlace(id, 'rest')) consider(id, { kind: 'point', x: s.x, y: s.y });
  }
  for (const [id, e] of errands) if (e.floor === player.floor && atPlace(id, 'errand')) consider(id, { kind: 'point', x: e.x, y: e.y });
  for (const [id, t] of trips) if (t.floor === player.floor) consider(id, { kind: 'point', x: t.x, y: t.y });
  const taken = takenRest();
  (L.rest ?? []).forEach((s, i) => { // 비어 있는 쉬는 자리 (주인 있는 자리는 내 것만). 앉는 자리는 가구 안이라 조금 멀리서도
    if ((s.owner && s.owner !== 'founder') || taken.has(`${player.floor}:${i}`)) return;
    const at = s.near ?? s;
    const d = Math.hypot(at.x - player.x, at.y - player.y) - (s.pose === 'sit' && !s.near ? 4 : 0);
    if (d < bestD && !wallBetween(player.floor, player.x, player.y, at.x, at.y)) { bestD = d; best = { kind: 'use', i, s }; }
  });
  return best;
}

const floorNos = () => org.floors.map((f) => f.no);
const floorName = (no) => (no === LOBBY ? '로비' : no === OUT ? '건물 밖' : org.floors.find((f) => f.no === no)?.name ?? `${no}층`);

function changeFloor(no) {
  if (!floorNos().includes(no)) return;
  placeAtStairs(no);
  showFloor(no);
}

function talkText(id) {
  const state = people.get(id);
  if (!state) return '';
  const { person } = state;
  if (id === 'temp') return '';
  return `[${person.name}] `; // 말 걸기: [안내개미] … — 서버가 이 머리로 그 직원에게 바로 보낸다
}

function act(down = false) {
  if (putt.on) { puttPress(); return; } // 퍼팅 중엔 E 가 방향 · 힘 · 한 번 더
  const target = player.seated ? findTarget() : player.target; // 앉아 있을 땐 힌트가 없어 대상을 새로 본다 (전화)
  if (!target) return;
  if (target.kind === 'putt') { puttStart(); return; }
  if (target.kind === 'tenant') { // 다른 회사 문: 새 소식
    if ($('news-panel')) closeNews();
    else openNews(target.tenant);
    return;
  }
  if (target.kind === 'gate') { // 출입증 찍기 — 처음이면 비밀번호 (건물: 여왕개미 승인). 건물에서 내 PC 가 아직 안 붙었으면 연결 창부터
    if (gatePass) { gateOpenUntil = performance.now() + 2500; greetAtGate('딩동~ 들어가세요'); }
    else openGatePrompt();
    if (hub && gatePass && !myProjects.some((p) => p.online)) openPcModal(); // 건물: 내 PC 가 아직이면 게이트에서 바로
    return;
  }
  if (target.kind === 'link') { // 로비: 엘리베이터 → 사무실, 정문 → 밖
    if (!down) moveTo(target.to, player.floor);
    return;
  }
  if (target.kind === 'stairs') {
    if (player.floor === OUT) { // 정문으로 로비에 들어간다
      moveTo(LOBBY, OUT);
      return;
    }
    if (layouts.get(player.floor)?.single && layouts.has(LOBBY)) { // 입구 매트: 엘리베이터로 로비에 내려간다
      if (!down) moveTo(LOBBY, player.floor);
      return;
    }
    const next = player.floor + (down ? -1 : 1);
    if (floorNos().includes(next)) changeFloor(next);
    else if (!down && floorNos().includes(player.floor - 1)) changeFloor(player.floor - 1);
    return;
  }
  if (down) return;
  if (target.kind === 'phone') {
    if ($('phone-menu')) closePhone();
    else openPhone(phoneBox(player.floor));
    return;
  }
  if (target.kind === 'docs') { openDocs(); return; }
  if (target.kind === 'use') {
    if (player.using) standUp();
    else useRest(target.i, target.s);
    return;
  }
  if (target.kind === 'door') { // 문 칸 안에 서 있으면 닫지 않는다
    const d = target.door;
    const open = doorOpen(player.floor, d);
    if (open && inside(player.x, player.y, { x: d.x - 5, y: d.y - 3, w: d.w + 10, h: d.h + 6 })) return;
    doorState.set(doorKey(player.floor, d), !open);
    updateHint();
    return;
  }
  if (target.kind === 'directory') { openDirectory(); return; }
  if (target.kind === 'smoke') { // 흡연 부스 안: E 로 담배를 켜고 끈다
    player.smoking = !player.smoking;
    if (player.smoking) player.dir = 'down';
    updateHint();
    return;
  }
  if (target.kind === 'sit') {
    seatPlayer(player.y);
    buildPlayerTags();
    refreshPerson('founder');
    return;
  }
  const state = people.get(target.id);
  if (state?.person.human) return;
  if (isHubGuide(target.id)) { guideTip(target.id); return; }
  prefill(talkText(target.id));
}

// 건물 로비의 안내개미 — 건물엔 Claude 가 없어 말을 받지 않는다(로비에서 한 말은 로비 채팅). 대신 E 를 누를 때마다 건물 쓰는 법을 한 마디씩
// (말풍선 + 내 채팅 칸에만 남는다). 경비개미(gate)는 안내 대신 자기 말버릇 한 마디
const GUIDE_TIPS = [
  '어서 오세요~ 여긴 각자 PC 의 Claude 로 일하는 사무실들이 모인 건물이에요. 호호',
  '내 사무실을 열려면 출입 게이트에서 E, 아니면 오른쪽 위 톱니의 "내 PC 연결"이에요~',
  '연결 줄은 PowerShell(맥은 터미널)에 붙여 넣기만 하면 돼요. 처음엔 5~10분, 끝날 때까지 창은 닫지 마세요~',
  '벽에 붙은 층별 안내에서 누가 어떤 프로젝트를 몇 단계까지 했는지 볼 수 있어요~',
  '층별 안내의 내 프로젝트 줄에서 체크는 들어가기, 휴지통은 지우기예요. 지운 건 못 되돌리니 조심~',
  '사무실이 꺼져 있으면 그 프로젝트 폴더에서 node scripts/office.mjs 한 줄이면 다시 붙어요~',
  '로비에서 하는 말은 여기 계신 분들만 봐요. 일은 사무실 대표 책상에서 맡기세요~',
  '또 궁금한 거 있으면 언제든 불러 주세요~ 호호',
];
let guideTipAt = 0;
const isHubGuide = (id) => hub && people.get(id)?.person.post === 'lobby';
function guideTip(id) {
  const { person } = people.get(id);
  const text = person.gate && person.persona?.lines?.length ? pick(person.persona.lines) : GUIDE_TIPS[guideTipAt++ % GUIDE_TIPS.length];
  line(id, text);
  addMessage({ type: 'lobby', name: person.name, text });
}

function updatePlayer(dt) {
  if (!org) return;
  const dx = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
  const dy = (keys.has('down') ? 1 : 0) - (keys.has('up') ? 1 : 0);
  if (putt.on && (dx || dy)) puttStop(); // 걸어 나가면 퍼팅 그만
  if (!dx && !dy) {
    if (player.moving) { player.moving = false; updateHint(); }
    return;
  }
  if (floorNo !== player.floor) showFloor(player.floor);
  if (player.using) standUp();
  if (player.seated) {
    player.seated = false;
    refreshPerson('founder');
    buildPlayerTags();
  }
  const len = Math.hypot(dx, dy);
  const step = 82 * dt;
  const nx = player.x + (dx / len) * step;
  const ny = player.y + (dy / len) * step;
  const free = (x, y) => !blocked(x, y, player.floor, true);
  // 모서리 미끄러짐: 한 방향으로만 가다 막히면 옆으로 22 안에 빈 줄이 있는지 보고 그쪽으로 조금씩 비켜 간다 (좁은 틈에 딱 맞춰 서지 않아도 된다)
  const slide = (axis, dir) => {
    const open = new Set([1, -1]); // 그쪽으로 한 칸씩 비켜 설 수 있는 동안만 본다 — 벽 너머 빈 줄을 보고 오락가락하지 않게
    for (let k = 1; k <= 22 && open.size; k += 1) {
      for (const s of [1, -1]) {
        if (!open.has(s)) continue;
        const sx = axis === 'x' ? player.x + s * k : player.x;
        const sy = axis === 'y' ? player.y + s * k : player.y;
        if (!free(sx, sy)) { open.delete(s); continue; }
        if (axis === 'y' ? free(sx + dir * step, sy) : free(sx, sy + dir * step)) {
          const nudge = Math.min(k, step);
          if (axis === 'y') player.y += s * nudge;
          else player.x += s * nudge;
          return;
        }
      }
    }
  };
  if (dx) { // 입력이 없는 축은 건드리지 않는다 — 비켜 간 걸 미리 잰 좌표로 되돌리지 않게
    if (free(nx, player.y)) player.x = nx;
    else if (!dy) slide('y', Math.sign(dx));
  }
  if (dy) {
    if (free(player.x, ny)) player.y = ny;
    else if (!dx) slide('x', Math.sign(dy));
  }
  if (dy < 0 && !$('gate-modal') && player.floor === LOBBY) { // 게이트에 부딪혔다: 오늘 확인했으면 자동으로 찍히고, 아니면 비밀번호부터
    const g = (layouts.get(LOBBY).gates ?? []).find((v) => player.x > v.x - 2 && player.x < v.x + v.w + 2 && player.y > v.y && player.y - v.y < 14);
    if (g && blocked(player.x, player.y - 2, player.floor, true)) {
      if (gatePass) { gateOpenUntil = performance.now() + 2500; greetAtGate('딩동~'); }
      else { keys.clear(); openGatePrompt(); }
    }
  }
  player.dir = dx !== 0 && Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  player.moving = true;
  player.walk += dt;
  updateHint();
}

// ── 걸어 다니기 ────────────────────────────────────
// 층마다 4px 칸으로 나눈 길 지도를 만들고, 넓이 우선 탐색으로 길을 찾은 뒤 곧게 갈 수 있는 곳은 잇는다.
// 다른 층으로 갈 때는 계단까지 걸어가서 다른 층 계단에서 나온다.
const CELL = 4;
const SPEED = 44;
const navs = new Map();
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function navOf(floor) {
  let nav = navs.get(floor);
  if (nav) return nav;
  const L = layouts.get(floor);
  const cols = Math.ceil(L.W / CELL);
  const rows = Math.ceil(L.H / CELL);
  const free = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) free[r * cols + c] = blocked(c * CELL + 2, r * CELL + 2, floor) ? 0 : 1;
  nav = { cols, rows, free };
  navs.set(floor, nav);
  return nav;
}

const cellAt = (nav, x, y) => Math.max(0, Math.min(nav.rows - 1, Math.floor(y / CELL))) * nav.cols + Math.max(0, Math.min(nav.cols - 1, Math.floor(x / CELL)));
const cellPoint = (nav, i) => ({ x: (i % nav.cols) * CELL + 2, y: Math.floor(i / nav.cols) * CELL + 2 });
const openAt = (nav, x, y) => nav.free[cellAt(nav, x, y)] === 1;

function nearestOpen(nav, start) {
  if (nav.free[start]) return start;
  const seen = new Set([start]);
  const queue = [start];
  for (let head = 0; head < queue.length && head < 4000; head += 1) {
    const cur = queue[head];
    const c = cur % nav.cols;
    const r = (cur - c) / nav.cols;
    for (const [dc, dr] of DIRS.slice(0, 4)) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= nav.cols || nr >= nav.rows) continue;
      const n = nr * nav.cols + nc;
      if (seen.has(n)) continue;
      if (nav.free[n]) return n;
      seen.add(n);
      queue.push(n);
    }
  }
  return -1;
}

function straight(nav, a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2);
  for (let i = 1; i < n; i += 1) if (!openAt(nav, a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n)) return false;
  return true;
}

function findPath(floor, a, b) {
  const nav = navOf(floor);
  const s = nearestOpen(nav, cellAt(nav, a.x, a.y));
  const g = nearestOpen(nav, cellAt(nav, b.x, b.y));
  if (s < 0 || g < 0) return null;
  const prev = new Int32Array(nav.cols * nav.rows).fill(-1);
  prev[s] = s;
  const queue = [s];
  for (let head = 0; head < queue.length && prev[g] === -1; head += 1) {
    const cur = queue[head];
    const c = cur % nav.cols;
    const r = (cur - c) / nav.cols;
    for (const [dc, dr] of DIRS) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= nav.cols || nr >= nav.rows) continue;
      const n = nr * nav.cols + nc;
      if (prev[n] !== -1 || !nav.free[n]) continue;
      if (dc && dr && (!nav.free[r * nav.cols + nc] || !nav.free[nr * nav.cols + c])) continue; // 모서리는 못 자른다
      prev[n] = cur;
      queue.push(n);
    }
  }
  if (prev[g] === -1) return null;
  const cells = [];
  for (let i = g; i !== s; i = prev[i]) cells.push(i);
  cells.push(s);
  const pts = cells.reverse().map((i) => cellPoint(nav, i));
  const out = [pts[0]];
  for (let k = 0; k < pts.length - 1;) {
    let j = pts.length - 1;
    while (j > k + 1 && !straight(nav, pts[k], pts[j])) j -= 1;
    out.push(pts[j]);
    k = j;
  }
  return [{ x: a.x, y: a.y }, ...out, { x: b.x, y: b.y }];
}

const stairsPoint = (floor) => {
  const s = layouts.get(floor).stairs;
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
};
// floor 에서 other 층으로 이어지는 곳 (로비는 엘리베이터 · 정문 둘)
const linkPoint = (floor, other) => {
  const r = layouts.get(floor).links?.[other] ?? layouts.get(floor).stairs;
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
};

function planTrip(from, to) {
  const legs = [];
  let floor = from.floor;
  let cur = from;
  while (floor !== to.floor) {
    const next = floor + (to.floor > floor ? 1 : -1);
    if (!layouts.has(next)) return null;
    const path = findPath(floor, cur, linkPoint(floor, next));
    if (!path) return null;
    legs.push({ floor, path });
    cur = linkPoint(next, floor);
    floor = next;
  }
  const path = findPath(floor, cur, to);
  if (!path) return null;
  legs.push({ floor, path });
  return legs;
}

// ── 낮밤 ──────────────────────────────────────────
// 이 PC 시계를 따른다 (?hour=22 처럼 붙이면 그 시각으로 본다). 우리 사무실은 퇴근이 없다 — 시각은 조명과 대사만 바꾼다.
// 다른 회사 사람들은 저녁에 버스를 타고 퇴근한다(로비에서 사라지고, 밖 정류장에 줄 선다)
const FORCED_HOUR = new URLSearchParams(location.search).get('hour');
const hourNow = () => (FORCED_HOUR != null && FORCED_HOUR !== '' ? Number(FORCED_HOUR) : new Date().getHours() + new Date().getMinutes() / 60);
const isNight = () => { const h = hourNow(); return h >= 20 || h < 7; };
function nightAlpha() { // 화면을 덮는 어둠: 낮 0 · 17~19시 어스름 · 19~5시 밤 · 5~7시 새벽
  const h = hourNow();
  if (h >= 7 && h < 17) return 0;
  if (h >= 17 && h < 19) return ((h - 17) / 2) * 0.55;
  if (h >= 5 && h < 7) return ((7 - h) / 2) * 0.55;
  return 0.55;
}

function wantPlace(id) {
  const state = people.get(id);
  if (meetingOn && meetSeats.has(id)) return 'meeting';
  if (state?.working && !state.talking && boardSeats.has(id)) return 'board'; // 심사부는 일할 때 이사회실에 모인다
  if (state?.working && !state.talking && state.person.work === 'out') return 'out'; // 외근: 일하는 동안 엘리베이터로 나갔다 온다
  if (errands.has(id)) return 'errand';
  if (visits.has(id)) return 'rest';
  return 'desk';
}

function seatOf(id, place) {
  if (place === 'meeting') return meetSeats.get(id);
  if (place === 'board') return boardSeats.get(id);
  return spots.get(id);
}

// 그 자리에 있을 때 발이 닿는 곳
function standPoint(id, place) {
  if (place === 'rest') {
    const v = visits.get(id);
    const s = restSpot(v);
    return s ? { floor: v.floor, x: s.x, y: s.y } : null;
  }
  if (place === 'errand') {
    const e = errands.get(id);
    return e ? { floor: e.floor, x: e.x, y: e.y } : null;
  }
  if (place === 'out') { // 엘리베이터 안 (화면에서 사라진다)
    const no = floorOf(id);
    return layouts.has(no) ? { floor: no, ...stairsPoint(no) } : null;
  }
  const spot = seatOf(id, place);
  return spot ? { floor: spot.floor, ...chairPoint(spot) } : null;
}

// 의자 곁 (앉고 일어나는 곳). 임원 책상은 의자 옆으로 일어나 책상을 돌아 나온다
function chairPoint(spot) {
  if (spot.kind === 'exec') return spot.dir === 'right' ? { x: spot.x + 12, y: spot.y + spot.len / 2 - 16 } : { x: spot.x + 40, y: spot.y + 12 };
  if (spot.kind === 'cubicle') return { x: spot.x + 20, y: spot.flip ? spot.y + 8 : spot.y + 36 };
  return { x: spot.x + 10, y: spot.dir === 'down' ? spot.y + 6 : spot.y + 16 };
}

// 가야 할 곳이 바뀌었으면 걸어간다. fast: 일이 와서 서두를 때
function settle(id, fast = false) {
  const state = people.get(id);
  if (!state || state.person.human || !spots.has(id)) return;
  const want = wantPlace(id);
  const moving = trips.get(id);
  if (moving ? moving.dest === want : state.place === want) {
    if (moving && fast) moving.speed = SPEED * 1.8;
    return;
  }
  const from = moving ? { floor: moving.floor, x: moving.x, y: moving.y } : state.at ?? standPoint(id, state.place);
  const to = standPoint(id, want);
  trips.delete(id);
  const legs = from && to ? planTrip(from, to) : null;
  if (!legs) { // 길이 없으면 바로 간다
    state.place = want;
    state.at = to;
    if (want === 'errand') errandTalk(id);
  } else {
    trips.set(id, { dest: want, legs, leg: 0, k: 1, floor: legs[0].floor, x: legs[0].path[0].x, y: legs[0].path[0].y, dir: 'down', walk: 0, speed: fast ? SPEED * 1.8 : SPEED, canvas: offscreen(16, 22), drawn: '' });
  }
  refreshPerson(id);
  updateTabs();
}

function arrive(id, t) {
  trips.delete(id);
  const state = people.get(id);
  state.place = t.dest;
  state.at = { floor: t.floor, x: t.x, y: t.y };
  const v = visits.get(id);
  if (t.dest === 'rest' && v) v.until = Math.max(v.until, performance.now() + 15_000);
  if (t.dest === 'errand') errandTalk(id);
  refreshPerson(id);
  if (wantPlace(id) !== t.dest) settle(id, state.working); // 걷는 사이에 할 일이 바뀌었으면
}

function updateTrips(dt) {
  for (const [id, t] of trips) {
    const state = people.get(id);
    if (state.facing || state.talking) continue; // 대표 앞에서는 멈춰 선다
    let budget = t.speed * dt;
    t.walk += dt;
    while (budget > 0) {
      const leg = t.legs[t.leg];
      const to = leg.path[t.k];
      const dx = to.x - t.x;
      const dy = to.y - t.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.5) t.dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      if (d > budget) {
        t.x += (dx / d) * budget;
        t.y += (dy / d) * budget;
        break;
      }
      t.x = to.x;
      t.y = to.y;
      budget -= d;
      t.k += 1;
      if (t.k < leg.path.length) continue;
      t.leg += 1;
      t.k = 1;
      const next = t.legs[t.leg];
      if (!next) { arrive(id, t); break; }
      t.floor = next.floor; // 계단을 오르내려 다른 층 계단에서 나온다
      t.x = next.path[0].x;
      t.y = next.path[0].y;
      updateTabs();
    }
  }
}

// ── 대표를 알아보기 ────────────────────────────────
// 걷거나 쉬는 직원 곁에 가면 멈춰서 대표 쪽을 보고 한마디 한다. 멀어지면 하던 걸 계속한다.
const HELLO = ['대표님!', '앗, 대표님', '안녕하세요 대표님', '대표님 오셨어요?'];
const REST_LINE = { 커피: '커피 한 잔 하실래요?', 간식: '이거 맛있어요', 탁구: '한 판 하실래요?', 게임: '잠깐만요, 이 판만…', TV: '이거 재밌어요', 물: '물 드릴까요?', 음료: '하나 뽑아 드릴까요?', 수다: '대표님도 앉으세요', 소파: '잠깐 쉬고 있었어요', 복사: '출력물 찾으러 왔어요', 화장실: '잠깐만요…!', '손 씻기': '손 좀 씻고 갈게요', 로비: '로비 공기가 좋네요', 주문: '아이스 아메리카노 주세요~', 카페: '여기 라떼 맛있어요' };
const ON_WAY = { rest: ['잠깐 쉬러 가요', '금방 올게요'], desk: ['자리로 가는 길이에요'], meeting: ['회의 들어가요'], board: ['이사회 들어가요'], out: ['외근 다녀올게요', '현장 다녀오겠습니다'], errand: ['잠깐 저쪽 좀 다녀올게요'] };
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const faceDir = (dx, dy) => (Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');

// 걷거나 쉬는 사람의 지금 자리 (자기 책상 · 회의 자리면 없음)
function whereIs(id) {
  const t = trips.get(id);
  if (t) return { floor: t.floor, x: t.x, y: t.y };
  const e = errands.get(id);
  if (e && atPlace(id, 'errand')) return { floor: e.floor, x: e.x, y: e.y };
  if (!atPlace(id, 'rest')) return null;
  const v = visits.get(id);
  const s = restSpot(v);
  return s ? { floor: v.floor, x: s.x, y: s.y } : null;
}

// 시간대 · 날씨에 따라 대표에게 하는 인사 (chatMoments 의 첫 열쇠가 시간대)
const TIME_HELLO = {
  아침: ['좋은 아침이에요 대표님!', '출근하셨어요?', '아침 드셨어요?'],
  점심: ['점심 드셨어요?', '오늘 점심 뭐 드세요?', '배고프다…'],
  '': ['오후도 화이팅이에요!', '커피 한 잔 하실래요?', '졸린 오후네요…'],
  저녁: ['저녁은 드셨어요?', '오늘도 야근이네요…', '야식 시킬까요?'],
  밤: ['이 시간까지… 대표님도 참', '졸려요…', '내일 아침에 봬요… 아 우린 퇴근이 없지'],
};
const WEATHER_HELLO = { 비: ['비 오네요, 우산 챙기셨어요?', '빗소리 좋다…'], 눈: ['눈 와요 대표님!', '밖에 눈 쌓였어요'], 더위: ['오늘 진짜 덥네요…'], 추위: ['밖에 엄청 추워요'] };
function timeHello() {
  const keys = chatMoments();
  const weather = keys.map((k) => WEATHER_HELLO[k]).find(Boolean);
  if (weather && Math.random() < 0.4) return pick(weather);
  return pick(TIME_HELLO[keys[0]] ?? TIME_HELLO['']);
}

function greet(id, now) {
  const state = people.get(id);
  const t = trips.get(id);
  const label = restSpot(visits.get(id))?.label;
  const text = t ? pick(ON_WAY[t.dest] ?? HELLO)
    : Math.random() < 0.5 && REST_LINE[label] ? REST_LINE[label] : own(state.person, Math.random() < 0.6 ? timeHello() : pick(HELLO));
  state.greet = voice(id, text);
  state.greetUntil = now + 4500;
}

function noticePlayer(now) {
  for (const [id, state] of people) {
    if (state.person.human) continue;
    const pos = whereIs(id);
    const d = pos && pos.floor === player.floor && !player.seated && !wallBetween(pos.floor, pos.x, pos.y, player.x, player.y) ? Math.hypot(pos.x - player.x, pos.y - player.y) : Infinity;
    if (!state.facing && d < 24) {
      state.facing = true;
      const t = trips.get(id);
      if (t) t.dir = faceDir(player.x - t.x, player.y - t.y);
      if (now > state.greetAt) { state.greetAt = now + 30_000; greet(id, now); }
    } else if (state.facing && d > 40) {
      state.facing = false;
    }
  }
}

// 대표 책상에 쓴 말과 같이 보내는 화면 속 모습. 직원이 자기가 어디서 뭘 하는지 알고 답하게 한다
const REST_ACT = {
  TV: ['TV 보러', 'TV 보는 중'], 커피: ['커피 마시러', '커피 마시는 중'], 물: ['물 마시러', '물 마시는 중'], 게임: ['오락기 하러', '오락기 하는 중'],
  수다: ['소파에서 쉬러', '소파에서 쉬는 중'], 탁구: ['탁구 치러', '탁구 치는 중'], 간식: ['간식 먹으러', '간식 먹는 중'], 음료: ['음료 뽑으러', '음료 마시는 중'], 소파: ['소파에서 쉬러', '소파에서 쉬는 중'],
  복사: ['출력물 찾으러', '출력물 챙기는 중'], 화장실: ['화장실 가러', '화장실'], '손 씻기': ['손 씻으러', '손 씻는 중'], 로비: ['로비에 쉬러', '로비 소파에서 쉬는 중'],
  주문: ['커피 사러', '커피 주문하는 중'], 카페: ['카페에', '카페에서 쉬는 중'],
};
const REST_WHERE = { 소파: '손님 소파', 복사: '복합기 앞', 화장실: '화장실', '손 씻기': '화장실', 로비: '대기 소파', 주문: '카페', 카페: '카페' };

function doingText(id) {
  const state = people.get(id);
  const t = trips.get(id);
  const v = visits.get(id);
  const s = restSpot(v);
  const act = s && REST_ACT[s.label];
  const where = s ? `${floorName(v.floor)} ${REST_WHERE[s.label] ?? '휴게 공간'}` : '';
  const e = errands.get(id);
  if (t) {
    if (t.dest === 'errand' && e) return `${whoName(e.to)} 자리로 ${ERRAND[e.kind].go} 가는 중`;
    if (t.dest === 'rest' && act) return `${where}로 ${act[0]} 가는 중`;
    return { desk: '자기 자리로 돌아가는 중', meeting: '회의실로 가는 중', board: '이사회실로 가는 중', out: '외근 나가는 중' }[t.dest] ?? '';
  }
  if (state.place === 'out') return '외근 중 (사무실 밖)';
  if (state.place === 'errand' && e) return `${whoName(e.to)} 자리에서 ${ERRAND[e.kind].at}`;
  if (state.place === 'rest' && act) return `${where}에서 ${act[1]}`;
  if (state.place === 'meeting') return '회의실에서 회의 중';
  if (state.place === 'board') return '이사회실에서 심사 중';
  return '';
}

function sceneFor() {
  const scene = {};
  for (const [id, state] of people) {
    if (state.person.human) continue;
    const doing = doingText(id);
    const pos = whereIs(id) ?? (spots.get(id) && { floor: spots.get(id).floor, ...approachPoint(spots.get(id)) });
    const near = Boolean(pos && !player.seated && pos.floor === player.floor && Math.hypot(pos.x - player.x, pos.y - player.y) < 40);
    if (doing || near) scene[id] = { doing, near };
  }
  return scene;
}

// ── 쉬는 시간 ─────────────────────────────────────
// 일이 없는 직원이 가끔 라운지나 소파로 걸어가 쉰다. 일이 오면 서둘러 자리로 돌아온다.
function canRest(state) {
  const p = state.person;
  return !p.human && !p.leave && !p.post && p.id !== 'temp' && p.dept !== 'board' && !state.working && !state.waiting
    && !(meetingOn && meetSeats.has(p.id)) && !visits.has(p.id) && !errands.has(p.id) && atPlace(p.id, 'desk') && spots.has(p.id);
}

function startVisit(id, floor, idx, ms) {
  visits.set(id, { floor, idx, until: performance.now() + ms + 20_000 });
  settle(id);
}

function endVisit(id, fast = false) {
  if (!visits.delete(id)) return;
  settle(id, fast);
  updateHint();
}

// 누가 쓰고 있는(가고 있는) 쉬는 자리 — '층:번호'. 내가 쓰는 자리도
function takenRest() {
  const taken = new Set([...visits.values()].map((v) => `${v.floor}:${v.idx}`));
  if (player.using) taken.add(`${player.using.floor}:${player.using.i}`);
  return taken;
}

// 나도 쉬는 자리를 쓴다: 다가가서 E — 앉거나 서서 쓰고, E 나 방향키로 일어난다
const USE = {
  커피: ['커피 마시기', '커피 마시는 중'], 물: ['물 마시기', '물 마시는 중'], 음료: ['음료 뽑기', '음료 마시는 중'], 간식: ['간식 먹기', '간식 먹는 중'],
  수다: ['소파에 앉기', '소파에서 쉬는 중'], 소파: ['소파에 앉기', '소파에서 쉬는 중'], 상석: ['상석에 앉기', '상석에서 쉬는 중'],
  화장실: ['응가하기', '응가 중…'], '손 씻기': ['손 씻기', '손 씻는 중'], 복사: ['출력물 찾기', '출력물 챙기는 중'],
  TV: ['TV 보기', 'TV 보는 중'], 게임: ['오락기 하기', '오락기 하는 중'], 탁구: ['탁구 치기', '탁구 치는 중'], 로비: ['소파에 앉기', '로비 소파에서 쉬는 중'],
  주문: ['커피 주문하기', '커피 기다리는 중'], 카페: ['카페에 앉기', '커피 마시는 중'],
};

// 카페 카운터에서 주문하면 바리스타가 받고, 조금 뒤 커피가 나온다
function baristaServe() {
  const bs = org.staff.filter((s) => s.post === 'barista');
  if (!bs.length) return;
  const b = pick(bs);
  line(b.id, pick(['주문 도와드릴게요~', '어서 오세요~ 뭐 드릴까요?', '오늘의 원두 추천드려요~']));
  setTimeout(() => { if (player.using?.s?.label === '주문') line(b.id, pick(['아이스 아메리카노 나왔습니다~', '따뜻한 라떼 나왔어요~', '맛있게 드세요~'])); }, 3500);
}

function useRest(i, s) {
  if (s.label === '주문') baristaServe();
  player.using = { floor: player.floor, i, s, from: { x: player.x, y: player.y } }; // 일어나면 앉으러 온 자리로
  player.x = s.x;
  player.y = s.y;
  player.dir = s.dir;
  player.moving = false;
  player.drawn = '';
  updateHint();
}

// 일어나기. 소파처럼 가구 위에 앉았던 자리면 빈 곳으로 내려선다 — 보던 쪽(앞) → 앞 대각선 → 옆 → 뒤 순서로,
// 소파와 테이블 사이처럼 좁은 틈(주변이 트이지 않은 곳)은 건너뛴다
const FACE = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };
function roomy(x, y, floor) { // (x, y) 둘레 24 안에서 2칸씩 걸어 닿는 빈 점이 가로 · 세로 둘 다 12 넘게 퍼져 있다 (가늘고 긴 틈은 아니다)
  const seen = new Set([`${x},${y}`]);
  const q = [[x, y]];
  let [x0, x1, y0, y1] = [x, x, y, y];
  while (q.length && (x1 - x0 < 12 || y1 - y0 < 12)) {
    const [cx, cy] = q.shift();
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      const k = `${nx},${ny}`;
      if (seen.has(k) || Math.abs(nx - x) > 24 || Math.abs(ny - y) > 24 || blocked(nx, ny, floor, true)) continue;
      seen.add(k);
      q.push([nx, ny]);
      x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
    }
  }
  return x1 - x0 >= 12 && y1 - y0 >= 12;
}
function standUp() {
  if (!player.using) return;
  const { s, from } = player.using;
  player.using = null;
  player.drawn = '';
  if (from && !blocked(from.x, from.y, player.floor, true)) { // 앉으러 온 자리로 그대로 일어난다
    player.x = from.x;
    player.y = from.y;
    updateHint();
    return;
  }
  const [fx, fy] = FACE[s.dir] ?? [0, 1];
  const [lx, ly] = [-fy, fx]; // 옆
  // 방향마다 어디까지 찾을지: 앞은 가까이만(앞이 테이블이면 옆으로). 의자는 뒤로 빼고 일어나고,
  // 소파 · 상석은 등받이 뒤로 넘어가지 않고 끝 옆으로 나온다
  const sofa = ['소파', '수다', '상석', '로비'].includes(s.label);
  const ways = sofa
    ? [[fx, fy, 24], [lx, ly, 48], [-lx, -ly, 48], [fx + lx, fy + ly, 24], [fx - lx, fy - ly, 24]]
    : [[fx, fy, 24], [-fx, -fy, 28], [lx, ly, 48], [-lx, -ly, 48], [fx + lx, fy + ly, 24], [fx - lx, fy - ly, 24]];
  const f = player.floor;
  const clear = (x, y) => [[0, 0], [0, -4], [0, 4], [-4, 0], [4, 0]].every(([dx, dy]) => !blocked(x + dx, y + dy, f, true)); // 발밑 사방이 비었다 (틈이 아니다)
  const ok = (x, y) => clear(x, y) && roomy(Math.round(x), Math.round(y), f);
  if (!ok(player.x, player.y)) {
    found: for (const [ux, uy, max] of ways) {
      let passed = false; // 빈 곳을 지난 뒤 다시 막히면 벽 너머다 — 그 방향은 그만
      for (let r = 2; r <= max; r += 2) {
        const x = player.x + ux * r;
        const y = player.y + uy * r;
        if (!blocked(x, y, f, true)) passed = true;
        else if (passed) break;
        if (ok(x, y)) { player.x = x; player.y = y; player.dir = Math.abs(ux) >= Math.abs(uy) ? (ux > 0 ? 'right' : 'left') : uy > 0 ? 'down' : 'up'; break found; }
      }
    }
  }
  updateHint(); // 끝까지 못 찾으면 앉았던 자리에 선다 (변기 칸 안처럼 막히지 않은 자리)
}

function restTick(force = false) {
  if (!org || !layouts.size) return;
  const now = performance.now();
  for (const [id, v] of visits) if (now > v.until && atPlace(id, 'rest')) endVisit(id);
  for (const [id, e] of errands) if (now > e.until) endErrand(id); // 길이 막혔거나 말이 끊겼으면 돌아온다
  chatTick();
  if (visits.size >= 5 || (!force && Math.random() < 0.4)) return;
  const idle = [...people.values()].filter(canRest);
  if (!idle.length) return;
  const state = idle[Math.floor(Math.random() * idle.length)];
  const taken = takenRest();
  const free = [];
  for (const [no, L] of layouts) L.rest.forEach((s, i) => { if (!taken.has(`${no}:${i}`) && (!s.owner || s.owner === state.person.id)) free.push({ no, i, s }); });
  if (!free.length) return;
  const home = free.filter((f) => f.no === floorOf(state.person.id));
  const pool = home.length && Math.random() < 0.5 ? home : free;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const ms = 25_000 + Math.random() * 45_000;
  if (pick.s.pair) { // 탁구는 둘이 친다
    const mate = layouts.get(pick.no).rest.findIndex((s, i) => i !== pick.i && s.pair === pick.s.pair && !taken.has(`${pick.no}:${i}`));
    const partner = idle.find((s) => s !== state);
    if (mate < 0 || !partner) return;
    startVisit(partner.person.id, pick.no, mate, ms);
  } else if (Math.random() < 0.45) { // 가끔 같은 팀 동료를 데리고 간다 (수다 상대)
    const near = free.filter((f) => f.no === pick.no && f.i !== pick.i && !f.s.pair && Math.hypot(f.s.x - pick.s.x, f.s.y - pick.s.y) < 64);
    const mates = idle.filter((s) => s !== state);
    const mate = mates.find((s) => s.person.dept === state.person.dept) ?? mates[0];
    if (near.length && mate) startVisit(mate.person.id, pick.no, near[Math.floor(Math.random() * near.length)].i, ms);
  }
  startVisit(state.person.id, pick.no, pick.i, ms);
  updateHint();
}

function restBox(s) {
  if (s.pose === 'sit' && (s.dir === 'left' || s.dir === 'right')) return { x: s.x - 11, y: s.y - 10, w: 22, h: 20 };
  if (s.pose === 'sit') return { x: s.x - 10, y: s.y - 22, w: 20, h: 22 };
  return { x: s.x - 8, y: s.y - 20, w: 16, h: 22 };
}

function restSprite(id, s) {
  const key = `${s.pose}:${s.dir}`;
  let entry = restSprites.get(id);
  if (!entry || entry.key !== key) {
    const side = s.pose === 'sit' && (s.dir === 'left' || s.dir === 'right');
    const canvas = side ? offscreen(22, 20) : s.pose === 'sit' ? offscreen(20, 22) : offscreen(16, 22);
    const { look } = people.get(id);
    if (side) {
      const up = offscreen(20, 22);
      drawSeat(up.getContext('2d'), look, 'idle', 0, 'up', { chair: false });
      const c = canvas.getContext('2d');
      c.translate(11, 10);
      c.rotate(s.dir === 'left' ? -Math.PI / 2 : Math.PI / 2);
      c.drawImage(up, -10, -11);
    } else if (s.pose === 'sit') drawSeat(canvas.getContext('2d'), look, 'idle', 0, s.dir, { chair: false });
    else drawWalker(canvas.getContext('2d'), look, s.dir, -1);
    entry = { key, canvas };
    restSprites.set(id, entry);
  }
  return entry.canvas;
}

// ── 직원끼리 ──────────────────────────────────────
// 쉬는 사람끼리 수다, 일을 끝낸 직원이 막 일을 받은 직원 자리로 가서 넘겨주기, 팀장이 가끔 팀원 자리에 들러 챙기기.
// 화면 속 모습일 뿐 실제 일과는 상관없다
const ERRAND = {
  handoff: { go: '일 넘기러', at: '일 넘기는 중', icon: '전달 중' },
  check: { go: '팀원 챙기러', at: '팀원 챙기는 중', icon: '둘러보는 중' },
};
// 둘이 번갈아 하는 말 (A, B, A, B …). all 에 더해 두 사람의 팀(theme · dept id), 쉬는 자리 이름(커피 · 간식 …),
// 팀이 다르면 mix, 지금 시간 · 요일 · 날씨(chatMoments) 묶음을 두 배로 섞어 고른다
const CHAT = {
  all: [
    ['점심 뭐 먹어요?', '김치찌개 어때요?', '또요? ㅋㅋ'],
    ['주말에 뭐 했어요?', '개미굴 대청소요…', 'ㅋㅋ 고생했어요'],
    ['요즘 일 많죠?', '토큰이 모자라요…', '저도요 ㅠ'],
    ['퇴근 언제 해요?', '에이전트는 퇴근이 없어요', '아…'],
    ['대표님 오늘 기분 좋아 보이던데요', '결재 다 통과됐대요', '오 다행이다'],
    ['어제 꿈에서 코드 짰어요', '돌아갔어요?', '꿈에서도 에러 났어요…'],
    ['저 컨텍스트 꽉 찼어요', '요약하고 오세요 ㅋㅋ', '기억이 가물가물…'],
    ['방금 제가 뭐 하려고 했죠?', '저도 까먹었어요', '우리 둘 다 컨텍스트 짧네 ㅋㅋ'],
    ['요즘 각설탕 값 올랐대요', '헐 진짜요?', '개미한텐 치명적인데…'],
    ['저 오늘 더듬이 다듬었어요', '어쩐지 반짝반짝하더라', '티 나요? ㅎㅎ'],
    ['이번 달 목표 뭐예요?', '버그 0개요', '꿈은 크게 ㅋㅋ'],
    ['연봉 협상 언제예요?', '우린 각설탕으로 받잖아요', '아 맞다…'],
    ['대표님 골프 치시는 거 봤어요?', '대표실 퍼팅 매트에서요?', '한 번에 넣으시더라고요', '오… 실력자'],
    ['요즘 잠은 잘 자요?', '서버 꺼질 때만요', '그거 자는 거 맞아요? ㅋㅋ'],
    ['저 휴가 내고 싶어요', '어디 가게요?', '설탕 공장 견학이요', '그거 출장 아니에요? ㅋㅋ'],
    ['오늘 몇 시에 출근했어요?', '서버 켜질 때요', '저도요 ㅋㅋ'],
    ['단톡방 봤어요?', '아직요, 뭐 떴어요?', '대표님이 이모티콘 보내심 ㅋㅋ'],
    ['저 요즘 운동해요', '무슨 운동이요?', '제 몸무게 50배 들기요', '개미 국룰 ㅋㅋ'],
    ['개미는 일만 한다던데', '그건 옛날 얘기죠', '요즘은 워라밸 개미'],
    ['베짱이네 회사 얘기 들었어요?', '여름엔 노래만 한다던?', '겨울에 우리한테 온대요 ㅋㅋ'],
    ['오늘 할 일 몇 개예요?', '세 개요', '…라고 쓰고 열 개라고 읽죠'],
    ['저 오늘 칭찬받았어요', '누구한테요?', '대표님이 "좋네" 하셨어요', '그거 최고 칭찬이에요'],
    ['요즘 무슨 노래 들어요?', '키보드 소리요', '그건 노래가 아니잖아요 ㅋㅋ'],
    ['저 오늘 지각할 뻔했어요', '어떻게요?', '개미굴 길을 잘못 들어서요'],
  ],
  dev: [
    ['그 버그 잡았어요?', '제 컴에선 되는데요…', '그 말 금지 ㅋㅋ'],
    ['테스트 다 통과했어요?', '하나 빨간불이요', '과장님 보시기 전에 ㄱㄱ'],
    ['어제 배포 괜찮았어요?', '롤백 없이 갔어요', '오 대박'],
    ['금요일에 배포해요?', '절대 안 돼요', '현명하다…'],
    ['변수 이름 뭐로 하죠?', 'data2 어때요', '그건 범죄예요 ㅋㅋ'],
    ['주석 좀 달아 줘요', '코드가 곧 주석이에요', '…그 코드를 못 읽겠어요'],
    ['린트 경고 몇 개예요?', '숫자는 묻지 말아 주세요', 'ㅋㅋㅋ'],
    ['오늘 커밋 몇 개 했어요?', '한 개요, 엄청 커요', '쪼개요 제발 ㅋㅋ'],
    ['이거 왜 돌아가요?', '모르는데 돌아가요', '그럼 건드리지 마요'],
    ['다크모드 확인했어요?', '아… 아니요', '글자 안 보여요 ㅋㅋ'],
    ['어제 짠 코드 다시 보니까', '누가 짰냐 싶죠?', '네… 저였어요'],
    ['스택오버플로 또 봤어요?', '그건 기본이죠', '복붙 장인 ㅋㅋ'],
  ],
  backend: [
    ['마이그레이션 돌렸어요?', '되돌리기 없는 걸로요', 'forward-fix 장인 ㅋㅋ'],
    ['쿼리가 너무 느려요', '인덱스 걸었어요?', '아…'],
    ['N+1 또 나왔어요', 'selectinload 쓰세요', '외워 놓을게요 ㅠ'],
    ['로그인 왜 안 돼요?', '쿠키 SameSite 봤어요?', '…localhost 랑 127 섞었네요'],
  ],
  frontend: [
    ['버튼 색 바꿔 달래요', '토큰으로만 바꿔요', '알죠 알죠 ㅋㅋ'],
    ['모바일에서 깨져요', '가로 스크롤 생겼죠?', '어떻게 알았어요…'],
    ['로딩 스피너 넣을까요?', '스켈레톤이 낫죠', '오 고급지다'],
    ['이 여백 4px 맞아요?', '디자인엔 5px이래요', '…눈으로는 몰라요 ㅋㅋ'],
  ],
  qa: [
    ['보안 검토 끝났어요?', '경고 하나 있어요', '빨간 거 아니면 다행'],
    ['테스트 느슨하게 고칠까요?', '앱을 고쳐야죠', '…맞는 말이에요'],
    ['E2E 돌려요?', '5분 걸려요', '커피 한 잔 각 ㅋㅋ'],
    ['완료 기준 다 맞았어요?', '하나가 "테스트 없음"이요', '그거 지금 써요 ㄱㄱ'],
  ],
  research: [
    ['오늘 외근 어디 다녀왔어요?', '경쟁사 세 군데요', '다리 아프겠다…'],
    ['그 자료 출처 있어요?', '링크 다 달아 놨죠', '역시 ㅋㅋ'],
    ['경쟁사 앱 깔아 봤어요?', '회원가입만 10분…', '그거 적어요, 우리 장점'],
    ['규제 찾아봤어요?', '법 조문만 40개요', '눈 아프겠다'],
    ['오늘 통화 몇 통 했어요?', '스무 통이요', '목 괜찮아요?'],
    ['출처 없는 말은 안 쓴다면서요', '그래서 오늘 한 줄 썼어요', 'ㅋㅋㅋ 정직하다'],
    ['외근 가서 뭐 먹었어요?', '편의점 각설탕이요', '출장비로요? ㅋㅋ'],
  ],
  plan: [
    ['PRD 또 고쳤어요?', '벌써 다섯 번째요…', '힘내요 ㅠ'],
    ['화면 몇 개 나왔어요?', '열두 개요', '많다…'],
    ['범위 또 늘었어요?', '있으면 좋은 건 뺐어요', '잘했어요 ㅋㅋ'],
    ['과장님 검토 통과했어요?', '빨간 줄 세 개요', '선방했네요'],
    ['디자인 테마 정했어요?', '후보만 다섯 개…', '고르는 게 제일 어려워'],
    ['이 기능 꼭 필요해요?', '계약서에 있어요', '그럼 해야죠…'],
    ['페이지 맵 그렸어요?', '화살표가 꼬였어요', '지하철 노선도 같네 ㅋㅋ'],
  ],
  mix: [ // 팀이 다른 둘
    ['기획 또 바뀌었어요?', '조금만요…', '그 조금이 무서워요 ㅋㅋ'],
    ['이거 개발 얼마나 걸려요?', '음… 일주일?', '이틀이라고 해 주세요 ㅋㅋ'],
    ['화면이랑 기획서랑 달라요', '어느 쪽이 맞아요?', '…둘 다 고칠게요'],
    ['요즘 그 팀 바빠요?', '말도 마요', '우리도요 ㅠ'],
    ['그 API 언제 나와요?', '오늘 안에요', '믿어 볼게요 ㅋㅋ'],
    ['우리 팀 자리로 놀러 와요', '거기 칸반 보드 있죠?', '할 일 칸만 꽉 찼어요 ㅋㅋ'],
  ],
  커피: [
    ['원두 바뀌었어요?', '네, 산미 있는 걸로요', '오 좋다'],
    ['커피 몇 잔째예요?', '세 잔째요', '저는 네 잔 ㅋㅋ'],
    ['라떼 마실래요?', '우유가 없어요', '그럼 아아로…'],
    ['커피머신 누가 청소해요?', '…', '우리 둘 다 못 본 걸로 ㅋㅋ'],
  ],
  물: [['물 많이 마셔요?', '하루 2리터요', '개미한텐 호수인데요 ㅋㅋ']],
  음료: [
    ['뭐 뽑았어요?', '에너지 드링크요', '오늘 밤새요?'],
    ['자판기가 또 먹었어요', '동전만 삼켰어요?', '네 ㅠㅠ'],
  ],
  간식: [
    ['이 과자 누가 사 왔어요?', '대표님이요!', '역시 대표님'],
    ['마지막 하나 먹어도 돼요?', '반 나눠요', '공평하다 ㅋㅋ'],
    ['냉장고 케이크 누구 거예요?', '이름 안 써 있던데', '그럼 우리 거 ㅋㅋ'],
    ['간식 선반 비었어요', '실장님한테 말해요', '총무 화이팅'],
  ],
  수다: [
    ['아 소파 좋다…', '여기서 자면 안 돼요 ㅋㅋ', '5분만…'],
    ['이 소파 새로 샀대요', '대표실 거랑 비교하면…', '쉿 ㅋㅋ'],
  ],
  복사: [
    ['뭐 뽑아요?', '기획서요, 엄청 두꺼워요', '종이 아껴요 ㅋㅋ'],
    ['복합기 또 걸렸어요', '2번 트레이 열어 봐요', '오 됐다!'],
    ['컬러로 뽑아도 돼요?', '실장님한테 혼나요', '흑백으로 할게요'],
  ],
  아침: [
    ['좋은 아침이에요', '아직 부팅 중이에요…', '커피부터 드세요'],
    ['아침은 먹었어요?', '설탕 한 숟갈이요', '건강하네 ㅋㅋ'],
  ],
  점심: [
    ['점심 메뉴 정했어요?', '어제랑 같은 거요', '고민 끝 ㅋㅋ'],
    ['배고파서 토큰이 안 나와요', '그게 무슨 소리예요 ㅋㅋ', '아무튼 배고파요'],
  ],
  저녁: [
    ['오늘 야근해요?', '배포 끝날 때까지요', '저녁 같이 시켜요'],
    ['벌써 해 졌네', '오늘 하루 빨랐다', '그만큼 일했단 거죠'],
  ],
  밤: [['이 시간에 누가 일 시켜요…', '대표님 아직 계셔요', '쉿 ㅋㅋ']],
  월요일: [['월요일이다…', '주말 어디 갔어요?', '돌려줘요 내 주말']],
  금요일: [['불금이다!', '배포는 하지 마요', '알아요 알아요 ㅋㅋ']],
  비: [
    ['밖에 비 와요', '외근 가는 애들 어떡해', '우산 챙기라고 해야겠다'],
    ['비 오면 개미굴 괜찮아요?', '방수 공사 했대요', '다행이다 ㅋㅋ'],
  ],
  눈: [['눈 온다!', '외근 취소 각?', '그건 과장님이 정해요']],
  더위: [['오늘 덥다…', '에어컨 몇 도예요?', '서버 랙 옆은 더 더워요 ㅋㅋ']],
  추위: [['오늘 진짜 춥네요', '서버 랙 옆이 따뜻해요', '거기 명당이다 ㅋㅋ']],
};
let weatherNow = null; // { kind, temp } — 날씨 대사용
const recentChat = []; // 방금 한 대사는 한동안 다시 고르지 않는다

// 지금 시간 · 요일 · 날씨에 맞는 대사 묶음 이름
function chatMoments() {
  const d = new Date();
  const h = Math.floor(hourNow());
  const keys = [h < 6 || h >= 22 ? '밤' : h < 11 ? '아침' : h < 14 ? '점심' : h >= 17 ? '저녁' : ''];
  if (d.getDay() === 1) keys.push('월요일');
  if (d.getDay() === 5) keys.push('금요일');
  if (weatherNow) {
    if (weatherNow.kind === 'rain' || weatherNow.kind === 'storm') keys.push('비');
    if (weatherNow.kind === 'snow') keys.push('눈');
    if (weatherNow.temp >= 28) keys.push('더위');
    if (weatherNow.temp <= 0) keys.push('추위');
  }
  return keys;
}
const LINE_MS = 2600;

// 직원마다 말버릇 (staff.json persona): laugh 로 웃음을 바꾸고('' 면 뺀다), end 말끝, ask · reply 는 질문 · 대답 말머리
function voice(id, text) {
  const v = people.get(id)?.person.persona;
  if (!v) return text;
  let t = text;
  if (v.laugh != null) t = t.replace(/\s*(?:ㅋ+|ㅎ+)$/u, v.laugh ? ` ${v.laugh}` : '').trim() || '…';
  const head = t.endsWith('?') ? v.ask : v.reply;
  if (head && !t.startsWith(head.trim()) && Math.random() < 0.35) t = head + t;
  if (v.end && /[가-힣]$/u.test(t) && Math.random() < 0.6) t += v.end;
  return t;
}

// 가끔(rate) 그 사람 입버릇으로 바꿔 말한다
const own = (person, fallback, rate = 0.4) => (person.persona?.lines?.length && Math.random() < rate ? pick(person.persona.lines) : fallback);

// 말풍선 한 줄 (잠깐 떴다 사라진다. 보고 말풍선보다 앞에)
function line(id, text) {
  const state = people.get(id);
  if (!state) return;
  state.line = voice(id, text);
  state.lineUntil = performance.now() + LINE_MS - 100;
  refreshPerson(id);
  setTimeout(() => refreshPerson(id), LINE_MS);
}

// 줄을 차례로 말한다. ok() 가 거짓이 되면(누가 자리를 뜨면) 그만둔다
function converse(lines, ok, done) {
  let i = 0;
  const step = () => {
    if (i >= lines.length || !ok()) { done?.(); return; }
    const [id, text] = lines[i];
    i += 1;
    line(id, text);
    setTimeout(step, LINE_MS);
  };
  step();
}

// 쉬는 사람 둘이 가까이 있으면 가끔 수다
function chatTick() {
  const now = performance.now();
  const resting = [];
  for (const [id, v] of visits) {
    const s = restSpot(v);
    if (s && s.label !== '화장실' && atPlace(id, 'rest') && now > people.get(id).chatAt) resting.push({ id, v, s }); // 변기 위에선 수다 안 떤다
  }
  for (let i = 0; i < resting.length; i += 1) {
    for (let j = i + 1; j < resting.length; j += 1) {
      const [a, b] = Math.random() < 0.5 ? [resting[i], resting[j]] : [resting[j], resting[i]];
      if (a.v.floor !== b.v.floor || Math.hypot(a.s.x - b.s.x, a.s.y - b.s.y) > 64 || Math.random() < 0.3) continue;
      if (wallBetween(a.v.floor, a.s.x, a.s.y, b.s.x, b.s.y)) continue; // 벽 너머로는 말하지 않는다
      const who = [a.id, b.id].map((id) => people.get(id).person);
      const themes = who.map((p) => deptOf(p)?.theme);
      const keys = new Set([...who.flatMap((p) => [deptOf(p)?.theme, p.dept]), a.s.label, b.s.label, ...chatMoments()]);
      if (themes[0] !== themes[1]) keys.add('mix');
      const fit = [...keys].flatMap((k) => CHAT[k] ?? []);
      const pool = [...CHAT.all, ...fit, ...fit].filter((s) => !recentChat.includes(s));
      const script = pick(pool.length ? pool : CHAT.all);
      recentChat.push(script);
      if (recentChat.length > 15) recentChat.shift();
      const lines = script.map((text, k) => [k % 2 ? b.id : a.id, text]);
      const next = lines.length % 2 ? b : a; // 가끔 다음 차례가 입버릇으로 한마디 더
      const extra = own(people.get(next.id).person, '', 0.25);
      if (extra) lines.push([next.id, extra]);
      for (const id of [a.id, b.id]) people.get(id).chatAt = now + lines.length * LINE_MS + 20_000;
      converse(lines, () => atPlace(a.id, 'rest') && atPlace(b.id, 'rest'));
      return;
    }
  }
  // 혼잣말: 이 층에서 자리 · 쉬는 곳에 있는 한 사람이 가끔 입버릇을 중얼거린다
  if (Math.random() < 0.3) {
    const solo = [...people.values()].filter((s) => {
      const p = s.person;
      return p.persona?.lines?.length && now > s.chatAt && !s.talking && !s.waiting && floorOf(p.id) === floorNo && (atPlace(p.id, 'desk') || atPlace(p.id, 'rest'));
    });
    if (solo.length) {
      const s = pick(solo);
      s.chatAt = now + 40_000;
      line(s.person.id, pick(s.person.persona.lines));
    }
  }
}

// 일이 없고 회의 중이 아닌 직원은 다른 자리에 들를 수 있다 (쉬던 중 · 걸어오던 중이어도)
function canErrand(id) {
  const state = people.get(id);
  return Boolean(state && !state.person.human && !state.person.leave && !state.person.post && !state.working && !state.waiting && spots.has(id)
    && !errands.has(id) && state.place !== 'meeting' && state.place !== 'board');
}

// id 가 to 의 책상 앞에 가서 lines 를 주고받고 자리로 돌아온다. slot: 여럿이 같은 책상에 오면 옆으로 비켜 선다
function goTo(id, to, kind, lines, slot = 0) {
  const spot = spots.get(to);
  if (!spot || spot.kind === 'seat' || to === id) return;
  const p = approachPoint(spot);
  const side = spot.kind === 'exec' && spot.dir === 'right';
  const dir = side ? 'left' : spot.flip ? 'down' : 'up';
  const shift = [0, -14, 14, -28, 28][slot % 5];
  visits.delete(id);
  errands.set(id, { floor: spot.floor, x: p.x + (side ? 0 : shift), y: p.y + (side ? shift : 0), dir, to, kind, lines, until: performance.now() + 45_000, canvas: offscreen(16, 22), drawn: '' });
  settle(id);
  updateHint();
}

// 청소개미(post 'outside'): 일하는 동안 1층 책상 앞을 하나씩 돌며 치운다. 일이 끝나면 벤치로 나간다
const CLEAN_LINES = ['잠시 지나갈게요~', '여기 먼지 좀 볼게요', '안 쓰는 건 치울게요', '깨끗해졌죠?', '발 조심하세요~'];
function cleanRound(id) {
  const state = people.get(id);
  if (!state?.working || state.person.post !== 'outside') return;
  const desks = [...spots.entries()].filter(([who, s]) => who !== id && s.floor === 1 && s.kind === 'cubicle');
  if (!desks.length) return;
  const [, spot] = pick(desks);
  const p = approachPoint(spot);
  // 이미 다른 책상 앞에 서 있으면 거기서 걸어간다 — 그대로 두면 settle 이 "벌써 errand" 로 보고 새 자리에 바로 그린다(순간이동)
  const prev = errands.get(id);
  if (prev && !trips.has(id) && atPlace(id, 'errand')) {
    state.at = { floor: prev.floor, x: prev.x, y: prev.y };
    state.place = 'cleaning';
  }
  errands.set(id, { floor: 1, x: p.x, y: p.y, dir: spot.flip ? 'down' : 'up', to: null, kind: 'clean', lines: [], until: performance.now() + 60_000, canvas: offscreen(16, 22), drawn: '' });
  settle(id, true);
}

function errandTalk(id) {
  const e = errands.get(id);
  if (!e || e.started) return;
  e.started = true;
  if (e.kind === 'clean') { // 도착하면 한마디 하고 조금 있다 다음 자리로
    if (Math.random() < 0.6) line(id, pick(CLEAN_LINES));
    setTimeout(() => { if (errands.get(id) === e) cleanRound(id); }, 6000);
    return;
  }
  converse(e.lines, () => errands.get(id) === e && atPlace(id, 'errand'), () => {
    setTimeout(() => { if (errands.get(id) === e) endErrand(id); }, 1500);
  });
}

function endErrand(id, fast = false) {
  if (!errands.delete(id)) return;
  settle(id, fast);
  updateHint();
}

// 방금(15초 안) 일을 끝낸 직원이 막 일을 받은 직원 자리로 가서 넘겨준다 (리서치 → 기획 → 개발처럼 이어질 때)
function handOff(to) {
  const target = people.get(to);
  if (!target || target.person.human || target.person.work === 'out' || target.person.post || !spots.has(to)) return;
  const now = performance.now();
  const recent = [...finished].filter(([id, at]) => id !== to && now - at < 15_000 && canErrand(id)).sort((a, b) => b[1] - a[1]);
  if (!recent.length) return;
  const from = recent[0][0];
  finished.delete(from);
  const lead = people.get(from).person.lead;
  const n = target.person.name;
  goTo(from, to, 'handoff', [
    [from, lead ? `${n}님, 검토 끝났어요` : pick([`${n}님, 이거 넘길게요`, `${n}님, 제 거 끝났어요!`, `${n}님, 다음 차례예요`])],
    [to, lead ? pick(['넵, 바로 고칠게요!', '확인했습니다!']) : pick(['네, 받을게요!', '오 빠르다 ㅎㅎ', '감사해요, 바로 볼게요'])],
    [from, own(people.get(from).person, pick(['잘 부탁해요', '막히면 불러요', '화이팅!']))],
  ]);
}

// ── 미니게임: 퍼팅 ─────────────────────────────────
// 대표실 세로 매트 위쪽(공 있는 곳)에서 E → 좌우로 흔들리는 방향을 E 로 멈추고 → 오르내리는 힘을 E 로 멈추면 공이 굴러간다.
// 홀에 들어가면 연속 기록 +1 (최고 기록은 이 브라우저에 기억). 잔디는 판마다 조금 흐른다. 걸어 나가거나 Esc 면 그만
const PUTT_DECEL = 60; // 굴러가는 공이 1초에 잃는 속도(px/s)
const puttMat = (floor) => (layouts.get(floor)?.furniture ?? []).find((f) => f.type === 'putting');
function puttZone(floor) {
  const m = puttMat(floor);
  return m && { x: m.x - 8, y: m.y + 14, w: m.w + 16, h: 24 }; // 문 칸(위)과 겹치지 않게 조금 아래부터
}
const puttHole = (m) => ({ x: m.x + Math.floor(m.w / 2), y: m.y + m.h - 13 });
function puttStart() {
  const mat = puttMat(player.floor);
  if (!mat) return;
  const ball = { x: mat.x + mat.w / 2, y: mat.y + 24, vx: 0, vy: 0 };
  Object.assign(putt, { on: true, phase: 'aim', t: Math.random() * 3, mat, ball, brk: Math.round((Math.random() - 0.5) * 8), msg: '' });
  if (!blocked(mat.x - 6, ball.y + 2, player.floor, true)) Object.assign(player, { x: mat.x - 6, y: ball.y + 2, dir: 'right' }); // 공 옆에 선다
  keys.clear();
  updateHint();
}
function puttPress() {
  if (putt.phase === 'aim') putt.phase = 'power';
  else if (putt.phase === 'power') {
    // 힘 0.7 쯤이 딱 홀까지 — 매트 길이가 달라도 같게
    const need = Math.sqrt(2 * PUTT_DECEL * (puttHole(putt.mat).y - putt.ball.y));
    const speed = need * (0.45 + putt.power * 0.8);
    Object.assign(putt.ball, { vy: speed, vx: putt.aim * 14 + putt.brk });
    putt.phase = 'roll';
  } else if (putt.phase === 'done') puttStart(); // 한 번 더
  putt.t = 0;
  updateHint();
}
function puttStop() {
  putt.on = false;
  putt.phase = '';
  updateHint();
}
function puttEnd(ok, why = '') {
  putt.phase = 'done';
  if (ok) {
    putt.ball = null; // 홀 안으로
    putt.streak += 1;
    if (putt.streak > putt.best) {
      putt.best = putt.streak;
      try { localStorage.setItem('office-putt-best', String(putt.best)); } catch { /* 이번 창에서만 */ }
    }
    putt.msg = putt.streak > 1 ? `들어갔다! ${putt.streak}연속` : '들어갔다!';
  } else {
    putt.msg = why;
    putt.streak = 0;
  }
  updateHint();
}
function updatePutt(dt) {
  if (!putt.on) return;
  putt.t += dt;
  if (putt.phase === 'aim') putt.aim = Math.sin(putt.t * 2.6);
  else if (putt.phase === 'power') putt.power = (1 - Math.cos(putt.t * 2.2)) / 2; // 0 → 1 → 0
  else if (putt.phase === 'roll') {
    const b = putt.ball;
    const m = putt.mat;
    const sp = Math.hypot(b.vx, b.vy);
    const ns = Math.max(0, sp - PUTT_DECEL * dt);
    if (sp > 0) { b.vx *= ns / sp; b.vy *= ns / sp; }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < m.x + 2 || b.x > m.x + m.w - 2) { b.vx = -b.vx * 0.5; b.x = Math.min(m.x + m.w - 2, Math.max(m.x + 2, b.x)); } // 매트 가장자리에서 튕긴다
    const hole = puttHole(m);
    if (Math.hypot(b.x - hole.x, b.y - hole.y) < 3.5 && ns < 70) puttEnd(true);
    else if (b.y > m.y + m.h - 3) puttEnd(false, '너무 셌어요');
    else if (!ns) puttEnd(false, b.y < hole.y - 3 ? '짧아요' : '살짝 비껴갔어요');
  }
}
function puttHint() {
  if (putt.phase === 'aim') return `E 방향 · 잔디가 ${putt.brk > 0 ? '오른쪽' : putt.brk < 0 ? '왼쪽' : '곧게'}${putt.brk ? '으로 조금 흘러요' : ' 흘러요'}`;
  if (putt.phase === 'power') return 'E 힘';
  if (putt.phase === 'roll') return '…';
  return `${putt.msg} · 최고 ${putt.best}연속 · E 한 번 더`;
}
function drawPutt(ctx) {
  if (!putt.on || player.floor !== floorNo) return;
  const p = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const m = putt.mat;
  const b = putt.ball;
  if (b) { p('rgba(0,0,0,0.3)', Math.round(b.x) - 1, Math.round(b.y), 3, 1); p('#ffffff', Math.round(b.x) - 1, Math.round(b.y) - 2, 2, 2); }
  if (putt.phase === 'aim' && b) for (let k = 1; k <= 6; k += 1) p('#fff7c2', Math.round(b.x + putt.aim * k * 2.4), Math.round(b.y + k * 6), 1, 2); // 겨누는 점선
  if (putt.phase === 'power') { // 매트 오른쪽 힘 게이지 (초록 → 노랑 → 빨강)
    const gx = m.x + m.w + 3;
    const gy = m.y + 10;
    const gh = 44;
    const fill = Math.round((gh - 2) * putt.power);
    p('#1a1d27', gx, gy, 6, gh);
    p(putt.power < 0.6 ? '#4ccb7a' : putt.power < 0.88 ? '#f2b84b' : '#ff6b6b', gx + 1, gy + gh - 1 - fill, 4, fill);
  }
}

// ── 대표 자리 모니터: 만든 화면 ─────────────────────────
// 개발 서버(node scripts/dev.mjs)가 떠 있으면 대표 책상의 듀얼 모니터가 초록으로 켜지고, 누르면 그 화면(localhost:3000 …)이 새 탭으로 열린다.
// 꺼져 있을 때 누르면 개발 서버를 켠다 (PC 를 껐다 켜면 꺼져 있다 — 켜지면 불이 들어온다)
function devMonitorRect(lit = true) {
  const s = spots.get('founder');
  if ((lit && !devServer.up) || !s || s.floor !== floorNo || s.kind !== 'exec') return null;
  if (s.dir === 'right') { const c = Math.round(s.len / 2); return { x: s.x + 22, y: s.y + c - 23, w: 14, h: 46 }; } // 옆으로 앉는 책상: 모니터 둘이 세로로
  return { x: s.x + 8, y: s.y + 2, w: 32, h: 14 };
}
const devMonitorAt = (x, y) => { const r = devMonitorRect(false); return Boolean(r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h); };
let devAsked = 0; // 켜 달라고 누른 때 — 2분 안에 또 누르면 기다리라고만
async function openDevScreen() {
  if (devServer.up) { window.open(`http://localhost:${devServer.web}`, '_blank', 'noopener'); return; }
  if (Date.now() - devAsked < 120_000) { addMessage({ type: 'system', text: '화면을 켜는 중이에요 - 켜지면 모니터에 불이 들어와요' }); return; }
  devAsked = Date.now();
  const res = await api('/dev/start', {}).catch(() => null);
  if (!res || res.status >= 400) { devAsked = 0; addMessage({ type: 'system', text: res ? await res.text() : '사무실 서버에 닿지 않았어요' }); return; }
  // 새 사무실은 "켜는 중" 을 대화 기록에 남긴다(said) — 다른 프로젝트에 갔다 와도 남게. 옛 사무실(새 단장 전)이면 여기서 띄운다
  const said = (await res.json().catch(() => null))?.said;
  if (!said) addMessage({ type: 'system', text: '만든 화면(개발 서버)을 켜는 중이에요 - 1분쯤 걸려요. 켜지면 모니터에 불이 들어와요' });
}
function drawDevMonitor(ctx, now) {
  const r = devMonitorRect();
  if (!r) return;
  const s = spots.get('founder');
  const p = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const glow = (0.25 + 0.12 * Math.sin(now / 400)).toFixed(2);
  if (s.dir !== 'right') { p(`rgba(52, 211, 153, ${glow})`, r.x, r.y, r.w, r.h); return; }
  const c = Math.round(s.len / 2);
  for (const my of [c - 21, c + 2]) {
    p(`rgba(52, 211, 153, ${glow})`, s.x + 23, s.y + my - 1, 4, 21); // 책상 쪽으로 번지는 빛
    p('#34d399', s.x + 28, s.y + my + 1, 3, 17); // 켜진 화면
    p('#d1fae5', s.x + 29, s.y + my + 2, 1, 4 + Math.floor((now / 300) % 10)); // 화면 위 글줄
  }
}

// ── 대표 책상 서류 뭉치: 기획 산출물 ───────────────────
// 대표 책상(세로 임원 책상) 아래쪽 서류 자리에 놓인 서류 뭉치. 누르면 /plan 이 만든 문서(브리프 · PRD · 페이지 맵 …)를 읽는다
function docsBox(floor = floorNo) {
  const spot = spots.get('founder');
  if (!spot || spot.floor !== floor || spot.kind !== 'exec' || spot.dir !== 'right') return null;
  return { x: spot.x + 18, y: spot.y + spot.len - 18, w: 14, h: 14 };
}
const docsAt = (x, y) => { const b = docsBox(); return Boolean(b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); };
function drawDocs(ctx) {
  const b = docsBox();
  if (!b) return;
  const p = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  // 앉아서 읽는 방향(서쪽)으로 누운 서류 — 가로가 긴 종이, 글줄은 세로. 왼쪽(서쪽) 변에 파란 줄(읽는 쪽 · 누를 수 있다는 표시)
  p('rgba(0,0,0,0.18)', b.x + 2, b.y + 11, 13, 2); // 그림자
  p('#aeb6c6', b.x + 3, b.y + 2, 11, 9); // 겹친 서류
  p('#d7dbe3', b.x + 2, b.y + 1, 11, 9);
  p('#fafbfe', b.x + 1, b.y, 11, 9); // 맨 위 장
  for (let i = 0; i < 4; i += 1) p('#9aa3b4', b.x + 3 + i * 2, b.y + 2, 1, i === 2 ? 4 : 6); // 세로 글줄 (서쪽을 향함)
  p('#3d6fe0', b.x + 1, b.y, 1, 9); // 왼쪽(서쪽) 변 파란 줄
}

// 직원이 보고를 올리면 서류를 들고 실장 자리로 가서 건네고 돌아온다 (실장 자신 · 사람 · 자리 없는 직원은 빼고)
function deliverReport(id) {
  const to = 'chief';
  const state = people.get(id);
  const boss = people.get(to);
  if (!state || !boss || id === to || state.person.human || !spots.has(to) || !canErrand(id)) return;
  const slot = [...errands.values()].filter((e) => e.to === to && e.kind === 'report').length;
  const name = boss.person.name;
  goTo(id, to, 'report', [
    [id, pick([`${name}님, 보고서 가져왔어요`, `${name}님, 다 했어요! 여기요`, `${name}님, 결과 정리해 왔어요`])], // 말투(웃음 · 말끝)는 line() 이 입힌다
    [to, pick(['수고했어요 ㅎㅎ', '고마워요, 바로 볼게요', '오 빠르네요, 잘했어요'])],
  ], slot);
}

// 팀장이 가끔 팀원 자리에 들러 챙긴다. 일하는 팀원 먼저. 팀(theme)이 없는 팀장(실장)은 아무 자리나 둘러본다
function leadTick() {
  if (!org || !layouts.size || Math.random() < 0.4) return;
  const leads = [...people.values()].filter((s) => s.person.lead && atPlace(s.person.id, 'desk') && canErrand(s.person.id));
  if (!leads.length) return;
  const lead = pick(leads).person;
  const theme = deptOf(lead)?.theme;
  const team = [...people.values()].filter((s) => {
    const p = s.person;
    if (p.id === lead.id || p.human || p.leave || p.post || p.id === 'temp' || !atPlace(p.id, 'desk') || errands.has(p.id)) return false;
    return theme ? deptOf(p)?.theme === theme || p.dept === lead.dept : true;
  });
  const busyOnes = team.filter((s) => s.working && !waitingOnTeam(s));
  const from = busyOnes.length && Math.random() < 0.7 ? busyOnes : team;
  if (!from.length) return;
  const mate = pick(from);
  const n = mate.person.name;
  const lines = mate.working
    ? [pick([`${n}님, 그거 어떻게 돼 가요?`, `${n}님, 진행 어때요?`, `${n}님, 막히는 거 없어요?`]), own(mate.person, pick(['거의 다 했어요!', '지금 하는 중이에요', '조금만 더요…', '금방 끝나요!']), 0.3), own(lead, pick(['좋아요, 화이팅', '끝나면 바로 알려 줘요', '천천히 해도 돼요']), 0.5)]
    : [pick([`${n}님, 요즘 어때요?`, `${n}님, 컨디션 괜찮아요?`, `${n}님, 다음 일 곧 들어와요`]), own(mate.person, pick(['괜찮아요!', '대기 중이에요', '언제든 주세요!']), 0.3), own(lead, pick(['좋아요 ㅎㅎ', '쉬엄쉬엄 해요', '필요하면 말해요']), 0.5)];
  goTo(lead.id, mate.person.id, 'check', lines.map((text, k) => [k % 2 ? mate.person.id : lead.id, text]));
}

// 이름표도 사람처럼: 올리면 테두리, 누르면 말 걸기
function linkTag(node, id) {
  node.dataset.id = id;
  node.addEventListener('mouseenter', () => setHover(id));
  node.addEventListener('mouseleave', () => setHover(null));
  node.addEventListener('click', () => openProfile(id));
}

// 걷는 사람과 쉬는 사람 이름표와 말풍선. 매 프레임 자리를 맞춘다
function syncFloatTags(now) {
  const want = new Map();
  for (const [id, t] of trips) if (t.floor === floorNo) want.set(id, { x: t.x, y: t.y, text: people.get(id).person.name });
  for (const [id, v] of visits) {
    const s = restSpot(v);
    if (s && v.floor === floorNo && atPlace(id, 'rest')) want.set(id, { x: s.x, y: s.y, text: `${people.get(id).person.name} · ${s.label}` });
  }
  for (const [id, e] of errands) if (e.floor === floorNo && atPlace(id, 'errand')) want.set(id, { x: e.x, y: e.y, text: people.get(id).person.name });
  for (const [id, entry] of floatTags) if (!want.has(id)) { entry.tag.remove(); entry.bubble.remove(); floatTags.delete(id); }
  for (const [id, w] of want) {
    let entry = floatTags.get(id);
    if (!entry) {
      entry = { tag: el('div', 'name-tag rest'), bubble: el('div', 'bubble') };
      linkTag(entry.tag, id);
      $('overlay').append(entry.tag, entry.bubble);
      floatTags.set(id, entry);
    }
    const state = people.get(id);
    if (entry.tag.textContent !== w.text) entry.tag.textContent = w.text;
    entry.tag.style.left = `${w.x * scale}px`;
    entry.tag.style.top = `${(w.y + 2) * scale}px`;
    const say = now < state.greetUntil ? state.greet : now < state.lineUntil ? state.line : now < state.wordUntil ? state.word : state.talking ? '…' : '';
    if (entry.bubble.textContent !== say) entry.bubble.textContent = say;
    entry.bubble.classList.toggle('show', Boolean(say));
    entry.bubble.style.left = `${w.x * scale}px`;
    entry.bubble.style.top = `${(w.y - 22) * scale}px`;
  }
}

// ── 층 ────────────────────────────────────────────
// 층 탭 — 층이 하나면 외부 · 로비 · 사무실 (누르면 그 자리로 간다), 여럿이면 층마다 (보기만)
function buildTabs() {
  const tabs = $('floors');
  tabs.replaceChildren();
  const single = org.floors.length === 1;
  const list = single ? [{ no: OUT, name: '외부' }, { no: LOBBY, name: '로비' }, { no: org.floors[0].no, name: '사무실' }] : org.floors;
  for (const floor of list) {
    const btn = el('button', 'floor-tab');
    btn.type = 'button';
    btn.dataset.floor = floor.no;
    btn.append(el('strong', '', floor.name), ...(single ? [] : [el('span', 'floor-sub', floor.sub ?? '')]), el('span', 'floor-me', '나'), el('span', 'floor-badge'));
    btn.onclick = (e) => {
      e.currentTarget.blur();
      const spot = single ? placeSpot(floor.no) : null;
      if (spot && player.floor !== floor.no) moveTo2(spot);
      else showFloor(floor.no);
    };
    tabs.append(btn);
  }
}

function updateTabs() {
  for (const btn of document.querySelectorAll('.floor-tab')) {
    const no = Number(btn.dataset.floor);
    btn.classList.toggle('active', no === floorNo);
    btn.classList.toggle('here', no === player.floor);
    const count = [...people.values()].filter((s) => s.working && floorOf(s.person.id) === no && !s.person.human).length;
    btn.querySelector('.floor-badge').textContent = count ? `${count}명 일하는 중` : '';
    btn.classList.toggle('busy', count > 0 && no !== floorNo);
  }
}

function showFloor(no) {
  floorNo = no;
  resize(true);
  buildOverlay();
  updateTabs();
}

// ── 그리기 ────────────────────────────────────────
function modeOf(state, now) {
  const { person } = state;
  if (person.id === 'founder') return !player.seated ? 'empty' : now < founderBusyUntil ? 'work' : 'idle';
  if (!atPlace(person.id, 'desk')) return 'empty';
  if (person.leave && !state.working) return 'sleep';
  return state.working && !waitingOnTeam(state) ? 'work' : 'idle';
}

// 일을 맡겨 두고 보고를 기다리는 중(손을 놓고 있다)
const waitingOnTeam = (state) => state.activity === '보고 기다리는 중';

function paintSpot(spot, state, mode, frame) {
  const key = `${mode}:${mode === 'work' ? frame % 6 : 0}`;
  if (key === spot.drawn) return;
  spot.drawn = key;
  const ctx = spot.canvas.getContext('2d');
  if (spot.kind === 'stand') drawWalker(ctx, state.look, spot.dir, -1); // 카운터 뒤에 선 바리스타
  else if (spot.kind === 'seat') drawSeat(ctx, state.look, mode, frame, spot.dir, { chair: !spot.bench });
  else if (spot.kind === 'exec' && spot.dir === 'right') drawExecSide(ctx, state.look, mode, frame, spot.len);
  else if (spot.kind === 'exec') drawExecDesk(ctx, state.look, mode, frame);
  else drawCubicle(ctx, state.look, mode, frame, { partition: spot.partition, color: spot.color, flip: spot.flip });
}

// ── 마우스: 올리면 흰 테두리, 누르면 그 직원 앞으로 쓰기 ──
let hoverId = null;
const hoverMask = { key: '', mask: null, person: null };

// 사람만 그린 그림(paint)으로 흰 실루엣을 만들어 1px씩 밀어 찍고, 그 위에 사람을 다시 그린다
function outline(ctx, key, w, h, paint, x, y) {
  if (hoverMask.key !== key) {
    const person = offscreen(w, h);
    paint(person.getContext('2d'));
    const mask = offscreen(w, h);
    const m = mask.getContext('2d');
    m.drawImage(person, 0, 0);
    m.globalCompositeOperation = 'source-in';
    m.fillStyle = '#ffffff';
    m.fillRect(0, 0, w, h);
    Object.assign(hoverMask, { key, mask, person });
  }
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ctx.drawImage(hoverMask.mask, x + dx, y + dy);
  ctx.drawImage(hoverMask.person, x, y);
}

// 이 층에서 (wx, wy)에 있는 직원. 겹치면 앞(아래)에 있는 사람
function personAt(wx, wy) {
  let best = null;
  let depth = -Infinity;
  const hit = (id, b, y) => {
    if (people.get(id)?.person.human) return;
    if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h && y > depth) { best = id; depth = y; }
  };
  for (const [id, spot] of spots) {
    if (spot.floor !== floorNo || !atPlace(id, 'desk') || spot.hidden) continue;
    if (spot.kind === 'cubicle') hit(id, { x: spot.x + 10, y: spot.y + (spot.flip ? 4 : 10), w: 20, h: 30 }, spot.y + 40);
    else if (spot.kind === 'exec' && spot.dir === 'right') hit(id, { x: spot.x, y: spot.y + spot.len / 2 - 12, w: 24, h: 24 }, spot.y + spot.len);
    else if (spot.kind === 'exec') hit(id, { x: spot.x + 13, y: spot.y, w: 22, h: 24 }, spot.y + 36);
    else if (spot.kind === 'stand') hit(id, { x: spot.x, y: spot.y, w: 16, h: 22 }, spot.y + 20);
    else hit(id, { x: spot.x + 2, y: spot.y, w: 16, h: 22 }, spot.y + 20);
  }
  for (const [map, place] of [[meetSeats, 'meeting'], [boardSeats, 'board']]) {
    for (const [id, seat] of map) if (seat.floor === floorNo && atPlace(id, place)) hit(id, { x: seat.x + 2, y: seat.y, w: 16, h: 22 }, seat.y + 20);
  }
  for (const [id, v] of visits) {
    const s = restSpot(v);
    if (s && v.floor === floorNo && atPlace(id, 'rest')) hit(id, restBox(s), s.y);
  }
  for (const [id, e] of errands) if (e.floor === floorNo && atPlace(id, 'errand')) hit(id, { x: e.x - 8, y: e.y - 20, w: 16, h: 22 }, e.y);
  for (const [id, t] of trips) if (t.floor === floorNo) hit(id, { x: t.x - 8, y: t.y - 20, w: 16, h: 22 }, t.y);
  return best;
}

function setHover(id) {
  if (hoverId === id) return;
  hoverId = id;
  $('scene').style.cursor = id ? 'pointer' : '';
  for (const node of document.querySelectorAll('.name-tag.hover')) node.classList.remove('hover');
  if (id) for (const node of document.querySelectorAll(`.name-tag[data-id="${CSS.escape(id)}"]`)) node.classList.add('hover');
}

function talkTo(id) {
  if (isHubGuide(id)) { guideTip(id); return; }
  const text = talkText(id);
  if (text) prefill(text);
}

// ── 직원 카드 (누르면 오른쪽 아래) ──────────────────
let profileId = null;
const list = (items) => {
  const ul = el('ul');
  for (const t of items) ul.append(el('li', '', t));
  return ul;
};
const mdhm = (at) => {
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()} ${hhmm(at)}`;
};

function statusLine(id) {
  const state = people.get(id);
  if (state.person.human) return `지금 · ${id === 'founder' && !player.seated ? '사무실을 걷는 중' : '자리'}`;
  return `지금 · ${doingText(id) || statusOf(state)[0]}`;
}

async function openProfile(id) {
  if (!people.get(id)) return;
  profileId = id;
  $('profile').hidden = false;
  $('stage-wrap').classList.add('has-profile');
  renderProfile(id, null);
  try {
    const res = await fetch(`/profile?id=${encodeURIComponent(id)}`, { headers: officeHeaders() });
    if (!res.ok) throw new Error(String(res.status));
    const card = await res.json();
    if (profileId === id) renderProfile(id, card);
  } catch {
    if (profileId === id) $('profile').querySelector('.pf-loading')?.replaceChildren('카드를 불러오지 못했어요. 서버를 다시 켰다면 새로고침해 주세요.');
  }
}

function closeProfile() {
  profileId = null;
  $('profile').hidden = true;
  $('stage-wrap').classList.remove('has-profile');
}

function renderProfile(id, card) {
  const state = people.get(id);
  const p = state.person;
  const head = el('div', 'pf-head');
  head.style.setProperty('--who', state.look.shirt);
  const face = offscreen(16, 22);
  face.className = 'pf-face';
  drawWalker(face.getContext('2d'), state.look, 'down', -1);
  const who = el('div', 'pf-who');
  who.append(el('strong', '', label(p)), el('span', 'pf-dept', [deptOf(p)?.name, p.lead && !p.human ? '팀장' : '', p.role].filter(Boolean).join(' · ')));
  const close = el('button', 'pf-close', '×');
  close.type = 'button';
  close.title = '닫기 (Esc)';
  close.onclick = closeProfile;
  head.append(face, who, close);
  const now = el('div', 'pf-now', statusLine(id));
  now.id = 'pf-now';
  const body = el('div', 'pf-body');
  const sec = (title, ...nodes) => {
    const s = el('section', 'pf-sec');
    s.append(el('h4', '', title), ...nodes);
    body.append(s);
  };
  if (!card) {
    body.append(el('div', 'pf-loading', '불러오는 중'));
  } else {
    sec('하는 일', el('p', '', card.about || p.role), ...(card.duties.length ? [list(card.duties)] : []));
    if (p.persona?.about) sec('성격 · 말버릇', el('p', '', p.persona.about), ...(p.persona.lines?.length ? [list(p.persona.lines.slice(0, 3).map((s) => `“${s}”`))] : []));
    if (card.skills.length) {
      const chips = el('div', 'pf-chips');
      for (const s of card.skills) chips.append(el('span', 'chip-s', s));
      sec('다룰 줄 아는 것', chips);
    }
    const facts = el('dl', 'pf-facts');
    const fact = (k, v) => { if (v) facts.append(el('dt', '', k), el('dd', '', v)); };
    fact('모델', card.model);
    if (!p.human) {
      fact('오늘', `${card.today.calls}회 · 토큰 ${fmt(card.today.tokens)}`);
      fact('누적', `${card.total.calls}회 · 토큰 ${fmt(card.total.tokens)}`);
    }
    const career = [facts];
    if (card.reports.length) {
      const ul = el('ul', 'pf-reports');
      for (const r of card.reports) {
        const li = el('li');
        li.append(el('span', '', r.text), el('time', '', mdhm(r.at))); // 글은 폭 전체로, 시간은 그 아래 오른쪽에 작게
        ul.append(li);
      }
      career.push(ul);
    }
    if (facts.children.length || card.reports.length) sec('경력', ...career);
    if (card.rules.length) sec('지키는 것', list(card.rules.slice(0, 3)));
    if (card.meaning) sec('이름 뜻', el('p', '', card.meaning));
    if (card.source) body.append(el('div', 'pf-src', card.source));
  }
  const actions = el('div', 'pf-actions');
  if (!p.human && (!['barista', 'lobby'].includes(p.post) || p.talk) && talkText(id)) {
    const talk = el('button', 'btn main', isHubGuide(id) ? '안내 듣기' : '말 걸기');
    talk.type = 'button';
    talk.onclick = () => { closeProfile(); talkTo(id); };
    actions.append(talk);
  }
  $('profile').replaceChildren(head, now, body, actions);
}

// 직원이 문 칸 가까이(10) 걷고 있으면 문이 열린 채로 보인다
function passing(d) {
  const near = (x, y) => x > d.x - 10 && x < d.x + d.w + 10 && y > d.y - 10 && y < d.y + d.h + 10;
  for (const t of trips.values()) if (t.floor === floorNo && near(t.x, t.y)) return true;
  return false;
}

function drawGate(ctx, g, open) {
  const p = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  if (open) { p('#9fd0ee', g.x, g.y + 1, 3, 4); p('#9fd0ee', g.x + g.w - 3, g.y + 1, 3, 4); p('#4ccb7a', g.x - 3, g.y - 2, 2, 2); return; } // 문짝이 양옆으로 접힘 · 초록불
  p('#7f93a8', g.x, g.y + 1, g.w, 4); p('#c4e6f6', g.x + 1, g.y + 2, g.w / 2 - 2, 2); p('#c4e6f6', g.x + g.w / 2 + 1, g.y + 2, g.w / 2 - 2, 2); p('#d64545', g.x - 3, g.y - 2, 2, 2);
}

// 다른 회사 새 소식 창 — 서버가 공식 블로그(없으면 해커뉴스)에서 가져온다. 제목을 누르면 새 탭
async function openNews(t) {
  closeNews();
  const box = el('section', 'news-panel');
  box.id = 'news-panel';
  box.style.setProperty('--tenant', t.color);
  const head = el('div', 'news-head');
  const close = el('button', 'btn', '닫기');
  close.type = 'button';
  close.onclick = closeNews;
  head.append(el('strong', '', t.product ? `${t.name} · ${t.product}` : t.name), close);
  const body = el('div', 'news-body', '불러오는 중…');
  box.append(head, body);
  $('stage-wrap').append(box);
  try {
    const res = await fetch(`/news?id=${encodeURIComponent(t.id)}`, { headers: officeHeaders() });
    const data = await res.json();
    if (!$('news-panel') || $('news-panel') !== box) return;
    body.replaceChildren();
    if (!data.items?.length) body.append(el('p', 'news-empty', data.error ?? '새 소식이 없어요'));
    else {
      if (data.source) body.append(el('p', 'news-source', data.source));
      const list = el('ol', 'news-list');
      for (const it of data.items) {
        const li = el('li');
        const a = el('a', '', it.title);
        a.href = it.link;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        li.append(el('time', '', it.date ? it.date.slice(0, 10) : ''), a);
        list.append(li);
      }
      body.append(list);
    }
    if (data.page) {
      const more = el('a', 'news-more', '사이트에서 더 보기');
      more.href = data.page;
      more.target = '_blank';
      more.rel = 'noopener noreferrer';
      body.append(more);
    }
  } catch {
    body.textContent = '소식을 가져오지 못했어요';
  }
}
function closeNews() { $('news-panel')?.remove(); }

// 안내개미가 한마디 (게이트 앞)
function greetAtGate(text) {
  const id = org.staff.find((s) => s.post === 'lobby')?.id;
  if (id) line(id, text);
}

// 창 오른쪽 위 닫기 단추 — 글자 ×는 글꼴마다 위아래가 달라 가운데가 안 맞는다. 선 두 개 아이콘으로 정가운데에
function closeX() {
  const b = el('button', 'gate-x');
  b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  return b;
}

// 건물 서버의 출입 게이트 — 비밀번호 대신 여왕개미가 승인했는지 서버에 묻는다
async function hubGate() {
  const res = await api('/gate', {});
  const r = await res.json().catch(() => ({ ok: false, message: '확인하지 못했어요' }));
  if (r.ok) {
    gatePass = true;
    gateOpenUntil = performance.now() + 3000;
    greetAtGate(r.message);
  } else greetAtGate(r.message);
  updateHint();
}

// 비밀번호 창 — 오늘 비밀번호(8자리)를 서버가 확인한다
function openGatePrompt() {
  if (hub) { hubGate(); return; }
  if ($('gate-modal')) return;
  const box = el('form', 'gate-modal');
  box.id = 'gate-modal';
  const input = el('input');
  input.type = 'password';
  input.autocomplete = 'off';
  input.placeholder = '오늘 비밀번호 8자리';
  const msg = el('p', 'gate-msg', '');
  const head = el('div', 'gate-head');
  const x = closeX(); // 오른쪽 위 닫기 (Esc 도 같다)
  x.type = 'button';
  x.title = '닫기 (Esc)';
  x.setAttribute('aria-label', '닫기');
  head.append(el('strong', '', '출입 확인'), x);
  box.append(head, el('p', '', '오늘 비밀번호를 넣고 Enter 를 눌러 주세요'), input, msg); // 입력 칸 하나라 Enter 가 곧 보내기
  if (gateStrict) box.insertBefore(el('p', 'gate-warn', '3번 틀리면 이 폴더의 .claude 가 지워져요'), input); // 받은 PC
  const close = () => { box.remove(); $('scene').focus?.(); };
  x.onclick = close;
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  let sending = false;
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending || !input.value.trim()) return;
    sending = true;
    const res = await api('/gate', { password: input.value });
    const r = await res.json().catch(() => ({ ok: false, message: '확인하지 못했어요' }));
    sending = false;
    if (r.ok) {
      gatePass = true;
      gateOpenUntil = performance.now() + 3000;
      greetAtGate(r.message);
      close();
      updateHint();
    } else if (r.wiped) { // 받은 PC 에서 3번 — .claude 를 지웠고 서버가 다시 켜진다
      msg.textContent = r.message;
      input.disabled = true;
      setTimeout(() => { close(); waitForRestart(); }, 1500);
    } else {
      msg.textContent = r.message;
      greetAtGate('비밀번호가 달라요~');
      input.select();
    }
  });
  $('stage-wrap').append(box);
  greetAtGate('출입증 찍어 주세요~');
  input.focus();
}

// 칸에 누가 앉아 있나 (쉬러 온 직원 또는 나)
function stallBusy(st) {
  const at = (s) => s && s.x === st.seat.x && s.y === st.seat.y;
  if (player.using && player.using.floor === floorNo && at(player.using.s)) return true;
  for (const [id, v] of visits) if (v.floor === floorNo && atPlace(id, 'rest') && at(restSpot(v))) return true;
  return false;
}
function drawStallDoor(ctx, st, closed) {
  const p = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  if (closed) { p('#7d8794', st.x, st.y, 2, st.h); p('#a9b2bd', st.x + 1, st.y, 1, st.h); p('#c0392b', st.x - 1, st.y + Math.round(st.h / 2) - 1, 1, 2); return; } // 빨간 걸쇠 = 사용 중
  p('#7d8794', st.x - 10, st.y, 10, 2); p('#a9b2bd', st.x - 10, st.y, 10, 1); // 바깥으로 젖혀 열린 문
}

function drawDoor(ctx, d, open) {
  const p = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  if (!open) {
    p('#5e4433', d.x, d.y, d.w, d.h); p('#8d6a50', d.x + 1, d.y + 1, d.w - 2, d.h - 2); p('#d4b04a', d.x + d.w - 5, d.y + 2, 2, 2);
    return;
  }
  const len = d.w - 2; // 경첩은 왼쪽, 방 안쪽으로 젖혀진다
  const y = d.swing === 'up' ? d.y + d.h - len : d.y;
  p('#5e4433', d.x, y, 3, len); p('#8d6a50', d.x + 1, y + 1, 1, len - 2);
}

// ── 밖: 버스 · 오가는 사람들 · 우산 ─────────────────────
// 다른 회사 사람들이 저녁(17~22시)엔 정문에서 나와 정류장에 줄 서서 버스를 타고, 아침(7~10시)엔 버스에서 내려 건물로 들어간다.
// 낮엔 가끔 보도를 지나간다. 비가 오면 우산을 쓴다. 버스는 버스 전용차로(맨 위)를 오른쪽에서 와서 정류장에 4초 섰다 왼쪽으로 간다 — 움직임은 늘, 그리는 건 밖을 볼 때만
const bus = { x: 600, mode: 'idle', until: 0, next: 0 };
const walkers = []; // { look, x, y, path, k, dir, walk, goal: 'stop' | 'door' | 'pass', waiting }
const raining = () => ['rain', 'storm'].includes(weatherNow?.kind);
const UMBRELLAS = ['#c0392b', '#2f6fb3', '#2e9b55', '#f2b84b', '#8e6bd1', '#2b2f36'];
let walkerSeq = 0;
function spawnWalker(at, goal) {
  const O = layouts.get(OUT);
  const tenants = org.tenants ?? [];
  const t = tenants.length ? tenants[walkerSeq % tenants.length] : null;
  const id = `walker-${walkerSeq += 1}`;
  const dest = goal === 'stop' ? stopSlot() : goal === 'door' ? linkPoint(OUT, LOBBY) : { x: at.x < O.W / 2 ? O.W - 8 : 8, y: at.y }; // pass: 보도 끝까지
  if (!dest) return;
  const path = findPath(OUT, at, dest);
  if (!path || path.length < 2) return;
  const w = { id, look: lookFor({ id }, t?.color ?? '#5a6b7d', {}), x: at.x, y: at.y, path, k: 1, dir: 'down', walk: 0, goal, dest, slot: dest.slot, waiting: false, umbrella: UMBRELLAS[walkerSeq % UMBRELLAS.length], canvas: offscreen(16, 22), drawn: '' };
  walkers.push(w);
  return w;
}
function spawnBuddy(lead) { // 앞사람 바로 뒤에서 같은 길을 따라 걷는 짝 — 걸으면서 얘기한다
  const tenants = org.tenants ?? [];
  const t = tenants.length ? tenants[(walkerSeq + 2) % tenants.length] : null;
  const id = `walker-${walkerSeq += 1}`;
  const back = lead.path[1].x >= lead.x ? -13 : 13;
  walkers.push({ ...lead, id, look: lookFor({ id }, t?.color ?? '#5a6b7d', {}), x: lead.x + back, umbrella: UMBRELLAS[walkerSeq % UMBRELLAS.length], canvas: offscreen(16, 22), drawn: '' });
}
function stopSlot() { // 정류장 줄에서 빈 자리 — 표지판 쪽부터 왼쪽으로 한 줄, 14칸씩 (겹쳐 서지 않는다). 5명까지 — 그 왼쪽은 가로등
  const O = layouts.get(OUT);
  if (!O?.busStop) return null;
  const used = new Set(walkers.filter((w) => w.goal === 'stop').map((w) => w.slot));
  for (let i = 0; i < 5; i += 1) if (!used.has(i)) return { x: O.busStop.x + O.busStop.w - 10 - i * 14, y: O.busStop.y, slot: i };
  return null;
}
function busArrive(O) {
  for (let i = walkers.length - 1; i >= 0; i -= 1) if (walkers[i].goal === 'stop' && walkers[i].waiting) walkers.splice(i, 1); // 줄 선 사람이 탄다
  const h = hourNow();
  if (h >= 7 && h < 10) { // 아침: 내려서 건물로
    for (let n = 2 + Math.floor(Math.random() * 3); n > 0; n -= 1) spawnWalker({ x: O.busStop.x + 10 + n * 8, y: O.busStop.y }, 'door');
  } else if (Math.random() < 0.4) spawnWalker({ x: O.busStop.x + 20, y: O.busStop.y }, 'pass');
}
let walkerAt = 0;
function updateOutside(now, dt) {
  const O = layouts.get(OUT);
  if (!O?.busStop) return;
  const h = hourNow();
  // 저녁엔 정문에서 퇴근하는 사람, 낮엔 가끔 지나가는 사람
  if (now > walkerAt && walkers.length < 16) { // 낮엔 보도를 자주 지나가고, 저녁엔 정문에서 나와 정류장으로
    const evening = h >= 17 && h < 22;
    const day = h >= 7 && h < 23;
    walkerAt = now + (day ? 2500 + Math.random() * 2500 : 9000 + Math.random() * 9000);
    if (evening && Math.random() < 0.45) spawnWalker(linkPoint(OUT, LOBBY), 'stop');
    else {
      const rows = [O.wallBottom + 26, O.busStop.y - 32]; // 건물 앞 · 정류장 뒤
      const lead = spawnWalker({ x: Math.random() < 0.5 ? 8 : O.W - 8, y: pick(rows) }, Math.random() < 0.2 ? 'door' : 'pass');
      if (lead && walkers.length < 16 && Math.random() < 0.4) spawnBuddy(lead); // 둘이 같이 걸으며 얘기한다
    }
  }
  for (let i = walkers.length - 1; i >= 0; i -= 1) {
    const w = walkers[i];
    if (w.waiting) continue;
    let budget = SPEED * dt;
    w.walk += dt;
    while (budget > 0) {
      const to = w.path[w.k];
      const dx = to.x - w.x;
      const dy = to.y - w.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.5) w.dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      if (d > budget) { w.x += (dx / d) * budget; w.y += (dy / d) * budget; break; }
      w.x = to.x; w.y = to.y; budget -= d; w.k += 1;
      if (w.k >= w.path.length) {
        if (w.goal === 'stop') { w.waiting = true; w.dir = 'down'; } else walkers.splice(i, 1); // 줄 서기 / 건물로 들어가거나 화면 밖으로
        break;
      }
    }
  }
  // 버스: 기다리는 사람이 있으면 15초, 없으면 45초마다
  // 우측통행: 버스 전용차로(맨 위)를 오른쪽에서 와서 왼쪽으로 간다 — 다른 차와 겹치지 않는다
  const stopX = O.busStop.x + O.busStop.w / 2 - 36;
  if (bus.mode === 'idle' && now > bus.next) Object.assign(bus, { mode: 'in', x: O.W + 10 });
  if (bus.mode === 'in') {
    bus.x -= 50 * dt;
    if (bus.x <= stopX) { Object.assign(bus, { x: stopX, mode: 'stop', until: now + 4000 }); busArrive(O); }
  } else if (bus.mode === 'stop' && now > bus.until) bus.mode = 'out';
  else if (bus.mode === 'out') {
    bus.x -= 55 * dt;
    if (bus.x < -90) Object.assign(bus, { mode: 'idle', next: now + (walkers.some((v) => v.waiting) ? 15_000 : 45_000) });
  }
}
function drawUmbrella(ctx, x, y, color) { // 위에서 본 우산 — 머리 위 둥근 천 · 살
  const p = (c, px, py, w, h) => { ctx.fillStyle = c; ctx.fillRect(px, py, w, h); };
  p(color, x - 6, y - 26, 12, 10); p(color, x - 8, y - 24, 16, 6);
  p('rgba(255,255,255,0.35)', x - 5, y - 25, 4, 2); p('rgba(0,0,0,0.25)', x - 1, y - 26, 1, 10); p('rgba(0,0,0,0.25)', x - 8, y - 21, 16, 1);
}
function drawOutsidePeople(list, ctx) {
  for (const w of walkers) {
    list.push({ y: w.y, draw: () => {
      const step = w.waiting ? -1 : Math.floor(w.walk / 0.16) % 2;
      const key = `${w.dir}:${step}`;
      if (key !== w.drawn) { w.drawn = key; drawWalker(w.canvas.getContext('2d'), w.look, w.dir, step); }
      ctx.drawImage(w.canvas, Math.round(w.x - 8), Math.round(w.y - 20));
      if (raining()) drawUmbrella(ctx, Math.round(w.x), Math.round(w.y), w.umbrella);
    } });
  }
}
function drawBus(ctx, L) {
  if (bus.mode === 'idle' || !L.busStop) return;
  const p = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const x = Math.round(bus.x);
  const y = L.busLane;
  p('#1f6f3a', x, y, 72, 18); p('#2e9b55', x + 1, y + 1, 70, 16); p('#f2f2f2', x + 1, y + 7, 70, 2); // 차체 · 띠
  for (let wx = x + 6; wx < x + 62; wx += 10) p('#9fd0ee', wx, y + 2, 8, 4); // 창
  p('#f2d27a', x + 1, y + 3, 2, 3); p('#f2d27a', x + 1, y + 12, 2, 3); // 앞등 (왼쪽으로 간다)
  p('#2b2f36', x + 10, y + 16, 8, 3); p('#2b2f36', x + 52, y + 16, 8, 3); // 바퀴
  if (bus.mode === 'stop') p('#c4e6f6', x + 30, y, 10, 3); // 문 열림
}

// 밤: 화면을 어둡게 덮고 불 켜진 곳만 걷어 낸다 — 일하는 책상 · 사람 둘레 · 로비 안내 데스크 · 엘리베이터 앞 · 가로등.
// 밖은 빌딩 유리에 군데군데 불 켜진 창
let darkCanvas = null;
function drawNight(ctx, L) {
  if (!L.outside) return; // 사무실 · 로비는 밤에도 불이 켜져 있다
  const a = nightAlpha();
  if (a <= 0) return;
  if (!darkCanvas || darkCanvas.width !== L.W || darkCanvas.height !== L.H) darkCanvas = offscreen(L.W, L.H);
  const d = darkCanvas.getContext('2d');
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, L.W, L.H);
  d.fillStyle = `rgba(8, 14, 32, ${a})`;
  d.fillRect(0, 0, L.W, L.H);
  d.globalCompositeOperation = 'destination-out';
  const light = (x, y, r, s = 1) => {
    const g = d.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0, 0, 0, ${s})`);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    d.fillStyle = g;
    d.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (const [id, spot] of spots) { // 사람이 앉은 책상
    if (spot.floor !== floorNo || spot.hidden) continue;
    const st = people.get(id);
    if (!st || !atPlace(id, 'desk')) continue; // 퇴근이 없다 — 자리에 있으면 책상 불이 켜져 있다
    const c = spot.kind === 'exec' ? (spot.dir === 'right' ? { x: spot.x + 24, y: spot.y + spot.len / 2 } : { x: spot.x + 24, y: spot.y + 20 }) : spot.kind === 'cubicle' ? { x: spot.x + 20, y: spot.y + 20 } : { x: spot.x + 10, y: spot.y + 12 };
    light(c.x, c.y, 46, 0.95);
  }
  for (const [id, v] of visits) { const s = restSpot(v); if (s && v.floor === floorNo && atPlace(id, 'rest')) light(s.x, s.y - 8, 26, 0.7); }
  for (const t of trips.values()) if (t.floor === floorNo) light(t.x, t.y - 8, 24, 0.7);
  for (const [, e] of errands) if (e.floor === floorNo) light(e.x, e.y - 8, 24, 0.7);
  if (player.floor === floorNo && !player.seated) light(player.x, player.y - 8, 36, 0.9);
  if (L.lobby) {
    for (const r of Object.values(L.links ?? {})) light(r.x + r.w / 2, r.y + r.h / 2, 46, 0.8);
  }
  if (L.outside) {
    for (const f of L.furniture) if (f.type === 'lamp') light(f.x + 8, f.y - 22, 52, 1);
    for (let x = 30; x < L.W; x += 70) light(x, L.wallBottom - 8, 34, 0.6); // 1층 로비 유리 불빛
  }
  ctx.drawImage(darkCanvas, 0, 0);
  if (L.outside) { // 불 켜진 창 (날마다 다르게)
    const day = new Date().getDate();
    ctx.fillStyle = 'rgba(255, 214, 140, 0.55)';
    for (let y = 8, fl = 0; y < L.wallBottom - 58; y += 22, fl += 1) {
      for (let x = 0, col = 0; x < L.W; x += 20, col += 1) if (((col * 31 + fl * 17 + day * 7) % 11) < 3) ctx.fillRect(x + 2, y + 1, 16, 16);
    }
  }
}

// 다크 테마면 실내(사무실 · 로비) 바닥 · 벽 · 가구를 한 톤 어둡게 — 층마다 한 번 만들어 둔다.
// 사람 · 책상 · 불빛은 그대로라 또렷하다 (불은 켜진 채). 밖은 진짜 하늘(낮밤)을 따른다
const darkBgs = new Map(); // 층 -> { from, canvas }
const darkTheme = () => document.documentElement.dataset.theme !== 'light';
function sceneBg(no) {
  const bg = backgrounds.get(no);
  if (!bg || no === OUT || !darkTheme()) return bg;
  let d = darkBgs.get(no);
  if (d?.from !== bg) {
    const canvas = offscreen(bg.width, bg.height);
    const c = canvas.getContext('2d');
    c.filter = 'brightness(0.85) saturate(0.9)'; // 살짝만 — 더 어둡게(0.62) 했더니 로비 · 사무실이 칙칙했다
    c.drawImage(bg, 0, 0);
    c.filter = 'none';
    c.globalCompositeOperation = 'source-atop'; // 그림 있는 곳에만 푸른 밤빛
    c.fillStyle = 'rgba(30, 40, 90, 0.08)';
    c.fillRect(0, 0, canvas.width, canvas.height);
    d = { from: bg, canvas };
    darkBgs.set(no, d);
  }
  return d.canvas;
}

function render(now) {
  if (!org || !layouts.size) return;
  const frame = Math.floor(now / 180);
  const ctx = $('scene').getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const L = layouts.get(floorNo);
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, L.W, L.H); // 그림 둘레는 투명 — 무대 색이 비친다
  ctx.drawImage(sceneBg(floorNo), 0, 0);
  for (const f of L.furniture) {
    if (f.type === 'tv') drawTvScreen(ctx, f, now);
    else drawLive(ctx, f, now); // 서버 랙 · 복합기 · 팩스 불빛
  }
  for (const d of L.doors ?? []) drawDoor(ctx, d, doorOpen(floorNo, d) || passing(d));
  for (const st of L.stalls ?? []) drawStallDoor(ctx, st, stallBusy(st));
  for (const g of L.gates ?? []) drawGate(ctx, g, (player.floor === floorNo && gateOpen(g) && Math.abs(player.x - (g.x + g.w / 2)) < 20 && Math.abs(player.y - g.y) < 24) || passing(g));
  const list = [];
  for (const [id, spot] of spots) {
    if (spot.floor !== floorNo || !people.get(id) || spot.hidden) continue; // 숨은 자리(부르기 전 청소개미)
    list.push({ y: spot.y + (spot.kind === 'seat' || spot.kind === 'stand' ? 20 : spot.kind === 'exec' ? (spot.dir === 'right' ? spot.len - 2 : 36) : 40), draw: () => {
      const state = people.get(id);
      const mode = modeOf(state, now);
      paintSpot(spot, state, mode, frame);
      ctx.drawImage(spot.canvas, spot.x, spot.y);
      if (id !== hoverId || mode === 'empty') return;
      const key = `${id}:desk:${mode}:${mode === 'work' ? frame % 2 : 0}`;
      if (spot.kind === 'stand') outline(ctx, key, 16, 22, (c) => drawWalker(c, state.look, spot.dir, -1), spot.x, spot.y); // 카운터 뒤에 선 안내 · 카페 직원
      else if (spot.kind === 'seat') outline(ctx, key, 20, 22, (c) => drawSeat(c, state.look, mode, frame, spot.dir, { chair: false }), spot.x, spot.y);
      else if (spot.kind === 'exec' && spot.dir === 'right') outline(ctx, key, 44, spot.len, (c) => drawExecSidePerson(c, state.look, mode, frame, spot.len), spot.x, spot.y);
      else if (spot.kind === 'exec') outline(ctx, key, 48, 44, (c) => drawExecPerson(c, state.look, mode, frame), spot.x, spot.y);
      else outline(ctx, key, 40, 44, (c) => drawCubiclePerson(c, state.look, mode, frame, spot.flip), spot.x, spot.y);
    } });
  }
  for (const [map, place] of [[meetSeats, 'meeting'], [boardSeats, 'board']]) {
    for (const [id, seat] of map) {
      if (seat.floor !== floorNo || !people.get(id)) continue;
      list.push({ y: seat.y + 20, draw: () => {
        const state = people.get(id);
        const mode = atPlace(id, place) ? (state.working ? 'work' : 'idle') : 'empty';
        paintSpot(seat, state, mode, frame);
        ctx.drawImage(seat.canvas, seat.x, seat.y);
        if (id === hoverId && mode !== 'empty') outline(ctx, `${id}:${place}:${mode}:${mode === 'work' ? frame % 2 : 0}`, 20, 22, (c) => drawSeat(c, state.look, mode, frame, seat.dir, { chair: false }), seat.x, seat.y);
      } });
    }
  }
  let players = 0;
  for (const [id, v] of visits) {
    const s = restSpot(v);
    if (v.floor !== floorNo || !s || !atPlace(id, 'rest')) continue;
    if (s.pair) players += 1;
    list.push({ y: s.y, draw: () => {
      const sprite = restSprite(id, s);
      const { x, y } = restBox(s);
      if (id === hoverId) outline(ctx, `${id}:rest:${s.pose}:${s.dir}`, sprite.width, sprite.height, (c) => c.drawImage(sprite, 0, 0), x, y);
      else ctx.drawImage(sprite, x, y);
    } });
  }
  for (const [id, e] of errands) { // 다른 직원 책상 앞에 서 있는 사람
    if (e.floor !== floorNo || !atPlace(id, 'errand')) continue;
    list.push({ y: e.y, draw: () => {
      const carry = e.kind === 'report'; // 보고하러 와서 서류를 들고 서 있다
      if (e.drawn !== `${e.dir}:${carry}`) {
        e.drawn = `${e.dir}:${carry}`;
        drawWalker(e.canvas.getContext('2d'), people.get(id).look, e.dir, -1, carry);
      }
      const x = Math.round(e.x - 8);
      const y = Math.round(e.y - 20);
      if (id === hoverId) outline(ctx, `${id}:errand:${e.dir}`, 16, 22, (c) => c.drawImage(e.canvas, 0, 0), x, y);
      else ctx.drawImage(e.canvas, x, y);
    } });
  }
  for (const [id, t] of trips) {
    if (t.floor !== floorNo) continue;
    list.push({ y: t.y, draw: () => {
      const st = people.get(id);
      const step = st.facing || st.talking ? -1 : Math.floor(t.walk / 0.16) % 2;
      const carry = t.dest === 'errand' && errands.get(id)?.kind === 'report'; // 보고서를 들고 가는 길
      const key = `${t.dir}:${step}:${carry}`;
      if (key !== t.drawn) {
        t.drawn = key;
        drawWalker(t.canvas.getContext('2d'), people.get(id).look, t.dir, step, carry);
      }
      if (id === hoverId) outline(ctx, `${id}:walk:${key}`, 16, 22, (c) => c.drawImage(t.canvas, 0, 0), Math.round(t.x - 8), Math.round(t.y - 20));
      else ctx.drawImage(t.canvas, Math.round(t.x - 8), Math.round(t.y - 20));
    } });
  }
  const booth = layouts.get(OUT)?.smokeArea;
  if (player.smoking && (player.floor !== OUT || !booth || !inside(player.x, player.y, booth))) { // 부스 밖으로 나가면 꺼진다
    player.smoking = false;
    updateHint();
  }
  if (floorNo === OUT) drawOutsidePeople(list, ctx);
  if (floorNo === LOBBY) {
    for (const n of npcs) {
      if (n.hidden) continue;
      list.push({ y: n.y, draw: () => {
        const step = n.path ? Math.floor(n.walk / 0.16) % 2 : -1;
        const key = `${n.dir}:${step}`;
        if (key !== n.drawn) { n.drawn = key; drawWalker(n.canvas.getContext('2d'), n.look, n.dir, step); }
        ctx.drawImage(n.canvas, Math.round(n.x - 8), Math.round(n.y - 20));
      } });
    }
  }
  for (const o of others.values()) { // 같이 있는 사람 (로비 · 밖)
    if (o.floor !== floorNo) continue;
    list.push({ y: o.dy, draw: () => {
      const step = o.moving ? Math.floor(o.walk / 0.14) % 2 : -1;
      const key = `${o.dir}:${step}`;
      if (key !== o.drawn) {
        o.drawn = key;
        drawWalker(o.canvas.getContext('2d'), o.look, o.dir, step);
      }
      ctx.drawImage(o.canvas, Math.round(o.dx - 8), Math.round(o.dy - 20));
      if (o.smoking) drawSmoking(ctx, now, { x: o.dx, y: o.dy, dir: o.dir, moving: o.moving });
    } });
  }
  if (!player.seated && player.floor === floorNo) {
    list.push({ y: player.y, draw: () => {
      if (player.using) {
        const s = player.using.s;
        const box = restBox(s);
        ctx.drawImage(restSprite('founder', s), box.x, box.y);
        return;
      }
      const step = player.moving ? Math.floor(player.walk / 0.14) % 2 : -1;
      const key = `${player.dir}:${step}`;
      if (key !== player.drawn) {
        player.drawn = key;
        drawWalker(player.canvas.getContext('2d'), people.get('founder').look, player.dir, step);
      }
      ctx.drawImage(player.canvas, Math.round(player.x - 8), Math.round(player.y - 20));
      if (player.floor === OUT && raining() && !(L.smokeArea && inside(player.x, player.y, L.smokeArea))) drawUmbrella(ctx, Math.round(player.x), Math.round(player.y), '#2b2f36'); // 비 오는 밖에선 우산
      if (player.smoking) drawSmoking(ctx, now);
    } });
  }
  list.sort((a, b) => a.y - b.y);
  for (const entry of list) entry.draw();
  if (players >= 2) for (const f of L.furniture) if (f.type === 'pingpong') drawBall(ctx, f, now);
  if (L.outside) drawBus(ctx, L);
  drawPutt(ctx);
  drawDevMonitor(ctx, now);
  drawDocs(ctx);
  drawNight(ctx, L);
  if (L.outside) drawWeatherFx(ctx, L, now);
  syncFloatTags(now);
  syncOtherTags();
  syncChatter(now);
  placePlayerTags();
}

// 같이 있는 사람 이름표 · 로비 채팅 말풍선 — 매 프레임 자리를 맞춘다 (층을 바꾸면 overlay 를 새로 짜서 다시 붙인다)
function syncOtherTags() {
  const now = performance.now();
  for (const o of others.values()) {
    const show = o.floor === floorNo;
    if (!o.tag) { o.tag = el('div', 'name-tag other center', o.name); o.bubble = el('div', 'bubble'); }
    if (o.tag.textContent !== o.name) o.tag.textContent = o.name;
    if (show && !o.tag.isConnected) $('overlay').append(o.tag, o.bubble);
    if (!show) { o.tag.remove(); o.bubble.remove(); continue; }
    o.tag.style.left = `${o.dx * scale}px`;
    o.tag.style.top = `${(o.dy + 3) * scale}px`;
    placeSay(o.bubble, o.say, o.sayUntil, o.dx, o.dy, now);
  }
  if (!myBubble) myBubble = el('div', 'bubble');
  if (!player.seated && player.floor === floorNo) {
    if (!myBubble.isConnected) $('overlay').append(myBubble);
    placeSay(myBubble, player.say, player.sayUntil, player.x, player.y, now);
    if (playerHint) playerHint.style.visibility = myBubble.classList.contains('show') ? 'hidden' : ''; // 말풍선이 떠 있는 동안 걷기 안내는 숨긴다
  } else myBubble.remove();
}
let myBubble = null;
function placeSay(node, text, until, x, y, now) {
  const on = Boolean(text) && now < (until ?? 0);
  if (on && node.textContent !== text) node.textContent = text;
  node.classList.toggle('show', on);
  node.style.left = `${x * scale}px`;
  node.style.top = `${(y - 22) * scale}px`;
}

// 건물의 로비 · 밖에 서 있으면 채팅은 로비 채팅 (Claude 세션으로 가지 않는다)
const inLobbyChat = () => hub && (player.floor === LOBBY || player.floor === OUT) && !player.seated;

// 로비 채팅 한 줄: 남의 말은 [이름] 말, 내 말은 내 말풍선. 머리 위에도 5초. 사무실 안에 있으면 받지 않는다 (backfill: 처음 열 때 최근 말)
function lobbyHeard(ev, backfill = false) {
  if (!backfill && !(player.floor === LOBBY || player.floor === OUT)) return;
  const mine = ev.id === me?.id;
  if (mine && !backfill && takeSent(ev.text)) return; // 보낼 때 이미 띄웠다 (채팅 · 머리 위)
  addMessage(mine ? { type: 'chat', who: 'ceo', text: ev.text } : { type: 'lobby', name: ev.name, text: ev.text });
  if (backfill) return;
  const who = mine ? player : others.get(ev.id);
  if (who) overHead(who, ev.text);
}
const overHead = (who, text) => { who.say = text.length > 40 ? `${text.slice(0, 39)}…` : text; who.sayUntil = performance.now() + 5000; }; // 머리 위 말 5초

// 채팅 칸: 건물에선 로비 · 밖이면 로비 채팅, 사무실 안이면 내 PC 가 붙어 있을 때만 일 맡기기
let composerMode = '';
function syncComposer() {
  if (!hub) return;
  const mode = inLobbyChat() ? 'lobby' : hubRoom?.online ? 'work' : 'off';
  if (mode === composerMode) return;
  composerMode = mode;
  $('input').disabled = mode === 'off';
  $('send').disabled = mode === 'off';
  $('input').placeholder = mode === 'lobby' ? '자유롭게 채팅을 쳐보세요'
    : mode === 'work' ? '' : '내 PC 를 연결하면 사무실에서 일을 맡길 수 있어요';
}

function upsertOther(p) {
  if (p.id === me?.id) return;
  let o = others.get(p.id);
  if (!o) {
    o = { dx: p.x, dy: p.y, walk: 0, canvas: offscreen(16, 22), drawn: '', tag: null };
    others.set(p.id, o);
  }
  if (o.gender !== p.gender || !o.look) { o.look = lookOf(p.id, p.gender); o.drawn = ''; }
  if (o.floor !== p.floor) { o.dx = p.x; o.dy = p.y; } // 다른 층에서 왔으면 그 자리에 바로
  Object.assign(o, p);
}

function removeOther(id) {
  others.get(id)?.tag?.remove();
  others.delete(id);
}

// 보낸 자리로 부드럽게 따라간다 (멀리 떨어지면 바로)
function updateOthers(dt) {
  for (const o of others.values()) {
    const dx = o.x - o.dx;
    const dy = o.y - o.dy;
    if (Math.hypot(dx, dy) > 60) { o.dx = o.x; o.dy = o.y; continue; }
    const k = Math.min(1, dt * 10);
    o.dx += dx * k;
    o.dy += dy * k;
    if (o.moving || Math.hypot(dx, dy) > 1) o.walk += dt;
  }
}

// 로비 · 밖에 있으면 내 자리를 서버에 알린다 — 움직이면 0.15초마다, 가만히 있으면 4초마다. 사무실 안으로 들어가면 한 번 "나감"
let sent = { key: 'off', at: 0 };
function sendPresence(force = false) {
  if (!me || !connected || !org) return;
  const shared = (player.floor === LOBBY || player.floor === OUT) && !player.seated;
  const now = performance.now();
  const key = shared ? `${player.floor}:${Math.round(player.x)}:${Math.round(player.y)}:${player.dir}:${player.moving}:${Boolean(player.smoking)}` : 'off';
  if (!force && key === sent.key && (!shared || now - sent.at < 4000)) return;
  sent = { key, at: now };
  const body = shared
    ? { id: me.id, name: me.name, gender: me.gender, floor: player.floor, x: player.x, y: player.y, dir: player.dir, moving: player.moving, smoking: Boolean(player.smoking) }
    : { id: me.id, floor: null };
  api('/move', body).catch(() => {});
}

// 고른 캐릭터를 내 사무실 대표(founder)에 입힌다. rebuild: 이름표까지 새로
function applyMe(rebuild = false) {
  const founder = people.get('founder');
  if (me && founder) {
    founder.look = { ...lookOf(me.id, me.gender), deskPhone: Boolean(founder.person.look?.deskPhone) }; // 모습만 내 캐릭터로 — 책상 전화기(청소 · 경비 부르기)는 명부 그대로
    founder.person = { ...founder.person, name: me.name, title: '대표' };
    restSprites.delete('founder');
    player.drawn = '';
    for (const s of spots.values()) s.drawn = '';
  }
  if (rebuild) buildOverlay();
}

// 남/여 고르기 (캐릭터 미리보기) — 내 캐릭터 · 가입 · 내 계정 창이 같이 쓴다
function genderPicks(id, gender, onPick) {
  const picks = el('div', 'me-picks');
  let g = gender;
  const paint = () => {
    for (const b of picks.children) {
      b.classList.toggle('on', b.dataset.g === g);
      b.setAttribute('aria-pressed', String(b.dataset.g === g));
      drawWalker(b.querySelector('canvas').getContext('2d'), lookOf(id, b.dataset.g), 'down', -1);
    }
  };
  for (const [v, text] of [['m', '남'], ['f', '여']]) {
    const b = el('button', 'me-pick');
    b.type = 'button';
    b.dataset.g = v;
    b.append(offscreen(16, 22), el('span', '', text));
    b.onclick = () => { g = v; paint(); onPick(v); };
    picks.append(b);
  }
  paint();
  return picks;
}
const field = (placeholder, max, type = 'text', autocomplete = 'off') => {
  const input = el('input');
  Object.assign(input, { placeholder, maxLength: max, type, autocomplete, spellcheck: false });
  return input;
};
function modalHead(box, title, closable) {
  const head = el('div', 'gate-head');
  head.append(el('strong', '', title));
  const close = () => { box.remove(); $('scene').focus?.(); };
  if (closable) {
    const x = closeX();
    x.type = 'button';
    x.setAttribute('aria-label', '닫기');
    x.onclick = close;
    head.append(x);
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
  return { head, close };
}

// ── 건물 로그인 ─────────────────────────────────────
// 아이디 · 비밀번호로 가입(입장 요청) · 로그인 — 기기마다 세션 열쇠를 받아 이 브라우저에 둔다(office.me). 처음 들어오면 닫을 수 없다
let amAdmin = Boolean(adminKey); // 여왕개미(건물 주인) — 여왕개미 열쇠로 연 브라우저, 또는 여왕개미가 된 계정으로 로그인 (/me 가 알려 준다)
let myLoginId = null; // 내 아이디 (아이디 전 계정이면 null)
function openAuthModal() {
  if ($('auth-modal')) return;
  const box = el('form', 'gate-modal me-modal auth-modal');
  box.id = 'auth-modal';
  const { head } = modalHead(box, '건물에 들어가기', false);
  let mode = 'login';
  const tabs = el('div', 'auth-tabs');
  const tab = (m, text) => {
    const b = el('button', 'auth-tab', text);
    b.type = 'button';
    b.onclick = () => { mode = m; render(); };
    tabs.append(b);
    return b;
  };
  const tLogin = tab('login', '로그인');
  const tSignup = tab('signup', '가입하기');
  const id = crypto.randomUUID(); // 가입할 때 이 id 로 — 미리보기 캐릭터가 그대로 내 캐릭터
  let gender = 'm';
  const picks = genderPicks(id, gender, (g) => { gender = g; });
  const name = field('이름 (캐릭터 · 12자까지)', 12);
  const loginId = field('아이디', 20, 'text', 'username');
  const pw = field('비밀번호', 72, 'password', 'current-password');
  const msg = el('p', 'gate-msg', '');
  const go = el('button', 'btn main', '');
  go.type = 'submit';
  const note = el('p', 'pc-note', '');
  const render = () => {
    const up = mode === 'signup';
    tLogin.classList.toggle('on', !up);
    tSignup.classList.toggle('on', up);
    picks.hidden = !up;
    name.hidden = !up;
    loginId.placeholder = up ? '아이디 (영문 소문자 · 숫자 · _ 4~20자)' : '아이디';
    pw.placeholder = up ? '비밀번호 (8자 이상)' : '비밀번호';
    pw.autocomplete = up ? 'new-password' : 'current-password';
    go.textContent = up ? '가입하고 들어가기' : '들어가기';
    note.textContent = up ? '로비에서 같이 있는 사람에게 이름이 보여요. 여왕개미님이 승인하면 출입 게이트 안 사무실에 들어갈 수 있어요'
      : '처음이면 가입하기를 눌러주세요';
    msg.textContent = '';
    (up ? name : loginId).focus();
  };
  const about = el('a', 'auth-about', '처음이세요? 건물 소개 보기');
  about.href = '/about';
  box.append(head, tabs, picks, name, loginId, pw, msg, go, note, about);
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    const up = mode === 'signup';
    const body = { loginId: loginId.value.trim(), password: pw.value, ...(up ? { id, name: name.value.trim(), gender } : {}) };
    go.disabled = true;
    const res = await api(up ? '/signup' : '/login', body).catch(() => null);
    go.disabled = false;
    if (!res?.ok) { msg.textContent = res ? await res.text() : '건물에 닿지 못했어요'; return; }
    box.remove();
    signedIn(await res.json());
  });
  $('stage-wrap').append(box);
  render();
}
// 로그인 · 가입이 됐다 — 이 브라우저에 세션을 두고 내 방 화면을 새 표로 다시 연다
function signedIn(a) {
  me = { id: a.id, key: a.key, name: a.name, gender: a.gender };
  store.set('office.me', JSON.stringify(me));
  amAdmin = Boolean(a.admin);
  myLoginId = a.loginId;
  applyMe(true);
  connect(); // 입장 상태 · 안내는 새 화면(hello)을 받은 뒤 refreshMe 가 (먼저 찍으면 새 화면이 채팅 칸을 비운다)
}
// 아이디가 생기기 전에 만든 계정 — 아이디 · 비밀번호를 정하면 다른 PC · 휴대폰에서도 같은 사람으로 들어온다 (나중에 해도 된다)
function openClaimModal() {
  if ($('claim-modal')) return;
  const box = el('form', 'gate-modal me-modal claim-modal');
  box.id = 'claim-modal';
  const { head, close } = modalHead(box, '아이디 만들기', true);
  const loginId = field('아이디 (영문 소문자 · 숫자 · _ 4~20자)', 20, 'text', 'username');
  const pw = field('비밀번호 (8자 이상)', 72, 'password', 'new-password');
  const msg = el('p', 'gate-msg', '');
  const go = el('button', 'btn main', '정하기');
  go.type = 'submit';
  box.append(head, el('p', '', '다른 PC · 휴대폰에서도 들어오려면 아이디와 비밀번호를 정해 주세요'), loginId, pw, msg, go);
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    go.disabled = true;
    const res = await api('/account', { loginId: loginId.value.trim(), password: pw.value }).catch(() => null);
    go.disabled = false;
    if (!res?.ok) { msg.textContent = res ? await res.text() : '건물에 닿지 못했어요'; return; }
    myLoginId = (await res.json().catch(() => ({}))).loginId ?? null;
    close();
    addMessage({ type: 'system', text: '아이디를 정했어요. 다른 기기에서는 아이디 · 비밀번호로 로그인하세요' });
  });
  $('stage-wrap').append(box);
  loginId.focus();
}
// 건물: 내 계정 — 이름 · 남녀, 아이디(보기만), 비밀번호 바꾸기
function openAccountModal() {
  if ($('me-modal') || !me) return;
  let gender = me.gender;
  const box = el('form', 'gate-modal me-modal');
  box.id = 'me-modal';
  const { head, close } = modalHead(box, '내 계정', true);
  const picks = genderPicks(me.id, gender, (g) => { gender = g; });
  const name = field('이름 (12자까지)', 12);
  name.value = me.name;
  const change = el('details', 'acct-pw');
  const current = field('지금 비밀번호', 72, 'password', 'current-password');
  const next = field('새 비밀번호 (8자 이상)', 72, 'password', 'new-password');
  change.append(el('summary', '', '비밀번호 바꾸기'), current, next);
  const msg = el('p', 'gate-msg', '');
  const go = el('button', 'btn main', '저장');
  go.type = 'submit';
  const idRow = el('p', 'acct-id');
  if (myLoginId) idRow.append(`아이디 · ${myLoginId}`);
  else { // 아이디 전 계정 — 여기서도 만들 수 있게
    const make = el('button', 'btn', '아이디 만들기');
    make.type = 'button';
    make.onclick = () => { close(); openClaimModal(); };
    idRow.append('아이디가 아직 없어요 ', make);
  }
  box.append(head, idRow, picks, name, ...(myLoginId ? [change] : []), msg, go);
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { name: name.value.trim(), gender, ...(next.value ? { current: current.value, password: next.value } : {}) };
    go.disabled = true;
    const res = await api('/account', body).catch(() => null);
    go.disabled = false;
    if (!res?.ok) { msg.textContent = res ? await res.text() : '건물에 닿지 못했어요'; return; }
    const a = await res.json();
    me = { ...me, name: a.name, gender: a.gender };
    store.set('office.me', JSON.stringify(me));
    close();
    applyMe(true);
    sendPresence(true);
    if (next.value) addMessage({ type: 'system', text: '비밀번호를 바꿨어요' });
  });
  $('stage-wrap').append(box);
  name.focus();
}
async function logout() {
  await api('/logout', {}).catch(() => {});
  for (const k of ['office.me', 'office.admin', 'office.project']) store.set(k, '');
  location.replace(location.pathname); // 이 브라우저의 세션 · 여왕개미 열쇠를 지웠다 — 처음 화면(로그인)부터
}

// 집 사무실: 처음 들어올 때(first — 닫을 수 없다) · 설정의 내 캐릭터: 남/여와 이름을 고른다 (건물이면 내 계정 창)
function openMeModal(first = false) {
  if (hub) { openAccountModal(); return; }
  if ($('me-modal')) return;
  const id = me?.id ?? crypto.randomUUID();
  let gender = me?.gender ?? 'm';
  const box = el('form', 'gate-modal me-modal');
  box.id = 'me-modal';
  const head = el('div', 'gate-head');
  head.append(el('strong', '', first ? '누구로 들어갈까요?' : '내 캐릭터'));
  const close = () => { box.remove(); $('scene').focus?.(); };
  if (!first) {
    const x = closeX();
    x.type = 'button';
    x.setAttribute('aria-label', '닫기');
    x.onclick = close;
    head.append(x);
  }
  const picks = genderPicks(id, gender, (g) => { gender = g; });
  const input = el('input');
  input.maxLength = 12;
  input.autocomplete = 'off';
  input.placeholder = '이름 (12자까지)';
  input.value = me?.name ?? '';
  if (!first) input.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  const msg = el('p', 'gate-msg', '');
  const go = el('button', 'btn main', first ? '들어가기' : '바꾸기');
  go.type = 'submit';
  box.append(head, el('p', '', '로비에서 같이 있는 사람에게 이 이름이 보여요'), picks, input, msg, go);
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = input.value.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
    if (!name) { msg.textContent = '이름을 적어 주세요'; input.focus(); return; }
    me = { id, key: me?.key ?? randomKey(), name, gender };
    store.set('office.me', JSON.stringify(me));
    close();
    applyMe(true);
    sendPresence(true);
  });
  $('stage-wrap').append(box);
  input.focus();
}

// 건물 서버: 일 맡기기 · 결재 · 다시 켜기 · 데이터를 감춘다
function applyHub() {
  const on = Boolean(hubRoom?.online); // 내 PC 사무실이 붙어 있으면 여기서 일을 맡긴다 (내 PC 로 넘어간다)
  if (hub) $('reset').disabled = !on;
  renderGithubBtn(); // 내 PC 사무실이 붙고 떨어질 때마다
  composerMode = '';
  syncComposer(); // 채팅 칸은 서 있는 곳에 따라 (로비 채팅 · 일 맡기기)
  $('restart-btn').hidden = hub; // 건물 서버는 다시 켜지 않는다 (내 PC 사무실은 그 PC 에서)
  document.querySelector('.tab[data-tab="data"]').hidden = false;
  if (!hub) return;
  $('ceo-sub').textContent = on ? '내 PC 사무실에 연결됨 - 여기서 맡긴 일은 내 PC 의 Claude Code 가 해요'
    : amAdmin ? '건물 서버 · 여왕개미 - 입장 요청을 승인해요' : '건물 서버 - 일을 맡기려면 출입 게이트에서 E (또는 설정 톱니의 "내 PC 연결")';
}

// 건물: 내 계정을 다시 본다 (화면이 열릴 때마다) — 입장 상태 · 여왕개미인지 · 아이디가 있는지. 세션이 없으면(로그아웃 · 여왕개미가 내보냄) 로그인부터
let claimAsked = false; // 아이디 만들기는 이 창에서 한 번만 묻는다
async function refreshMe() {
  if (!hub || !me) return;
  const res = await api('/me', {}).catch(() => null);
  if (res?.status === 401) {
    me = null;
    store.set('office.me', '');
    setMyStatus('');
    openAuthModal();
    return;
  }
  const a = res?.ok ? await res.json().catch(() => null) : null;
  if (!a) return;
  amAdmin = Boolean(a.admin);
  myLoginId = a.loginId;
  if (a.name !== me.name || a.gender !== me.gender) { // 다른 기기에서 바꿨다
    me = { ...me, name: a.name, gender: a.gender };
    store.set('office.me', JSON.stringify(me));
    applyMe(true);
  }
  setMyStatus(a.status);
  applyHub();
  renderAdmin();
  if (!a.loginId && !claimAsked) { claimAsked = true; openClaimModal(); }
  if (!ticketed) connect(); // 표 없이 열린 화면 — 내 방 화면으로 다시 연다
}

function setMyStatus(status) {
  const was = myStatus;
  myStatus = status;
  gatePass = status === 'approved';
  if (status === 'approved' && was === 'pending') greetAtGate(`${me?.name ?? ''}님, 승인됐어요! 들어가세요~`);
  if (status === 'approved' && hub && pendingRepo()) openPending(); // 받기 링크로 들어왔다
  if (status === 'approved' && hub && ghBack() && !$('pc-modal')) openPcModal(); // 이 창에서 GitHub 승인하고 돌아왔다 — 목록이 뜬 연결 창
  if (status === 'pending' && was !== 'pending') addMessage({ type: 'system', text: '입장 요청을 보냈어요. 여왕개미님이 승인하면 출입 게이트 안 사무실에 들어갈 수 있어요 (로비 · 밖은 그냥 다녀도 돼요)' });
  if (status === 'denied') addMessage({ type: 'system', text: '입장이 거절됐어요' });
  updateHint();
}

// 건물에서 내 PC 가 아직 안 붙었는데 사무실(게이트 안)로 들어오면 — 게이트 · 탭 · 엘리베이터 어느 길이든 — 내 PC 연결 창을 띄운다 (들어올 때마다 한 번)
let lastFloor = null;
let entryAsked = false; // 이 창에서 한 번만 저절로 띄운다 (다시 보려면 설정 톱니 · 게이트 E)
function watchEntry() {
  if (player.floor === lastFloor) return;
  const prev = lastFloor;
  lastFloor = player.floor;
  if (hub && prev !== null && player.floor >= 1 && !myProjects.some((p) => p.online) && !entryAsked) { entryAsked = true; openPcModal(); }
}

// 설정 (밝기 오른쪽 톱니): 내 캐릭터 · 이름 바꾸기, 건물이면 내 PC 연결
function toggleSettings() { if ($('settings-menu')) closeSettings(); else openSettings(); }
function closeSettings() { $('settings-menu')?.remove(); }
function openSettings() {
  const menu = el('div', 'phone-menu settings-menu');
  menu.id = 'settings-menu';
  const item = (text, run) => {
    const b = el('button', '', text);
    b.type = 'button';
    b.onclick = () => { closeSettings(); run(); };
    menu.append(b);
  };
  if (!hub) item(`내 캐릭터 · 이름 바꾸기${me ? ` (${me.name})` : ''}`, () => openMeModal(false));
  else if (me) item(`내 계정 · 이름 · 비밀번호 (${me.name})`, () => openAccountModal());
  if (hub) item('내 PC 연결 · 프로젝트 추가', () => openPcModal());
  const cur = hub && hubRoom?.online ? myProjects.find((p) => p.id === myProject) : null;
  if (cur) item('사무실 새 단장 - 새 직원 · 사무실 받아 오기', () => askRefresh());
  if (cur) item(`'${cur.name}' 프로젝트 지우기`, () => openDeleteProject(cur));
  if (canNotify) item(Notification.permission === 'granted' ? '알림 켜짐 (눌러서 시험)' : Notification.permission === 'denied' ? '알림이 막혀 있어요' : '알림 켜기 - 다른 탭에서도 결재 · 끝난 일', () => turnOnNotify());
  if (hub && amAdmin) item('회원 관리', () => openMembers());
  if (hub) item('건물 소개', () => { location.href = '/about'; });
  if (hub && me) item('로그아웃', () => logout());
  const r = $('settings-btn').getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
  document.body.append(menu);
  menuKeys(menu);
  menu.querySelector('button')?.focus();
}

// 사무실 새 단장 — 내 PC 사무실이 건물의 새 템플릿(직원 · 사무실 그림)을 받아 덮고 다시 켠다. 일하는 중이면 끝난 뒤에 (진행은 채팅에)
async function askRefresh() {
  const text = '건물의 새 직원 · 사무실 그림을 내 PC 사무실로 받아 와요.\n일하는 중이면 끝난 뒤에 하고, 사무실이 잠깐 다시 켜져요.\n만들고 있는 앱 코드 · 기획서는 그대로예요.';
  if (!(await confirmModal({ title: '사무실 새 단장', text, ok: '새 단장' }))) return;
  const res = await api('/office/refresh', {});
  if (res.status === 404) addMessage({ type: 'system', text: "이 PC 사무실이 예전 것이라 새 단장 단추를 몰라요 - '내 PC 연결' 에서 새 줄을 받아 한 번 더 붙여 넣으면 새 단장돼요 (만든 것은 그대로)" });
  else if (!res.ok) addMessage({ type: 'system', text: await res.text() });
}

// 프로젝트 지우기 — 그 PC 의 프로젝트 폴더를 통째로 지운다 (되돌릴 수 없다). 이름을 똑같이 적어야 지운다.
// 건물 설치 줄로 받은 폴더만 (PC 쪽이 한 번 더 막는다) — 원래 있던 폴더는 직접 지우라고 알린다
function openDeleteProject(p) {
  if ($('del-modal')) return;
  const box = el('form', 'gate-modal del-modal');
  box.id = 'del-modal';
  const head = el('div', 'gate-head');
  const x = closeX();
  x.type = 'button';
  x.setAttribute('aria-label', '닫기');
  const close = () => { box.remove(); $('scene').focus?.(); };
  x.onclick = close;
  head.append(el('strong', '', '프로젝트 지우기'), x);
  box.append(head);
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  $('stage-wrap').append(box);
  if (!p.deletable) {
    box.append(el('p', '', `'${p.name}' 은 건물 설치로 받은 폴더가 아니라 여기서 지우지 않아요. 그 폴더에서 node scripts/office.mjs stop 으로 사무실을 끈 뒤 직접 지워 주세요`));
    x.focus();
    return;
  }
  const input = el('input');
  input.autocomplete = 'off';
  input.placeholder = p.name;
  const msg = el('p', 'gate-msg', '');
  const go = el('button', 'btn main danger', '지우기');
  go.type = 'submit';
  go.disabled = true;
  input.addEventListener('input', () => { go.disabled = input.value.trim() !== p.name; });
  // 그 프로젝트의 로컬 MySQL DB (/start 가 만든 것) — 고르면 같이 지운다. 이 PC 의 다른 프로젝트가 같은 이름을 쓰면 PC 가 남긴다
  const dbs = p.dbs ?? [];
  const dropDb = el('input');
  dropDb.type = 'checkbox';
  dropDb.checked = true;
  const dbRow = el('label', 'del-db');
  dbRow.title = dbs.join(' · '); // DB 이름은 올렸을 때만
  dbRow.append(dropDb, el('span', '', 'MySQL DB 도 지우기'));
  box.append(el('p', '', `내 PC 의 '${p.name}' 프로젝트 폴더를 통째로 지워요. 되돌릴 수 없어요. 지우려면 프로젝트 이름을 똑같이 적어 주세요`), input, msg,
    ...(dbs.length ? [dbRow] : []), el('p', 'pc-note', '배포한 서버 · GitHub 저장소는 그대로 남아요'), go);
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    go.disabled = true;
    go.textContent = '지우는 중…';
    const res = await api('/project/delete', { confirm: input.value.trim(), dropDb: dbs.length > 0 && dropDb.checked }, p.id).catch(() => null);
    if (res?.status === 202) {
      const r = await res.json().catch(() => ({}));
      close();
      const db = [
        r.dropped?.length ? `DB ${r.dropped.join(' · ')} 도 지웠어요` : '',
        r.kept?.length ? `DB ${r.kept.join(' · ')} 는 이 PC 의 다른 프로젝트도 써서 남겼어요` : '',
      ].filter(Boolean).join(' · ');
      addMessage({ type: 'system', text: `'${p.name}' 프로젝트를 지웠어요. ${db ? `${db}. ` : ''}폴더는 몇 초 뒤에 사라져요 (그 폴더를 연 VS Code · 터미널이 있으면 일부가 남아요 — 닫고 직접 지워 주세요)` });
    } else {
      go.textContent = '지우기';
      msg.textContent = res ? await res.text() : '건물에 닿지 못했어요';
      go.disabled = false;
    }
  });
  input.focus();
}

// 건물: 내 프로젝트 칩 — 이 PC(들)에서 켠 프로젝트 사무실. 고르면 그 프로젝트의 사무실 · 현황표 · 데이터를 본다 (꺼진 것은 흐리게)
function renderProjectBar() {
  const bar = $('project-bar');
  bar.hidden = !hub || !myProjects.length;
  bar.replaceChildren(el('span', 'pb-label', '내 프로젝트'));
  for (const p of myProjects) {
    const b = el('button', `chip${p.id === myProject && hubRoom?.online ? ' active' : ''}${p.online ? '' : ' off'}${p.waiting ? ' waiting' : ''}`, p.where ? `${p.name} · ${p.where}` : p.name); // where: 같은 레포를 PC 두 대에서 켰을 때 PC 이름
    b.type = 'button';
    if (p.busy) b.append(el('i', 'pb-dot'));
    b.title = p.waiting ? `결재 · 질문 ${p.waiting}건이 대표님을 기다려요` : p.online ? (p.busy ? '일하는 중' : '켜져 있어요') : '꺼져 있어요 - 누르면 켜요';
    b.onclick = () => (p.online ? pickProject(p.id) : startChip(p));
    if (p.online) { // 끄기 — 사무실 · 개발 서버가 폴더를 잡고 있어 옮기거나 지울 수 없을 때
      const off = el('span', 'pb-x pb-off', '⏻');
      off.title = '이 사무실 끄기 (폴더를 옮기거나 지울 수 있게)';
      off.onclick = (e) => { e.stopPropagation(); stopChip(p); };
      b.append(off);
    }
    const x = el('span', 'pb-x', '×');
    x.title = '건물에서 빼기 (PC 폴더는 그대로)';
    x.onclick = (e) => { e.stopPropagation(); forgetChip(p); };
    b.append(x);
    bar.append(b);
  }
  if (myProjects.some((p) => p.online)) { // 팀원이 올린 레포를 이 PC 에 새 사무실로 (켜진 내 PC 사무실이 받는다)
    const add = el('button', 'chip chip-add', '＋ GitHub 에서');
    add.type = 'button';
    add.onclick = () => openImport();
    bar.append(add);
  }
}

// 칩의 × — 그 프로젝트를 건물에서 뺀다 (PC 폴더 · 만든 것은 그대로). 그 폴더의 사무실은 켜져도 붙지 않는다 — 다시 붙이려면 그 폴더에서 connect
async function forgetChip(p) {
  const text = `'${p.name}' 을(를) 내 프로젝트에서 빼요. PC 의 폴더 · 만든 것은 그대로예요.\n그 폴더의 사무실은 켜져도 건물에 붙지 않아요 (다시 붙이려면 그 폴더에서 '내 PC 연결' 의 줄을 다시 붙여 넣기).`;
  if (!(await confirmModal({ title: '건물에서 빼기', text, ok: '빼기', danger: true }))) return;
  const res = await api('/project/forget', { id: p.id });
  if (!res.ok) addMessage({ type: 'system', text: await res.text() });
}

// 칩의 ⏻ — 그 프로젝트 사무실 · 개발 서버를 끈다. 꺼 두면 PC 를 켜도 켜지지 않고, 흐린 칩을 누르면 다시 켜진다 (켜고 끄기를 하나로)
async function stopChip(p) {
  const text = `'${p.name}' 사무실과 개발 서버를 꺼요. 폴더를 옮기거나 지울 수 있게 돼요.\n꺼 두면 PC 를 다시 켜도 켜지지 않아요 - 다시 켜려면 흐려진 칩을 누르세요.${p.busy ? '\n\n지금 일하는 중이에요. 끄면 하던 일이 멈춰요.' : ''}`;
  if (!(await confirmModal({ title: '사무실 끄기', text, ok: '끄기', danger: p.busy }))) return;
  const res = await api('/project/stop', {}, p.id).catch(() => null);
  if (res?.status === 202) addMessage({ type: 'system', text: `'${p.name}' 사무실을 껐어요. 다시 켜려면 흐려진 칩을 누르세요` });
  else if (res?.status === 404) addMessage({ type: 'system', text: `'${p.name}' 사무실이 예전 것이라 끄기를 몰라요. 그 사무실에서 설정 톱니의 '사무실 새 단장' 뒤에 다시 해 주세요` });
  else addMessage({ type: 'system', text: res ? await res.text() : '건물에 닿지 못했어요' });
}

// 흐린 칩 — 같은 PC 의 켜진 내 다른 사무실이 그 프로젝트 사무실을 켠다 (PC 를 켜면 저절로 켜지기도 돌아온다)
async function startChip(p) {
  addMessage({ type: 'system', text: `'${p.name}' 사무실을 켜는 중이에요. 몇 초 뒤 칩이 밝아지면 눌러 들어가세요` });
  const res = await api('/project/start', { id: p.id }).catch(() => null);
  if (!res || (res.status !== 202 && res.status !== 200)) addMessage({ type: 'system', text: res ? await res.text() : '건물에 닿지 못했어요' });
}

// 보고 있지 않은 프로젝트에 결재 · 질문이 새로 오면 알린다 — 그 방 소식은 이 화면에 오지 않는다 (보고 있는 방은 'approval' · 'question' 이 알린다).
// 처음 받은 목록은 기준만 잡는다 (열자마자 이미 있던 것으로 울리지 않게 — 그건 칩이 깜빡인다)
const waitSeen = new Map(); // 프로젝트 id -> 기다리는 수
function noteWaiting(list) {
  for (const p of list) {
    const before = waitSeen.get(p.id);
    const now = p.waiting ?? 0;
    waitSeen.set(p.id, now);
    if (before !== undefined && now > before && !(p.id === myProject && hubRoom?.online)) notify('직원이 기다려요', `${p.name} · 결재 · 질문 ${now}건 - 위 칩을 눌러 확인해 주세요`, `wait-${p.id}`);
  }
}

function pickProject(id) {
  if (id === myProject && hubRoom?.online) return;
  myProject = id;
  store.set('office.project', id);
  connect(); // 새 표로 그 프로젝트 방을 연다
}

const hubEmptyText = () => (myProjects.length
  ? '보고 있는 프로젝트 사무실이 꺼져 있어요. 위 칩에서 켜진 프로젝트를 고르거나, 그 폴더에서 node scripts/office.mjs 로 사무실을 켜 주세요'
  : '내 PC 를 연결하면 프로젝트별 현황 · 데이터가 보여요\n(출입 게이트에서 E 또는 설정 톱니의 "내 PC 연결")');

// 층별 안내 — 건물에 켜진 사무실들: 누구의 어떤 프로젝트가 일하는 중인지 (로비의 안내판에서 E, 또는 "층별 안내" 이름표를 누른다)
function openDirectory() {
  if ($('dir-modal')) return;
  const box = el('div', 'gate-modal dir-modal');
  box.id = 'dir-modal';
  const head = el('div', 'gate-head');
  const x = closeX();
  x.type = 'button';
  x.setAttribute('aria-label', '닫기');
  const close = () => { box.remove(); $('scene').focus?.(); };
  x.onclick = close;
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  head.append(el('strong', '', '층별 안내'), x);
  box.append(head, el('div', 'dir-list'));
  $('stage-wrap').append(box);
  renderDirectory();
  x.focus();
}

// 몇 단계까지 했는지 (PROGRESS.md 의 phase) — 끝난 수 / 전체 · 지금 · 다음 · 막힘
function dirStage(s) {
  if (!s?.total) return { cls: '', text: '기획 전' };
  const n = `${s.done}/${s.total} 단계`;
  if (!s.now) return { cls: 'ok', text: `${n} · 다 만들었어요` };
  if (s.now.state === 'doing') return { cls: 'doing', text: `${n} · 지금 ${s.now.name}` };
  if (s.now.state === 'failed') return { cls: 'bad', text: `${n} · 막힘 ${s.now.name}` };
  return { cls: '', text: `${n} · 다음 ${s.now.name}` };
}
// 아이콘 단추 (층별 안내의 내 프로젝트 줄): 들어가기 = 체크, 지우기 = 휴지통
const ICON_GO = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const ICON_COPY = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
// 복사 단추 — 복사 아이콘, 복사되면 2초 동안 초록 체크(.copied). text 는 값 또는 누를 때 읽는 함수
function copyBtn(text, cls = 'btn', tip = '복사') {
  const b = el('button', `${cls} copy-icon`);
  b.type = 'button';
  b.innerHTML = ICON_COPY;
  b.title = tip;
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(typeof text === 'function' ? text() : text); } catch { b.title = '직접 골라 복사해 주세요'; return; }
    b.classList.add('copied');
    b.innerHTML = ICON_GO;
    clearTimeout(b.timer);
    b.timer = setTimeout(() => { b.classList.remove('copied'); b.innerHTML = ICON_COPY; }, 2000);
  };
  return b;
}
const ICON_TRASH = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/></svg>';
function dirAct(cls, icon, label, onClick) {
  const b = el('button', `dir-act ${cls}`);
  b.type = 'button';
  b.innerHTML = icon;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.onclick = onClick;
  return b;
}
function renderDirectory() {
  const list = $('dir-modal')?.querySelector('.dir-list');
  if (!list) return;
  if (!hub) { list.replaceChildren(el('p', 'pc-note', '건물에 연결하면 다른 사람들의 프로젝트가 여기 보여요')); return; }
  if (!directory.length) { list.replaceChildren(el('p', 'pc-note', '지금 켜진 사무실이 없어요')); return; }
  list.replaceChildren(...directory.map((d) => {
    const row = el('div', 'dir-row');
    const state = d.working ? `일하는 중 · 직원 ${d.working}명` : d.busy ? '일하는 중' : '쉬는 중';
    const st = dirStage(d.stage);
    const main = el('span', 'dir-main');
    main.append(el('span', 'dir-project', d.project), el('span', `dir-stage ${st.cls}`, st.text));
    const acts = el('span', 'dir-acts');
    if (d.ownerId === me?.id) { // 내 프로젝트: 그 사무실로 들어가기 · 지우기
      acts.append(dirAct('go', ICON_GO, '이 사무실로 들어가기', () => {
        $('dir-modal')?.remove();
        document.querySelector(`.floor-tab[data-floor="${org.floors[0]?.no}"]`)?.click(); // 위 '사무실' 탭과 같이 (게이트를 거친다)
        pickProject(d.projectId);
      }));
      if (d.deletable) acts.append(dirAct('del', ICON_TRASH, '이 프로젝트 지우기', () => openDeleteProject(myProjects.find((p) => p.id === d.projectId) ?? { id: d.projectId, name: d.project, deletable: true })));
    }
    row.append(el('span', 'dir-owner', d.owner), main, el('span', `dir-state${d.working || d.busy ? ' on' : ''}`, state), acts);
    return row;
  }));
}

// ── 여왕개미 (건물 주인) ────────────────────────────────────────
// 사무실 왼쪽 위 "승인 대기" 패널(진행 상황과 같은 모양) — 가입한 사람마다 승인 · 거절, 아래 "회원 관리" 로 모든 계정
const ago = (at) => {
  const m = Math.floor((Date.now() - at) / 60_000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`;
};
const smallBtn = (text, cls, run) => {
  const b = el('button', `btn ${cls}`.trim(), text);
  b.type = 'button';
  b.onclick = run;
  return b;
};
async function decideMember(id, allow) {
  await api('/admin/decide', { id, allow }).catch(() => null);
  renderAdmin();
}
async function renderAdmin() {
  const panel = $('admin-panel');
  panel.hidden = !(hub && amAdmin);
  if (panel.hidden) return;
  const res = await api('/admin/list', {}).catch(() => null);
  if (!res?.ok) return;
  const { accounts } = await res.json();
  const waiting = accounts.filter((a) => a.status === 'pending');
  $('admin-count').textContent = waiting.length ? `${waiting.length}명` : '없음';
  panel.classList.toggle('live', waiting.length > 0);
  $('admin-list').replaceChildren(...waiting.map((a) => {
    const li = el('li', 'admin-item');
    const acts = el('span', 'acts');
    acts.append(smallBtn('거절', 'bad', () => decideMember(a.id, false)), smallBtn('승인', 'main', () => decideMember(a.id, true)));
    li.append(el('span', 'who', a.name), acts, el('span', 'sub', `${a.loginId ? `@${a.loginId} · ` : ''}${a.gender === 'f' ? '여' : '남'} · ${ago(a.at)}`));
    return li;
  }));
  if ($('members-modal')) renderMembers(accounts);
}
function setAdminFolded(folded) {
  $('admin-panel').classList.toggle('folded', folded);
  $('admin-fold').textContent = folded ? '펼치기' : '접기';
  store.set('office.admin.folded', folded ? '1' : '0');
}

// 회원 관리 — 기다리는 사람 · 회원 · 거절된 사람. 줄마다 아이디 · 접속 중 · PC 수 · 켜진 프로젝트 · 마지막 접속, 비밀번호 초기화 · 내보내기
const tempPasswords = new Map(); // 회원 id -> 방금 만든 임시 비밀번호 (또는 못 만든 이유) — 목록을 새로 그려도 남게, 창을 다시 열면 비운다
function openMembers() {
  if ($('members-modal')) return;
  tempPasswords.clear();
  const box = el('div', 'gate-modal members-modal');
  box.id = 'members-modal';
  const { head } = modalHead(box, '회원 관리', true);
  box.append(head, el('div', 'mem-list'));
  $('stage-wrap').append(box);
  box.querySelector('.gate-x')?.focus();
  renderAdmin();
}
function renderMembers(accounts) {
  const list = $('members-modal')?.querySelector('.mem-list');
  if (!list) return;
  const out = [];
  for (const [status, title] of [['pending', '기다리는 사람'], ['approved', '회원'], ['denied', '거절된 사람']]) {
    const rows = accounts.filter((a) => a.status === status);
    if (rows.length) out.push(el('p', 'mem-group', `${title} ${rows.length}`), ...rows.map(memberRow));
  }
  list.replaceChildren(...(out.length ? out : [el('p', 'pc-note', '아직 가입한 사람이 없어요')]));
}
function memberRow(a) {
  const row = el('div', 'mem-row');
  const who = el('div');
  const name = el('div', 'mem-name', a.name);
  if (a.admin) name.append(el('span', 'mem-badge', '여왕개미'));
  if (a.online) name.append(el('span', 'mem-on', '접속 중'));
  const sub = [a.loginId ? `@${a.loginId}` : '아이디 없음', `PC ${a.pcs}대`, a.projects.join(' · '), a.seen ? `마지막 ${ago(a.seen)}` : `가입 ${ago(a.at)}`].filter(Boolean).join(' · ');
  who.append(name, el('div', 'mem-sub', sub));
  const acts = el('div', 'mem-acts');
  const self = a.id === me?.id;
  if (a.status !== 'approved') acts.append(smallBtn('승인', 'main', () => decideMember(a.id, true)));
  if (a.status === 'pending') acts.append(smallBtn('거절', 'bad', () => decideMember(a.id, false)));
  if (!self && a.loginId) {
    acts.append(smallBtn('비번 초기화', '', async () => {
      const res = await api('/admin/reset', { id: a.id }).catch(() => null);
      tempPasswords.set(a.id, res?.ok ? { password: (await res.json()).password } : { error: res ? await res.text() : '건물에 닿지 못했어요' });
      renderAdmin();
    }));
  }
  if (!self && !a.admin) {
    const out = smallBtn('내보내기', 'bad', async () => {
      if (!out.dataset.sure) { out.dataset.sure = '1'; out.textContent = '한 번 더 누르면 내보내요'; return; }
      await api('/admin/remove', { id: a.id }).catch(() => null);
      renderAdmin();
    });
    acts.append(out);
  }
  row.append(who, acts);
  const t = tempPasswords.get(a.id);
  if (t) {
    const temp = el('div', 'mem-temp');
    if (t.password) {
      temp.append('임시 비밀번호', el('code', '', t.password), copyBtn(t.password, 'btn', '임시 비밀번호 복사'),
        el('span', 'mem-sub', '창을 닫으면 다시 못 봐요 - 이 사람에게 전해 주세요 (모든 기기에서 로그아웃됐어요)'));
    } else temp.append(t.error);
    row.append(temp);
  }
  return row;
}

// 흡연 부스에서 담배를 피운다(나 · 같이 있는 사람): 손에 담배(끝이 깜빡인다), 서 있으면 가끔 입으로 가져가 후— 하고 내뿜고, 연기가 오른다
function drawSmoking(ctx, now, who = player) {
  const px = Math.round(who.x);
  const py = Math.round(who.y);
  const phase = who.moving || who.dir !== 'down' ? 1 : (now % 4200) / 4200;
  const atMouth = phase < 0.16;
  const hand = { down: [5, -7], up: [-6, -7], left: [-4, -6], right: [1, -6] }[who.dir] ?? [5, -7];
  const [cx, cy] = atMouth ? [px + 1, py - 12] : [px + hand[0], py + hand[1]];
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(cx, cy, 3, 1);
  ctx.fillStyle = atMouth || Math.floor(now / 450) % 3 === 0 ? '#ff7a3a' : '#c0392b';
  ctx.fillRect(cx + 3, cy, 1, 1);
  const puff = (x, y, r, a) => { // 둥근 연기 한 덩이
    ctx.fillStyle = `rgba(250,250,250,${a.toFixed(2)})`;
    ctx.fillRect(Math.round(x), Math.round(y + 1), r, Math.max(1, r - 2));
    ctx.fillRect(Math.round(x + 1), Math.round(y), Math.max(1, r - 2), r);
  };
  for (let i = 0; i < 5; i += 1) { // 담배 끝에서 오르는 연기
    const k = (now / 1800 + i / 5) % 1;
    puff(cx + 3 + Math.sin(k * 6 + i) * 2.5, cy - 3 - k * 20, k < 0.3 ? 2 : k < 0.7 ? 3 : 4, (1 - k) * 0.85);
  }
  if (phase > 0.18 && phase < 0.55) { // 후— 내뿜은 연기
    const k = (phase - 0.18) / 0.37;
    puff(px - 3 - k * 8, py - 14 - k * 9, 3 + Math.round(k * 5), (1 - k) * 0.9);
    puff(px - 1 - k * 4, py - 12 - k * 5, 2 + Math.round(k * 3), (1 - k) * 0.7);
  }
}

// 밖: 비 · 눈이 오면 내린다 (날씨는 Open-Meteo)
function drawWeatherFx(ctx, L, now) {
  const kind = weatherNow?.kind;
  if (kind !== 'rain' && kind !== 'storm' && kind !== 'snow') return;
  const snow = kind === 'snow';
  ctx.fillStyle = snow ? 'rgba(255,255,255,0.9)' : 'rgba(190,215,240,0.55)';
  for (let i = 0; i < 80; i += 1) {
    const x = (i * 73 + (snow ? Math.sin(now / 700 + i) * 4 : now * 0.06)) % L.W;
    const y = (i * 131 + now * (snow ? 0.02 : 0.3)) % L.H;
    ctx.fillRect(Math.round(x), Math.round(y), 1, snow ? 1 : 3);
  }
}

// ── 로비의 다른 회사 사람들 ─────────────────────────
// 입주사마다 둘, 회사 색 셔츠. 회사 문 · 카페 · 정문 사이를 오가고, 문이나 정문으로 들어가면 잠깐 사라졌다 나온다 (말은 안 한다)
const npcs = [];
function buildNpcs() {
  const L = layouts.get(LOBBY);
  if (!L || npcs.length) return;
  for (const t of L.tenants ?? []) {
    for (let k = 0; k < 2; k += 1) {
      const id = `npc-${t.id}-${k}`;
      const z = t.zone;
      npcs.push({ id, mate: `npc-${t.id}-${1 - k}`, look: lookFor({ id }, t.color, {}), x: z.x + z.w / 2, y: z.y + z.h / 2, path: null, k: 0, dest: null, dir: 'down', walk: 0, wait: 1 + Math.random() * 10, hidden: true, canvas: offscreen(16, 22), drawn: '' });
    }
  }
}
function npcDests() {
  const L = layouts.get(LOBBY);
  const door = linkPoint(LOBBY, OUT);
  return [
    ...(L.tenants ?? []).map((t) => ({ x: t.zone.x + t.zone.w / 2, y: t.zone.y + t.zone.h / 2, hide: true })),
    ...L.rest.filter((r) => r.label === '주문').map((r) => ({ x: r.x, y: r.y })),
    ...(L.hangouts ?? []).map((h) => ({ x: h.x, y: h.y, meet: true })),
    { x: door.x, y: door.y - 6, hide: true },
  ];
}
function updateNpcs(dt) {
  if (!layouts.has(LOBBY)) return;
  for (const n of npcs) {
    if (n.wait > 0) {
      n.wait -= dt;
      if (n.wait > 0) continue;
      n.hidden = false;
    }
    if (!n.path) {
      const dest = pick(npcDests());
      const path = findPath(LOBBY, { x: n.x, y: n.y }, dest);
      if (!path || path.length < 2) { n.wait = 2; continue; }
      Object.assign(n, { path, k: 1, dest });
      const mate = npcs.find((m) => m.id === n.mate);
      const join = dest.meet ? Math.random() < 0.75 : Math.hypot(mate?.x - n.x, mate?.y - n.y) < 40 && Math.random() < 0.5; // 수다 자리면 짝을 불러 만나고, 아니면 옆에 있던 짝이 따라간다
      if (mate && !mate.hidden && !mate.path && join) {
        const md = { ...dest, x: dest.x + 14 };
        const mp = findPath(LOBBY, { x: mate.x, y: mate.y }, md);
        if (mp && mp.length > 1) Object.assign(mate, { path: mp, k: 1, dest: md, wait: 0 });
      }
    }
    let budget = SPEED * 0.9 * dt;
    n.walk += dt;
    while (budget > 0 && n.path) {
      const to = n.path[n.k];
      const dx = to.x - n.x;
      const dy = to.y - n.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.5) n.dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      if (d > budget) { n.x += (dx / d) * budget; n.y += (dy / d) * budget; break; }
      n.x = to.x;
      n.y = to.y;
      budget -= d;
      n.k += 1;
      if (n.k >= n.path.length) { // 도착: 문이면 들어가 잠깐 사라지고, 아니면 잠깐 머문다
        n.path = null;
        n.hidden = Boolean(n.dest?.hide);
        n.wait = n.hidden ? 6 + Math.random() * 14 : n.dest?.meet ? 8 + Math.random() * 8 : 2 + Math.random() * 6; // 수다 자리에선 오래 선다
        if (n.dest?.hide && Math.random() < 0.5) { const z = pick(layouts.get(LOBBY).tenants ?? []); if (z) { n.x = z.zone.x + z.zone.w / 2; n.y = z.zone.y + z.zone.h / 2; } } // 다른 문에서 나오기도 한다
      }
    }
  }
}

// ── 지나가는 사람들의 잡담 ──────────────────────────
// 로비의 다른 회사 사람들 · 밖의 행인은 둘이 붙어 서 있거나 같은 쪽으로 나란히 걸으면 가끔 몇 마디 주고받는다
// (같이 다니는 짝 · 정류장 줄 · 카페 앞). 멀어지면 멈춘다. 지금 보는 층에서만 돈다
const SMALL_TALK = [
  ['점심 뭐 먹지?', '김밥집 어때요?', '또요? ㅋㅋ'],
  ['오늘 회의 몇 시예요?', '세 시요', '아 맞다 ㅠ'],
  ['커피 한잔 할래요?', '좋죠! 제가 살게요'],
  ['어제 배포 잘 됐어요?', '새벽에 롤백했어요…', '헉 고생했어요'],
  ['주말에 뭐 해요?', '그냥 푹 쉬려고요', '최고네요'],
  ['새 모델 나왔다던데요?', '벌써요? 또요?', '따라가기 힘드네요 ㅋㅋ'],
  ['요즘 GPU 구하기 힘들대요', '그러니까요…'],
  ['저 다음 주 휴가예요', '부럽다~ 어디 가요?', '제주도요!'],
  ['그 PR 봤어요?', '아직요, 지금 볼게요'],
  ['오늘 야근각이에요', '화이팅…'],
  ['여기 라떼 맛있어요', '오 다음에 먹어 볼게요'],
  ['요즘 바쁘죠?', '정신없어요 ㅋㅋ'],
];
function smallTalk() {
  const h = hourNow();
  const extra = [];
  if (raining()) extra.push(['비 엄청 오네요', '우산 챙기길 잘했어요'], ['신발 다 젖었어요 ㅠ', '저도요…']);
  if (weatherNow?.kind === 'snow') extra.push(['눈 온다!', '퇴근길 막히겠다…']);
  if (h >= 7 && h < 10) extra.push(['좋은 아침이에요~', '커피부터 마셔야겠어요'], ['어제 늦게 잤어요?', '네… 졸려요']);
  if (h >= 11 && h < 14) extra.push(['배고프다…', '밥 먹으러 가요!'], ['점심 뭐 드셨어요?', '국밥이요', '역시 ㅋㅋ'], ['식후 커피 콜?', '콜!']);
  if (!raining() && weatherNow?.kind !== 'snow' && h >= 10 && h < 17) extra.push(['오늘 날씨 좋네요', '산책하기 딱이에요']);
  if (h >= 17 && h < 22) extra.push(['오늘 고생 많았어요', '내일 봬요~'], ['버스 금방 오겠죠?', '앱 보니까 3분이요']);
  return pick(extra.length && Math.random() < 0.5 ? extra : SMALL_TALK);
}
const talks = []; // { a, b, lines, k, next }
const chatterLines = new Map(); // 사람 id -> { text, until }
const chatterBubbles = new Map(); // 사람 id -> 말풍선 노드
let talkScanAt = 0;
function crowd() {
  if (floorNo === LOBBY) return npcs.filter((n) => !n.hidden);
  if (floorNo === OUT) return walkers;
  return [];
}
const standing = (p) => (p.goal ? p.waiting : !p.path); // 행인은 goal 이 있다 (정류장에서 기다리면 서 있다)
function updateSmallTalk(now) {
  const list = crowd();
  const byId = new Map(list.map((p) => [p.id, p]));
  for (let i = talks.length - 1; i >= 0; i -= 1) {
    const t = talks[i];
    const a = byId.get(t.a);
    const b = byId.get(t.b);
    if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 60) { talks.splice(i, 1); continue; }
    if (now < t.next) continue;
    if (t.k >= t.lines.length) { talks.splice(i, 1); continue; }
    chatterLines.set((t.k % 2 ? b : a).id, { text: t.lines[t.k], until: now + 2600 });
    if (standing(a) && standing(b)) { a.dir = b.x >= a.x ? 'right' : 'left'; b.dir = a.x > b.x ? 'right' : 'left'; } // 서 있으면 마주 본다
    t.k += 1;
    t.next = now + 2900;
  }
  if (now < talkScanAt) return;
  talkScanAt = now + 1000;
  for (const [id, c] of chatterLines) if (now > c.until) chatterLines.delete(id);
  const inTalk = new Set(talks.flatMap((t) => [t.a, t.b]));
  for (let i = 0; i < list.length; i += 1) {
    const a = list[i];
    if (inTalk.has(a.id) || now < (a.talkCool ?? 0)) continue;
    for (let j = i + 1; j < list.length; j += 1) {
      const b = list[j];
      if (inTalk.has(b.id) || now < (b.talkCool ?? 0) || Math.hypot(a.x - b.x, a.y - b.y) > 30) continue;
      const together = (standing(a) && standing(b)) || (!standing(a) && !standing(b) && a.dir === b.dir);
      if (!together) continue;
      a.talkCool = now + 15_000 + Math.random() * 25_000;
      b.talkCool = a.talkCool;
      if (Math.random() < 0.35) break; // 늘 떠들지는 않는다
      const lines = smallTalk();
      talks.push({ a: a.id, b: b.id, lines, k: 0, next: now + 300 });
      inTalk.add(a.id).add(b.id);
      for (const p of [a, b]) if (!p.goal && !p.path) p.wait = Math.max(p.wait, lines.length * 2.9 + 1.5); // 로비에 서 있던 둘은 얘기가 끝날 때까지 머문다
      break;
    }
  }
}
function syncChatter(now) {
  const want = new Map();
  for (const p of crowd()) {
    const c = chatterLines.get(p.id);
    if (c && now < c.until) want.set(p.id, { x: p.x, y: p.y, text: c.text });
  }
  for (const [id, node] of chatterBubbles) if (!want.has(id)) { node.remove(); chatterBubbles.delete(id); }
  const lift = floorNo === OUT && raining() ? 28 : 22; // 비 오면 우산 위로
  for (const [id, w] of want) {
    let node = chatterBubbles.get(id);
    if (!node) {
      node = el('div', 'bubble chatter show');
      $('overlay').append(node);
      chatterBubbles.set(id, node);
    }
    if (node.textContent !== w.text) node.textContent = w.text;
    node.style.left = `${w.x * scale}px`;
    node.style.top = `${(w.y - lift) * scale}px`;
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  updatePlayer(dt);
  noticePlayer(now);
  updateTrips(dt);
  updateOthers(dt);
  watchEntry();
  updateNpcs(dt);
  updateOutside(now, dt);
  updateSmallTalk(now);
  updatePutt(dt);
  render(now);
}
function loop(now) {
  requestAnimationFrame(loop);
  frame(now);
}

// 화면 비율이 바뀌면 층 배치를 다시 짠다(남는 세로 공간을 채운다)
function resize(keepLayout = false) {
  if (!org) return;
  const box = $('stage-wrap').getBoundingClientRect();
  const want = Math.max(1.2, Math.min(3, (box.width - 16) / Math.max(200, box.height - 16)));
  if (!keepLayout && Math.abs(want - aspect) > 0.04) {
    layoutWorld(want);
    showFloor(floorNo);
    return;
  }
  if (!layouts.size) layoutWorld(want);
  const L = layouts.get(floorNo);
  scale = Math.max(0.8, Math.min((box.width - 16) / L.W, (box.height - 16) / L.H));
  const canvas = $('scene');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(L.W * scale * dpr);
  canvas.height = Math.round(L.H * scale * dpr);
  canvas.style.width = `${L.W * scale}px`;
  canvas.style.height = `${L.H * scale}px`;
  $('stage').style.width = `${L.W * scale}px`;
  $('stage').style.height = `${L.H * scale}px`;
  for (const spot of [...spots.values(), ...meetSeats.values(), ...boardSeats.values()]) spot.drawn = '';
  player.drawn = '';
  placeOverlay();
  render(performance.now());
}

// ── 이름표 · 아이콘 · 말풍선 ──────────────────────
let playerTag = null;
let playerHint = null;

function buildOverlay() {
  const overlay = $('overlay');
  overlay.replaceChildren();
  overlayItems = [];
  floatTags.clear();
  chatterBubbles.clear();
  playerTag = null;
  playerHint = null;
  const L = layouts.get(floorNo);
  const deptTag = (name, color, x, y) => {
    const tag = el('button', 'dept-tag', name);
    tag.type = 'button';
    tag.style.setProperty('--dept', color);
    tag.title = `${name}\n누르면 이 팀에 일 맡기기 · 실장이 나눠 맡겨요`;
    tag.onclick = () => prefill(`${name}, `);
    overlay.append(tag);
    overlayItems.push({ node: tag, x, y, anchor: 'left' });
  };
  for (const pod of L.pods) if (pod.desks.length || pod.lead) deptTag(pod.name, pod.color, pod.x, pod.y - 13); // 빈 팀 구역엔 이름표도 없다 (직원 없는 사무실)
  for (const g of L.groups) deptTag(g.name, g.color, g.x, g.y);
  for (const t of L.labels ?? []) { // 밖: 흡연 구역 · 간판 (action 이 있으면 누를 수 있다 — 층별 안내)
    const tag = el(t.action ? 'button' : 'div', `room-tag${t.action ? ' clickable' : ''}`, t.name);
    if (t.action === 'directory') { tag.type = 'button'; tag.onclick = openDirectory; tag.title = '누가 어떤 프로젝트를 하고 있나'; }
    overlay.append(tag);
    overlayItems.push({ node: tag, x: t.x, y: t.y, anchor: t.anchor ?? 'left' });
  }
  for (const room of L.rooms) {
    if (!room.name) continue;
    const tag = el('div', 'room-tag', room.name);
    overlay.append(tag);
    overlayItems.push({ node: tag, x: room.x + 6, y: room.y + 6, anchor: 'left' });
  }
  if (org.floors.length > 1) { // 층이 하나면 계단 자리는 입구 매트
    const stairsTag = el('div', 'room-tag', '계단');
    overlay.append(stairsTag);
    overlayItems.push({ node: stairsTag, x: L.stairs.x + L.stairs.w / 2, y: L.stairs.y - 11, anchor: 'center' });
  }

  const addPerson = (id, spot, place) => {
    const state = people.get(id);
    if (!state) return;
    const { person } = state;
    const seat = spot.kind === 'seat';
    const stand = spot.kind === 'stand';
    const name = el('div', `name-tag${person.lead ? ' lead' : ''}${person.human ? ' human' : ''}`, seat || stand ? person.name : label(person));
    if (!person.human) linkTag(name, id);
    const icon = el('div', 'icon');
    const bubble = el('div', 'bubble');
    overlay.append(name, icon, bubble);
    const exec = spot.kind === 'exec';
    const side = exec && spot.dir === 'right'; // 이름표는 책상 아래, 아이콘은 머리 위
    const flip = spot.kind === 'cubicle' && spot.flip; // 마주 앉는 윗줄: 이름표는 자리 위쪽
    if (stand) { // 카운터 뒤 안내 · 카페 직원: 이름표는 머리 정가운데 위
      bubble.classList.add('stand'); // 말풍선은 이름표 바로 위 (office.css)
      overlayItems.push({ id, place, node: name, icon, bubble, anchor: 'center', x: spot.x + 8, y: spot.y - 9, iconY: spot.y - 9 });
      return;
    }
    overlayItems.push({
      id, place, node: name, icon, bubble, anchor: 'center',
      x: spot.x + (seat ? 10 : side ? 18 : exec ? 24 : 20),
      y: seat ? (spot.dir === 'down' ? spot.y - 12 : spot.y + 22) : side ? spot.y + spot.len + 1 : exec ? spot.y + 37 : flip ? spot.y - 1 : spot.y + 38,
      iconY: seat ? (spot.dir === 'down' ? spot.y - 22 : spot.y - 8) : side ? spot.y + spot.len / 2 - 20 : exec ? spot.y + 1 : flip ? spot.y + 14 : spot.y + 10,
    });
  };
  for (const [id, spot] of spots) if (spot.floor === floorNo && !spot.hidden) addPerson(id, spot, 'desk');
  for (const [id, seat] of meetSeats) if (seat.floor === floorNo) addPerson(id, seat, 'meeting');
  for (const [id, seat] of boardSeats) if (seat.floor === floorNo) addPerson(id, seat, 'board');
  buildPlayerTags();
  placeOverlay();
  refreshAll();
}

function buildPlayerTags() {
  playerTag?.remove();
  playerHint?.remove();
  playerTag = null;
  playerHint = null;
  if (player.seated || player.floor !== floorNo) return;
  playerTag = el('div', 'name-tag me center', me?.name ?? '대표');
  playerHint = el('div', 'walk-hint');
  $('overlay').append(playerTag, playerHint);
  updateHint();
  placePlayerTags();
}

function placePlayerTags() {
  if (!playerTag) return;
  const x = `${player.x * scale}px`;
  playerTag.style.left = x;
  playerTag.style.top = `${(player.y + 3) * scale}px`;
  playerHint.style.left = x;
  playerHint.style.top = `${(player.y - 22) * scale}px`;
}

function updateHint() {
  syncComposer(); // 로비 ↔ 사무실을 오가면 채팅 칸도 바뀐다
  player.target = findTarget();
  if (!playerHint) return;
  const t = player.target;
  const L = layouts.get(player.floor);
  let text = '';
  const area = L?.smokeArea;
  if (player.using) {
    text = `${USE[player.using.s.label]?.[1] ?? '쉬는 중'} · E 일어나기`;
  } else if (t?.kind === 'use') {
    text = `E ${USE[t.s.label]?.[0] ?? t.s.label}`;
  } else if (t?.kind === 'phone') {
    text = 'E 전화 걸기';
  } else if (player.smoking) {
    text = 'E 끄기 · 부스 밖으로 나가면 꺼져요';
  } else if (t?.kind === 'smoke') {
    text = 'E 담배 피우기';
  } else if (t?.kind === 'directory') {
    text = 'E 층별 안내 보기';
  } else if (t?.kind === 'tenant') {
    text = `E ${t.tenant.name} 새 소식 보기`;
  } else if (t?.kind === 'gate') {
    text = gatePass ? 'E 출입증 찍기'
      : !hub ? 'E 출입증 찍기 · 오늘 비밀번호가 필요해요'
        : myStatus === 'denied' ? '입장이 거절됐어요' : '여왕개미님이 승인하면 들어갈 수 있어요';
  } else if (t?.kind === 'link') {
    text = t.to === OUT ? 'E 밖으로 나가기 · 흡연 구역' : `E 엘리베이터 · ${floorName(t.to)} 사무실로`;
  } else if (t?.kind === 'stairs' && player.floor === OUT) {
    text = 'E 건물로 들어가기 · 로비';
  } else if (t?.kind === 'stairs' && L?.single && layouts.has(LOBBY)) {
    text = 'E 로비로 내려가기 · 밖으로 나가려면';
  } else if (t?.kind === 'stairs') {
    const up = floorNos().includes(player.floor + 1) ? `E ${floorName(player.floor + 1)}` : '';
    const down = floorNos().includes(player.floor - 1) ? `Q ${floorName(player.floor - 1)}` : '';
    text = [up, down].filter(Boolean).join(' · ');
  } else if (area && inside(player.x, player.y, { x: area.x - 30, y: area.y - 30, w: area.w + 60, h: area.h + 60 })) {
    text = '흡연 부스 안에서 E';
  } else if (putt.on) {
    text = puttHint();
  } else if (t?.kind === 'putt') {
    text = `E 퍼팅하기${putt.best ? ` · 최고 ${putt.best}연속` : ''}`;
  } else if (t?.kind === 'door') {
    text = `E 문 ${doorOpen(player.floor, t.door) ? '닫기' : '열기'} · ${t.door.name}`;
  } else if (t?.kind === 'sit') {
    text = 'E 내 자리에 앉기';
  } else if (t?.kind === 'talk') {
    const p = people.get(t.id).person;
    text = p.human ? `${label(p)} 자리` : `E ${isHubGuide(t.id) ? '안내 듣기' : '말 걸기'} · ${label(p)}`;
  }
  playerHint.textContent = text;
}

function placeOverlay() {
  for (const item of overlayItems) {
    const x = item.x * scale;
    item.node.style.left = `${x}px`;
    item.node.style.top = `${item.y * scale}px`;
    item.node.classList.toggle('center', item.anchor === 'center');
    if (item.anchor === 'right') item.node.style.transform = 'translateX(-100%)';
    if (item.icon) {
      item.icon.style.left = `${x}px`;
      item.icon.style.top = `${item.iconY * scale}px`;
      item.bubble.style.left = `${x}px`;
      item.bubble.style.top = `${item.iconY * scale - 4}px`;
    }
  }
  placePlayerTags();
}

const AWAY = { rest: '휴식', meeting: '회의 중', board: '이사회실', out: '외근' };
const GOING = { rest: '휴식', meeting: '회의 가는 중', board: '이사회실 가는 중', desk: '오는 중', out: '외근 가는 중' };

function refreshPerson(id) {
  const state = people.get(id);
  if (!state) return;
  const now = performance.now();
  const approvals = $('approvals').querySelectorAll(':scope > .approval').length;
  const trip = trips.get(id);
  for (const item of overlayItems) {
    if (item.id !== id) continue;
    const present = id === 'founder' ? player.seated : atPlace(id, item.place);
    item.node.classList.toggle('away', !present);
    item.node.classList.toggle('working', present && state.working);
    setTip(item.node, `${label(state.person)} · ${state.person.role}`); // 이름 · 하는 일만 (보고는 말풍선 · 직원 카드에)
    let icon = '';
    let kind = '';
    if (present && state.waiting) { icon = '!'; kind = 'wait'; }
    else if (present && state.working && waitingOnTeam(state)) { icon = '보고 대기'; kind = 'away'; }
    else if (present && state.working) { icon = state.person.work === 'phone' ? '통화 중' : '···'; kind = 'work'; }
    else if (present && state.person.leave) { icon = 'Z'; kind = 'sleep'; }
    else if (item.place === 'desk' && state.talking) { icon = '대화 중'; kind = 'away'; }
    else if (item.place === 'desk' && (trip?.dest === 'errand' || (!present && state.place === 'errand'))) { icon = ERRAND[errands.get(id)?.kind]?.icon ?? ''; kind = 'away'; }
    else if (item.place === 'desk' && trip) { icon = GOING[trip.dest]; kind = 'away'; }
    else if (item.place === 'desk' && !present && AWAY[state.place]) { icon = AWAY[state.place]; kind = 'away'; }
    else if (id === 'founder' && present && approvals) { icon = `결재 ${approvals}`; kind = 'wait'; }
    item.icon.textContent = icon;
    item.icon.className = `icon ${kind}`;
    setTip(item.icon, present && state.working ? state.activity : '');
    const chat = present && now < state.lineUntil ? state.line : '';
    const speak = present && state.word && now < state.wordUntil;
    item.bubble.textContent = chat || (speak ? state.word : '');
    item.bubble.classList.toggle('show', Boolean(chat || speak));
  }
  if (profileId === id && $('pf-now')) $('pf-now').textContent = statusLine(id);
  scheduleStats();
}

function refreshAll() {
  for (const id of people.keys()) refreshPerson(id);
  updateTabs();
  updateHud();
}

// ── 상태 바꾸기 ───────────────────────────────────
// talk: 대표가 직접 말을 건 대화. 그 자리에 멈춰서 답하고, 끝나면 하던 걸 계속한다
function setWorking(id, working, talk = false) {
  const state = people.get(id);
  if (!state) return;
  const was = state.working && !state.talking;
  state.working = working;
  state.talking = working && talk;
  if (!working) state.activity = '';
  if (working && !talk) { visits.delete(id); errands.delete(id); }
  if (state.person.post === 'outside') { // 청소개미: 들어와서 돌다가, 끝나면 나간다
    if (working) { cleanRound(id); refreshPerson(id); updateHud(); return; }
    errands.delete(id);
  }
  if (was && !working) finished.set(id, performance.now());
  if (!was && working && !talk) handOff(id);
  if (!state.talking) settle(id, working);
  refreshPerson(id);
  updateTabs();
  updateHud();
}

function setWaiting(id, waiting) {
  const state = people.get(id);
  if (!state) return;
  state.waiting = waiting;
  if (waiting) { endVisit(id, true); endErrand(id, true); }
  refreshPerson(id);
}

function setActivity(id, text) {
  const state = people.get(id);
  if (!state) return;
  state.activity = text;
  refreshPerson(id);
}

function say(id, text) {
  const state = people.get(id);
  if (!state) return;
  state.word = text;
  state.wordUntil = performance.now() + 25_000;
  refreshPerson(id);
  setTimeout(() => refreshPerson(id), 25_100);
}

function setMeeting(on) {
  meetingOn = on;
  for (const id of meetSeats.keys()) {
    if (on) visits.delete(id);
    settle(id, on);
  }
  refreshAll();
}

function updateHud() {
  const working = [...people.values()].filter((s) => s.working && !s.person.human).length;
  const approvals = $('approvals').querySelectorAll(':scope > .approval').length;
  $('hud-conn').textContent = connected ? '연결됨' : '연결 끊김';
  $('hud').classList.toggle('off', !connected);
  $('hud-work').textContent = busy ? `일하는 중 ${working}명${queued ? ` · 대기 ${queued}건` : ''}` : '쉬는 중';
  $('hud-approve').textContent = approvals ? `결재 ${approvals}건` : '결재 없음';
  $('hud-approve').classList.toggle('alert', approvals > 0);
}

// E로 넣은 말머리는 다음 E에서 바뀐다. Esc는 채팅 칸을 비운다.
let lastPrefill = '';
function prefill(text) {
  showTab('desk');
  const input = $('input');
  let rest = input.value;
  if (lastPrefill && rest.startsWith(lastPrefill)) rest = rest.slice(lastPrefill.length);
  input.value = text && !rest.startsWith(text) ? text + rest : rest;
  lastPrefill = text;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

// ── 진행 상황 ─────────────────────────────────────
const KIND = { think: '생각', tool: '도구', call: '지시', report: '보고', progress: '진행', ask: '지시', done: '끝', todo: '할 일', approval: '결재', text: '메모' };
const hhmm = (at) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function addStep(event) {
  const list = $('steps');
  const li = el('li', `step s-${event.kind}`); // 종류는 s- 를 붙인다 — 그냥 progress · approval 이면 진행 패널 · 결재 카드 모양을 받아 버린다
  li.style.setProperty('--who', event.id === 'ceo' ? '#f2b84b' : colorOf(event.id));
  const head = el('div', 'step-head');
  const who = el('span', 'step-who', whoName(event.id));
  if (people.get(event.id) && !people.get(event.id).person.human) { // 이름을 누르면 직원 카드 (줄 펼치기는 그대로)
    who.classList.add('link');
    who.title = `${whoName(event.id)} 카드 보기`;
    who.onclick = (e) => { e.stopPropagation(); openProfile(event.id); };
  }
  head.append(who, el('span', 'step-kind', KIND[event.kind] ?? event.kind), el('span', 'step-time', hhmm(event.at)));
  li.append(head, el('div', 'step-text', event.text));
  li.onclick = () => li.classList.toggle('open');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.append(li);
  while (list.children.length > 150) list.firstChild.remove();
  if (atBottom) list.scrollTop = list.scrollHeight;
}

// 비어 있으면 머리줄만 보인다(사무실을 덜 가린다)
function clearSteps() {
  $('steps').replaceChildren();
}

function updateProgressHead() {
  let text = '쉬는 중';
  if (busy && busySince) {
    text = `일하는 중 · ${dur(Date.now() - busySince)}`;
  }
  $('progress-state').textContent = text;
  $('progress').classList.toggle('live', busy);
}

// remember: 눌러서 바꾼 것만 기억한다 (휴대폰이 처음에 접어 둔 것까지 적으면 데스크톱도 접힌 채로 열린다)
function setFolded(folded, remember = true) {
  $('progress').classList.toggle('folded', folded);
  $('progress-fold').textContent = folded ? '펼치기' : '접기';
  if (remember) store.set('office.progress.folded', folded ? '1' : '0');
}

// ── 시계 · 날씨 ───────────────────────────────────
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
function tickClock() {
  const d = new Date();
  const text = `${d.getMonth() + 1}월 ${d.getDate()}일 (${DAYS[d.getDay()]}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if ($('clock-time').textContent !== text) $('clock-time').textContent = text;
  updateProgressHead();
}

const WEATHER_TEXT = {
  0: '맑음', 1: '대체로 맑음', 2: '구름 조금', 3: '흐림', 45: '안개', 48: '안개',
  51: '이슬비', 53: '이슬비', 55: '이슬비', 56: '어는 이슬비', 57: '어는 이슬비',
  61: '비', 63: '비', 65: '많은 비', 66: '어는 비', 67: '어는 비',
  71: '눈', 73: '눈', 75: '많은 눈', 77: '싸락눈', 80: '소나기', 81: '소나기', 82: '센 소나기',
  85: '눈 소나기', 86: '눈 소나기', 95: '뇌우', 96: '뇌우', 99: '뇌우',
};

function weatherKind(code, day) {
  if (code <= 1) return day ? 'sun' : 'moon';
  if (code === 2) return day ? 'partly' : 'partly-night';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloud';
}

function drawWeatherIcon(kind) {
  const ctx = $('weather-icon').getContext('2d');
  ctx.clearRect(0, 0, 12, 12);
  const p = (color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const sun = (x, y) => { p('#f2b84b', x + 1, y, 4, 6); p('#f2b84b', x, y + 1, 6, 4); p('#ffe08a', x + 1, y + 1, 2, 2); };
  const moon = (x, y) => { p('#e8e2c4', x + 1, y, 4, 6); p('#e8e2c4', x, y + 1, 6, 4); ctx.clearRect(x + 3, y, 3, 4); };
  const cloud = (x, y, c = '#dfe4ea', s = '#aeb6c2') => { p(c, x + 2, y, 4, 2); p(c, x + 5, y + 1, 3, 1); p(c, x, y + 2, 9, 3); p(s, x, y + 4, 9, 1); };
  switch (kind) {
    case 'sun': sun(3, 3); p('#f2b84b', 5, 0, 2, 1); p('#f2b84b', 5, 11, 2, 1); p('#f2b84b', 0, 5, 1, 2); p('#f2b84b', 11, 5, 1, 2); break;
    case 'moon': moon(3, 3); break;
    case 'partly': sun(1, 1); cloud(3, 6); break;
    case 'partly-night': moon(1, 1); cloud(3, 6); break;
    case 'rain': cloud(1, 1, '#c3cad4', '#8f97a3'); p('#6fb4e3', 2, 8, 1, 2); p('#6fb4e3', 5, 9, 1, 2); p('#6fb4e3', 8, 8, 1, 2); break;
    case 'snow': cloud(1, 1); p('#ffffff', 2, 8); p('#ffffff', 5, 10); p('#ffffff', 8, 8); p('#ffffff', 3, 11); p('#ffffff', 7, 11); break;
    case 'storm': cloud(1, 1, '#9aa2ae', '#6b7280'); p('#f2b84b', 5, 7, 2, 2); p('#f2b84b', 4, 9, 2, 1); p('#f2b84b', 4, 10, 1, 2); break;
    case 'fog': p('#c3cad4', 1, 3, 10, 1); p('#aeb6c2', 0, 6, 10, 1); p('#c3cad4', 2, 9, 10, 1); break;
    default: cloud(1, 3);
  }
}

function showWeather(w) {
  const box = $('weather');
  weatherNow = w ? { kind: weatherKind(w.code, w.day), temp: w.temp } : null;
  const forced = new URLSearchParams(location.search).get('weather'); // 시험용: ?weather=rain · snow · clear
  if (forced) weatherNow = { kind: forced, temp: weatherNow?.temp ?? 15 };
  if (!w) { box.hidden = true; return; }
  box.hidden = false;
  drawWeatherIcon(weatherKind(w.code, w.day));
  $('weather-text').textContent = `${w.place} ${w.temp}° ${WEATHER_TEXT[w.code] ?? ''}`.trim();
  box.title = `Open-Meteo · ${w.at ?? ''}`;
}

// ── 현황표 ────────────────────────────────────────
const fmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));

function statusOf(state) {
  const { id } = state.person;
  const trip = trips.get(id);
  if (state.waiting) return ['결재 대기', 'wait'];
  if (state.talking) return ['대표와 대화 중', 'work'];
  if (state.working && waitingOnTeam(state)) return ['보고 기다리는 중', ''];
  const errand = ERRAND[errands.get(id)?.kind];
  if (trip) return [trip.dest === 'errand' && errand ? `${errand.go} 가는 중` : { rest: '휴식 가는 중', meeting: '회의실 가는 중', board: '이사회실 가는 중', desk: '자리로 가는 중', out: '외근 가는 중' }[trip.dest], state.working ? 'work' : 'rest'];
  if (state.place === 'out') return [`외근 중${state.activity ? ` · ${state.activity}` : ''}`, 'work'];
  if (state.place === 'errand' && errand) return [errand.at, 'rest'];
  if (state.working) return [state.activity || '일하는 중', 'work'];
  if (state.place === 'meeting') return ['회의 중', ''];
  if (state.person.leave) return ['휴직', 'off'];
  const v = visits.get(id);
  if (v && state.place === 'rest') return [`휴식 · ${restSpot(v)?.label ?? ''}`, 'rest'];
  return ['자리', ''];
}

let statsTimer = null;
function scheduleStats() {
  if (statsTimer || $('stats').hidden) return;
  statsTimer = setTimeout(() => { statsTimer = null; renderStats(); }, 150);
}

// Claude Code 사용량 — 채팅창 버튼 줄 왼쪽에 작은 원형 게이지. 12시부터 시계방향으로 쓴 만큼 찬다(세션 · 주간 중 더 많이 쓴 쪽).
// 마우스를 올리면 "5시간 세션 N% 남음 · 주간 M% 남음"과 리셋 시각
const RING_C = 2 * Math.PI * 8; // r=8 둘레
let limitsPop = null; // 올리면 원 위로 뜨는 카드 (브라우저 기본 툴팁 대신 — 보기 좋게 · 위로)
function ensureLimitsPop() {
  if (limitsPop) return limitsPop;
  limitsPop = el('div', 'limits-pop');
  limitsPop.hidden = true;
  document.body.append(limitsPop);
  return limitsPop;
}
function showLimitsPop() {
  const box = $('limits');
  const pop = ensureLimitsPop();
  if (!box || !pop.innerHTML) return;
  pop.hidden = false; // 먼저 보여야 크기를 잰다
  const r = box.getBoundingClientRect();
  const pr = pop.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left + r.width / 2 - pr.width / 2, window.innerWidth - pr.width - 8));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(r.top - pr.height - 8)}px`; // 원 위로
}
function hideLimitsPop() { if (limitsPop) limitsPop.hidden = true; }
function renderLimits() {
  const box = $('limits');
  if (!box) return;
  if (!box.dataset.pop) { // 호버 · 키보드 포커스에 카드를 띄운다 (한 번만 묶는다)
    box.dataset.pop = '1';
    box.addEventListener('mouseenter', showLimitsPop);
    box.addEventListener('mouseleave', hideLimitsPop);
    box.addEventListener('focus', showLimitsPop);
    box.addEventListener('blur', hideLimitsPop);
  }
  const su = limits?.session?.u;
  const wu = limits?.week?.u;
  const has = su != null || wu != null;
  const shown = su ?? wu; // 원은 현재(5시간 세션)만 채운다 — 주간은 호버로
  const frac = has ? Math.min(1, shown ?? 0) : 0;
  box.innerHTML = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">`
    + `<circle class="ring-track" cx="10" cy="10" r="8" fill="none" stroke-width="4"/>`
    + `<circle class="ring-fill" cx="10" cy="10" r="8" fill="none" stroke-width="4" stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="${(RING_C * (1 - frac)).toFixed(2)}" transform="rotate(-90 10 10)"/></svg>`;
  box.classList.toggle('warn', has && ((frac >= 0.8 && frac < 0.95) || limits?.status === 'allowed_warning'));
  box.classList.toggle('danger', has && (frac >= 0.95 || limits?.status === 'rejected'));
  box.classList.toggle('empty', !has);
  const pop = ensureLimitsPop();
  if (!has) {
    pop.innerHTML = `<div class="lp-title">Claude Code 사용량</div><div class="lp-muted">아직 못 받았어요. 이 사무실을 다시 켜면(↻) 세션 · 주간 사용량이 차요.</div>`;
    return;
  }
  const left = (x) => (x?.u != null ? `${Math.round((1 - x.u) * 100)}% 남음` : '—');
  const when = (x) => { if (!x?.resetsAt) return ''; const d = new Date(x.resetsAt * 1000); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 리셋`; };
  const row = (label, x) => `<div class="lp-row"><span>${label}</span><strong>${left(x)}</strong><small>${when(x)}</small></div>`;
  pop.innerHTML = `<div class="lp-title">Claude Code 사용량</div>${row('5시간 세션', limits?.session)}${row('주간', limits?.week)}`;
  if (!pop.hidden) showLimitsPop(); // 떠 있는 동안 값이 바뀌면 위치를 다시 잡는다
}

function renderStats() {
  const box = $('stats');
  if (!org || box.hidden) return;
  if (hub && !hubRoom?.online) { box.replaceChildren(el('p', 'data-empty hub-empty', hubEmptyText())); return; }
  const bucket = usage[usageRange] ?? {};
  const rows = org.staff.filter((s) => !s.human).map((s, order) => ({ s, order, row: bucket[s.id] ?? { tokens: 0, calls: 0 } }));
  rows.sort((a, b) => b.row.tokens - a.row.tokens || b.row.calls - a.row.calls || a.order - b.order);
  const max = Math.max(1, ...rows.map((r) => r.row.tokens));
  const total = rows.reduce((n, r) => n + r.row.tokens, 0);
  const cached = rows.reduce((n, r) => n + (r.row.cached ?? 0), 0); // 그중 캐시로 다시 읽은 것
  const calls = rows.reduce((n, r) => n + r.row.calls, 0);
  const now = [...people.values()].filter((s) => s.working && !s.person.human).length;
  const resting = [...visits.keys()].filter((id) => atPlace(id, 'rest')).length;

  const sum = el('div', 'stats-sum');
  for (const [k, v, more] of [[usageRange === 'today' ? '오늘 토큰' : '누적 토큰', fmt(total), total ? `캐시 ${fmt(cached)} · 새로 ${fmt(total - cached)}` : ''], ['일한 횟수', `${calls}회`], ['지금 일하는', `${now}명`], ['쉬는 중', `${resting}명`]]) {
    const cell = el('div', 'stat');
    cell.append(el('span', '', k), el('strong', '', v));
    if (more) cell.append(el('small', '', more));
    sum.append(cell);
  }
  const range = el('div', 'stats-range');
  for (const [key, name] of [['today', '오늘'], ['total', '누적']]) {
    const b = el('button', `chip${usageRange === key ? ' active' : ''}`, name);
    b.type = 'button';
    b.onclick = () => { usageRange = key; renderStats(); };
    range.append(b);
  }
  range.append(el('span', 'stats-note', '토큰 = 새로 쓴 것(입력 · 출력 · 캐시 만들기) + 캐시로 다시 읽은 것. 한 걸음마다 지금까지의 문맥을 다시 읽어서 캐시가 대부분이에요. API 요금으로는 입력의 10% 안팎. 실장 몫에는 스킬(/plan 등)을 돌린 것이 들어 있습니다'));

  const table = el('div', 'stats-table');
  const head = el('div', 'stats-row head');
  head.append(el('span', '', '직원'), el('span', '', '지금'), el('span', 'num', '횟수'), el('span', 'num', '토큰'));
  table.append(head);
  for (const { s, row } of rows) {
    const state = people.get(s.id);
    const [status, kind] = statusOf(state);
    const line = el('button', `stats-row${row.tokens || row.calls ? '' : ' zero'}`);
    line.type = 'button';
    line.title = `${label(s)} · ${s.role} · 눌러서 직원 카드 보기`;
    line.style.setProperty('--who', state.look.shirt);
    const name = el('span', 'stats-name');
    name.append(el('i', 'dot'), el('span', '', label(s)), el('small', '', deptOf(s)?.name ?? ''));
    const tok = el('span', 'num tok');
    const bar = el('i', 'bar');
    bar.style.width = `${Math.round((row.tokens / max) * 100)}%`;
    tok.append(el('span', '', row.tokens ? fmt(row.tokens) : '-'));
    if (row.tokens && row.cached) { // 그 밑에 캐시 비율 · 올리면 둘로 나눈 값
      tok.append(el('small', '', `캐시 ${Math.round((row.cached / row.tokens) * 100)}%`));
      tok.title = `캐시 ${fmt(row.cached)} · 새로 ${fmt(row.tokens - row.cached)}`;
    }
    tok.append(bar);
    line.append(name, el('span', `stats-state ${kind}`, status), el('span', 'num', row.calls ? `${row.calls}` : '-'), tok);
    line.onclick = () => openProfile(s.id);
    table.append(line);
  }
  box.replaceChildren(sum, range, table);
}

function showTab(name) {
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('active', t.dataset.tab === name);
  $('log').hidden = name !== 'desk';
  $('stats').hidden = name !== 'stats';
  $('data').hidden = name !== 'data';
  $('ceo-sub').textContent = name === 'stats' ? '직원별 일한 횟수와 토큰' : name === 'data' ? '토큰 · 일한 구간 · 많이 본 파일 · git' : '일을 맡기고 결재합니다';
  if (name === 'stats') renderStats();
  if (name === 'data') loadData();
}

// ── 데이터 탭 ─────────────────────────────────────────
// 토큰(시간대별 · 날짜별 · 팀별 · 지시별) · 타임라인(개미별 일한 구간 · 대표를 기다린 구간) · git(최근 30일).
// 서버가 .stats.json 에 쌓은 것(/stats)과 git log(/git)를 열 때 받아 오고, 보고 있는 동안 15초마다 새로 그린다
let dataView = store.get('office.data.view') || 'tokens';
let dataTimer = null;
let dataStats = null;
let dataGit = null;
async function loadData() {
  clearTimeout(dataTimer);
  if ($('data').hidden) return;
  if (hub && !hubRoom?.online) { $('data').replaceChildren(el('p', 'data-empty hub-empty', hubEmptyText())); return; }
  const git = dataView === 'git';
  try {
    const res = await fetch(git ? '/git' : '/stats', { headers: officeHeaders() });
    if (res.ok) { if (git) dataGit = await res.json(); else dataStats = await res.json(); }
  } catch { /* 다음 차례에 */ }
  renderData();
  dataTimer = setTimeout(loadData, 15_000);
}
const dayKey = (t) => new Date(t).toLocaleDateString('sv-SE');
// 걸린 시간 — 한 시간이 넘으면 "1시간 8분", 그 아래는 "8분 12초" · "12초"
function dur(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h) return m ? `${h}시간 ${m}분` : `${h}시간`;
  return m ? `${m}분 ${sec % 60}초` : `${sec % 60}초`;
}
function section(title, ...kids) {
  const s = el('div', 'data-sec');
  s.append(el('h4', '', title), ...kids);
  return s;
}
function statCards(pairs) {
  const sum = el('div', 'stats-sum');
  for (const [k, v] of pairs) {
    const cell = el('div', 'stat');
    cell.append(el('span', '', k), el('strong', '', v));
    sum.append(cell);
  }
  return sum;
}
function vbars(items) { // 세로 막대 — parts 를 아래부터 쌓는다
  const max = Math.max(1, ...items.map((it) => it.parts.reduce((n, p) => n + p.v, 0)));
  const wrap = el('div', 'vbars');
  for (const it of items) {
    const col = el('div', 'vbar');
    col.title = it.tip;
    const stack = el('div', 'vbar-stack');
    for (const part of it.parts) {
      if (part.v <= 0) continue;
      const seg = el('i', `seg ${part.cls}`);
      seg.style.height = `${(part.v / max) * 100}%`;
      stack.append(seg);
    }
    col.append(stack, el('span', 'vbar-label', it.label));
    wrap.append(col);
  }
  return wrap;
}
function legend(pairs) {
  const l = el('div', 'legend');
  for (const [cls, name, color] of pairs) {
    const s = el('span');
    const dot = el('i', `seg ${cls}`);
    if (color) dot.style.background = color;
    s.append(dot, document.createTextNode(name));
    l.append(s);
  }
  return l;
}
function tokenView(d) {
  const hours = [];
  for (let i = 23; i >= 0; i -= 1) {
    const t = new Date(Date.now() - i * 3_600_000);
    const h = d.hours?.[`${dayKey(t)} ${String(t.getHours()).padStart(2, '0')}`] ?? { tokens: 0, cached: 0 };
    hours.push({ label: t.getHours() % 6 === 0 ? `${t.getHours()}시` : '', tip: `${t.getHours()}시 · 토큰 ${fmt(h.tokens)} · 캐시 ${fmt(h.cached ?? 0)}`, parts: [{ v: h.tokens - (h.cached ?? 0), cls: 'new' }, { v: h.cached ?? 0, cls: 'cache' }] });
  }
  const days = {};
  for (const [k, h] of Object.entries(d.hours ?? {})) {
    const day = (days[k.slice(0, 10)] ??= { tokens: 0, cached: 0 });
    day.tokens += h.tokens;
    day.cached += h.cached ?? 0;
  }
  const dayBars = [];
  for (let i = 13; i >= 0; i -= 1) {
    const t = new Date(Date.now() - i * 86_400_000);
    const h = days[dayKey(t)] ?? { tokens: 0, cached: 0 };
    dayBars.push({ label: i % 2 ? '' : `${t.getMonth() + 1}/${t.getDate()}`, tip: `${dayKey(t)} · 토큰 ${fmt(h.tokens)} · 캐시 ${fmt(h.cached)}`, parts: [{ v: h.tokens - h.cached, cls: 'new' }, { v: h.cached, cls: 'cache' }] });
  }
  const out = [section('최근 24시간', vbars(hours), legend([['new', '새로 쓴 것'], ['cache', '캐시로 다시 읽은 것']])), section('최근 14일', vbars(dayBars))];
  const byDept = {}; // 오늘 팀별
  for (const [id, row] of Object.entries(d.usage?.today ?? {})) {
    const s = org.staff.find((v) => v.id === id);
    const dep = s ? deptOf(s) : null;
    const k = dep?.name ?? '그 밖';
    (byDept[k] ??= { v: 0, color: dep?.color ?? dep?.shirt ?? '#9aa0a6' }).v += row.tokens ?? 0;
  }
  const total = Object.values(byDept).reduce((n, x) => n + x.v, 0);
  if (total) {
    const parts = Object.entries(byDept).sort((a, b) => b[1].v - a[1].v);
    const bar = el('div', 'hstack');
    for (const [name, x] of parts) {
      const seg = el('i');
      seg.style.width = `${(x.v / total) * 100}%`;
      seg.style.background = x.color;
      seg.title = `${name} · ${fmt(x.v)}`;
      bar.append(seg);
    }
    out.push(section('오늘 팀별', bar, legend(parts.map(([name, x]) => ['', `${name} ${Math.round((x.v / total) * 100)}%`, x.color]))));
  }
  const runs = (d.runs ?? []).slice(-10).reverse(); // 지시 하나에 든 토큰 · 걸린 시간
  if (runs.length) {
    const max = Math.max(1, ...runs.map((r) => r.tokens));
    const list = el('div', 'data-list');
    for (const r of runs) {
      const row = el('div', 'data-row');
      const bar = el('i', 'data-bar');
      bar.style.width = `${Math.round((r.tokens / max) * 100)}%`;
      row.append(el('span', 'data-name', r.text || '(지시)'), el('span', 'data-num', `${fmt(r.tokens)} · ${dur(r.ms)}`), bar);
      row.title = `${mdhm(r.at)} · ${whoName(r.who)} · 캐시 ${fmt(r.cached)} · ${r.ok ? '끝' : '멈춤'}`;
      list.append(row);
    }
    out.push(section('지시별 (최근 10개 · 토큰 · 걸린 시간)', list));
  }
  return out;
}
function timelineView(d) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const now = Date.now();
  const spans = (d.spans ?? []).filter((s) => s.start >= midnight.getTime());
  if (!spans.length) return [el('p', 'data-empty', '오늘 일한 기록이 아직 없어요. 일을 맡기면 개미마다 일한 구간이 쌓여요')];
  const end = (s) => s.end || now;
  const from = Math.min(...spans.map((s) => s.start));
  const span = Math.max(60_000, now - from);
  const pct = (t) => ((t - from) / span) * 100;
  const work = spans.filter((s) => s.kind === 'work');
  const ev = work.flatMap((s) => [[s.start, 1], [end(s), -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  let peak = 0;
  for (const [, k] of ev) { cur += k; peak = Math.max(peak, cur); }
  const ids = [...new Set(spans.map((s) => s.id))].sort((a, b) => Math.min(...spans.filter((s) => s.id === a).map((s) => s.start)) - Math.min(...spans.filter((s) => s.id === b).map((s) => s.start)));
  const waitMs = spans.filter((s) => s.kind === 'wait').reduce((n, s) => n + end(s) - s.start, 0);
  const sum = statCards([['동시에 최대', `${peak}명`], ['일한 개미', `${new Set(work.map((s) => s.id)).size}명`], ['일한 시간 합', dur(work.reduce((n, s) => n + end(s) - s.start, 0))], ['대표를 기다림', dur(waitMs)]]);
  const axis = el('div', 'tl-axis');
  const step = span > 8 * 3_600_000 ? 2 : 1;
  const first = new Date(from);
  first.setMinutes(0, 0, 0);
  for (let t = first.getTime() + 3_600_000; t < now; t += step * 3_600_000) {
    const tick = el('span', '', `${new Date(t).getHours()}시`);
    tick.style.left = `${pct(t)}%`;
    axis.append(tick);
  }
  const chart = el('div', 'tl');
  for (const id of ids) {
    const row = el('div', 'tl-row');
    const track = el('div', 'tl-track');
    for (const s of spans.filter((v) => v.id === id)) {
      const seg = el('i', `tl-seg ${s.kind}`);
      seg.style.left = `${pct(s.start)}%`;
      seg.style.width = `${Math.max(0.4, pct(end(s)) - pct(s.start))}%`;
      if (s.kind === 'work') seg.style.background = colorOf(id);
      seg.title = `${whoName(id)} · ${hhmm(s.start)}–${s.end ? hhmm(s.end) : '지금'} · ${s.kind === 'work' ? '일함' : '대표를 기다림'} ${dur(end(s) - s.start)}`;
      track.append(seg);
    }
    row.append(el('span', 'tl-name', whoName(id)), track);
    chart.append(row);
  }
  return [sum, section(`오늘 ${hhmm(from)}부터 지금까지`, axis, chart, legend([['work', '일함 (개미 색)'], ['wait', '결재 · 질문으로 대표를 기다림']]))];
}
function gitView(g) {
  if (!g) return [el('p', 'data-empty', '불러오는 중…')];
  if (g.error) return [el('p', 'data-empty', g.error)];
  let commits = 0;
  let added = 0;
  let deleted = 0;
  const bars = [];
  for (let i = 29; i >= 0; i -= 1) {
    const t = new Date(Date.now() - i * 86_400_000);
    const v = g.days?.[dayKey(t)] ?? { commits: 0, added: 0, deleted: 0 };
    commits += v.commits;
    added += v.added;
    deleted += v.deleted;
    bars.push({ label: i % 5 ? '' : `${t.getMonth() + 1}/${t.getDate()}`, tip: `${dayKey(t)} · 커밋 ${v.commits} · +${v.added} −${v.deleted}`, parts: [{ v: v.commits, cls: 'new' }] });
  }
  const out = [statCards([['커밋', `${commits}개`], ['더한 줄', fmt(added)], ['뺀 줄', fmt(deleted)], ['하루 평균', `${(commits / 30).toFixed(1)}개`]]), section('최근 30일 커밋', vbars(bars))];
  const areas = Object.entries(g.areas ?? {}).sort((a, b) => b[1].added + b[1].deleted - (a[1].added + a[1].deleted));
  if (areas.length) {
    const max = Math.max(1, ...areas.map(([, a]) => Math.max(a.added, a.deleted)));
    const list = el('div', 'data-list');
    for (const [name, a] of areas) {
      const row = el('div', 'data-row area');
      const plus = el('i', 'data-bar plus');
      plus.style.width = `${(a.added / max) * 100}%`;
      const minus = el('i', 'data-bar minus');
      minus.style.width = `${(a.deleted / max) * 100}%`;
      row.append(el('span', 'data-name', name), el('span', 'data-num', `+${fmt(a.added)} −${fmt(a.deleted)} · 커밋 ${a.commits}`), plus, minus);
      list.append(row);
    }
    out.push(section('영역별 바뀐 줄', list));
  }
  const kinds = Object.entries(g.kinds ?? {}).sort((a, b) => b[1] - a[1]);
  if (kinds.length) {
    const pills = el('div', 'pills');
    for (const [k, n] of kinds) pills.append(el('span', 'pill', `[${k}] ${n}`));
    out.push(section('커밋 분류', pills));
  }
  return out;
}
function renderData() {
  const box = $('data');
  if (box.hidden) return;
  const chips = el('div', 'stats-range');
  for (const [key, name] of [['tokens', '토큰'], ['timeline', '타임라인'], ['git', 'git']]) {
    const b = el('button', `chip${dataView === key ? ' active' : ''}`, name);
    b.type = 'button';
    b.onclick = () => { dataView = key; store.set('office.data.view', key); loadData(); };
    chips.append(b);
  }
  const body = el('div', 'data-body');
  if (dataView === 'git') body.append(...gitView(dataGit));
  else if (!dataStats) body.append(el('p', 'data-empty', '불러오는 중…'));
  else body.append(...({ tokens: tokenView, timeline: timelineView }[dataView] ?? tokenView)(dataStats));
  box.replaceChildren(chips, body);
}

// ── 대표 책상 (채팅 · 결재) ───────────────────────
// 말풍선 속 코드 블록(명령 등)에 복사 버튼
function addCopyButtons(root) {
  for (const pre of root.querySelectorAll('pre')) {
    pre.append(copyBtn(pre.textContent.replace(/\n$/, ''), 'copy-btn'));
  }
}

// 모델 답 · 보고의 HTML 에서 style 태그 · 속성을 뺀다 — 답에 섞인 CSS 로 결재 카드를 덮거나 바꿔 보이게 할 수 없게
const PURIFY = { FORBID_TAGS: ['style'], FORBID_ATTR: ['style'] };
// 채팅의 이름 줄 — 직원이면 누르면 그 직원 카드가 열린다
function whoTag(id, text = whoName(id)) {
  const w = el('div', 'who', text);
  w.style.setProperty('--who', colorOf(id));
  if (people.get(id) && !people.get(id).person.human) {
    w.classList.add('link');
    w.title = `${whoName(id)} 카드 보기`;
    w.onclick = () => openProfile(id);
  }
  return w;
}

function addMessage(event, replace = null) {
  const log = $('log');
  log.querySelector('.empty')?.remove();
  let node;
  if (event.type === 'chat' && event.who === 'ceo') {
    node = el('div', 'msg me', event.text); // 내 말풍선 — 'ceo' 는 사이드바(aside.ceo) class 와 겹친다
    const to = event.to && people.get(event.to); // 직원을 불러서 한 말: [안내개미] 헤이~
    if (to) node.replaceChildren(el('span', 'to-tag', `[${to.person.name}]`), document.createTextNode(event.body ? ` ${event.body}` : ''));
  } else if (event.type === 'chat') {
    node = el('div', `msg chief${event.memo ? ' memo' : ''}`); // memo: 직원이 일하면서 한 중간 말
    const body = el('div', 'body');
    body.innerHTML = DOMPurify.sanitize(marked.parse(event.text), PURIFY);
    addCopyButtons(body);
    node.append(whoTag(event.who || 'chief'), body);
  } else if (event.type === 'report') { // 직원 보고: 실장 말처럼 이름을 달고, 펼친 채로 전부 (개미 말투라 읽는 맛이 있다)
    node = el('div', 'msg chief report');
    const name = whoTag(event.who, `${whoName(event.who)} 보고`);
    const body = el('div', 'body');
    if (event.text) {
      body.innerHTML = DOMPurify.sanitize(marked.parse(event.text), PURIFY);
      addCopyButtons(body);
    } else body.textContent = event.line;
    node.append(name, body);
  } else if (event.type === 'handoff') { // 넘겨주기 메모 — 같은 레포를 쓰는 사람끼리 대화 대신 남기는 "하던 일 · 다음 할 일 · 정한 것"
    node = el('div', 'msg chief handoff');
    const body = el('div', 'body');
    body.innerHTML = DOMPurify.sanitize(marked.parse(String(event.text ?? '').replace(/\r\n/g, '\n').replace(/^# .*\n+/, '')), PURIFY); // 제목 줄은 이름 줄이 대신한다
    node.append(el('div', 'who', event.mine ? '넘겨주기 메모를 남겼어요 · 팀원이 받아오면 보여요' : `${event.who} 님이 남긴 넘겨주기 메모 · 실장이 다음 일에 읽어요`), body);
  } else if (event.type === 'lobby') { // 로비에서 같이 있는 사람이 한 말: [이름] 하이~
    node = el('div', 'msg lobby');
    node.append(el('span', 'to-tag', `[${event.name}]`), document.createTextNode(` ${event.text}`));
  } else if (event.type === 'qa') { // 직원이 묻고 대표가 답한 것 (질문 카드) — 물은 직원의 말풍선 하나에 질문마다 "질문 / > 답"
    node = el('div', 'msg chief qa');
    const body = el('div', 'body');
    for (const it of event.items ?? []) {
      const item = el('div', 'qa-item');
      item.append(el('div', 'qa-q', it.question), el('div', `qa-a${event.skipped ? ' skipped' : ''}`, `> ${event.skipped ? '답하지 않고 닫았어요' : it.answer}`));
      body.append(item);
    }
    node.append(whoTag(event.who), body);
  } else {
    node = el('div', 'msg system', event.text);
  }
  if (replace?.isConnected) { replace.replaceWith(node); return node; } // 바로 띄운 내 말을 서버가 돌려준 것으로 (직원을 부른 말이면 [이름] 이 붙는다)
  const atBottom = nearBottom(log);
  log.append(node);
  if (atBottom || event.who === 'ceo') log.scrollTop = log.scrollHeight;
  return node;
}

// 맨 아래 근처면 새 말이 오면 따라 내려간다. 위로 올려 읽는 중(따라 내려가지 않을 때)이면 ⌄ 단추를 띄운다
function nearBottom(log) { return log.scrollHeight - log.scrollTop - log.clientHeight < 80; }
function syncToBottom() {
  const log = $('log');
  $('to-bottom').hidden = log.hidden || nearBottom(log);
}
$('to-bottom').onclick = () => $('log').scrollTo({ top: $('log').scrollHeight, behavior: 'smooth' });
$('log').addEventListener('scroll', syncToBottom, { passive: true });
new MutationObserver(syncToBottom).observe($('log'), { childList: true }); // 새 말 · 새 대화
new ResizeObserver(syncToBottom).observe($('log')); // 창 크기 · 탭 바꾸기(채팅이 숨으면 단추도)

// 보낸 말은 서버 왕복을 기다리지 않고 바로 띄운다. 서버가 돌려준 같은 말은 그 자리를 바꿔 끼우기만 한다 (두 번 뜨지 않게)
// unechoed: 아직 돌아오지 않은 내 말 — 보낸 순서대로, 같은 말이면 먼저 보낸 것부터 짝짓는다. 대화를 새로 그리면(hello · reset) 비운다
const unechoed = [];
function showSent(text) {
  const item = { text, node: addMessage({ type: 'chat', who: 'ceo', text }) };
  unechoed.push(item);
  return item;
}
function takeSent(text) {
  const i = unechoed.findIndex((s) => s.text === text);
  return i < 0 ? null : unechoed.splice(i, 1)[0];
}
async function unsend(item, text, res) { // 못 보냈다 — 띄운 말풍선을 거두고, 쓰던 칸이 비어 있으면 말을 되돌려 준다
  const i = unechoed.indexOf(item);
  if (i < 0) return; // 서버가 이미 돌려줬다 = 갔다 (응답만 끊겼다)
  unechoed.splice(i, 1);
  item.node.remove();
  if (!$('input').value) $('input').value = text;
  addMessage({ type: 'system', text: `못 보냈어요 · ${res ? await res.text() : '서버에 닿지 않았어요'}` });
}

function showEmpty() {
  const log = $('log');
  if (log.children.length) return;
  log.append(el('div', 'empty', org?.noStaff ? '직원이 없는 사무실이에요.\n이 폴더의 .claude 가 지워져서 일을 맡길 수 없어요.' : '대표님, 무엇을 맡길까요?'));
}

function addApproval(event) {
  const card = el('div', 'approval');
  card.dataset.id = event.id;
  const by = org.staff.find((s) => s.id === event.who);
  card.append(el('div', 'approval-title', `결재 요청 · ${by ? label(by) : event.who}`), el('div', 'approval-text', event.text));
  const details = el('details');
  details.append(el('summary', '', '자세히'), el('pre', '', event.detail));
  const row = el('div', 'row');
  const no = el('button', 'btn bad', '반려');
  const yes = el('button', 'btn main', '승인');
  no.type = 'button';
  yes.type = 'button';
  no.onclick = () => decide(event.id, false, card);
  yes.onclick = () => decide(event.id, true, card);
  row.append(no, yes);
  card.append(details, row);
  $('approvals').append(card);
  refreshPerson('founder');
  updateHud();
}

// 직원의 질문(AskUserQuestion) — VS Code 처럼 질문마다 선택지 단추 + 직접 입력 칸.
// 질문이 여럿이면 위에 탭(머리말)을 두고 한 번에 하나씩 — 고르면 다음 질문으로, 다 답하면 보내기.
// 질문이 하나고 하나만 고르면 누르는 즉시 보낸다
function addQuestion(event) {
  const card = el('div', 'approval question');
  card.dataset.id = event.id;
  const by = org.staff.find((s) => s.id === event.who);
  card.append(el('div', 'approval-title', `질문 · ${by ? label(by) : event.who}`));
  const qs = event.questions;
  const answers = {};
  const quick = qs.length === 1 && !qs[0].multiSelect;
  const send = el('button', 'btn main', '보내기');
  send.type = 'button';
  send.disabled = true;
  const submit = () => answerQuestion(event.id, answers, card);
  const tabs = el('div', 'q-tabs');
  const boxes = [];
  let cur = 0;
  const show = (i) => {
    cur = i;
    boxes.forEach((b, k) => { b.hidden = k !== i; });
    [...tabs.children].forEach((t, k) => t.classList.toggle('on', k === i));
  };
  const sync = () => {
    [...tabs.children].forEach((t, k) => t.classList.toggle('done', Boolean(answers[qs[k].question])));
    send.disabled = qs.some((q) => !answers[q.question]);
  };
  const next = () => { // 아직 답하지 않은 다음 질문으로 (다 했으면 그대로 — 보내기만 남는다)
    for (let k = 1; k <= qs.length; k += 1) {
      const i = (cur + k) % qs.length;
      if (!answers[qs[i].question]) { show(i); return; }
    }
  };
  qs.forEach((q, i) => {
    if (qs.length > 1) {
      const t = el('button', 'q-tab', q.header || `질문 ${i + 1}`);
      t.type = 'button';
      t.onclick = () => show(i);
      tabs.append(t);
    }
    const box = el('div', 'q');
    if (q.header && qs.length === 1) box.append(el('span', 'q-chip', q.header));
    box.append(el('div', 'q-text', q.question));
    const opts = el('div', 'q-options');
    const picked = new Set();
    const other = el('input', 'q-other');
    for (const o of q.options) {
      const b = el('button', 'q-option');
      b.type = 'button';
      b.append(el('strong', '', o.label));
      if (o.description) b.append(el('span', '', o.description));
      b.onclick = () => {
        other.value = '';
        if (q.multiSelect) {
          if (picked.has(o.label)) picked.delete(o.label); else picked.add(o.label);
          b.classList.toggle('on', picked.has(o.label));
          if (picked.size) answers[q.question] = [...picked].join(', '); else delete answers[q.question];
          sync();
          return;
        }
        for (const x of opts.children) x.classList.toggle('on', x === b);
        answers[q.question] = o.label;
        if (quick) { submit(); return; }
        sync();
        next();
      };
      opts.append(b);
    }
    other.placeholder = '직접 입력 (Enter)';
    other.autocomplete = 'off'; // 가리지 않는다 (VS Code 처럼) — 가린 칸은 안전해 보여 API 키 같은 비밀값까지 적게 된다. 답은 세션 기록에 남는다
    other.oninput = () => {
      for (const x of opts.children) x.classList.remove('on');
      picked.clear();
      if (other.value.trim()) answers[q.question] = other.value.trim(); else delete answers[q.question];
      sync();
    };
    other.onkeydown = (e) => { // Enter: 다 답했으면 보내고, 아니면 다음 질문으로
      if (e.key !== 'Enter' || e.isComposing || !answers[q.question]) return;
      e.preventDefault();
      if (!send.disabled) submit(); else next();
    };
    box.append(opts, other);
    boxes.push(box);
  });
  if (qs.length > 1) card.append(tabs);
  card.append(...boxes);
  const row = el('div', 'row');
  const skip = el('button', 'btn', '답 없이 넘기기');
  skip.type = 'button';
  skip.title = '답하지 않고 넘기기 — 직원은 답을 못 받았다고 알고 넘어간다';
  skip.onclick = () => answerQuestion(event.id, null, card);
  send.onclick = submit;
  row.append(skip, send);
  card.append(row);
  show(0);
  sync();
  $('approvals').append(card);
  refreshPerson('founder');
  updateHud();
}

async function answerQuestion(id, answers, card) {
  const controls = card.querySelectorAll('button, input');
  for (const c of controls) c.disabled = true;
  const res = await api('/approve', answers ? { id, allow: true, answers } : { id, allow: false });
  if (res.status === 404) { card.remove(); refreshPerson('founder'); updateHud(); } // 이미 끝난 질문
  else if (!res.ok) for (const c of controls) c.disabled = false;
}

async function decide(id, allow, card) {
  for (const b of card.querySelectorAll('button')) b.disabled = true;
  const res = await api('/approve', { id, allow });
  if (!res.ok) {
    card.remove();
    refreshPerson('founder');
    updateHud();
  }
}

// ── 알림 ──────────────────────────────────────────
// 다른 탭 · 다른 창을 보고 있을 때만 브라우저 알림 — 결재 · 질문이 왔다, 맡긴 일이 끝났다, (여왕개미) 새 가입 요청. 보고 있으면 화면으로 충분하다.
// 브라우저가 허락을 누름으로만 받게 해서 설정 톱니의 "알림 켜기" 로 켠다. 알림을 누르면 이 창으로
const canNotify = 'Notification' in window;
function notify(title, body, tag) {
  if (!canNotify || Notification.permission !== 'granted') return;
  if (!document.hidden && document.hasFocus()) return;
  try {
    const n = new Notification(title, { body: String(body ?? '').slice(0, 160), tag, icon: '/favicon.ico' });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* 알림 생성자를 막은 브라우저 (휴대폰 등) */ }
}
async function turnOnNotify() {
  if (Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
  const on = Notification.permission === 'granted';
  addMessage({ type: 'system', text: on ? '알림이 켜졌어요. 다른 탭을 보고 있어도 결재 · 질문 · 끝난 일을 알려 줘요' : '알림이 막혀 있어요. 주소창 왼쪽(자물쇠)에서 알림을 허용해 주세요' });
  if (on) try { new Notification('알림이 켜졌어요', { body: '이렇게 알려 드릴게요', icon: '/favicon.ico' }); } catch { /* 보여 주지 못해도 켜졌다 */ }
}

function setBusy(on, count = 0, since = 0) {
  busy = on;
  queued = count;
  busySince = on ? since || busySince || Date.now() : 0;
  $('reset').disabled = on; // 일하는 중엔 새 대화 못 연다
  renderSendBtn(); // 보내기 ▷ ↔ 중지 ■
  updateHud();
  updateProgressHead();
}

// ── 서버 소식 ──────────────────────────────────────
function handle(event) {
  switch (event.type) {
    case 'hello': {
      const first = !org;
      org = event.org;
      for (const id of ['input', 'send', 'reset']) $(id).disabled = Boolean(org.noStaff); // 직원이 없는 사무실 (.claude 가 지워진 폴더) — 맡길 데가 없다
      $('input').placeholder = org.noStaff ? '직원이 없는 사무실이에요' : '';
      if (org.company?.name) { // 회사 이름은 staff.json 에서
        document.title = org.company.name;
        $('brand-name').textContent = org.company.name;
      }
      if (org.floors.length === 1) document.querySelector('.keys').textContent = '방향키 · WASD 걷기 · E 말 걸기 · 앉기 · 쓰기(커피 · 소파 · 화장실 …) · 문 · 전화 · 위 탭으로 외부 · 로비 · 사무실 이동 · 직원 누르면 직원 카드 · Enter 채팅 · Esc 걷기로';
      meetingOn = event.meeting;
      gatePass = Boolean(event.gate?.passed);
      gateStrict = Boolean(event.gate?.strict);
      devServer = event.dev ?? devServer;
      github = event.github ?? null;
      renderGithubBtn();
      connected = true;
      usage = event.usage ?? usage;
      limits = event.limits ?? limits;
      renderLimits();
      $('log').replaceChildren();
      unechoed.length = 0; // 아직 안 돌아온 내 말이 있었으면 history 에 있거나 곧 따로 온다
      $('approvals').replaceChildren();
      visits.clear();
      trips.clear();
      errands.clear();
      finished.clear();
      restSprites.clear();
      buildPeople();
      applyMe();
      hub = Boolean(event.hub);
      if (hub && !hubRoom?.online && event.room?.online) { // 방금 내 PC 가 붙었다 (설치 진행 중이면 "입주 완료" 를 보여 주고 닫는다)
        if ($('pc-modal')?.classList.contains('installing')) finishInstall();
        else $('pc-modal')?.remove();
        setTimeout(() => addMessage({ type: 'system', text: '내 PC 사무실이 연결됐어요. 대표 책상에서 맡긴 일은 내 PC 의 Claude Code 가 해요' }), 0);
      }
      hubRoom = event.room ?? null;
      if (hub) {
        myProjects = event.myProjects ?? myProjects;
        directory = event.directory ?? directory;
        if (hubRoom?.online && hubRoom.project?.id) { myProject = hubRoom.project.id; store.set('office.project', myProject); }
        noteWaiting(myProjects);
        renderProjectBar();
      }
      applyHub();
      if (hub) { // 출입은 비밀번호가 아니라 여왕개미 승인 — 내 입장 상태로
        gatePass = myStatus === 'approved';
        refreshMe();
      }
      for (const id of [...others.keys()]) removeOther(id);
      for (const p of event.players ?? []) upsertOther(p);
      buildTabs();
      layouts.clear();
      aspect = 0;
      resize(true);
      { // 주소 끝에 #2 처럼 층을 붙이면 그 층을 보여 준다. 오늘 아직 출입 게이트를 지나지 않았으면 로비 정문 안쪽에서 시작한다
        const asked = Number(location.hash.slice(1));
        if (first && !gatePass && layouts.has(LOBBY) && !floorNos().includes(asked)) {
          moveTo(LOBBY, OUT);
          player.dir = 'up';
          buildPlayerTags();
        } else showFloor(first && floorNos().includes(asked) ? asked : first ? player.floor : floorNo);
      }
      for (const item of event.history) addMessage(item);
      for (const say of (event.lobbyChat ?? []).slice(-20)) lobbyHeard(say, true); // 로비에서 최근에 오간 말
      showEmpty();
      clearSteps();
      for (const s of event.steps ?? []) addStep(s);
      showWeather(event.weather);
      for (const id of event.working) if (people.get(id)) people.get(id).working = true;
      for (const [id, text] of Object.entries(event.words)) if (people.get(id)) people.get(id).word = text;
      snapAll(); // 처음 열 때는 걷지 않고 제자리에
      for (const a of event.approvals) { (a.type === 'question' ? addQuestion : addApproval)(a); setWaiting(a.who, true); }
      setBusy(event.busy, event.queued, event.since);
      refreshAll();
      if (first) setTimeout(() => { restTick(true); restTick(true); }, 1200);
      if (first && !me) { if (hub) openAuthModal(); else openMeModal(true); }
      sendPresence(true);
      break;
    }
    case 'move':
      upsertOther(event);
      break;
    case 'leave':
      removeOther(event.id);
      break;
    case 'projects': // 건물: 내 프로젝트 칩 (켜짐 · 꺼짐 · 일하는 중). 보고 있는 방이 꺼졌는데 켜진 게 있으면 그리로
      myProjects = event.list ?? [];
      noteWaiting(myProjects);
      renderProjectBar();
      if (!hubRoom?.online) { const on = myProjects.find((p) => p.online); if (on) pickProject(on.id); }
      break;
    case 'directory': // 건물: 층별 안내
      directory = event.list ?? [];
      if ($('dir-modal')) renderDirectory();
      break;
    case 'signout': // 건물: 여왕개미가 내보냈거나 비밀번호를 초기화했다 — 내 것이면 로그인부터 (여왕개미 화면은 목록을 새로)
      if (event.id === me?.id) refreshMe();
      if (amAdmin) renderAdmin();
      break;
    case 'install': // 건물: 내 PC 에서 설치 줄이 도는 중 — '내 PC 연결' 창에 단계를 보여 준다 (닫았으면 그 설치 동안은 다시 띄우지 않는다)
      if (install?.code !== event.code) install = { code: event.code, dismissed: false, steps: {} };
      for (const [k, v] of Object.entries(event.steps ?? {})) { // 이미 끝으로 채운 단계(finishInstall)는 늦게 온 '하는 중' 으로 되돌리지 않는다
        if (!(install.steps[k]?.state === 'done' && v?.state === 'doing')) install.steps[k] = v;
      }
      install.at = Date.now();
      if ($('pc-modal')) renderInstall();
      else if (!install.dismissed) openPcModal();
      break;
    case 'say': // 로비 채팅
      lobbyHeard(event);
      break;
    case 'join': // 건물 입장 요청 · 승인
      if (event.id === me?.id) setMyStatus(event.status);
      if (amAdmin) renderAdmin();
      if (amAdmin && event.status === 'pending' && event.id !== me?.id) notify('새 가입 요청', `${event.name} 님이 들어오고 싶어 해요 - 승인 대기에서 승인해 주세요`, `join-${event.id}`);
      break;
    case 'handoff': // 넘겨주기 메모 — 팀원이 남긴 것(받아오기) · 내가 남긴 것(올리기)
      addMessage(event);
      break;
    case 'chat':
    case 'system':
    case 'report':
      addMessage(event, event.type === 'chat' && event.who === 'ceo' ? takeSent(event.text)?.node : null); // 바로 띄운 내 말이면 그 자리에
      setTimeout(() => deliverReport(event.who), 900); // 일이 끝났다는 소식(work)이 먼저 오게 조금 기다렸다가 서류를 들고 간다
      break;
    case 'qa':
      addMessage(event);
      break;
    case 'step':
      addStep(event);
      break;
    case 'work':
      setWorking(event.id, event.working, event.talk);
      break;
    case 'waiting':
      setWaiting(event.id, event.waiting);
      break;
    case 'activity':
      setActivity(event.id, event.text);
      break;
    case 'word':
      say(event.id, event.text);
      break;
    case 'approval':
      addApproval(event);
      notify('결재가 왔어요', `${whoName(event.who)} · ${event.text}`, `approval-${event.id}`);
      break;
    case 'question':
      addQuestion(event);
      notify('직원이 물어봐요', `${whoName(event.who)} · ${event.questions?.[0]?.question ?? '대표 책상에서 답해 주세요'}`, `question-${event.id}`);
      break;
    case 'dev': // 개발 서버가 뜨거나 꺼졌다 — 대표 자리 모니터
      devServer = { up: Boolean(event.up), web: event.web };
      break;
    case 'github': // GitHub 에 올리기 진행 (로그인 · 저장소 · 푸시)
      applyGithubEvent(event);
      break;
    case 'ghimport': // GitHub 에서 다른 레포 받아오기 (목록 · clone · 사무실 입히기 · 켜기)
      applyImportEvent(event);
      break;
    case 'ghteam': // 레포 협업자 목록 · 팀원 초대
      applyTeamEvent(event);
      break;
    case 'ghrepos': // 건물의 GitHub 로그인이 끝났다 — 연결 창에 내 레포 목록 (개인 · 조직)
      ghShow(event);
      break;
    case 'approval_done':
      document.querySelector(`.approval[data-id="${CSS.escape(event.id)}"]`)?.remove();
      refreshPerson('founder');
      updateHud();
      break;
    case 'meeting':
      setMeeting(event.on);
      break;
    case 'gate':
      gatePass = Boolean(event.passed);
      updateHint();
      break;
    case 'done': // 턴 하나가 끝났다 — 실패면 이유(로그인 풀림 · 한도 …)를 알림에 쓴다
      lastFail = event.ok === false ? event.reason || '일이 중간에 멈췄어요' : '';
      break;
    case 'busy':
      if (busy && !event.busy) {
        if (lastFail) notify('일이 멈췄어요', lastFail, 'busy-done');
        else notify('맡긴 일이 끝났어요', '대표 책상에서 보고를 확인해 주세요', 'busy-done');
        lastFail = '';
      }
      setBusy(event.busy, event.queued, event.since);
      break;
    case 'usage':
      usage = event.usage;
      scheduleStats();
      break;
    case 'limits':
      limits = event.limits;
      renderLimits();
      break;
    case 'weather':
      showWeather(event.weather);
      break;
    case 'reset':
      $('log').replaceChildren();
      unechoed.length = 0;
      showEmpty();
      clearSteps();
      break;
    default:
  }
}

// 실시간 소식. 건물 서버면 한 번 쓰는 표(ticket)를 받아 열어 내 방(내 PC 사무실) 화면을 받는다 —
// 표는 한 번만 쓰니 끊기면 새 표로 다시 연다 (집 사무실엔 /ticket 이 없어 그냥 연다)
let source = null;
let ticketed = false;
async function connect() {
  source?.close();
  let ticket = '';
  if (me) {
    const res = await api('/ticket', { project: myProject }).catch(() => null);
    if (res?.ok) ticket = (await res.json().catch(() => ({}))).ticket ?? '';
  }
  ticketed = Boolean(ticket);
  source = new EventSource(`/events?t=${encodeURIComponent(token)}${ticket ? `&ticket=${ticket}` : ''}`);
  source.onmessage = (e) => handle(JSON.parse(e.data));
  source.onerror = () => {
    connected = false;
    updateHud();
    if (ticket) { source.close(); setTimeout(connect, 2000); }
  };
}

// 설치 진행 — 설치 줄(install.ps1 · install.sh) · connect 가 단계마다 건물에 알린 것. 내 캐릭터가 상자를 들고 길을 따라 걷는다
// 설치가 막힌 단계의 안내 (docs/guides) — 공구함 · Claude · 도면은 따라 하기 안내가 있다 (뒤 단계는 건물 연결이라 안내가 아니라 코드 다시 받기)
const INSTALL_GUIDE = { tools: '02-tools.html', claude: '00-claude-code.html', template: '01-get-template.html' };
const INSTALL_STEPS = [
  ['tools', '공구함 챙기기', 'git · Node.js'],
  ['claude', 'Claude Code 모셔 오기', ''],
  ['template', '사무실 도면 펼치기', ''],
  ['key', '출입증 받기', ''],
  ['pack', '짐 풀기', '처음엔 300MB 라 몇 분 걸려요'],
  ['light', '사무실 불 켜기', ''],
  ['link', '건물과 잇기', ''],
];
const installing = () => Boolean(install?.steps && !install.closed && Date.now() - install.at < 30 * 60_000);
const ICON_X = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
// 상자를 든 내 캐릭터 (오른쪽으로 걷는다 · 끝나면 앞을 본다)
function drawCarrier(canvas, step, facing) {
  const walker = offscreen(16, 22);
  drawWalker(walker.getContext('2d'), people.get('founder')?.look ?? lookOf(me?.id ?? '', me?.gender), facing, step);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(walker, 0, 0);
  if (facing !== 'right') return;
  ctx.fillStyle = '#5a3d20'; ctx.fillRect(12, 9, 11, 9); // 상자 테두리
  ctx.fillStyle = '#c8955a'; ctx.fillRect(13, 10, 9, 7); // 골판지
  ctx.fillStyle = '#e8c48c'; ctx.fillRect(13, 12, 9, 1); // 테이프
}
function renderInstall() {
  const box = $('pc-modal');
  if (!box || !install?.steps) return;
  box.classList.add('installing');
  let panel = box.querySelector('.install');
  if (!panel) {
    for (const n of [...box.children]) if (!n.classList.contains('gate-head')) n.remove();
    panel = el('div', 'install');
    const walker = offscreen(24, 22);
    walker.className = 'ins-walker';
    const track = el('div', 'ins-track');
    track.append(el('i', 'ins-rail'), el('i', 'ins-fill'), walker);
    panel.append(el('p', 'ins-title'), el('p', 'ins-sub'), track, el('ol', 'ins-steps'), el('div', 'ins-acts'));
    box.append(panel);
    let frame = 0;
    box.walkTimer = setInterval(() => { // 걷는 발 (하는 중일 때만)
      const s = install?.steps ?? {};
      const walking = INSTALL_STEPS.some(([k]) => s[k]?.state === 'doing') && s.link?.state !== 'done';
      frame = walking ? (frame + 1) % 2 : -1;
      drawCarrier(walker, frame, s.link?.state === 'done' ? 'down' : 'right');
    }, 220);
  }
  const s = install.steps;
  const done = INSTALL_STEPS.filter(([k]) => s[k]?.state === 'done').length;
  const failed = INSTALL_STEPS.find(([k]) => s[k]?.state === 'failed');
  const doing = INSTALL_STEPS.some(([k]) => s[k]?.state === 'doing');
  const finishedAll = s.link?.state === 'done';
  const pct = finishedAll ? 100 : Math.round(((done + (doing ? 0.5 : 0)) / INSTALL_STEPS.length) * 100);
  panel.querySelector('.ins-title').textContent = finishedAll ? '입주 완료!' : failed ? '멈췄어요' : '입주하는 중이에요';
  panel.querySelector('.ins-sub').textContent = finishedAll ? '내 PC 사무실이 건물에 붙었어요. 대표 책상에 /start 를 보내면 무엇을 만들지부터 시작해요'
    : failed ? `'${failed[1]}' 에서 막혔어요. 아래 이유를 보고 새 코드로 다시 붙여 넣어 주세요`
      : 'PowerShell(맥은 터미널) 창은 끝날 때까지 닫지 말아 주세요';
  panel.querySelector('.ins-fill').style.width = `${pct}%`;
  panel.querySelector('.ins-walker').style.left = `clamp(24px, ${pct}%, calc(100% - 24px))`;
  panel.querySelector('.ins-steps').replaceChildren(...INSTALL_STEPS.map(([k, label, hint]) => {
    const st = s[k]?.state ?? 'todo';
    const li = el('li', `ins-step ${st}`);
    const icon = el('span', 'ins-icon');
    if (st === 'done') icon.innerHTML = ICON_GO;
    if (st === 'failed') icon.innerHTML = ICON_X;
    const note = s[k]?.note || (st === 'todo' || st === 'doing' ? hint : '');
    li.append(icon, el('span', 'ins-label', label), ...(note ? [el('span', 'ins-note', note)] : []));
    return li;
  }));
  const acts = panel.querySelector('.ins-acts');
  acts.replaceChildren();
  if (failed) {
    const guide = INSTALL_GUIDE[failed[0]];
    if (guide) acts.append(ghGuideLink(guide, `${failed[1]} 안내`)); // 막힌 단계의 따라 하기 안내
    const again = el('button', 'btn main', '새 코드 받기');
    again.type = 'button';
    again.onclick = () => { install.closed = true; clearInterval(box.walkTimer); box.remove(); openPcModal(); };
    acts.append(again);
  }
  if (finishedAll && !box.closeTimer) {
    box.closeTimer = setTimeout(() => { install.closed = true; clearInterval(box.walkTimer); box.remove(); $('scene').focus?.(); }, 3000);
  }
}
// 내 PC 가 붙었다는 소식(hello)이 단계 소식보다 먼저 오거나, 예전 설치 도구라 뒤 단계를 안 알릴 때 — 남은 단계를 끝으로 채운다
function finishInstall() {
  if (!install?.steps) return;
  for (const [k] of INSTALL_STEPS) if (install.steps[k]?.state !== 'done') install.steps[k] = { state: 'done', note: install.steps[k]?.note ?? '' };
  renderInstall();
}

// 건물: 내 PC 사무실 연결 창 — 연결 코드와 PC 에서 붙여 넣을 명령. 연결되면 저절로 닫힌다
async function openPcModal(opts = {}) { // focusRepo: GitHub 아이콘에서 왔다 — 레포 칸을 펼쳐 커서를 둔다
  if ($('pc-modal')) return;
  const box = el('div', 'gate-modal pc-modal');
  box.id = 'pc-modal';
  const head = el('div', 'gate-head');
  const x = closeX();
  x.type = 'button';
  x.setAttribute('aria-label', '닫기');
  const close = () => {
    if (install && box.classList.contains('installing')) install.dismissed = true;
    store.set('office.pendingRepo', ''); // 받기 링크로 연 창을 닫았다 — 다시 저절로 띄우지 않는다
    clearInterval(box.walkTimer);
    box.remove();
    $('scene').focus?.();
  };
  x.onclick = close;
  head.append(el('strong', '', '내 PC 사무실 연결'), x);
  box.append(head);
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  $('stage-wrap').append(box);
  if (installing()) { renderInstall(); x.focus(); return; } // 설치 줄이 도는 중이면 새 코드 대신 진행
  if (hubRoom?.online) box.append(el('p', '', '연결돼 있어요. 게이트 안 사무실에서 내 PC 의 직원들이 일하고, 대표 책상에서 맡긴 일은 내 PC 의 Claude Code 가 해요.'));
  const res = await api('/pair', {}).catch(() => null);
  if (!res?.ok) {
    box.append(el('p', 'gate-msg', res ? await res.text() : '건물에 닿지 못했어요'));
    return;
  }
  const r = await res.json();
  const block = (title, text, main, into = box) => { // 제목 · 명령 · 복사 단추 (줄을 가져갔으면 받기 링크는 쓴 것)
    const copy = copyBtn(() => { store.set('office.pendingRepo', ''); return text; }, main ? 'btn main' : 'btn', '이 줄 복사');
    const row = el('div', 'pc-row');
    const pre = el('pre', 'pc-cmd', text);
    row.append(pre, copy);
    const wrap = el('div', 'pc-block'); // 제목과 칸을 한 묶음으로 — 묶음끼리만 띄운다
    wrap.append(el('p', 'pc-title', title), row);
    into.append(wrap);
    copy.setText = (t) => { text = t; pre.textContent = t; }; // 폴더 이름을 바꾸면 설치 줄도
    return copy;
  };
  // 연결한 적 있는데(내 프로젝트가 있는데) 다 꺼져 있으면 새 코드보다 "그 폴더에서 켜기" 가 먼저 — 설치 줄은 "다른 PC 추가" 에 접는다
  const paired = myProjects.length > 0;
  const anyOn = myProjects.some((p) => p.online);
  let first = null;
  if (paired && !anyOn) {
    box.append(el('p', '', `연결한 내 PC 사무실이 지금 꺼져 있어요 (${myProjects.map((p) => p.name).join(' · ')}). 그 프로젝트 폴더에서 PowerShell · 터미널로 아래를 실행하면 저절로 붙어요`));
    first = block('사무실 켜기', 'node scripts/office.mjs', true);
  }
  // 이 브라우저 운영체제의 설치 줄 하나만 크게, 나머지(다른 운영체제 · 이미 받은 템플릿 폴더)는 "다른 방법" 에 접어 둔다
  const mac = /Mac/i.test(navigator.platform || navigator.userAgent);
  const win = ['Windows - PowerShell 을 열고 붙여 넣어요. 필요한 도구 설치, 템플릿 받기, 연결까지 한 번에', r.install];
  const osx = ['Mac - 터미널을 열고 붙여 넣어요. 필요한 도구 설치, 템플릿 받기, 연결까지 한 번에', r.installMac];
  const [mine, other] = mac ? [osx, win] : [win, osx];
  const want = pendingRepo(); // 받기 링크로 들어왔다 — 레포 칸을 채우고 펼쳐 둔다 (줄을 복사하거나 창을 닫으면 지운다)
  // 받기 링크로 처음 온 PC — 할 일 세 단계만 크게 보이고, 폴더 이름 · 레포 · 다른 방법은 접어 둔다
  const linkMode = Boolean(want) && !paired && !hubRoom?.online;
  let into = box;
  let stepOne = null;
  if (linkMode) {
    head.firstChild.textContent = `${want.split('/')[1]} 받기`;
    box.append(el('p', 'pc-lead', `${want} 를 이 PC 에 받아 내 사무실로 켜요. 아래 세 단계면 돼요`));
    const ol = el('ol', 'pc-steps');
    const step = (n, title, sub) => {
      const li = el('li', 'pc-step');
      const body = el('div', 'pc-step-body');
      if (title) body.append(el('strong', '', title));
      if (sub) body.append(el('span', 'pc-step-sub', sub));
      li.append(el('span', 'pc-num', String(n)), body);
      ol.append(li);
      return body;
    };
    stepOne = step(1);
    step(2, mac ? '터미널을 열어요' : 'PowerShell 을 열어요', mac ? '⌘ + 스페이스 → "터미널" 입력 → 엔터' : '키보드 윈도우 키 → "PowerShell" 입력 → 엔터');
    step(3, '붙여 넣고 엔터', `${mac ? '⌘ + V' : 'Ctrl + V (또는 마우스 오른쪽 클릭)'} · 처음 PC 는 5~10분 걸려요. 중간에 GitHub 로그인 창이 뜨면 로그인해 주세요. 진행은 이 창에 보이고, 끝나면 내 사무실로 바뀌어요`);
    box.append(ol);
    into = el('details', 'pc-more');
    into.append(el('summary', '', '폴더 이름 · 받을 레포 바꾸기'));
    box.append(into);
  } else if (paired || hubRoom?.online) { // 이미 연결해 봤으면 설치 줄은 접어 둔다
    into = el('details', 'pc-more');
    into.append(el('summary', '', '다른 프로젝트 추가'));
    into.open = Boolean(want || opts.focusRepo);
    box.append(into);
  }
  // 바탕화면에 만들 폴더 이름 — 설치 줄 끝에 /이름 으로 붙는다 (영문 · 숫자 · - _ : 한글 경로는 개발 도구가 가끔 말썽). 칩 이름도 이 폴더 이름 그대로다
  const name = el('input', 'pc-name');
  name.value = r.dir;
  name.maxLength = 40;
  name.spellcheck = false;
  name.autocomplete = 'off';
  name.setAttribute('aria-label', '폴더 이름');
  const nameMsg = el('span', 'pc-name-msg', '');
  const nameRow = el('div', 'pc-row');
  nameRow.append(name, nameMsg);
  const nameBlock = el('div', 'pc-block');
  nameBlock.append(el('p', 'pc-title', '폴더 이름 - 바탕화면에 이 이름으로 받아요 (영문 · 숫자 · - _). 프로젝트 칩에도 이 이름이 그대로 보여요'), nameRow);
  // 팀원이 올린 GitHub 레포를 받을 때 — 주인/이름을 넣으면 설치 줄이 템플릿 대신 그 레포를 받고 개미(.claude)만 템플릿에서 입힌다
  const repo = el('input', 'pc-name pc-repo');
  repo.placeholder = '비워 두면 새 프로젝트 · 예: team/app';
  repo.maxLength = 140;
  repo.spellcheck = false;
  repo.autocomplete = 'off';
  repo.setAttribute('aria-label', 'GitHub 레포');
  const repoMsg = el('span', 'pc-name-msg', '');
  const repoRow = el('div', 'pc-row');
  repoRow.append(repo, repoMsg);
  const repoBlock = el('div', 'pc-block');
  repoBlock.append(el('p', 'pc-title', 'GitHub 레포에서 받기 (선택) - 내 GitHub 로 고르거나 주인/이름을 넣어요. 코드 · 기획은 레포에서, 개미(.claude)는 템플릿에서 받아요'), repoRow);
  // 내 GitHub 로 고르기 — 건물의 GitHub 로그인 (내 PC 사무실이 없어도). 승인하면 개인 · 조직 → 레포 목록이 여기 뜬다
  const ghBtn = el('button', 'btn pc-ghbtn', 'GitHub 로 고르기');
  ghBtn.type = 'button';
  repoRow.insertBefore(ghBtn, repoMsg);
  const pickBox = el('div', 'pc-pick');
  repoBlock.append(pickBox);
  gpRender = () => {
    if (!pickBox.isConnected) { gpRender = null; return; }
    ghBtn.textContent = gp.list === 'done' ? (gp.open ? '목록 접기' : `GitHub · ${gp.me}`) : 'GitHub 로 고르기';
    pickBox.replaceChildren();
    if (gp.list === 'doing' || gp.list === 'failed') pickBox.append(el('div', `pc-ghnote${gp.list === 'failed' ? ' bad' : ''}`, gp.note));
    const none = gp.list === 'done' && gp.open && !gp.repos.length; // 하나도 못 받았다 — 빈 목록 대신 왜인지 · 어떻게 하는지 한 번에
    if (none) {
      const why = el('div', 'pc-ghempty');
      why.append(el('strong', '', `${gp.me ? `${gp.me} 계정으로` : '내 GitHub 로'} 받을 수 있는 레포가 아직 안 보여요`),
        el('span', '', '조직 레포는 그 조직이 이 앱을 허용해야 보여요. 레포 이름을 알면 위 칸에 직접 넣어도 받을 수 있어요 (예: team/app)'));
      if (gp.app) {
        const a = el('a', 'gh-linkbtn', '조직에 허용 요청하기');
        a.href = gp.app;
        a.target = '_blank';
        a.rel = 'noopener';
        a.title = 'GitHub 화면에서 조직 옆 Request 를 누르면\n조직 관리자에게 허용 요청이 가요';
        why.append(a);
      }
      pickBox.append(why);
    }
    if (gp.list === 'done' && gp.open && !none) pickBox.append(repoPicker(gp, () => gpRender?.(), (r) => { // 고르면 접는다 — 다음은 설치 줄 복사
      gp.pick = r.full;
      gp.open = false;
      repo.value = r.full;
      sync();
      gpRender?.();
    }, { size: 4 }));
    if (gp.list === 'done' && gp.open && !none && !gp.owner && gp.app) { // 조직이 외부 앱을 막아 두면 그 조직 레포가 안 온다 — 요청하면 조직 관리자가 허용
      const ask = el('div', 'pc-ghnote', '조직 레포가 안 보이면 그 조직이 이 앱을 아직 허용 안 한 거예요 · ');
      const a = el('a', 'gh-linkbtn', '조직에 허용 요청하기');
      a.href = gp.app;
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = 'GitHub 화면에서 조직 옆 Request 를 누르면\n조직 관리자에게 허용 요청이 가요';
      ask.append(a);
      pickBox.append(ask);
    }
  };
  ghBtn.onclick = () => {
    if (gp.list === 'done') { gp.open = !gp.open; gpRender(); return; }
    const w = window.open('about:blank', 'gh-login', 'width=560,height=760'); // 누른 그 순간에 열어야 브라우저가 막지 않는다 — 주소는 받은 뒤에
    gp = { ...gp, list: 'doing', note: 'GitHub 창에서 승인해 주세요 · 승인하면 여기에 내 레포가 떠요', open: true };
    gpRender();
    api('/github/login', {}).then(async (res) => {
      if (!res.ok) { w?.close(); gp.list = 'failed'; gp.note = await res.text().catch(() => 'GitHub 로그인을 시작하지 못했어요'); gpRender?.(); return; }
      const { url } = await res.json();
      if (w && !w.closed) { w.location.href = url; ghWait(); return; }
      try { sessionStorage.setItem('office.ghBack', '1'); } catch { /* 없어도 된다 — 돌아와서 연결 창을 직접 열면 목록이 뜬다 */ }
      location.href = url; // 작은 창이 막혔으면 이 창에서 — 돌아오면 연결 창을 다시 열고, 목록은 건물이 15분 기억한다
    }).catch(() => { w?.close(); gp.list = 'failed'; gp.note = '건물에 닿지 못했어요'; gpRender?.(); });
  };
  if (gp.list !== 'done') api('/github/mylist', {}).then(async (res) => { // 15분 안에 로그인했으면 바로 목록 (받기 링크로 레포가 채워져 왔으면 접어 둔다)
    if (!res.ok) return;
    ghShow(await res.json());
    if (want) { gp.open = false; gpRender?.(); }
  }).catch(() => {});
  else if (want) gp.open = false;
  let direct = null; // 켜진 내 PC 사무실이 있으면 설치 줄 없이 그 PC 가 바로 받는다 (GitHub 에서 받아오기와 같은 길)
  if (hubRoom?.online) {
    direct = el('button', 'btn main pc-direct', '켜진 내 PC 로 바로 받기');
    direct.type = 'button';
    direct.onclick = () => {
      const pick = repo.value.trim();
      const dir = name.value.trim();
      close();
      openImport({ pick, dir, start: true });
    };
    repoBlock.append(direct);
  }
  into.append(nameBlock, repoBlock);
  gpRender();
  let nameTouched = false;
  const mainCopy = linkMode ? block('이 줄을 복사해요', mine[1], true, stepOne) : block(mine[0], mine[1], !first, into);
  first ??= mainCopy;
  const more = el('details', 'pc-more');
  more.append(el('summary', '', '다른 방법'));
  const otherBtn = block(other[0], other[1], false, more);
  const withDir = (line, dir, rp) => line.replace(/ \| (iex|bash)$/, `/${dir}${rp ? `/${rp}` : ''} | $1`);
  const sync = () => {
    const rp = repo.value.trim();
    const okRepo = !rp || REPO_RE.test(rp);
    if (okRepo && rp && !nameTouched) name.value = rp.split('/')[1].slice(0, 40); // 레포를 넣으면 폴더 이름도 그 레포 이름으로
    const v = name.value.trim();
    const ok = DIR_RE.test(v);
    nameMsg.textContent = ok ? '' : '영문 · 숫자 · - _ 만 (첫 글자는 영문 · 숫자)';
    repoMsg.textContent = okRepo ? '' : '주인/이름 이에요 (예: team/app)';
    for (const [btn, line] of [[mainCopy, mine[1]], [otherBtn, other[1]]]) {
      btn.disabled = !ok || !okRepo;
      if (ok && okRepo) btn.setText(withDir(line, v, rp));
    }
    if (direct) direct.hidden = !(ok && rp && okRepo);
  };
  name.addEventListener('input', () => { nameTouched = true; sync(); });
  repo.addEventListener('input', sync);
  if (want) repo.value = want;
  sync();
  block('템플릿 폴더가 이미 있어요 - 그 폴더에서', r.command, false, more);
  (linkMode ? box : into).append(more);
  box.append(el('p', 'pc-note', '코드는 10분 동안 쓸 수 있어요. 연결되면 이 창이 저절로 닫혀요'));
  if (opts.focusRepo && !want) repo.focus(); // GitHub 아이콘에서 — 받을 레포를 바로 적게
  else first.focus();
}

// ── 입력 ──────────────────────────────────────────
// e.code를 쓰면 한글 입력 상태에서도 WASD가 먹는다
const MOVE = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };

window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('textarea, input, button, summary')) {
    if (e.key === 'Escape' && !e.isComposing) {
      if (e.target.id === 'input') { e.target.value = ''; lastPrefill = ''; }
      if (e.target.closest('#phone-menu')) closePhone();
      e.target.blur();
    }
    return;
  }
  if (e.key === 'Escape') {
    closeProfile();
    closePhone();
    closeNews();
    closeSettings();
    if (putt.on) puttStop();
  } else if (MOVE[e.code]) {
    keys.add(MOVE[e.code]);
    e.preventDefault();
  } else if (e.code === 'KeyE' || e.code === 'Space') {
    act(false);
    e.preventDefault();
  } else if (e.code === 'KeyQ') {
    act(true);
  } else if (e.code === 'Enter') {
    showTab('desk');
    $('input').focus();
    e.preventDefault();
  }
});
window.addEventListener('keyup', (e) => {
  if (MOVE[e.code]) keys.delete(MOVE[e.code]);
});
window.addEventListener('blur', () => keys.clear());
$('input').addEventListener('focus', () => keys.clear());

// 보내기 단추 — Claude Code 처럼 ▷(보내기) ↔ ■(중지) 하나로. 일하는 중이어도 칸에 글이 있으면 ▷(이어 말하기) — 폰에서 이어 쓰다 일을 멈추지 않게.
// 칸이 비었을 때만 ■, 기다리는 일이 있으면 같이 지워진다고 한 번 묻는다. 엔터는 언제나 보낸다(큐에 쌓인다)
const ICON_SEND = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><rect x="2" y="2" width="10" height="10" rx="2" fill="currentColor"/></svg>';
const ICON_WAIT = '<i class="btn-spin" aria-hidden="true"></i>';
let stopping = false; // ■ 를 눌러 멈추는 중 — 서버 왕복(1~2초) 동안 바로 스피너를 보여 준다
function renderSendBtn() {
  const b = $('send');
  if (!b) return;
  if (!busy) stopping = false;
  const stopMode = busy && !$('input')?.value.trim();
  b.innerHTML = stopping ? ICON_WAIT : stopMode ? ICON_STOP : ICON_SEND;
  b.classList.toggle('stopping', stopMode);
  b.disabled = stopping;
  b.title = stopping ? '멈추는 중…' : stopMode ? '하던 일 멈추기' : busy ? '이어 말하기' : '보내기';
  b.setAttribute('aria-label', b.title);
}
$('input').addEventListener('input', renderSendBtn);
$('send').addEventListener('click', async () => {
  if (!busy || $('input').value.trim()) { $('composer').requestSubmit(); return; } // 아니면 보낸다
  if (queued && !(await confirmModal({ title: '하던 일을 멈출까요?', text: `기다리는 일 ${queued}건도 같이 지워져요.`, ok: '멈추기', danger: true }))) return;
  stopping = true; // 누르는 즉시 스피너 (busy=false 가 오면 ↑ 로 돌아간다)
  renderSendBtn();
  const res = await api('/stop').catch(() => null);
  if (!res || !res.ok) { stopping = false; renderSendBtn(); return; } // 못 멈췄으면 다시 ■
  setTimeout(() => { if (stopping && busy) { stopping = false; renderSendBtn(); } }, 6000); // 6초 뒤에도 안 멈추면 다시 ■ (재시도)
});

$('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  lastPrefill = '';
  showTab('desk');
  input.focus(); // 보낸 뒤에도 채팅 칸을 활성으로 — 바로 다음 말을 이어 쓸 수 있다 (걸으려면 Esc)
  if (inLobbyChat()) { // 건물의 로비 · 밖: 같이 있는 사람에게만 (Claude 에게 가지 않는다)
    const said = text.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 300); // 서버(lobbySay)가 다듬어 돌려줄 모양 그대로 — 돌아온 말과 짝지으려고
    if (!said) return;
    const mine = showSent(said);
    overHead(player, said);
    const res = await api('/say', { text, floor: player.floor }).catch(() => null);
    if (!res?.ok) unsend(mine, text, res);
    return;
  }
  const ghPull = /받아|풀\s*받|pull/i.test(text);
  const ghAsk = /법|어떻게|방법|뭐|왜|\?|설명|알려/.test(text); // "깃허브에 올리는 법 알려줘" 는 질문 — 실장에게
  if (github?.git && !ghAsk && /깃허브|깃헙|github/i.test(text) && (ghPull || /올려|올리|푸시|push/i.test(text))) { // "깃허브에 올려줘" · "깃허브에서 받아와줘" — 실장을 거치지 않고, 한 번 묻고 바로 (에이전트 push 는 훅이 막는다)
    addMessage({ type: 'chat', who: 'ceo', text });
    const go = await confirmModal(ghPull
      ? { title: 'GitHub 에서 받아올까요?', text: '다른 PC · 팀원이 올린 변경을 이 PC 로 가져와요.', ok: '받아오기' }
      : { title: 'GitHub 에 올릴까요?', text: '지금까지의 변경을 커밋해서 GitHub 에 올려요.', ok: '올리기' });
    if (!go) return;
    openGithub();
    if (ghPull) startGithubPull(); else startGithub();
    return;
  }
  founderBusyUntil = performance.now() + 1500;
  const mine = showSent(text.slice(0, 8000)); // 서버(/chat)가 돌려줄 모양 그대로
  const res = await api('/chat', { text, scene: sceneFor() }).catch(() => null);
  if (!res?.ok) unsend(mine, text, res);
});

$('input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('composer').requestSubmit();
  }
});

renderSendBtn(); // 처음엔 ▷ (보내기)

// 화면 밝기: 다크(기본) · 라이트. 이 브라우저에 기억한다 (사무실 그림은 그대로, 둘레 · 대표 책상만 바뀐다)
const THEME_KEY = 'office-theme';
let theme = 'dark';
try { theme = localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; } catch { /* 저장소를 못 쓰면 다크 */ }
function applyTheme() { // 아이콘은 CSS 가 바꾼다 (다크면 해 · 라이트면 달)
  document.documentElement.dataset.theme = theme;
  const tip = theme === 'light' ? '다크 모드로' : '라이트 모드로';
  $('theme-btn').dataset.tip = `화면 밝기\n${tip} 바꿔요`;
  $('theme-btn').setAttribute('aria-label', tip);
}
applyTheme();
// 확인 창 (브라우저 confirm 대신) — 예면 true. Esc · 바깥 · 취소면 false
function confirmModal({ title, text, ok = '확인', cancel = '취소', danger = false }) {
  return new Promise((done) => {
    const back = el('div', 'modal-back');
    const box = el('div', 'modal');
    const okBtn = el('button', `btn ${danger ? 'main danger' : 'main'}`, ok);
    const noBtn = el('button', 'btn', cancel);
    okBtn.type = 'button';
    noBtn.type = 'button';
    const row = el('div', 'row');
    row.append(noBtn, okBtn);
    box.append(el('strong', '', title), el('p', '', text), row);
    back.append(box);
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); done(v); };
    const onKey = (e) => { // 사무실 키(걷기 · Enter 채팅)로 새지 않게 여기서 멈춘다
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      close(e.key === 'Enter');
    };
    okBtn.onclick = () => close(true);
    noBtn.onclick = () => close(false);
    back.onclick = (e) => { if (e.target === back) close(false); };
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    okBtn.focus();
  });
}

// 사무실 서버 다시 켜기 (↻) — 서버 코드 · 명부(staff.json)를 고친 뒤 바로 반영. 다시 켜진 뒤 이 화면을 새로 연다
$('restart-btn').addEventListener('click', async (e) => {
  e.currentTarget.blur();
  if (busy && !(await confirmModal({ title: '사무실 서버를 다시 켤까요?', text: '지금 일하는 중이에요. 다시 켜면 하던 일이 멈춰요.\n다시 켠 뒤 대표 책상에서 "이어서 해줘" 하면 같은 대화로 이어 가요.', ok: '다시 켜기', danger: true }))) return;
  const res = await api('/restart', { force: busy });
  if (!res.ok) { addMessage({ type: 'system', text: `다시 켜지 못했어요 · ${await res.text()}` }); return; }
  waitForRestart();
});

$('github-btn').addEventListener('click', (e) => { e.currentTarget.blur(); openGithub(); });

// 서버가 다시 켜지는 동안 (↻ · 받은 폴더 .claude 를 지운 뒤): 화면을 옅은 회색으로 덮고 사무실 가운데 스피너, 새 서버가 뜨면 새로 연다
async function waitForRestart() {
  const cover = el('div', 'restarting');
  cover.title = '사무실 서버를 다시 켜는 중…';
  cover.setAttribute('role', 'status');
  cover.setAttribute('aria-label', '사무실 서버를 다시 켜는 중');
  const spin = el('div', 'spinner');
  const r = $('scene').getBoundingClientRect(); // 스피너는 사무실 그림 한가운데
  spin.style.left = `${r.left + r.width / 2}px`;
  spin.style.top = `${r.top + r.height / 2}px`;
  cover.append(spin);
  document.body.append(cover);
  await new Promise((r) => setTimeout(r, 1200));
  const until = Date.now() + 20_000;
  while (Date.now() < until) { // 새 서버가 뜨면 새로 연다 (토큰이 바뀐다). 보통 2~3초
    try { if ((await fetch('/', { cache: 'no-store' })).ok) { location.reload(); return; } } catch { /* 아직 */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  cover.replaceChildren(el('div', 'restarting-card failed', '다시 켜지 못했어요. 터미널에서 node scripts/office.mjs --open 으로 켜 주세요'));
}

$('theme-btn').addEventListener('click', (e) => {
  e.currentTarget.blur();
  theme = theme === 'light' ? 'dark' : 'light';
  applyTheme();
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* 이번 창에서만 */ }
});
$('reset').addEventListener('click', async () => {
  if (!(await confirmModal({ title: '새 대화를 시작할까요?', text: '실장과 나눈 대화와 채팅 기록이 지워지고 처음부터 시작해요.\n만든 파일 · 커밋은 그대로예요.', ok: '새 대화', danger: true }))) return;
  const res = await api('/reset');
  if (!res.ok) addMessage({ type: 'system', text: await res.text() });
});
const worldAt = (e) => ({ x: e.offsetX / scale, y: e.offsetY / scale });
$('scene').addEventListener('mousemove', (e) => {
  const p = worldAt(e);
  setHover(personAt(p.x, p.y));
  const monitor = devMonitorAt(p.x, p.y);
  const docs = docsAt(p.x, p.y);
  $('scene').style.cursor = phoneAt(p.x, p.y) || monitor || docs ? 'pointer' : '';
  const tip = docs ? '기획 서류 보기' : !monitor ? '' : devServer.up ? `만든 화면 열기 · localhost:${devServer.web}` : '만든 화면 켜기 (개발 서버)';
  if (($('scene').dataset.tip ?? '') !== tip) $('scene').title = tip; // 바뀔 때만 — 비우면 말풍선도 내려간다 (tipFromTitle)
});
$('scene').addEventListener('mouseleave', () => setHover(null));
// ── 층 탭: 외부 · 로비 · 사무실 ─────────────────────────
// 층이 하나면(로비 · 밖이 있다) 위 탭이 그 자리로 데려간다: 외부는 건물 정문 앞, 로비는 정문 안쪽, 사무실은 사무실 입구.
// 오늘 아직 출입 게이트를 지나지 않았으면 사무실로 바로 가지 않고 게이트 앞에서 묻는다 (건물은 여왕개미 승인)
function placeSpot(no) {
  const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const outside = layouts.get(OUT);
  const lobby = layouts.get(LOBBY);
  const f1 = layouts.get(no);
  if (no === OUT && outside) return { floor: OUT, ...mid(outside.stairs), dy: 14 };
  if (no === LOBBY && lobby) return { floor: LOBBY, ...mid(lobby.links[OUT] ?? lobby.stairs), dy: -14 };
  if (f1) { // 사무실은 입구(계단)가 아니라 대표실 내 자리(의자 곁)로 데려간다
    const me = spots.get('founder');
    if (me && me.floor === no) return { inside: true, floor: no, ...chairPoint(me) };
    return { inside: true, floor: no, ...mid(f1.stairs) };
  }
  return null;
}

// (x, y) 에서 가장 가까운 설 수 있는 곳
function freeNear(floor, x, y) {
  if (!blocked(x, y, floor, true)) return { x, y };
  for (let r = 2; r <= 40; r += 2) {
    for (const [dx, dy] of [[0, r], [0, -r], [r, 0], [-r, 0], [r, r], [-r, r], [r, -r], [-r, -r]]) {
      if (!blocked(x + dx, y + dy, floor, true)) return { x: x + dx, y: y + dy };
    }
  }
  return { x, y };
}

function moveTo2(d) {
  closePhone();
  closeNews();
  if (d.inside && !gatePass && layouts.has(LOBBY)) { // 게이트 앞에서 비밀번호부터
    const g = layouts.get(LOBBY).gates?.[1];
    if (g) { d = { floor: LOBBY, x: g.x + g.w / 2, y: g.y + 16 }; setTimeout(openGatePrompt, 200); }
  }
  if (d.go) { d.go(); buildPlayerTags(); updateHint(); return; }
  player.using = null;
  player.seated = false;
  const p = freeNear(d.floor, d.x, d.y + (d.dy ?? 0));
  player.floor = d.floor;
  player.x = p.x;
  player.y = p.y;
  showFloor(d.floor);
  refreshPerson('founder');
  buildPlayerTags();
  updateHint();
}


// 대표 책상 전화기 (drawExecSide 의 전화기 자리). 누르거나, 자리에 앉아서 · 곁에 서서 E
function phoneBox(floor = floorNo) {
  const spot = spots.get('founder');
  if (!spot || spot.floor !== floor || spot.kind !== 'exec' || spot.dir !== 'right' || !people.get('founder')?.look.deskPhone) return null;
  return { x: spot.x + 25, y: spot.y + 3, w: 10, h: 10 };
}
function phoneAt(wx, wy) {
  const box = phoneBox();
  return box && wx >= box.x && wx <= box.x + box.w && wy >= box.y && wy <= box.y + box.h ? box : null;
}

const PHONE_CALLS = [
  { label: '청소개미 부르기', hint: '안 쓰는 파일을 찾아 치워요 (커밋은 안 해요)', text: '청소개미, 안 쓰는 파일 한 번 정리해 줘' },
  // 경비개미는 보안 점검을 돕는 담당 — 입력칸에 앞부분을 채워 주고, 사람은 끝에 사이트 주소만 적어 보낸다.
  // 건물에선 여왕개미(건물 주인)만 보인다 — 보안 점검 자리는 주인이 쓴다 (내 PC 혼자 쓸 땐 늘 보인다)
  { label: '경비개미 부르기', hint: '보안 점검 돕기 (서면 동의 받은 곳 · 범위 · 결과 분석 · 보고서)', text: '경비개미, 보안 점검 도와줘 (서면 동의 받음) - 대상 사이트: ', prefill: true, adminOnly: true },
];
function openPhone(box) {
  closePhone();
  const menu = el('div', 'phone-menu');
  menu.id = 'phone-menu';
  menu.append(el('strong', '', '전화'));
  for (const call of PHONE_CALLS) {
    if (call.adminOnly && hub && !amAdmin) continue; // 건물에선 여왕개미만 (내 PC 혼자 쓸 땐 늘 보인다) — 청소개미는 제한 없음
    const btn = el('button', '', call.label);
    btn.type = 'button';
    btn.title = call.hint;
    btn.addEventListener('click', async () => {
      closePhone();
      if (call.prefill) { prefill(call.text); return; } // 대상을 적어야 하는 부름(경비개미) — 입력칸에 채워 주고 사람이 보낸다
      showTab('desk');
      const res = await api('/chat', { text: call.text, scene: sceneFor() });
      if (!res.ok) addMessage({ type: 'system', text: `못 걸었어요 · ${await res.text()}` });
    });
    menu.append(btn);
  }
  menu.style.left = `${(box.x + box.w + 4) * scale}px`;
  menu.style.top = `${box.y * scale}px`;
  $('overlay').append(menu);
  menuKeys(menu);
  menu.querySelector('button')?.focus(); // 열면 첫 단추에 — 방향키로 고르고 Enter 로 건다
}
function closePhone() { $('phone-menu')?.remove(); }

// 기획 서류의 표는 줄글로 보여 준다 — 긴 설명 칸이 폭을 다 가져가 양옆 칸이 "카페2/4" 처럼 꺾였다. 원본(.md)은 표 그대로 (다른 직원이 표로 읽는다)
// 한 줄 = 첫 칸은 제목, 짧은 칸은 그 아래 한 줄에 "머리칸 값", 긴 칸(어느 줄이든 40자 넘는 칸)은 문단. 칸이 둘뿐이면 머리칸 이름은 뺀다
function tablesToProse(root) {
  for (const table of root.querySelectorAll('table')) {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    const rows = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.children]);
    const long = heads.map((_, i) => rows.some((cells) => (cells[i]?.textContent.trim().length ?? 0) > 40));
    const named = heads.length > 2;
    const list = el('div', 'doc-rows');
    for (const cells of rows) {
      const row = el('div', 'doc-row');
      const meta = el('div', 'doc-row-meta');
      const paras = [];
      cells.forEach((td, i) => {
        const text = td.textContent.trim();
        if (!text || text === '-' || text === '—') return;
        if (i === 0) { const title = el('div', 'doc-row-title'); title.append(...td.childNodes); row.append(title); return; }
        const part = el(long[i] ? 'div' : 'span', long[i] ? 'doc-row-text' : 'doc-row-pair');
        if (named && heads[i]) part.append(el('span', 'doc-row-label', heads[i]));
        part.append(...td.childNodes);
        if (long[i]) paras.push(part); else meta.append(part);
      });
      if (meta.childNodes.length) row.append(meta);
      row.append(...paras);
      list.append(row);
    }
    table.replaceWith(list);
  }
}

// 기획 서류 리더 — 왼쪽 목록(생성된 것만) · 오른쪽 내용(마크다운). 서버가 화이트리스트로 내려준다
async function openDocs() {
  if ($('docs-modal')) return;
  const box = el('div', 'gate-modal docs-modal');
  box.id = 'docs-modal';
  const { head } = modalHead(box, '기획 서류', true);
  const body = el('div', 'docs-body');
  const side = el('div', 'docs-list');
  const view = el('div', 'docs-view');
  body.append(side, view);
  box.append(head, body);
  $('stage-wrap').append(box);
  const getJson = (url) => fetch(url, { headers: officeHeaders() }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const r = await getJson('/docs');
  if (!r?.docs?.length) {
    view.append(el('p', 'docs-empty', '아직 생성된 기획 서류가 없어요.\n/start · /plan 을 돌리면 브리프 · PRD · 페이지 맵 · 디자인 … 이 여기 쌓여요'));
    return;
  }
  const open = async (doc, btn) => {
    for (const b of side.querySelectorAll('button')) b.classList.toggle('on', b === btn);
    view.textContent = '불러오는 중…';
    const d = await getJson(`/doc?f=${encodeURIComponent(doc.f)}`);
    if (!d) { view.textContent = '문서를 못 읽었어요.'; return; }
    if (doc.f.endsWith('.html')) { // 아침 보고 — 미리 그린 HTML 을 스크립트 없는 틀에 (sandbox 빈 값: 스크립트 · 폼 · 위로 이동 모두 막힘)
      const frame = el('iframe', 'docs-frame');
      frame.setAttribute('sandbox', '');
      frame.title = doc.label;
      frame.srcdoc = d.text;
      view.replaceChildren(frame);
      return;
    }
    view.innerHTML = DOMPurify.sanitize(marked.parse(d.text), PURIFY);
    tablesToProse(view);
    addCopyButtons(view);
    view.scrollTop = 0;
  };
  for (const doc of r.docs) {
    const btn = el('button', '', doc.label);
    btn.type = 'button';
    btn.onclick = () => open(doc, btn);
    side.append(btn);
  }
  side.querySelector('button').click(); // 첫 문서 바로 열기
}

// 커스텀 드롭다운 — 브라우저 기본 select 대신 (카드 모양 목록 · 굵은 이름 + 설명 · 고른 것에 체크 · 방향키 · Enter · Esc).
// options: [{ value, label, short?, sub? }] — 단추엔 label · short, 목록엔 label + sub
function dropdown(options, value, onChange, label) {
  const wrap = el('div', 'dd');
  const btn = el('button', 'dd-btn');
  btn.type = 'button';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', label);
  const menu = el('div', 'dd-menu');
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');
  const paint = () => {
    const o = options.find((x) => x.value === value) ?? options[0];
    btn.replaceChildren(el('span', 'dd-cur', o.short ? `${o.label} · ${o.short}` : o.label));
    btn.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
  };
  const close = () => { menu.hidden = true; wrap.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    menu.replaceChildren(...options.map((o) => {
      const item = el('button', 'dd-opt');
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(o.value === value));
      item.append(el('span', 'dd-t', o.label));
      if (o.sub) item.append(el('span', 'dd-s', o.sub));
      if (o.value === value) item.append(el('span', 'dd-check', '✓'));
      item.onclick = () => { value = o.value; paint(); close(); btn.focus(); onChange(o.value); };
      return item;
    }));
    menu.hidden = false;
    wrap.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    (menu.querySelector('[aria-selected="true"]') ?? menu.firstChild)?.focus();
  };
  btn.onclick = () => (menu.hidden ? open() : close());
  btn.addEventListener('keydown', (e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && menu.hidden) { e.preventDefault(); open(); } });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.children];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); } // 창은 닫지 않고 목록만
  });
  wrap.addEventListener('focusout', (e) => { if (!wrap.contains(e.relatedTarget)) close(); });
  paint();
  wrap.append(btn, menu);
  return wrap;
}

// ── GitHub 에 올리기 ─────────────────────────────────
// 터미널 · gh 없이 대표 책상 버튼 · 채팅으로 저장소를 만들고 올린다. 로그인은 Git 자격 관리자가 브라우저로 한 번.
// 진행은 'github' 이벤트로 온다 (로그인 창 · 긴 푸시 때문에 /github/push 는 바로 202 를 준다). 막히면 05-github 안내를 띄운다
const GH_STEPS = {
  push: [['login', 'GitHub 로그인'], ['name', '커밋 이름'], ['repo', '저장소 만들기'], ['memo', '넘겨주기 메모'], ['commit', '변경 담기'], ['sync', '팀원 변경 합치기'], ['push', '올리는 중']],
  pull: [['fetch', 'GitHub 에서 받는 중'], ['merge', '프로젝트에 반영']],
};
let ghFlow = 'push'; // 지금 · 마지막 작업 — 올리기(push) · 받아오기(pull)
let ghSteps = {}; // step -> { state, note }
let ghResult = null; // { url } 올린 뒤 · { note } 받아온 뒤
let ghRunning = false;
let ghOwners = null; // [내 로그인, 조직…] — 새 저장소를 어디에 만들지 고를 때 (개인 · 조직)

function renderGithubBtn() { // 건물에선 늘 보인다 — 내 PC 사무실이 없으면 누를 때 레포 받는 설치 줄(내 PC 연결)로, 옛 사무실이면 새 단장 안내
  const b = $('github-btn');
  if (b) b.hidden = !(github?.git || hub);
}

function ghGuideLink(file, text) {
  const a = el('a', 'gh-guide', text);
  a.href = `/guides/${file}`;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function openGithub() {
  if ($('github-modal')) return;
  if (!github?.git) {
    if (hub && hubRoom?.online) addMessage({ type: 'system', text: '이 PC 사무실이 옛 버전이라 GitHub 기능이 아직 없어요 · 설정 톱니의 "사무실 새 단장" 을 한 번 해 주세요' }); // 붙은 사무실이 git 상태를 안 보낸다
    else if (hub) openPcModal({ focusRepo: true }); // 내 PC 사무실이 아직 없다 — GitHub 레포를 이 PC 에 받는 설치 줄로
    else addMessage({ type: 'system', text: '이 폴더는 아직 git 저장소가 아니에요' });
    return;
  }
  const box = el('div', 'gate-modal github-modal');
  box.id = 'github-modal';
  const { head } = modalHead(box, 'GitHub', true);
  const body = el('div', 'gh-body');
  box.append(head, body);
  $('stage-wrap').append(box);
  renderGithub();
  refreshGithub(); // 최신 상태로 (안 되면 hello 값 그대로)
}

async function refreshGithub() { // 올리는 중이 아니면 git 상태를 다시 읽어 저장소 · 변경 표시를 갱신
  if (ghRunning) return;
  try {
    const r = await fetch('/github/status', { headers: officeHeaders() });
    if (!r.ok) return;
    const g = await r.json();
    if (g?.git) { github = g; renderGithubBtn(); if ($('github-modal')) renderGithub(); }
  } catch { /* hello 값 그대로 쓴다 */ }
}

function renderGithub() {
  const box = $('github-modal');
  if (!box) return;
  const body = box.querySelector('.gh-body');
  body.replaceChildren();
  const g = github ?? {};
  const where = el('div', 'gh-where');
  if (g.repoUrl) {
    where.append(el('span', '', '저장소 · '));
    const a = el('a', 'gh-guide', g.repoUrl.replace('https://github.com/', ''));
    a.href = g.repoUrl; a.target = '_blank'; a.rel = 'noopener';
    const invite = el('button', 'gh-linkbtn gh-team', '팀원 추가'); // 기획자 등을 이 레포 협업자로
    invite.type = 'button';
    invite.onclick = openTeam;
    where.append(a, el('span', 'gh-dot', ' · '), invite);
  } else where.append(el('span', '', '아직 GitHub 에 없어요 · 올리면 비공개 저장소를 새로 만들어요'));
  body.append(where);
  if (g.dirty) body.append(el('div', 'gh-note', '올리지 않은 변경이 있어요 · 올릴 때 같이 담겨요'));
  const shown = GH_STEPS[ghFlow].filter(([key]) => ghSteps[key]);
  if (shown.length) {
    const list = el('div', 'gh-steps');
    for (const [key, label] of shown) {
      const s = ghSteps[key];
      const rowEl = el('div', `gh-step ${s.state}`);
      rowEl.append(el('span', 'gh-mark', { doing: '▸', done: '✓', failed: '✕' }[s.state] ?? '·'), el('span', 'gh-label', label));
      if (s.note) rowEl.append(el('small', 'gh-sub', s.note));
      list.append(rowEl);
    }
    body.append(list);
  }
  if (ghResult?.url) {
    const done = el('div', 'gh-done');
    done.append(el('span', '', '올렸어요 → '));
    const a = el('a', 'gh-guide', ghResult.url.replace('https://github.com/', ''));
    a.href = ghResult.url; a.target = '_blank'; a.rel = 'noopener';
    done.append(a);
    body.append(done);
  } else if (ghResult?.note) body.append(el('div', 'gh-done', ghResult.note)); // 받아온 뒤
  if (ghOwners) { // 개인 · 조직 고르기
    const pick = el('div', 'gh-pick');
    pick.append(el('div', 'gh-pick-title', '어디에 저장소를 만들까요?'));
    const btns = el('div', 'gh-pick-btns');
    for (const owner of ghOwners.list) {
      const b = el('button', 'btn gh-owner', owner === ghOwners.me ? `${owner} · 개인` : `${owner} · 조직`);
      b.type = 'button';
      b.onclick = () => startGithub({ owner });
      btns.append(b);
    }
    pick.append(btns);
    body.append(pick);
    btns.querySelector('button')?.focus();
    return;
  }
  const failed = Object.values(ghSteps).some((s) => s.state === 'failed');
  const actions = el('div', 'gh-actions');
  const btns = el('div', 'gh-btns');
  if (g.repoUrl) { // 올린 적 있으면 받아오기도 (GitHub 최신 → 이 PC)
    const pull = el('button', 'btn gh-pull', ghRunning && ghFlow === 'pull' ? '받는 중…' : '받아오기');
    pull.type = 'button';
    pull.disabled = ghRunning;
    pull.onclick = () => startGithubPull();
    btns.append(pull);
  }
  const go = el('button', 'btn main gh-go', ghRunning && ghFlow === 'push' ? '올리는 중…' : ghResult?.url ? '다시 올리기' : g.repoUrl ? '올리기' : '저장소 만들고 올리기');
  go.type = 'button';
  go.disabled = ghRunning;
  go.onclick = () => startGithub();
  btns.append(go);
  const links = el('div', 'gh-links');
  const other = el('button', 'gh-linkbtn', '다른 레포 받아오기'); // 팀원이 올린 레포를 이 PC 에 새 사무실로
  other.type = 'button';
  other.onclick = () => openImport();
  links.append(ghGuideLink('05-github.html', failed ? '막혔나요? 가입 · 로그인 안내' : '가입 · 로그인 안내'), other);
  actions.append(links, btns);
  body.append(actions);
  if (!ghRunning) go.focus();
}

async function startGithubPull() {
  if (ghRunning) return;
  ghRunning = true;
  ghFlow = 'pull';
  ghSteps = {};
  ghResult = null;
  ghOwners = null;
  renderGithub();
  const res = await api('/github/pull', {});
  if (!res.ok) {
    ghRunning = false;
    ghSteps = { merge: { state: 'failed', note: await res.text().catch(() => '못 받아왔어요') } };
    renderGithub();
  }
}

async function startGithub(opts = {}) {
  if (ghRunning) return;
  // 배포가 연결된 프로젝트는 main 에 올리면 CI 가 실제 사이트에 바로 배포한다 — 모르고 누르지 않게 한 번 묻는다
  if (github?.deployLinked && !(await confirmModal({ title: '올리면 실제 사이트에 반영돼요', text: '이 프로젝트는 배포가 연결돼 있어서, GitHub 에 올리면 자동으로 실제 사이트에 배포돼요.\n화면에서 확인한 변경만 올려 주세요.', ok: '올리기' }))) return;
  ghRunning = true;
  ghFlow = 'push';
  ghSteps = {};
  ghResult = null;
  ghOwners = null;
  renderGithub();
  const res = await api('/github/push', opts.owner ? { owner: opts.owner } : {});
  if (!res.ok) { // 바로 거절 (이미 올리는 중 · 직원 없음)
    ghRunning = false;
    ghSteps = { login: { state: 'failed', note: await res.text().catch(() => '못 올렸어요') } };
    renderGithub();
  } // 그 외 진행은 'github' 이벤트로
}

function applyGithubEvent(ev) {
  if (ev.step === 'owner' && ev.state === 'choose') { // 개인 · 조직 중 어디에 만들지 고르기
    ghOwners = { me: ev.me, list: ev.owners ?? [] };
    ghRunning = false;
    if ($('github-modal')) renderGithub(); else openGithub();
    return;
  }
  if (ev.flow && ev.flow !== ghFlow) { ghFlow = ev.flow; ghSteps = {}; } // 다른 창 · 채팅에서 시작한 작업
  if (ev.step) ghSteps[ev.step] = { state: ev.state, note: ev.done ? '' : ev.note }; // 받아온 결과는 아래 한 줄로만
  const pushed = ghFlow === 'push' && ev.state === 'done' && ev.step === 'push';
  const pulled = ghFlow === 'pull' && ev.state === 'done' && ev.done;
  if (pushed && ev.url) {
    ghResult = { url: ev.url };
    if (github) { github = { ...github, repoUrl: ev.url, remote: github.remote || ev.url, dirty: false }; renderGithubBtn(); }
  }
  if (pulled) ghResult = { note: ev.note };
  if (pushed || pulled || ev.state === 'failed') ghRunning = false;
  const what = ghFlow === 'pull' ? '받아오기' : '올리기';
  if ($('github-modal')) renderGithub();
  else if (pushed) addMessage({ type: 'system', text: `GitHub 에 올렸어요 → ${ev.url ?? ''}` });
  else if (pulled) addMessage({ type: 'system', text: `GitHub 에서 받아왔어요 · ${ev.note ?? ''}` });
  else if (ev.state === 'failed') addMessage({ type: 'system', text: `GitHub ${what}가 막혔어요 · ${ev.note ?? ''}` });
}

// 내 GitHub 레포 고르기 — ① 개인 · 조직1 · 조직2 (개인 먼저, 조직은 최근에 올린 순) → ② 그 안의 레포 (찾기 · 스크롤 없이 쪽 넘기기 · 비공개는 오른쪽 끝).
// 받아오기 창(PC 의 GitHub 로그인) · 연결 창(건물의 GitHub 로그인)이 같이 쓴다. st: { repos, me, owner, page, filter, pick }
function repoPicker(st, redraw, onPick, { size = 6 } = {}) { // size: 한 쪽에 몇 개
  const box = el('div', 'repo-picker');
  const kindOf = (o) => (o === st.me ? '개인' : '조직');
  if (!st.owner) {
    const groups = new Map();
    for (const r of st.repos) { if (!groups.has(r.owner)) groups.set(r.owner, []); groups.get(r.owner).push(r); }
    const owners = [...groups.keys()].sort((a, b) => (a === st.me ? -1 : b === st.me ? 1 : 0));
    box.append(el('div', 'imp-ask', '어디의 레포를 받을까요?'));
    const list = el('div', 'imp-owners');
    for (const o of owners) {
      const b = el('button', 'imp-owner');
      b.type = 'button';
      b.append(el('span', 'imp-owner-name', o), el('span', 'imp-owner-sub', `${kindOf(o)} · 레포 ${groups.get(o).length}개`));
      b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>');
      b.onclick = () => { st.owner = o; st.page = 0; st.filter = ''; redraw(); };
      list.append(b);
    }
    if (!owners.length) list.append(el('p', 'imp-empty', '받을 수 있는 레포가 없어요'));
    box.append(list);
    return box;
  }
  const PAGE = size;
  const head = el('div', 'imp-head');
  const back = el('button', 'gh-linkbtn', '‹ 다른 곳');
  back.type = 'button';
  back.onclick = () => { st.owner = null; st.page = 0; st.filter = ''; redraw(); };
  head.append(back, el('strong', 'imp-owner-title', `${st.owner} · ${kindOf(st.owner)}`));
  const all = st.repos.filter((r) => r.owner === st.owner);
  const search = el('input', 'imp-search');
  search.placeholder = `${all.length}개 중에서 찾기`;
  search.value = st.filter;
  search.spellcheck = false;
  search.setAttribute('aria-label', '레포 찾기');
  search.oninput = () => { st.filter = search.value; st.page = 0; redraw(); };
  const q = st.filter.trim().toLowerCase();
  const hits = all.filter((r) => !q || r.name.toLowerCase().includes(q) || r.desc.toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(hits.length / PAGE));
  st.page = Math.min(st.page, pages - 1);
  const list = el('div', 'imp-list');
  for (const r of hits.slice(st.page * PAGE, st.page * PAGE + PAGE)) {
    const b = el('button', `imp-repo${st.pick === r.full ? ' on' : ''}`);
    b.type = 'button';
    const main = el('span', 'imp-main');
    main.append(el('span', 'imp-name', r.name));
    const sub = [r.desc, r.at ? ago(Date.parse(r.at)) : ''].filter(Boolean).join(' · ');
    if (sub) main.append(el('small', 'imp-sub', sub));
    b.append(main);
    if (r.private) b.append(el('i', 'imp-lock', '비공개')); // 오른쪽 끝
    b.onclick = () => onPick(r);
    list.append(b);
  }
  if (!hits.length) list.append(el('p', 'imp-empty', q ? '맞는 레포가 없어요 · 주인/이름으로 직접 넣어도 돼요' : '레포가 없어요'));
  box.append(head, search, list);
  if (pages > 1) {
    const pager = el('div', 'imp-pager');
    const step = (d, text) => {
      const p = el('button', 'btn imp-page', text);
      p.type = 'button';
      p.disabled = st.page + d < 0 || st.page + d >= pages;
      p.onclick = () => { st.page += d; redraw(); };
      return p;
    };
    pager.append(step(-1, '‹ 이전'), el('span', 'imp-page-no', `${st.page + 1} / ${pages}`), step(1, '다음 ›'));
    box.append(pager);
  }
  return box;
}

// ── GitHub 에서 다른 레포 받아오기 ─────────────────────
// 팀원(기획자)이 공유 레포를 자기 PC 사무실로 — 지금 보는 PC 사무실이 내 레포 목록을 보여 주고, 고르면 옆 폴더에 clone →
// .claude(건물 템플릿)를 입혀 새 사무실을 켠다. 진행은 'ghimport' 이벤트로 (로그인 창 · clone · 짐 풀기가 길어 바로 202)
const IMPORT_STEPS = [['clone', 'GitHub 에서 받기'], ['runtime', '사무실(.claude) 입히기'], ['start', '새 사무실 켜기']];
const OLD_OFFICE = '이 PC 사무실이 아직 옛 버전이에요 · 설정 톱니의 "사무실 새 단장" 으로 새 기능을 받아 주세요'; // ↻ 는 같은 코드로 다시 켜기만 한다
const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const DIR_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
// 받기 링크 (?repo=주인/이름) — 팀원 추가 창이 준 링크로 들어오면 연결 창의 GitHub 레포 칸을 채워 연다.
// 로그인하면 주소가 처음으로 바뀌니(location.replace) 이 브라우저에 하루 둔다. 주소창에선 바로 지운다
{
  const r = new URLSearchParams(location.search).get('repo');
  if (r && REPO_RE.test(r)) store.set('office.pendingRepo', JSON.stringify({ repo: r, at: Date.now() }));
  if (r != null) history.replaceState(null, '', location.pathname + location.hash);
}
function pendingRepo() {
  try {
    const v = JSON.parse(store.get('office.pendingRepo') || 'null');
    return v && Date.now() - v.at < 86_400_000 && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(v.repo) ? v.repo : '';
  } catch { return ''; }
}
// 받기 링크 — 내 PC 사무실이 켜져 있으면 그 PC 가 바로 받고(설치 줄 없이), 없으면 레포가 채워진 연결 창(설치 줄 한 번).
// 연결 창이 먼저 떴다가 방금 내 PC 가 붙은 걸 알게 되면(첫 화면 순서) 그때 바로 받기로 바꾼다
function openPending() {
  const repo = pendingRepo();
  if (!repo || $('import-modal') || installing()) return;
  if (hubRoom?.online) {
    store.set('office.pendingRepo', '');
    $('pc-modal')?.remove();
    openImport({ pick: repo, start: true });
  } else if (!$('pc-modal')) openPcModal();
}
// 건물의 GitHub 로그인 — 받은 내 레포 목록을 연결 창에 (실시간 소식 · 2초 확인 · 15분 기억, 어느 길로 와도 같은 모양)
function ghShow(d) {
  gp = { ...gp, list: 'done', repos: d.repos ?? [], me: d.me ?? '', app: d.app ?? '', owner: null, page: 0, filter: '', open: true };
  gpRender?.();
}
// 실시간 소식이 이 화면에 못 와도 — 승인을 기다리는 동안 2초마다 목록이 생겼는지 본다 (10분까지)
function ghWait() {
  const until = Date.now() + 10 * 60_000;
  const poll = async () => {
    if (gp.list !== 'doing' || Date.now() > until) return;
    const res = await api('/github/mylist', {}).catch(() => null);
    if (res?.ok && gp.list === 'doing') return ghShow(await res.json());
    setTimeout(poll, 2000);
  };
  setTimeout(poll, 2000);
}
function ghBack() { // 작은 창이 막혀 이 창에서 GitHub 에 다녀왔다 — 한 번만
  try {
    const v = sessionStorage.getItem('office.ghBack');
    sessionStorage.removeItem('office.ghBack');
    return v === '1';
  } catch { return false; }
}
let imp = null; // { list, note, repos, filter, pick, dir, dirTouched, steps, running, done }

function openImport({ pick = '', dir = '', start = false } = {}) { // start: 받을 레포가 정해져 왔다(받기 링크 · 연결 창) — 목록 없이 바로 받는다
  $('github-modal')?.remove();
  if ($('import-modal')) return;
  const dirTouched = Boolean(dir); // 연결 창에서 폴더 이름을 정해 왔다
  dir ||= pick.split('/')[1] ?? '';
  imp = { list: 'doing', note: '레포 목록을 불러오는 중 · 처음이면 GitHub 로그인 창이 떠요', repos: [], me: '', owner: null, page: 0, filter: '', pick, dir, dirTouched, steps: {}, running: false, done: null };
  const box = el('div', 'gate-modal github-modal import-modal');
  box.id = 'import-modal';
  const { head } = modalHead(box, 'GitHub 에서 받아오기', true);
  box.append(head, el('div', 'gh-body'));
  $('stage-wrap').append(box);
  renderImport();
  if (start && REPO_RE.test(pick) && DIR_RE.test(dir)) { startImport(); return; }
  api('/github/repos', {}).then(async (res) => {
    if (res.ok || !imp) return;
    imp.list = 'failed';
    imp.note = res.status === 404 ? OLD_OFFICE : await res.text().catch(() => '목록을 못 받았어요');
    renderImport();
  }).catch(() => {});
}

function renderImport() {
  const box = $('import-modal');
  if (!box || !imp) return;
  const body = box.querySelector('.gh-body');
  const active = document.activeElement;
  const refocus = active?.tagName === 'INPUT' && box.contains(active) ? { cls: active.className, at: active.selectionStart } : null; // 다시 그려도 치던 칸 그대로
  body.replaceChildren();
  if (imp.running || imp.done || Object.keys(imp.steps).length) { // 받는 중 · 끝 · 막힘
    body.append(el('div', 'gh-where', `${imp.pick} → ${imp.dir}`));
    const list = el('div', 'gh-steps');
    if (imp.running && !Object.keys(imp.steps).length) { // PC 가 첫 단계를 알리기 전
      const row = el('div', 'gh-step doing');
      row.append(el('span', 'gh-mark', '▸'), el('span', 'gh-label', '내 PC 사무실에 받으라고 전하는 중'));
      list.append(row);
    }
    for (const [key, label] of IMPORT_STEPS) {
      const s = imp.steps[key];
      if (!s) continue;
      const row = el('div', `gh-step ${s.state}`);
      row.append(el('span', 'gh-mark', { doing: '▸', done: '✓', failed: '✕' }[s.state] ?? '·'), el('span', 'gh-label', label));
      if (s.note) row.append(el('small', 'gh-sub', s.note));
      list.append(row);
    }
    body.append(list);
    const actions = el('div', 'gh-actions');
    actions.append(ghGuideLink('05-github.html', imp.done ? 'GitHub 안내' : '막혔나요? GitHub 로그인 안내'));
    if (imp.done) {
      body.append(el('div', 'gh-done', `${imp.done.name} 사무실이 켜졌어요${hub ? ' · 위 내 프로젝트 칩에도 생겨요' : ''}`));
      const go = el('button', 'btn main', '그 사무실로 가기');
      go.type = 'button';
      go.onclick = goImported;
      actions.append(go);
    } else if (!imp.running) {
      const back = el('button', 'btn', '다시 고르기');
      back.type = 'button';
      back.onclick = () => { imp.steps = {}; renderImport(); };
      actions.append(back);
    }
    body.append(actions);
    return;
  }
  if (imp.list !== 'done') body.append(el('div', `gh-note${imp.list === 'failed' ? ' gh-bad' : ''}`, imp.note));
  else body.append(repoPicker(imp, renderImport, (r) => { imp.pick = r.full; if (!imp.dirTouched) imp.dir = r.name; renderImport(); }));
  const repoIn = el('input', 'imp-repo-in');
  repoIn.placeholder = '주인/이름 (예: team/app)';
  repoIn.value = imp.pick;
  repoIn.spellcheck = false;
  repoIn.setAttribute('aria-label', '받을 레포');
  repoIn.oninput = () => { imp.pick = repoIn.value.trim(); if (REPO_RE.test(imp.pick) && !imp.dirTouched) imp.dir = imp.pick.split('/')[1]; renderImport(); };
  const dirIn = el('input', 'imp-dir');
  dirIn.placeholder = '폴더 이름';
  dirIn.value = imp.dir;
  dirIn.spellcheck = false;
  dirIn.setAttribute('aria-label', '받을 폴더 이름');
  dirIn.oninput = () => { imp.dir = dirIn.value.trim(); imp.dirTouched = true; renderImport(); };
  const fields = el('div', 'imp-fields');
  fields.append(repoIn, dirIn);
  const okRepo = REPO_RE.test(imp.pick);
  const okDir = DIR_RE.test(imp.dir);
  const hint = !imp.pick ? '위에서 고르거나 주인/이름을 직접 넣어요 · 이 프로젝트 옆에 그 이름의 폴더로 받아요'
    : !okRepo ? '레포는 주인/이름 이에요 (예: team/app)' : !okDir ? '폴더 이름은 영문 · 숫자 · - _ 만' : `옆 폴더 ${imp.dir} 에 받아 새 사무실로 켜요 · 개미(.claude)는 내 템플릿에서`;
  const actions = el('div', 'gh-actions');
  const go = el('button', 'btn main', '받아오기');
  go.type = 'button';
  go.disabled = !okRepo || !okDir;
  go.onclick = startImport;
  actions.append(ghGuideLink('05-github.html', 'GitHub 안내'), go);
  body.append(fields, el('div', 'gh-note', hint), actions);
  if (refocus) {
    const n = body.querySelector(`input.${refocus.cls.split(' ')[0]}`);
    if (n) { n.focus(); if (refocus.at != null) n.setSelectionRange(refocus.at, refocus.at); }
  }
}

async function startImport() {
  if (!imp || imp.running) return;
  imp.running = true;
  imp.steps = {};
  imp.done = null;
  renderImport();
  const res = await api('/github/import', { repo: imp.pick, dir: imp.dir }).catch(() => null);
  if (!res?.ok) {
    imp.running = false;
    imp.steps = { clone: { state: 'failed', note: res?.status === 404 ? OLD_OFFICE : res ? await res.text().catch(() => '못 받았어요') : '건물에 닿지 못했어요' } };
    renderImport();
  }
}

function applyImportEvent(ev) {
  if (imp) {
    if (ev.step === 'list') {
      imp.list = ev.state;
      if (ev.note) imp.note = ev.note;
      if (ev.state === 'done') { imp.repos = ev.repos ?? []; imp.me = ev.me ?? ''; }
    } else {
      imp.steps[ev.step] = { state: ev.state, note: ev.note };
      if (ev.done) { imp.done = { id: ev.id, name: ev.name, url: ev.url }; imp.running = false; }
      if (ev.state === 'failed') imp.running = false;
    }
  }
  if ($('import-modal')) renderImport();
  else if (ev.done) addMessage({ type: 'system', text: `${ev.name} 사무실을 받아 켰어요${hub ? ' · 내 프로젝트 칩에서 들어가세요' : ` · ${ev.url ?? ''}`}` });
  else if (ev.state === 'failed' && ev.step !== 'list') addMessage({ type: 'system', text: `받아오기가 막혔어요 · ${ev.note ?? ''}` });
}

function goImported() {
  const d = imp?.done;
  if (!d) return;
  if (!hub) { if (d.url) window.open(d.url, '_blank', 'noopener'); return; }
  if (!myProjects.some((p) => p.id === d.id && p.online)) { addMessage({ type: 'system', text: '새 사무실이 건물에 붙는 중이에요 · 잠시 뒤 위 칩에서 눌러 주세요' }); return; }
  $('import-modal')?.remove();
  pickProject(d.id);
}

// ── 팀원 초대 (레포 협업자) ─────────────────────────────
// 기획자 같은 팀원을 이 프로젝트 레포의 협업자로 — 레포 단위라 그 레포에만 권한이 생긴다. GitHub 가 초대 메일을 보내고, 수락하면
// 그 사람이 건물 '내 PC 연결' 의 GitHub 레포 칸으로 받아간다. 진행은 'ghteam' 이벤트로
const ROLE_NAME = { admin: '관리자', maintain: '관리', write: '쓰기', push: '쓰기', triage: '분류', read: '읽기', pull: '읽기' };
let team = null; // { list, note, collabs, invites, members, name, perm, sending, result }

function openTeam() {
  $('github-modal')?.remove();
  if ($('team-modal')) return;
  team = { list: 'doing', note: '팀원 목록을 불러오는 중', collabs: [], invites: [], members: [], name: '', perm: 'push', sending: '', result: null };
  const box = el('div', 'gate-modal github-modal team-modal');
  box.id = 'team-modal';
  const { head } = modalHead(box, '팀원 추가', true);
  box.append(head, el('div', 'gh-body'));
  $('stage-wrap').append(box);
  renderTeam();
  api('/github/team', {}).then(async (res) => {
    if (res.ok || !team) return;
    team.list = 'failed';
    team.note = res.status === 404 ? OLD_OFFICE : await res.text().catch(() => '목록을 못 받았어요');
    renderTeam();
  }).catch(() => {});
}

function renderTeam() {
  const box = $('team-modal');
  if (!box || !team) return;
  const body = box.querySelector('.gh-body');
  const active = document.activeElement;
  const refocus = active?.tagName === 'INPUT' && box.contains(active) ? active.selectionStart : null;
  body.replaceChildren();
  const repo = github?.repoUrl?.replace('https://github.com/', '') ?? '';
  body.append(el('div', 'gh-where', `저장소 · ${repo} · 이 레포에만 권한이 생겨요`));
  if (team.list !== 'done') body.append(el('div', `gh-note${team.list === 'failed' ? ' gh-bad' : ''}`, team.note));
  else {
    const list = el('div', 'gh-steps team-list');
    for (const u of team.collabs) {
      const row = el('div', 'gh-step done');
      row.append(el('span', 'gh-label', u.login), el('small', 'gh-sub', ROLE_NAME[u.role] ?? u.role));
      list.append(row);
    }
    for (const u of team.invites) {
      const row = el('div', 'gh-step doing');
      row.append(el('span', 'gh-label', u.login), el('small', 'gh-sub', `초대 보냄 · 수락 기다리는 중 (${ROLE_NAME[u.role] ?? u.role})`));
      list.append(row);
    }
    body.append(list);
    // 레포 주인 조직의 멤버 중 아직 권한이 없는 사람 — 누르면 바로 추가 (수락 없음)
    const has = new Set([...team.collabs, ...team.invites].map((u) => u.login.toLowerCase()));
    const free = team.members.filter((m) => !has.has(m.toLowerCase()));
    if (free.length) {
      body.append(el('div', 'team-sec', `${repo.split('/')[0]} 조직 멤버 · 누르면 바로 추가돼요 (수락 없음)`));
      const mlist = el('div', 'team-members');
      for (const m of free) {
        const b = el('button', 'btn team-add', team.sending === m ? `${m} 추가하는 중…` : `＋ ${m}`);
        b.type = 'button';
        b.disabled = Boolean(team.sending);
        b.onclick = () => sendInvite(m);
        mlist.append(b);
      }
      body.append(mlist);
    }
    body.append(el('div', 'team-sec', team.members.length ? '조직 밖 사람 · 아이디로 초대 (본인이 수락해야 해요)' : '팀원 GitHub 아이디로 추가'));
  }
  const fields = el('div', 'imp-fields team-fields');
  const name = el('input', 'team-name');
  name.placeholder = 'GitHub 아이디';
  name.value = team.name;
  name.spellcheck = false;
  name.autocomplete = 'off';
  name.setAttribute('aria-label', '추가할 GitHub 아이디');
  name.oninput = () => { team.name = name.value.trim(); renderTeam(); };
  name.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendInvite(); } };
  const perm = dropdown([
    { value: 'push', label: '쓰기', short: '올리기까지', sub: '받아오기 · 올리기 둘 다' },
    { value: 'pull', label: '읽기', short: '받기만', sub: '받아오기만 (올리기는 안 돼요)' },
  ], team.perm, (v) => { team.perm = v; }, '권한');
  fields.append(name, perm);
  const ok = /^@?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(team.name);
  body.append(fields);
  if (team.result) body.append(el('div', `gh-note${team.result.ok ? ' gh-good' : ' gh-bad'}`, team.result.note));
  const origin = hub ? location.origin : team.hub; // 받기 링크는 건물 주소로 (이 PC 에서 바로 보고 있으면 건물 연결 주소)
  if (origin && repo) { // 추가한 팀원에게 보내면, 열었을 때 연결 창에 레포가 채워져 있다
    const link = `${origin}/?repo=${repo}`;
    const row = el('div', 'team-link');
    row.append(el('span', 'team-link-text', link), copyBtn(link, 'btn team-copy', '받기 링크 복사'));
    body.append(el('div', 'team-sec', '받기 링크 · 추가한 팀원에게 보내면, 열었을 때 연결 창에 레포가 채워져 있어요'), row);
  } else if (!team.result) body.append(el('div', 'gh-note', `추가된 팀원은 건물 '내 PC 연결' 의 GitHub 레포 칸에 ${repo} 를 넣어 받아가요`));
  const actions = el('div', 'gh-actions');
  const go = el('button', 'btn main', team.sending && team.sending === team.name ? '추가하는 중…' : '추가');
  go.type = 'button';
  go.disabled = Boolean(team.sending) || !ok;
  go.onclick = () => sendInvite();
  actions.append(ghGuideLink('05-github.html', 'GitHub 안내'), go);
  body.append(actions);
  if (refocus != null) { const n = body.querySelector('input.team-name'); n.focus(); n.setSelectionRange(refocus, refocus); }
}

async function sendInvite(login = team?.name) { // login: 조직 멤버 단추 — 없으면 아이디 칸
  if (!team || team.sending || !login) return;
  team.sending = login;
  team.result = null;
  renderTeam();
  const res = await api('/github/team', { username: login, permission: team.perm });
  if (!res.ok) {
    team.sending = '';
    team.result = { ok: false, note: res.status === 404 ? OLD_OFFICE : await res.text().catch(() => '추가하지 못했어요') };
    renderTeam();
  }
}

function applyTeamEvent(ev) {
  if (!team) return;
  if (ev.step === 'invite' && ev.state !== 'doing') {
    if (ev.state === 'done' && team.sending === team.name) team.name = '';
    team.sending = '';
    team.result = { ok: ev.state === 'done', note: ev.note };
  }
  if (ev.step === 'list') {
    team.list = ev.state;
    if (ev.note) team.note = ev.note;
    if (ev.state === 'done') { team.collabs = ev.collabs ?? []; team.invites = ev.invites ?? []; team.members = ev.members ?? []; team.hub = ev.hub ?? ''; }
    if (ev.state === 'failed') team.sending = '';
  }
  renderTeam();
}

// 작은 메뉴(전화 · 설정)를 방향키로 — 위아래(W · S 도)로 고르고 Enter 로 누른다. 메뉴에 있는 동안 방향키는 걷지 않는다
function menuKeys(menu) {
  menu.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, KeyS: 1, KeyD: 1, ArrowUp: -1, ArrowLeft: -1, KeyW: -1, KeyA: -1 }[e.code];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const btns = [...menu.querySelectorAll('button:not(:disabled)')];
    const i = btns.indexOf(document.activeElement);
    const next = i < 0 ? (step > 0 ? 0 : btns.length - 1) : (i + step + btns.length) % btns.length; // 끝에서 넘어가면 처음으로
    btns[next]?.focus();
  });
}

$('scene').addEventListener('click', (e) => {
  const p = worldAt(e);
  const phone = phoneAt(p.x, p.y);
  if (phone) { openPhone(phone); return; }
  if (devMonitorAt(p.x, p.y)) { openDevScreen(); return; } // 대표 자리 모니터 → 만든 화면 (꺼져 있으면 켠다)
  if (docsAt(p.x, p.y)) { openDocs(); return; } // 대표 책상 서류 뭉치 → 기획 산출물
  closePhone();
  const id = personAt(p.x, p.y);
  if (id) openProfile(id);
  else closeProfile();
});
for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', () => showTab(t.dataset.tab));
$('progress-toggle').addEventListener('click', () => setFolded(!$('progress').classList.contains('folded')));
setFolded(store.get('office.progress.folded') === '1' || matchMedia('(max-width: 640px)').matches, false); // 휴대폰은 접힌 한 줄로 시작 (아래 화살표로 펼친다)
// 십자 패드 (손가락 기기) — 가운데에서 손가락이 어느 쪽에 있는지로 걷는 방향(대각선도)을 정해 키보드와 같은 keys 에 넣는다. 떼면 멈춘다
{
  const cross = $('pad-cross');
  const DIRS = ['up', 'down', 'left', 'right'];
  const hold = (dirs) => {
    for (const d of DIRS) if (dirs.has(d)) keys.add(d); else keys.delete(d);
    for (const node of cross.querySelectorAll('[data-dir]')) node.classList.toggle('on', dirs.has(node.dataset.dir));
  };
  const aim = (e) => {
    const r = cross.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const dead = r.width * 0.12;
    const dirs = new Set();
    if (Math.abs(dx) > dead && Math.abs(dx) > Math.abs(dy) * 0.45) dirs.add(dx > 0 ? 'right' : 'left');
    if (Math.abs(dy) > dead && Math.abs(dy) > Math.abs(dx) * 0.45) dirs.add(dy > 0 ? 'down' : 'up');
    hold(dirs);
  };
  cross.addEventListener('pointerdown', (e) => { e.preventDefault(); cross.setPointerCapture(e.pointerId); aim(e); });
  cross.addEventListener('pointermove', (e) => { if (cross.hasPointerCapture(e.pointerId)) aim(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) cross.addEventListener(t, () => hold(new Set()));
  $('pad-act').addEventListener('pointerdown', (e) => { e.preventDefault(); act(false); });
  $('pad').addEventListener('contextmenu', (e) => e.preventDefault()); // 길게 눌러도 메뉴가 뜨지 않게
}
$('admin-toggle').addEventListener('click', () => setAdminFolded(!$('admin-panel').classList.contains('folded')));
$('admin-members').addEventListener('click', () => openMembers());
setAdminFolded(store.get('office.admin.folded') === '1');
$('settings-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleSettings(); });
document.addEventListener('click', (e) => { if (!e.target.closest?.('#settings-menu')) closeSettings(); });

// 커스텀 호버 말풍선 — 브라우저 기본 툴팁(title)은 쓰지 않는다. 화면 어디서든 title 이 붙는 순간 data-tip 으로 옮겨(기본 툴팁이 안 뜨게)
// 우리 말풍선으로 띄운다 — 코드 곳곳의 title 을 하나씩 고치지 않아도, 앞으로 새로 붙는 title 도 저절로. 아래 공간이 없으면 위로 뜬다
let tipEl = null;
let tipFor = null;
function showTip(target) {
  const text = target.dataset.tip;
  if (!text) return;
  if (!tipEl) { tipEl = el('div', 'tip'); tipEl.hidden = true; document.body.append(tipEl); }
  tipFor = target;
  const [title, ...rest] = text.split('\n'); // 여러 줄이면 첫 줄은 굵은 제목, 나머지는 설명 (사용량 카드와 같은 모양)
  if (rest.length) tipEl.replaceChildren(el('div', 'tip-title', title), el('div', 'tip-sub', rest.join('\n')));
  else tipEl.textContent = text;
  tipEl.hidden = false;
  placeTip(target);
}
// 캔버스(사무실 화면) 위의 말풍선은 마우스를 따라간다 — 캔버스 전체의 가운데가 아니라 가리킨 물건 옆에
let mouseAt = { x: 0, y: 0 };
function placeTip(target) {
  const r = target.tagName === 'CANVAS'
    ? { left: mouseAt.x, width: 0, top: mouseAt.y - 8, bottom: mouseAt.y + 18 }
    : target.getBoundingClientRect();
  const tr = tipEl.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left + r.width / 2 - tr.width / 2, window.innerWidth - tr.width - 8));
  const below = r.bottom + 6 + tr.height <= window.innerHeight - 4;
  tipEl.style.left = `${Math.round(left)}px`;
  tipEl.style.top = `${Math.round(below ? r.bottom + 6 : r.top - tr.height - 6)}px`;
}
document.addEventListener('mousemove', (e) => {
  mouseAt = { x: e.clientX, y: e.clientY };
  if (tipFor?.tagName === 'CANVAS' && tipEl && !tipEl.hidden) placeTip(tipFor);
}, { passive: true });
const hideTip = () => { tipFor = null; if (tipEl) tipEl.hidden = true; };
const setTip = (n, text) => { if ((n.dataset.tip ?? '') !== (text ?? '')) n.title = text ?? ''; }; // 자주 다시 그리는 곳 — 글이 바뀔 때만
const tipFromTitle = (n) => { // 기본 툴팁 → 우리 말풍선. 아이콘만 있는 단추는 읽어 주는 이름(aria-label)으로도 남긴다
  const v = n.getAttribute('title');
  n.removeAttribute('title');
  if (!v) { // 글을 비웠다 (캔버스에서 그 물건을 벗어났다) — 말풍선도 내린다
    delete n.dataset.tip;
    if (tipFor === n) hideTip();
    return;
  }
  n.dataset.tip = v;
  if (n.tagName !== 'CANVAS' && !n.hasAttribute('aria-label') && !n.textContent.trim()) n.setAttribute('aria-label', v);
  if (tipFor === n || n.matches(':hover')) showTip(n); // 떠 있는 중에 글이 바뀌었다 · 마우스가 올라가 있는 동안 생겼다(캔버스)
};
new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === 'attributes') { if (m.target.hasAttribute?.('title')) tipFromTitle(m.target); continue; }
    for (const n of m.addedNodes) {
      if (n.nodeType !== 1 || n.closest?.('svg')) continue;
      if (n.hasAttribute('title')) tipFromTitle(n);
      for (const c of n.querySelectorAll('[title]')) if (!c.closest('svg')) tipFromTitle(c);
    }
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
for (const n of document.body.querySelectorAll('[title]')) if (!n.closest('svg')) tipFromTitle(n);
document.addEventListener('mouseover', (e) => { const t = e.target.closest?.('[data-tip]'); if (t && t !== tipFor) showTip(t); });
document.addEventListener('mouseout', (e) => { const t = e.target.closest?.('[data-tip]'); if (t && !t.contains(e.relatedTarget)) hideTip(); });
document.addEventListener('focusin', (e) => { const t = e.target.closest?.('[data-tip]'); if (t) showTip(t); });
document.addEventListener('focusout', hideTip);
document.addEventListener('pointerdown', hideTip, true); // 누르면 숨긴다 (메뉴 · 창이 뜰 때 걸리적거리지 않게)
window.addEventListener('scroll', hideTip, true);
setInterval(sendPresence, 150);
clearSteps();

new ResizeObserver(() => resize()).observe($('stage-wrap'));
connect();
requestAnimationFrame(loop);
setInterval(() => {
  const now = performance.now();
  if (now - last > 250) frame(now); // 탭이 숨겨졌을 때
}, 250);
setInterval(restTick, 5000);
setInterval(leadTick, 25_000);
setInterval(tickClock, 1000);
setInterval(() => { if (!$('stats').hidden) renderStats(); }, 3000);
tickClock();

// 시험용 손잡이 — 주소에 ?debug 가 있을 때만. 콘솔에서 officeDebug.place(1, 430, 170) 처럼 나를 옮기고 officeDebug.target() 으로 E 대상을 본다
if (new URLSearchParams(location.search).has('debug')) {
  window.officeDebug = {
    player,
    place(floor, x, y) { player.seated = false; player.using = null; player.floor = floor; player.x = x; player.y = y; showFloor(floor); buildPlayerTags(); updateHint(); },
    target() { updateHint(); const t = player.target; return t && { kind: t.kind, label: t.s?.label, x: t.s?.x, y: t.s?.y, id: t.id, door: t.door?.name }; },
    press() { act(false); return { using: player.using?.s?.label ?? null, floor: player.floor, x: Math.round(player.x), y: Math.round(player.y) }; },
    trip(from, to) { const legs = planTrip(from, to); return legs && legs.map((l) => `${floorName(l.floor)}:${l.path.length}`); },
    report(id) { deliverReport(id); return errands.get(id)?.kind ?? null; }, // 보고하러 가는 모습 보기
    tee(floor = 1) { return puttZone(floor); }, // 퍼팅을 시작하는 자리
  };
}
