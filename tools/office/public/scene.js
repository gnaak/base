// 위에서 내려다본 사무실 한 층. 맨 위는 한 사람씩 쓰는 유리 방(사외이사실), 가운데는 칸막이로 나눈 부서 자리,
// 아래쪽은 벽으로 나눈 방. makeLayout이 자리 · 가구 · 벽 · 계단 · 쉬는 자리를 정하고, drawScene이 그대로 그린다.
// blockers는 지나갈 수 없는 곳이다. rest는 쉬는 직원이 가 있는 자리다.
export const W = 500;
const CUBE_W = 40;
const ROW_H = 72;
const ROOM_H = 128;
const CABIN_H = 112;
const MAX_EXTRA = 60; // 화면이 길어도 방을 이 이상 키우지 않는다
const ROOM_FIXED = { office: 170, meeting: 200, board: 200, archive: 160 };
const ROOM_MIN = { lounge: 164, team: 132 }; // 라운지는 탁구대와 식탁이, 팀 방은 자리 한 줄(또는 탕비 소품)이 들어갈 만큼

const TILE = ['#c9ccd2', '#c3c6cc', '#babdc4'];
const WALL = ['#f4f6f8', '#d9dde3', '#9aa2ae'];

const item = (type, x, y, w, h, block = true, extra = {}) => ({ type, x, y, w, h, block, ...extra });
const overlaps = (a, b, m = 0) => a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;

// aspect: 화면 가로/세로 비율. 남는 세로 공간은 통로와 방이 나눠 가진다.
// org.width 로 층 너비를, 방은 d.w 로 너비를 정할 수 있다 (없으면 기본값)
export function makeLayout(org, floorNo, aspect = 2) {
  const width = org.width ?? W;
  const depts = org.depts.filter((d) => (d.floor ?? 1) === floorNo);
  const crew = (id) => org.staff.filter((s) => s.dept === id);
  const deptOf = (id) => org.depts.find((d) => d.id === id);
  const left = 18;
  const right = width - 18;
  const top = 18;
  const gap = 6;

  // 맨 위 줄: 한 사람씩 쓰는 유리 방
  const cabinCrew = depts.filter((d) => d.cabins).flatMap((d) => crew(d.id).map((s) => ({ s, d })));
  const cabins = [];
  let podTop = top + 16;
  if (cabinCrew.length) {
    const n = cabinCrew.length;
    const cw = Math.floor((right - left - gap * (n - 1)) / n);
    cabinCrew.forEach(({ s, d }, i) => {
      const x = left + i * (cw + gap);
      cabins.push(makeCabin(s, d, x, top, i === n - 1 ? right - x : cw, CABIN_H));
    });
    podTop = top + CABIN_H + 6 + 22;
  }

  // 아래 방 가로 자리
  const roomDepts = depts.filter((v) => v.room);
  const fixedW = (d) => d.w ?? ROOM_FIXED[d.room];
  const fixedSum = roomDepts.reduce((s, d) => s + (fixedW(d) ?? 0), 0);
  const flexCount = roomDepts.filter((d) => !fixedW(d)).length;
  const avail = right - left - gap * Math.max(0, roomDepts.length - 1);
  const flexW = flexCount ? Math.floor((avail - fixedSum) / flexCount) : 0;
  const cols = [];
  let rx = left;
  roomDepts.forEach((d, i) => {
    const w = i === roomDepts.length - 1 ? right - rx : fixedW(d) ?? flexW;
    cols.push({ d, x: rx, w });
    rx += w + gap;
  });

  // 부서 자리. 줄마다 왼쪽부터 채운다. near가 있으면 그 방 문 앞 줄에 앉는다(비서실 → 대표실)
  // strip: 자리 오른쪽에 팀 소품을 둘 너비. 팀 사무실(room 'team')의 members 는 그 방 안에 앉는다
  // org.seating 'island': 팀장(lead)이 왼쪽 끝 세로 책상(ㅣ)에서 팀을 보고, 팀원은 두 줄로 마주 앉는다(=). 윗줄은 아래를 본다(face 'down')
  const island = org.seating === 'island';
  const PAIR_H = 88;
  const rowY = (i) => podTop + i * (island ? PAIR_H + 28 : ROW_H);
  const seat = (people, x, y) => {
    if (!island) return { w: people.length * CUBE_W, h: 44, lead: null, desks: people.map((s, i) => ({ id: s.id, x: x + i * CUBE_W, y })) };
    let lead = people.find((s) => s.lead && !s.human) ?? null;
    let crewIn = people.filter((s) => s !== lead);
    if (!crewIn.length) { crewIn = people; lead = null; }
    const lw = lead ? 60 : 0; // 팀장 책상과 팀 사이에 사람이 설 통로
    const cols = Math.ceil(crewIn.length / 2);
    const desks = crewIn.map((s, i) => (i < cols
      ? { id: s.id, x: x + lw + i * CUBE_W, y, face: 'down' }
      : { id: s.id, x: x + lw + (i - cols) * CUBE_W, y: y + 44, face: 'up' }));
    return { w: lw + cols * CUBE_W, h: PAIR_H, lead: lead && { id: lead.id, x, y, len: PAIR_H }, desks };
  };
  const rows = [[]];
  const pods = [];
  const addPod = (d, people, x, row) => {
    const s = seat(people, x, rowY(row));
    const strip = d.strip ?? 0;
    while (rows.length <= row) rows.push([]);
    rows[row].push({ x, w: s.w + strip });
    pods.push({ id: d.id, name: d.name, color: d.shirt, theme: d.theme, strip, x, y: rowY(row), w: s.w, h: s.h, row, lead: s.lead, desks: s.desks });
  };
  let row = 0;
  let px = 30;
  const members = new Set(depts.flatMap((v) => (v.room === 'team' ? v.members ?? [] : [])));
  const plain = (v) => !v.room && !v.cabins && !v.outside && !members.has(v.id); // outside: 건물 밖 사람(경비 · 청소)
  for (const d of depts.filter((v) => plain(v) && !v.near)) {
    const people = crew(d.id);
    const w = seat(people, 0, 0).w + (d.strip ?? 0);
    if (px > 30 && px + w > right - 12) { row += 1; px = 30; }
    addPod(d, people, px, row);
    px += w + 20;
  }
  let executive = false;
  for (const d of depts.filter((v) => plain(v) && v.near)) {
    const people = crew(d.id);
    const w = seat(people, 0, 0).w;
    const near = cols.find((c) => c.d.id === d.near);
    const x = near ? Math.max(30, Math.min(right - 12 - w, Math.round(near.x + near.w / 2 - w / 2))) : 30;
    const last = rows.length - 1;
    const free = !rows[last].some((s) => x < s.x + s.w + 16 && x + w + 16 > s.x);
    addPod(d, people, x, free ? last : last + 1);
    executive = true;
  }
  const lastRow = rows.length - 1;
  const naturalWall = (pods.length ? rowY(lastRow) + (island ? PAIR_H : 44) : podTop) + 30;
  const minH = Math.max(ROOM_H, ...cols.map((c) => ROOM_MIN[c.d.room] ?? 0));
  const extra = Math.min(MAX_EXTRA, Math.max(0, Math.round(width / aspect) - (naturalWall + 6 + minH + 18)));
  const wallY = naturalWall + Math.round(extra * 0.15);
  const roomY = wallY + 6;
  const roomH = minH + extra - Math.round(extra * 0.15);
  // 서버 랙은 개발팀 줄 오른쪽 구석이 넓으면 거기, 아니면 탕비실 구석
  const rowEnd = (ri) => pods.filter((v) => v.row === ri).sort((a, b) => a.x - b.x).at(-1);
  const roomAfter = (pod) => (pod ? right - (pod.x + pod.w + pod.strip) : 0);
  // 화장실: 둘째 줄부터 마지막 줄까지 오른쪽 끝이 넓으면 거기 — 위는 남자(문은 위 벽), 아래는 여자(문은 아래 벽).
  // 그 구석을 쓰니 서버 랙은 탕비실로 간다
  const WC_W = 72;
  const wcMin = rows.length > 1 ? Math.max(...rows.slice(1).map((_, i) => { const e = rowEnd(i + 1); return e ? e.x + e.w + e.strip : right; })) + 24 : right;
  const wcTop = rowY(1) - 14;
  const wc = !island && !executive && right - wcMin >= WC_W ? { x: right - WC_W, y: wcTop, w: WC_W, h: rowY(lastRow) + 52 - wcTop } : null;
  if (wc) wc.mid = wc.y + Math.round(wc.h / 2) - 3; // 남녀 사이 벽
  const devCorner = wc ? -1 : rows.findIndex((_, ri) => rowEnd(ri)?.theme === 'dev' && roomAfter(rowEnd(ri)) >= 70);
  const racks = devCorner < 0 && pods.some((v) => v.theme === 'dev');
  const bottomRooms = cols.map((c) => makeRoom(c.d, c.x, roomY, c.w, roomH, crew, deptOf, racks));
  for (const r of bottomRooms) if (r.pods) pods.push(...r.pods); // 팀 사무실 안 자리
  const rooms = [...cabins, ...bottomRooms];
  const H = roomY + roomH + 18;
  const L = { W: width, H, top, left, right, wallY, pods, rooms, floorNo, single: org.floors.length === 1, furniture: [], walls: [], windows: [], blockers: [], rest: [], groups: [], doors: [], stalls: [] };

  // 사외이사실 묶음 이름표 (심사부)
  for (const c of cabins) if (!L.groups.some((g) => g.id === c.dept)) L.groups.push({ id: c.dept, name: c.deptName, color: c.color, x: c.x + 4, y: c.y + 4 });

  // 마지막 줄에서 가장 넓게 빈 곳에 소품. 임원층 복도는 비워 둔다(소파는 각자 방에)
  const taken = [...rows[lastRow]].sort((a, b) => a.x - b.x);
  let best = null;
  let cursor = 30;
  for (const s of [...taken, { x: (wc ? wc.x : right) - 8, w: 0 }]) {
    const g = { x0: cursor, x1: s.x - 16 };
    if (!best || g.x1 - g.x0 > best.x1 - best.x0) best = g;
    cursor = s.x + s.w + 16;
  }
  const ay = rowY(lastRow);
  const floorRest = [];
  const fl = (...args) => { const it = item(...args); L.furniture.push(it); return it; };
  // near: 그 자리를 고를 때 재는 곳 (변기는 칸 입구) — 없으면 자리 그대로
  const restAt = (ref, dx, dy, label, pose = 'stand', dir = 'up', near = null) => floorRest.push({ ref, dx, dy, label, pose, dir, near });
  if (best && pods.length && !executive && !island) {
    const ax = best.x0 + 4;
    const room = best.x1 - best.x0;
    if (room > 40) {
      fl('printer', ax + 4, ay + 4, 18, 13);
      if (room > 70) restAt(fl('cooler', ax + 32, ay + 5, 12, 12), 6, 30, '물');
      if (room > 100) restAt(fl('vending', ax + 54, ay + 4, 18, 12), 9, 30, '음료');
      if (room > 100) fl('plant', ax + room - 22, ay + 24, 16, 21);
    }
  }

  // 팀 구역: 칸막이 자리 밑에 팀 색 바닥, 위 벽 장식과 자리 옆 소품 (theme)
  L.zones = [];
  for (const pod of pods.filter((v) => v.theme && v.row >= 0)) {
    const sx = pod.x + pod.w + 2;
    L.zones.push({ x: pod.x - 6, y: pod.y - 16, w: pod.w + pod.strip + 12, h: (pod.h ?? 44) + 22, theme: pod.theme });
    if (pod.theme === 'research') { // 세계 지도
      if (pod.w > 120) fl('worldmap', pod.x + 60, top + 1, Math.min(90, pod.w - 70), 10, false);
    } else if (pod.theme === 'plan') { // 포스트잇 보드
      if (pod.w > 120) fl('postit', pod.x + 60, top + 1, Math.min(110, pod.w - 70), 10, false);
    } else if (pod.theme === 'secretary' && pod.strip) { // 서류함
      fl('filecab', sx + 1, pod.y + 6, 16, 16);
    }
  }
  if (wc) { // 칸은 오른쪽 벽을 따라 세로로(변기는 왼쪽을 본다), 세면대는 왼쪽 벽. 문 쪽에 세면대가 오지 않게 반대 끝에 둔다
    const ix = wc.x + 6;
    for (const [y0, y1, door, sex] of [[wc.y + 6, wc.mid, 'top', 'm'], [wc.mid + 6, wc.y + wc.h, 'bottom', 'w']]) {
      L.zones.push({ x: ix, y: y0, w: right - ix, h: y1 - y0, theme: sex === 'm' ? 'wcm' : 'wcw' });
      const SH = 20; // 칸 높이 — 방마다 세 칸
      const n = Math.max(1, Math.min(3, Math.floor((y1 - y0) / SH)));
      const top = y0 + Math.floor((y1 - y0 - n * SH) / 2);
      for (let i = 0; i < n; i += 1) {
        const sy = top + i * SH;
        if (i > 0) fl('stallH', right - 30, sy - 1, 30, 2);
        const t = fl('toilet', right - 16, sy + 4, 14, 12);
        L.stalls.push({ x: right - 30, y: sy + 1, h: SH - 2, seat: { x: t.x + 7, y: t.y + 6 } }); // 칸 문 — 누가 앉아 있으면 닫힌다 (office.js)
        restAt(t, 7, 6, '화장실', 'sit', 'left', { x: right - 24, y: sy + SH / 2 }); // 변기 위에 앉아 왼쪽(칸 문)을 본다. 고를 땐 칸 입구로 잰다
      }
      const sinkY = door === 'top' ? y1 - 32 : y0 + 4;
      restAt(fl('sink', ix, sinkY, 10, 26), 16, 16, '손 씻기', 'stand', 'left');
      fl('wcsign', ix + 28, door === 'top' ? wc.y - 8 : wc.y + wc.h + 7, 12, 7, false, { sex });
    }
  }

  // 팀 사이 틈: 첫 줄은 화분, 개발팀 사이는 첫 틈에 칸반 보드(나머지 틈은 아래 줄로 가는 길로 비운다).
  // 첫 줄 오른쪽 끝엔 복합기(쉬는 직원이 출력물을 찾으러 온다) · 벽시계
  let boards = 0;
  for (let ri = 0; ri < rows.length; ri += 1) {
    const inRow = pods.filter((v) => v.row === ri).sort((a, b) => a.x - b.x);
    for (let i = 0; i + 1 < inRow.length; i += 1) {
      const a = inRow[i];
      const gx = a.x + a.w + a.strip;
      const gw = inRow[i + 1].x - gx;
      const mid = a.y + Math.round(((a.h ?? 44) - 22) / 2);
      if (gw < 18) continue;
      if (a.theme === 'dev' && inRow[i + 1].theme === 'dev') {
        if (!boards++) fl('kanban', gx + Math.floor((gw - 14) / 2), mid, 14, 22);
      } else if (ri === 0) fl('plant', gx + Math.floor((gw - 16) / 2), mid, 16, 21);
    }
    const end = rowEnd(ri);
    const room = roomAfter(end);
    if (ri === 0 && room >= 28) {
      restAt(fl('copier', right - 26, end.y + 2, 22, 22), 11, 36, '복사');
      fl('clock', right - 22, top + 1, 10, 10, false);
      if (room >= 60) fl('plant', right - 46, end.y + (end.h ?? 44) - 24, 16, 21);
    } else if (ri === devCorner) {
      for (let i = 0; i < 3; i += 1) fl('rack', right - 20 - i * 18, end.y + 4, 16, 26);
    }
  }
  for (const r of rooms) L.furniture.push(...r.furniture);

  // 계단: 층이 하나면 왼쪽 위 입구(외근은 여기로 나간다), 아니면 라운지 구석 · 통로의 빈 곳
  const lounge = rooms.find((r) => r.kind === 'lounge');
  if (L.single) { // 첫 줄 아래 통로의 왼쪽 벽
    L.stairs = { x: left, y: podTop + (island ? PAIR_H + 2 : 46), w: 14, h: 24 };
  } else if (lounge) {
    L.stairs = { x: lounge.x + lounge.w - 38, y: lounge.y + lounge.h - 46, w: 30, h: 40 };
  } else {
    const solid = [...pods.map((p) => ({ x: p.x, y: p.y, w: p.w, h: 44 })), ...L.furniture];
    const options = [
      { x: right - 36, y: wallY - 46, w: 30, h: 40 },
      { x: left + 6, y: wallY - 46, w: 30, h: 40 },
      { x: right - 36, y: podTop - 12, w: 30, h: 40 },
    ];
    L.stairs = options.find((s) => !solid.some((b) => overlaps(s, b, 4))) ?? options[0];
  }

  // 벽. 바깥벽, 사외이사실 유리벽, 아래 방 벽(방마다 위쪽에 문). glass면 유리로 그린다
  const wall = (x, y, w, h, dir, glass = false) => { if (w > 0 && h > 0) L.walls.push({ x, y, w, h, dir, glass }); };
  wall(left - 6, top - 6, right - left + 12, 6, 'h');
  wall(left - 6, H - 18, right - left + 12, 6, 'h');
  wall(left - 6, top - 6, 6, H - top - 6, 'v');
  wall(right, top - 6, 6, H - top - 6, 'v');
  cabins.forEach((c, i) => {
    const bottom = c.y + c.h;
    wall(c.x, bottom, c.door - c.x, 6, 'h', true);
    wall(c.door + c.doorW, bottom, c.x + c.w - c.door - c.doorW, 6, 'h', true);
    if (i < cabins.length - 1) wall(c.x + c.w, c.y, gap, c.h + 6, 'v', true);
  });
  bottomRooms.forEach((r, i) => {
    const x0 = i === 0 ? left : r.x;
    const x1 = i === bottomRooms.length - 1 ? right : r.x + r.w;
    wall(x0, wallY, r.door - x0, 6, 'h', r.glass);
    wall(r.door + r.doorW, wallY, x1 - r.door - r.doorW, 6, 'h', r.glass);
    if (i > 0) wall(r.x - gap, wallY, gap, r.h + 6, 'v', r.glass || bottomRooms[i - 1].glass);
    const named = depts.find((v) => v.id === r.id)?.door;
    if (named) L.doors.push({ x: r.door, y: wallY, w: r.doorW, h: 6, swing: 'down', name: named }); // 방은 문 아래쪽
    if (r.window) { // 바깥으로 난 통창
      L.windows.push({ x: r.x, y: H - 18, w: r.w, h: 6, dir: 'h' });
      if (r.x + r.w >= right) L.windows.push({ x: right, y: r.y, w: 6, h: r.h, dir: 'v' });
    }
  });
  if (!bottomRooms.length) wall(left, wallY, right - left, 6, 'h');
  if (wc) { // 문은 위 · 아래 벽의 왼쪽 끝 (24칸)
    const d0 = wc.x + 6;
    const d1 = wc.x + 30;
    for (const y of [wc.y, wc.y + wc.h]) { wall(wc.x, y, d0 - wc.x, 6, 'h'); wall(d1, y, right - d1, 6, 'h'); }
    wall(wc.x, wc.mid, wc.w, 6, 'h');
    wall(wc.x, wc.y, 6, wc.h + 6, 'v');
    L.doors.push({ x: d0, y: wc.y, w: d1 - d0, h: 6, swing: 'down', name: '남자 화장실' }, { x: d0, y: wc.y + wc.h, w: d1 - d0, h: 6, swing: 'up', name: '여자 화장실' });
  }

  // 지나갈 수 없는 곳
  L.blockers.push(...L.walls);
  for (const pod of pods) {
    for (const d of pod.desks) L.blockers.push({ x: d.x, y: d.face === 'down' ? d.y + 4 : d.y, w: CUBE_W, h: 40 }); // 윗줄은 뒤집힌 칸막이 자리
    if (pod.lead) { // 팀장 세로 책상 · 가운데 의자
      const c = Math.round(pod.lead.len / 2);
      L.blockers.push({ x: pod.lead.x + 17, y: pod.lead.y + 2, w: 19, h: pod.lead.len - 4 }, { x: pod.lead.x, y: pod.lead.y + c - 11, w: 17, h: 22 });
    }
  }
  for (const r of rooms) {
    for (const d of r.desks) {
      if (d.exec && d.dir === 'right') { // 오른쪽을 보는 세로 임원 책상 · 가운데 의자
        const c = Math.round(d.len / 2);
        L.blockers.push({ x: d.x + 17, y: d.y + 2, w: 19, h: d.len - 4 }, { x: d.x, y: d.y + c - 11, w: 17, h: 22 });
      }
      else if (d.exec) L.blockers.push({ x: d.x + 2, y: d.y + 17, w: 44, h: 19 }, { x: d.x + 14, y: d.y, w: 20, h: 17 }); // 임원 책상 · 의자
      else L.blockers.push({ x: d.x + 3, y: d.y + 3, w: 34, h: 31 });
    }
    if (r.table) L.blockers.push({ x: r.table.x - 6, y: r.table.y - 20, w: r.table.w + 12, h: r.table.h + 42 });
    if (r.round) L.blockers.push({ x: r.round.cx - r.round.r - 12, y: r.round.cy - r.round.r - 18, w: r.round.r * 2 + 24, h: r.round.r * 2 + 34 });
  }
  L.blockers.push(...L.furniture.filter((f) => f.block));

  // 쉬는 자리 (x, y는 발 밑 가운데)
  const resolve = (s) => ({ x: s.ref.x + s.dx, y: s.ref.y + s.dy, label: s.label, pose: s.pose, dir: s.dir, pair: s.pair ?? '', owner: s.owner ?? '', near: s.near ?? null });
  L.rest = [...floorRest, ...rooms.flatMap((r) => r.rest)].map(resolve);
  return L;
}

// 사외이사실: 유리 방 하나에 한 사람. 임원 책상은 문 쪽을 보고, 왼쪽 아래에 소파. 문은 오른쪽 아래
function makeCabin(s, d, x, y, w, h) {
  const deskX = x + Math.round(w / 2) - 24;
  const room = {
    id: `${d.id}:${s.id}`, name: '', dept: d.id, deptName: d.name, color: d.shirt, kind: 'cabin', glass: true,
    x, y, w, h, door: x + w - 32, doorW: 24, desks: [{ id: s.id, x: deskX, y: y + 4, exec: true }], seats: [], furniture: [], rest: [],
  };
  const f = (...args) => { const it = item(...args); room.furniture.push(it); return it; };
  f('plant', x + 3, y + 3, 16, 21);
  f('bookshelf', x + w - 18, y + 4, 14, 10);
  f('rug', x + 4, y + h - 52, 50, 48, false);
  f('table', x + 16, y + h - 44, 26, 12);
  const sofa = f('sofa', x + 6, y + h - 22, 44, 16, true, { face: 'up' });
  room.rest.push({ ref: sofa, dx: 22, dy: 16, label: '소파', pose: 'sit', dir: 'up', owner: s.id }); // 자기 방 소파는 그 사람만
  return room;
}

// 문 앞(안쪽)은 비워 둔다. 가구가 걸리면 문 옆으로 민다.
function keepDoorClear(room) {
  const zone = { x: room.door - 10, y: room.y, w: room.doorW + 20, h: 46 };
  for (const it of room.furniture) {
    if (it.type === 'rug' || !it.block || !overlaps(it, zone)) continue;
    const toLeft = zone.x - (it.x + it.w);
    const toRight = zone.x + zone.w - it.x;
    const leftOk = room.x + 4 <= it.x + toLeft - 4;
    it.x = leftOk && -toLeft <= toRight ? it.x + toLeft - 4 : it.x + toRight + 4;
  }
}

function makeRoom(d, x, y, w, h, crew, deptOf, racks = false) {
  const room = {
    id: d.id, name: d.name, kind: d.room, glass: Boolean(d.glass), window: Boolean(d.window), marble: Boolean(d.marble),
    x, y, w, h, door: x + Math.round(w / 2) - 14, doorW: 28, desks: [], seats: [], furniture: [], rest: [],
  };
  const f = (...args) => { const it = item(...args); room.furniture.push(it); return it; };
  const rest = (ref, dx, dy, label, pose = 'stand', dir = 'up', pair = '') => room.rest.push({ ref, dx, dy, label, pose, dir, pair });
  if (d.room === 'office' && d.lux) {
    // 임원실: 등 뒤(왼쪽 벽)와 위쪽 벽에 책장. 왼쪽 끝에 세로로 긴 임원 책상(듀얼 모니터, 위아래 여백이 같다)이 오른쪽을 보고,
    // 그 앞으로 상석 1인 의자 · 긴 테이블과 마주 보는 가죽 소파 두 개(위 · 아래).
    // 문은 위쪽 벽 오른쪽 끝, 문 앞에서 아래로 퍼팅 매트. 직원은 여기서 쉬지 않는다
    room.door = x + w - 34;
    const door = room.door;
    const pad = Math.max(22, Math.round(h * 0.14)); // 위 책장과 책상 사이 틈 — 책상을 길게 해 모니터(가운데) 밑에 서류가 안 겹치게
    const cy = y + Math.round(h / 2); // 책상 가운데 · 상석 · 테이블이 한 줄
    room.desks = crew(d.id).slice(0, 1).map((s) => ({ id: s.id, x: x + 24, y: y + pad, exec: true, dir: 'right', len: h - pad * 2 }));
    const tx = x + 100; // 책상 앞에 설 자리, 그 다음 상석
    const tw = Math.min(150, door - 10 - tx); // 문 앞 통로(keepDoorClear)에 안 걸리게 — 걸리면 위 소파만 밀려 아래 소파와 줄이 어긋난다
    f('rug', x + 70, cy - 40, tw + 38, 80, false, { style: 'persian' });
    f('bookcase_v', x + 2, y + 3, 14, h - 6);
    f('bookcase', x + 44, y + 3, door - 104 - x, 14); // 왼쪽 위 모서리는 방 이름표 자리
    f('trophy', door - 54, y + 3, 40, 14); // 문 앞은 비운다
    const chair = f('armchair', x + 76, cy - 11, 20, 22); // 상석
    const top = f('sofa', tx, cy - 33, tw, 16, true, { tone: 'leather' });
    f('table', tx, cy - 11, tw, 22);
    const bottom = f('sofa', tx, cy + 17, tw, 16, true, { tone: 'leather', face: 'up' });
    // 대표만 앉는 자리 (E) — 상석은 테이블 쪽(오른쪽)을, 소파는 테이블을 본다
    const me = crew(d.id)[0]?.id ?? '';
    room.rest.push(
      { ref: chair, dx: 10, dy: 11, label: '상석', pose: 'sit', dir: 'right', owner: me },
      { ref: top, dx: Math.round(tw / 2), dy: 19, label: '소파', pose: 'sit', dir: 'down', owner: me },
      { ref: bottom, dx: Math.round(tw / 2), dy: 19, label: '소파', pose: 'sit', dir: 'up', owner: me },
    );
    f('putting', door + 4, y + 8, 20, h - 30, false); // 문 앞에서 아래로
    f('golfbag', x + w - 14, y + h - 20, 12, 18); // 오른쪽 아래 구석 (매트 끝 아래)
  } else if (d.room === 'team') {
    // 팀 방: members 팀 자리를 줄로 앉힌다(문은 위 가운데라 첫 줄은 문 앞을 비우고 내려 앉는다). theme 으로 소품
    //   secretary — 팩스 · 파쇄기 · 서류함 · 화분 / pantry — 자판기 · 커피머신 · 정수기(쉬는 자리), 간식 테이블, 넓으면 소파.
    //   racks 면 탕비실 구석에 서버 랙 두 대(불빛은 drawLive)
    room.pods = [];
    const top0 = y + Math.max(48, Math.round((h - 114) / 2));
    const rowAt = (r) => top0 + r * 70;
    let r = 0;
    let px = x + 14;
    for (const id of d.members ?? []) {
      const md = deptOf(id);
      const people = crew(id);
      const pw = people.length * CUBE_W;
      if (px > x + 14 && px + pw > x + w - 52) { r += 1; px = x + 14; }
      room.pods.push({ id, name: md?.name ?? id, color: md?.shirt, x: px, y: rowAt(r), w: pw, row: -1, desks: people.map((s, i) => ({ id: s.id, x: px + i * CUBE_W, y: rowAt(r) })) });
      px += pw + 12;
    }
    if (d.theme === 'secretary') { // 자리 밑 카펫, 위엔 달력 · 금고 · 서류철 선반 · 벽시계, 아래엔 화분 · 팩스(낮은 수납장 위) · 파쇄기 · 서류함
      f('rug', x + 8, y + 40, w - 16, 52, false);
      f('calendar', x + 8, y + 3, 12, 10, false);
      f('safe', x + 6, y + 14, 14, 14);
      f('binders', x + w - 36, y + 16, 30, 10);
      f('plant', x + 4, y + h - 26, 16, 21);
      f('fax', x + 30, y + h - 24, 20, 18);
      f('shredder', x + w - 40, y + h - 20, 12, 14);
      f('filecab', x + w - 22, y + h - 24, 16, 16);
      f('clock', x + w - 18, y + 3, 10, 10, false);
    } else if (d.theme === 'pantry') { // 자판기 · 커피 · 정수기, 간식 테이블(의자 넷), 아래 벽에 소파(넓으면 앞에 탁자)
      const wide = w >= 200;
      rest(f('vending', x + 6, y + 4, 18, 12), 9, 30, '음료');
      rest(f('coffee', x + 26, y + 4, 16, 14), 8, 30, '커피');
      rest(f('cooler', x + w - 30, y + 5, 12, 12), 6, 29, '물');
      const dn = f('dining', x + (wide ? 40 : Math.round(w / 2) - 27), y + (wide ? 52 : 46), 54, 40); // 좁으면 소파와 사이를 띄우려 조금 위로
      rest(dn, 13, 18, '간식', 'sit', 'down');
      rest(dn, 41, 18, '간식', 'sit', 'down');
      rest(dn, 13, 46, '간식', 'sit', 'up');
      rest(dn, 41, 46, '간식', 'sit', 'up');
      f('rug', dn.x - 6, dn.y - 4, 66, 48, false);
      f('fridge', x + w - 16, y + 2, 14, 20);
      f('snacks', x + 2, y + 38, 12, 40); // 왼쪽 벽 간식 선반, 그 아래 분리수거함
      f('bins', x + 2, y + 82, 20, 10);
      f('plant', x + 6, y + h - 26, 16, 21);
      const rx = racks ? 44 : 0; // 서버 랙 자리만큼 소파를 민다
      if (racks) for (const ox of [40, 22]) f('rack', x + w - ox, y + h - 30, 16, 26);
      if (wide) {
        f('table', x + w - 84 - rx, y + h - 46, 40, 14);
        const sofa = f('sofa', x + w - 104 - rx, y + h - 24, 84, 16, true, { face: 'up' });
        rest(sofa, 20, 16, '수다', 'sit', 'up');
        rest(sofa, 62, 16, '수다', 'sit', 'up');
      } else { // 화분과 서버 랙 사이 아래 벽에 소파만
        const sw = Math.min(84, w - 30 - rx);
        const sofa = f('sofa', x + 26, y + h - 24, sw, 16, true, { face: 'up' });
        rest(sofa, Math.round(sw * 0.27), 16, '수다', 'sit', 'up');
        rest(sofa, Math.round(sw * 0.73), 16, '수다', 'sit', 'up');
      }
    }
  } else if (d.room === 'office') {
    room.desks = crew(d.id).map((s, i) => ({ id: s.id, x: x + 22 + i * 52, y: y + 22, partition: false }));
    f('rug', x + 14, y + 16, Math.max(1, room.desks.length) * 52 + 4, 56, false);
    f('bookshelf', x + w - 58, y + 4, 50, 10);
    f('plant', x + w - 22, y + 20, 16, 21);
    const cx = x + Math.round(w * 0.68);
    const sy = y + Math.max(52, Math.round(h * 0.42));
    f('rug', cx - 56, sy - 6, 112, 52, false);
    f('sofa', cx - 46, sy, 92, 16);
    f('table', cx - 22, sy + 22, 44, 16);
    if (d.window) { // 창틀에 난
      f('sill', x, y + h - 12, w, 12);
      for (let ox = x + 10, i = 0; ox < x + w - 14; ox += 30, i += 1) f('orchid', ox, y + h - 18, 12, 16, false, { tone: i % 3 === 1 ? 1 : 0 });
    } else {
      f('plant', x + 6, y + h - 24, 16, 21);
    }
  } else if (d.room === 'meeting') {
    const ids = d.seats ?? [];
    const topCount = Math.ceil(ids.length / 2);
    const tw = topCount * 30 + 16;
    const tx = x + Math.round((w - tw) / 2);
    const ty = y + Math.round(h / 2) - 10;
    room.table = { x: tx, y: ty, w: tw, h: 28 };
    ids.forEach((id, i) => {
      const upper = i < topCount;
      const k = upper ? i : i - topCount;
      room.seats.push({ id, x: tx + 8 + (upper ? 0 : 15) + k * 30, y: upper ? ty - 19 : ty + 25, dir: upper ? 'down' : 'up' });
    });
    f('whiteboard', x + 14, y + 3, 70, 5, false);
    f('plant', x + w - 22, y + h - 24, 16, 21);
  } else if (d.room === 'board') {
    const ids = d.seats ?? crew(d.id).map((s) => s.id);
    const cx = x + Math.round(w / 2);
    const cy = y + Math.round(h / 2) + 4;
    room.round = { cx, cy, r: 24 };
    const topCount = Math.ceil(ids.length / 2);
    ids.forEach((id, i) => {
      const upper = i < topCount;
      const k = upper ? i : i - topCount;
      const n = upper ? topCount : ids.length - topCount;
      room.seats.push({ id, x: cx - Math.round((n * 32) / 2) + k * 32 + 6, y: upper ? cy - 40 : cy + 18, dir: upper ? 'down' : 'up' });
    });
    f('painting', x + Math.round(w / 2) - 15, y + 3, 30, 5, false);
    f('plant', x + 6, y + h - 24, 16, 21);
    f('plant', x + w - 22, y + h - 24, 16, 21);
  } else if (d.room === 'archive') {
    const rows = Math.max(2, Math.floor((h - 70) / 30));
    for (let i = 0; i < rows; i += 1) f('bookshelf', x + 12, y + 50 + i * 30, w - 60, 10);
    f('printer', x + w - 34, y + 16, 18, 13);
    f('plant', x + w - 24, y + h - 24, 16, 21);
  } else {
    // 라운지: 위 왼쪽 TV와 빈백, 위 오른쪽 커피와 정수기, 아래 오락기와 소파. 넓으면 탁구대와 식탁.
    f('tv', x + 20, y + 2, 44, 8);
    rest(f('beanbag', x + 18, y + 22, 16, 13, true, { tone: 0 }), 8, 16, 'TV', 'sit', 'up');
    rest(f('beanbag', x + 46, y + 22, 16, 13, true, { tone: 1 }), 8, 16, 'TV', 'sit', 'up');
    const bar = f('counter', x + w - 100, y + 4, 56, 14);
    rest(bar, 10, 32, '커피');
    rest(bar, 32, 32, '커피');
    rest(f('cooler', x + w - 34, y + 5, 12, 12), 6, 30, '물');
    f('plant', x + 6, y + Math.round(h * 0.3), 16, 21);
    rest(f('arcade', x + 8, y + h - 52, 16, 18, true, { tone: 0 }), 8, 30, '게임');
    rest(f('arcade', x + 30, y + h - 52, 16, 18, true, { tone: 1 }), 8, 30, '게임');
    const sofa = f('sofa', x + 62, y + h - 24, 84, 16, true, { face: 'up' });
    f('table', x + 80, y + h - 46, 40, 14);
    rest(sofa, 20, 16, '수다', 'sit', 'up');
    rest(sofa, 62, 16, '수다', 'sit', 'up');
    if (h >= 150) {
      const pp = f('pingpong', x + 40, y + Math.round(h * 0.42), 48, 26);
      rest(pp, -8, 20, '탁구', 'stand', 'right', 'pp');
      rest(pp, 56, 20, '탁구', 'stand', 'left', 'pp');
      const dn = f('dining', x + w - 112, y + Math.round(h * 0.38), 54, 40);
      rest(dn, 13, 18, '간식', 'sit', 'down');
      rest(dn, 41, 18, '간식', 'sit', 'down');
      rest(dn, 13, 46, '간식', 'sit', 'up');
      rest(dn, 41, 46, '간식', 'sit', 'up');
      rest(f('vending', x + w - 30, y + Math.round(h * 0.4), 18, 12), 9, 30, '음료');
    } else {
      rest(f('vending', x + w - 30, y + 44, 18, 12), 9, 30, '음료');
    }
  }
  if (!room.table && !room.round) keepDoorClear(room);
  return room;
}

// ── 소품 (위에서 본 모습) ─────────────────────────
function plant(p, x, y) {
  p('#9e4f2a', x + 3, y + 13, 10, 8); p('#c0663a', x + 4, y + 13, 8, 6);
  p('#2f7a3f', x + 1, y + 2, 14, 13); p('#3f8f4f', x + 2, y + 1, 12, 12); p('#4f9f5c', x + 4, y + 2, 4, 3); p('#5cb06b', x + 9, y + 4, 3, 2); p('#4f9f5c', x + 3, y + 8, 3, 2);
}
function rug(p, x, y, w, h) { p('#c8b08f', x, y, w, h); p('#d9c3a5', x + 2, y + 2, w - 4, h - 4); }
// 페르시안 러그: 붉은 바탕, 금색 테두리, 남색 안쪽, 가운데 메달리온, 양끝 술
function persian(p, x, y, w, h) {
  p('#6e1f1f', x, y, w, h); p('#c9a227', x + 2, y + 2, w - 4, h - 4); p('#8e2a2a', x + 3, y + 3, w - 6, h - 6);
  for (let tx = x + 5; tx < x + w - 6; tx += 6) { p('#c9a227', tx, y + 4, 2, 1); p('#c9a227', tx + 3, y + h - 5, 2, 1); }
  p('#1f2f4f', x + 8, y + 8, w - 16, h - 16); p('#8e2a2a', x + 10, y + 10, w - 20, h - 20);
  const cx = x + Math.floor(w / 2);
  const cy = y + Math.floor(h / 2);
  p('#c9a227', cx - 10, cy - 3, 20, 6); p('#c9a227', cx - 3, cy - 9, 6, 18); p('#1f2f4f', cx - 6, cy - 2, 12, 4); p('#1f2f4f', cx - 2, cy - 6, 4, 12); p('#e8d8a8', cx - 1, cy - 1, 2, 2);
  for (const [qx, qy] of [[x + 14, y + 13], [x + w - 18, y + 13], [x + 14, y + h - 17], [x + w - 18, y + h - 17]]) { p('#c9a227', qx, qy, 4, 4); p('#1f2f4f', qx + 1, qy + 1, 2, 2); }
  for (let ty = y + 1; ty < y + h - 1; ty += 3) { p('#e8dcc4', x - 2, ty, 2, 1); p('#e8dcc4', x + w, ty, 2, 1); }
}
// 책장 벽: 짙은 호두나무 두 칸에 책, 아래에 금색 몰딩
function bookcase(p, x, y, w) {
  p('#2e2019', x, y, w, 14); p('#4a3427', x + 1, y + 1, w - 2, 12);
  const colors = ['#7b2d26', '#1f4e5f', '#c9a227', '#2f4f3a', '#5b3a6b', '#8c5a2b', '#d8cfc0', '#3d5a80'];
  for (const [row, ry] of [[0, y + 2], [1, y + 8]]) {
    for (let i = 0, bx = x + 2; bx < x + w - 3; i += 1) {
      const bw = (i + row) % 4 === 0 ? 3 : 2;
      p(colors[(i * 5 + row * 3) % colors.length], bx, ry + ((i + row) % 3 === 0 ? 1 : 0), bw, (i + row) % 3 === 0 ? 4 : 5);
      bx += bw + ((i * 7 + row) % 6 === 0 ? 2 : 0);
    }
    p('#2e2019', x + 1, ry + 5, w - 2, 1);
  }
  p('#c9a227', x, y + 13, w, 1);
}
// 세로 책장(벽 하나를 채운다): 두 줄로 꽂힌 책, 방 쪽 가장자리에 금색 몰딩
function bookcaseTall(p, x, y, w, h) {
  p('#2e2019', x, y, w, h); p('#4a3427', x + 1, y + 1, w - 2, h - 2);
  const colors = ['#7b2d26', '#1f4e5f', '#c9a227', '#2f4f3a', '#5b3a6b', '#8c5a2b', '#d8cfc0', '#3d5a80'];
  for (const [col, cx] of [[0, x + 1], [1, x + 7]]) {
    for (let i = 0, by = y + 2; by < y + h - 3; i += 1) {
      const bh = (i + col) % 4 === 0 ? 3 : 2;
      const short = (i + col) % 3 === 0;
      p(colors[(i * 5 + col * 3) % colors.length], cx + (short ? 1 : 0), by, short ? 4 : 5, bh);
      by += bh + ((i * 7 + col) % 6 === 0 ? 2 : 0);
    }
  }
  p('#2e2019', x + 6, y + 1, 1, h - 2);
  p('#c9a227', x + w - 1, y, 1, h);
}
// 트로피 장식장: 유리 안에 금 · 은 트로피
function trophy(p, x, y, w) {
  p('#2e2019', x, y, w, 14); p('#c4e6f6', x + 2, y + 2, w - 4, 10); p('#eef9ff', x + 2, y + 2, w - 4, 1);
  for (let i = 0, tx = x + 4; tx < x + w - 7; i += 1, tx += 9) {
    const [c, s] = i % 3 === 1 ? ['#c0c6cf', '#8f97a3'] : ['#e0b33a', '#a37a14'];
    p(c, tx, y + 4, 5, 3); p(c, tx + 2, y + 7, 1, 2); p(s, tx + 1, y + 9, 3, 2);
  }
  p('#c9a227', x, y, w, 1); p('#c9a227', x, y + 13, w, 1);
}
// 지구본: 나무 받침에 파란 공
function globe(p, x, y) {
  p('#5e4433', x + 3, y + 11, 8, 3); p('#c9a227', x + 1, y + 2, 1, 8);
  p('#2f5f9e', x + 3, y + 1, 8, 10); p('#2f5f9e', x + 2, y + 3, 10, 6); p('#3d6fb5', x + 4, y + 2, 6, 8);
  p('#3f8f4f', x + 4, y + 3, 3, 3); p('#3f8f4f', x + 8, y + 6, 3, 2); p('#5cb06b', x + 5, y + 7, 2, 2); p('#ffffff', x + 4, y + 2, 1, 1);
}
// 퍼팅 매트: 잔디 줄무늬, 왼쪽 공 세 개, 오른쪽 홀과 깃발
function putting(p, x, y, w, h) {
  p('#1f5e34', x, y, w, h); p('#2f7f46', x + 1, y + 1, w - 2, h - 2);
  for (let tx = x + 4; tx < x + w - 6; tx += 12) p('#38904f', tx, y + 1, 6, h - 2);
  for (let tx = x + 30; tx < x + w - 24; tx += 20) p('#cfe8d6', tx, y + Math.floor(h / 2), 1, 1);
  const hx = x + w - 14;
  const hy = y + Math.floor(h / 2) - 1;
  p('#0d2416', hx, hy, 4, 3); p('#f4f4f5', hx + 1, hy - 10, 1, 11); p('#d33a2c', hx + 2, hy - 10, 5, 3); p('#a8261b', hx + 2, hy - 8, 5, 1);
  for (const [bx, by] of [[x + 6, y + 4], [x + 10, y + 9], [x + 14, y + 5]]) { p('#ffffff', bx, by, 2, 2); p('#d0d4da', bx + 1, by + 1, 1, 1); }
  p('#5e4433', x + 20, y + 2, 1, h - 4); p('#b9bec7', x + 20, y + h - 4, 3, 2); // 세워 둔 퍼터
}
// 골프백: 남색 가방에 금색 띠, 위로 클럽 머리
function golfbag(p, x, y) {
  p('#15171d', x, y + 3, 12, 15); p('#2f3a52', x + 1, y + 4, 10, 13); p('#c9a227', x + 1, y + 10, 10, 1); p('#4f6187', x + 2, y + 5, 3, 10);
  p('#d0d4da', x + 1, y, 3, 3); p('#b9bec7', x + 5, y - 1, 3, 3); p('#d0d4da', x + 8, y, 3, 3); p('#1f2430', x + 4, y + 2, 1, 2);
}
// 상석 1인 가죽 의자 20×22 — 오른쪽(테이블)을 본다, 등받이가 왼쪽
function armchair(p, x, y) {
  p('#3e2416', x, y, 20, 22); p('#5a3420', x, y, 6, 22); p('#5a3420', x, y, 20, 4); p('#5a3420', x, y + 18, 20, 4);
  p('#8a5634', x + 6, y + 4, 12, 14); p('#6e4128', x + 6, y + 10, 12, 1); p('#9c6640', x + 7, y + 5, 10, 1);
  for (const by of [y + 5, y + 10, y + 15]) p('#c9a227', x + 2, by, 1, 1);
}
// 세로 퍼팅 매트: 위(문 쪽)에 공 세 개와 퍼터, 아래에 홀과 깃발
function puttingTall(p, x, y, w, h) {
  p('#1f5e34', x, y, w, h); p('#2f7f46', x + 1, y + 1, w - 2, h - 2);
  for (let ty = y + 4; ty < y + h - 6; ty += 12) p('#38904f', x + 1, ty, w - 2, 6);
  for (let ty = y + 30; ty < y + h - 24; ty += 20) p('#cfe8d6', x + Math.floor(w / 2), ty, 1, 1);
  const hx = x + Math.floor(w / 2) - 2;
  const hy = y + h - 14;
  p('#0d2416', hx, hy, 4, 3); p('#f4f4f5', hx + 2, hy - 10, 1, 11); p('#d33a2c', hx + 3, hy - 10, 5, 3); p('#a8261b', hx + 3, hy - 8, 5, 1);
  for (const [bx, by] of [[x + 4, y + 5], [x + 10, y + 9], [x + 6, y + 13]]) { p('#ffffff', bx, by, 2, 2); p('#d0d4da', bx + 1, by + 1, 1, 1); }
  p('#5e4433', x + 2, y + 20, w - 4, 1); p('#b9bec7', x + w - 4, y + 19, 2, 3); // 눕혀 둔 퍼터
}
// 세계 지도 (위 벽 장식): 바다 · 대륙 · 핀
function worldmap(p, x, y, w, h) {
  p('#5e4433', x, y, w, h); p('#8fc1e3', x + 1, y + 1, w - 2, h - 2);
  const land = '#7fb069';
  p(land, x + Math.round(w * 0.08), y + 2, Math.round(w * 0.18), 4); p(land, x + Math.round(w * 0.14), y + 5, Math.round(w * 0.08), 3);
  p(land, x + Math.round(w * 0.42), y + 2, Math.round(w * 0.12), 3); p(land, x + Math.round(w * 0.45), y + 4, Math.round(w * 0.08), 4);
  p(land, x + Math.round(w * 0.6), y + 2, Math.round(w * 0.26), 4); p(land, x + Math.round(w * 0.78), y + 6, Math.round(w * 0.08), 2);
  for (const fx of [0.2, 0.5, 0.7, 0.83]) p('#d33a2c', x + Math.round(w * fx), y + 3, 1, 2);
}
// 포스트잇 보드 (위 벽 장식)
function postit(p, x, y, w, h) {
  p('#9aa1ab', x, y, w, h); p('#fbfbfb', x + 1, y + 1, w - 2, h - 2);
  const colors = ['#ffe066', '#ff9fb2', '#9be7a6', '#8fd3ff', '#ffc078'];
  for (let i = 0, nx = x + 3; nx < x + w - 6; i += 1, nx += 7) p(colors[i % colors.length], nx, y + 2 + (i % 2) * 3, 5, 4);
  p('#3d5a80', x + 4, y + h - 2, Math.round(w * 0.4), 1);
}
// 서류함 (위에서 본 서랍)
function filecab(p, x, y) {
  p('#7f8794', x, y, 16, 16); p('#aab1ba', x + 1, y + 1, 14, 14);
  for (const fy of [y + 3, y + 8, y + 12]) { p('#8f97a3', x + 2, fy, 12, 1); p('#e6e9ed', x + 6, fy + 1, 4, 1); }
}
// 서버 랙 (위에서 본 캐비닛, 불빛은 drawLive)
function rack(p, x, y, w, h) {
  p('#0e0f13', x, y, w, h); p('#1f2430', x + 1, y + 1, w - 2, h - 2);
  for (let ry = y + 3; ry < y + h - 2; ry += 4) p('#2b313d', x + 2, ry, w - 4, 2);
  p('#3a4152', x + 1, y + 1, w - 2, 1);
}
// 칸반 보드: 세워 둔 화이트보드에 할 일 · 하는 중 · 끝 쪽지
function kanban(p, x, y) {
  p('#5e4433', x + 2, y + 18, 2, 4); p('#5e4433', x + 10, y + 18, 2, 4);
  p('#9aa1ab', x, y, 14, 18); p('#fbfbfb', x + 1, y + 1, 12, 16);
  p('#c9ccd3', x + 5, y + 1, 1, 16); p('#c9ccd3', x + 9, y + 1, 1, 16);
  for (const [c, nx, ny] of [['#ffe066', 2, 3], ['#ffe066', 2, 7], ['#ff9fb2', 2, 11], ['#8fd3ff', 6, 3], ['#8fd3ff', 6, 8], ['#9be7a6', 10, 3]]) p(c, x + nx, y + ny, 3, 3);
}
// 벽시계
function clock(p, x, y) {
  p('#3a3f48', x + 2, y, 6, 10); p('#3a3f48', x, y + 2, 10, 6); p('#f4f4f5', x + 2, y + 1, 6, 8); p('#f4f4f5', x + 1, y + 2, 8, 6);
  p('#1b1d24', x + 4, y + 2, 1, 3); p('#1b1d24', x + 5, y + 4, 2, 1); p('#c0392b', x + 4, y + 4, 1, 1);
}
// 커피머신
function coffee(p, x, y) {
  p('#2b2f36', x, y, 16, 14); p('#555b66', x + 1, y + 1, 14, 5); p('#c0392b', x + 12, y + 2, 2, 2);
  p('#1b1d24', x + 4, y + 7, 8, 5); p('#f1f1f1', x + 6, y + 9, 4, 3); p('#6b4226', x + 7, y + 10, 2, 1);
}

// 복합기: 위 스캐너 덮개 · 조작판 · 출력 받이의 종이, 앞쪽 종이 서랍 두 칸
function copier(p, x, y) {
  p('#7f8691', x, y, 22, 22); p('#e3e6ea', x + 1, y + 1, 20, 9); p('#c4c9d0', x + 1, y + 10, 20, 11);
  p('#ffffff', x + 2, y + 3, 9, 5); p('#d9dce1', x + 3, y + 4, 7, 1); // 출력된 종이
  p('#2b2f36', x + 13, y + 2, 7, 5); p('#6fd3c0', x + 14, y + 3, 4, 2); // 조작판
  for (const dy of [12, 16]) { p('#9aa0aa', x + 2, y + dy, 18, 3); p('#6b717b', x + 9, y + dy + 1, 4, 1); } // 서랍
  p('#5d636d', x + 1, y + 20, 20, 1);
}
// 팩스: 낮은 수납장 위. 왼쪽 수화기, 숫자판, 위로 나오는 종이
function fax(p, x, y) {
  p('#5e4433', x, y + 8, 20, 10); p('#7a5a43', x + 1, y + 9, 18, 8); p('#5e4433', x + 1, y + 13, 18, 1); p('#c8a07a', x + 9, y + 15, 2, 1); // 수납장
  p('#9c968a', x + 2, y + 2, 16, 10); p('#e3ddcf', x + 3, y + 3, 14, 8);
  p('#ffffff', x + 7, y, 8, 4); p('#c9ccd3', x + 8, y + 1, 6, 1); // 종이
  p('#2b2f36', x + 3, y + 3, 3, 8); p('#454a54', x + 4, y + 4, 1, 6); // 수화기
  for (let i = 0; i < 3; i += 1) for (let j = 0; j < 2; j += 1) p('#8f8a7d', x + 8 + i * 3, y + 6 + j * 2, 2, 1);
}
// 파쇄기: 위 투입구에 들어가는 종이, 앞 창으로 보이는 파쇄된 종이
function shredder(p, x, y) {
  p('#1f2229', x, y, 12, 14); p('#3d424c', x + 1, y + 1, 10, 4); p('#0b0c0f', x + 2, y + 2, 8, 1); p('#ffffff', x + 3, y + 1, 6, 1);
  p('#4a505b', x + 1, y + 6, 10, 7);
  for (let i = 0; i < 4; i += 1) p('#e9ecef', x + 2 + i * 2, y + 8 + (i % 2), 1, 4);
}

// 벽 달력: 빨간 머리, 날짜 칸, 동그라미 친 날
function calendar(p, x, y) {
  p('#9aa1ab', x, y, 12, 10); p('#f4f4f5', x + 1, y + 1, 10, 8); p('#c0392b', x + 1, y + 1, 10, 2);
  for (let r = 0; r < 2; r += 1) for (let c = 0; c < 4; c += 1) p('#b8bec7', x + 2 + c * 2, y + 4 + r * 2, 1, 1);
  p('#c0392b', x + 7, y + 6, 2, 1);
}
// 금고: 금색 다이얼 · 손잡이
function safe(p, x, y) {
  p('#24302a', x, y, 14, 14); p('#3e5246', x + 1, y + 1, 12, 12); p('#2b3a33', x + 1, y + 4, 12, 1);
  p('#c9a227', x + 3, y + 7, 4, 4); p('#2b2f36', x + 4, y + 8, 2, 2); p('#c9a227', x + 10, y + 7, 2, 4);
}
// 서류철 선반: 등에 흰 이름표가 붙은 바인더
function binders(p, x, y, w) {
  p('#5e4433', x, y, w, 10); p('#7a5a43', x + 1, y + 1, w - 2, 8);
  const colors = ['#3d5a80', '#2f3340', '#8e241e', '#3d5a80', '#5c7a3a'];
  for (let i = 0, bx = x + 2; bx < x + w - 4; i += 1, bx += 4) { p(colors[i % colors.length], bx, y + 2, 3, 7); p('#f4f4f5', bx + 1, y + 4, 1, 2); }
}
// 냉장고: 위 냉동칸 · 아래 냉장칸, 문에 자석 메모
function fridge(p, x, y) {
  p('#9aa1ab', x, y, 14, 20); p('#e9ecef', x + 1, y + 1, 12, 18); p('#9aa1ab', x + 1, y + 7, 12, 1);
  p('#7f8794', x + 10, y + 3, 1, 3); p('#7f8794', x + 10, y + 9, 1, 5);
  p('#4f8ef7', x + 3, y + 3, 2, 2); p('#ffe066', x + 3, y + 10, 3, 3); p('#ff9fb2', x + 5, y + 14, 3, 2);
}
// 간식 선반 (벽에 붙인 세로 선반): 칸마다 과자 · 컵라면 · 음료
function snacks(p, x, y, h) {
  p('#5e4433', x, y, 12, h); p('#7a5a43', x + 1, y + 1, 10, h - 2);
  const items = ['#e0a63f', '#c0392b', '#f4f4f5', '#2a9d8f', '#ffe066', '#d9648b', '#e07a3f'];
  for (let i = 0, sy = y + 2; sy < y + h - 5; i += 1, sy += 6) {
    p(items[i % items.length], x + 2, sy, 3, 4); p(items[(i + 3) % items.length], x + 6, sy + 1, 4, 3);
    p('#5e4433', x + 1, sy + 4, 10, 1);
  }
}
// 분리수거함: 일반 · 플라스틱 · 캔
function bins(p, x, y) {
  ['#5d636d', '#3f8f4f', '#4f6bd8'].forEach((c, i) => { p(c, x + i * 7, y, 6, 10); p('#2b2f36', x + i * 7 + 1, y + 1, 4, 1); p('#f4f4f5', x + i * 7 + 2, y + 5, 2, 2); });
}

// 움직이는 소품 — 서버 랙 · 복합기 · 팩스 불빛 (office.js 가 매 프레임 부른다)
export function drawLive(ctx, f, t) {
  const p = (color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  if (f.type === 'road') { // 우측통행: 위 차선은 왼쪽으로, 아래 차선은 오른쪽으로 (차선마다 같은 속도라 겹치지 않는다). 맨 위는 버스 전용차로 (office.js)
    const span = f.w + 60;
    for (const [speed, offset, color, lane, dir] of [[0.05, 0, '#c0392b', 0, 'left'], [0.05, 290, '#f2f2f2', 0, 'left'], [0.04, 120, '#3d5a80', 1, 'right'], [0.04, 400, '#e0a63f', 1, 'right']]) {
      const k = (t * speed + offset) % span;
      const x = dir === 'right' ? k - 30 : f.w - k;
      car(p, Math.round(x), f.y + (lane ? 46 : 25), color, dir);
    }
    return;
  }
  if (f.type === 'copier') return p(Math.floor(t / 700) % 2 ? '#4ccb7a' : '#1f6f3a', f.x + 18, f.y + 5);
  if (f.type === 'fax') return p(Math.floor(t / 900) % 3 ? '#5a4310' : '#f2b84b', f.x + 16, f.y + 4);
  if (f.type !== 'rack') return;
  let i = 0;
  for (let ry = f.y + 3; ry < f.y + f.h - 2; ry += 4, i += 1) {
    const on = (Math.floor(t / (220 + i * 37)) + i) % 3;
    p(on === 0 ? '#4ccb7a' : '#1f6f3a', f.x + 3, ry, 1, 1);
    p(on === 1 ? '#f2b84b' : '#5a4310', f.x + 5, ry, 1, 1);
    if ((Math.floor(t / 150) + i * 3) % 7 === 0) p('#4f8ef7', f.x + f.w - 4, ry, 1, 1);
  }
}

function bookshelf(p, x, y, w) {
  p('#5e4433', x, y, w, 10); p('#7a5a43', x + 1, y + 1, w - 2, 8);
  const colors = ['#c0392b', '#2a9d8f', '#e0a63f', '#3d5a80', '#8e6bd1', '#d9648b', '#3f9d5a'];
  for (let i = 0, bx = x + 2; bx < x + w - 3; i += 1, bx += 3) p(colors[(i * 3) % colors.length], bx, y + 2, 2, 6);
}
// face: 앉은 사람이 보는 쪽. 등받이는 반대편에 있다.
// tone 'leather': 임원실의 갈색 가죽
function sofa(p, x, y, w, face = 'down', tone = '') {
  const back = face === 'up' ? y + 11 : y;
  const seat = face === 'up' ? y + 2 : y + 5;
  const [base, frame, cushion, seam] = tone === 'leather' ? ['#3e2416', '#5a3420', '#8a5634', '#6e4128'] : ['#3f4f72', '#4f6187', '#6d82b0', '#5b6f9a'];
  p(base, x, y, w, 16); p(frame, x, back, w, 5); p(cushion, x + 4, seat, w - 8, 9);
  p(frame, x, y, 4, 16); p(frame, x + w - 4, y, 4, 16); p(seam, x + Math.floor(w / 2), seat, 1, 9);
  if (tone === 'leather') for (let bx = x + 8; bx < x + w - 6; bx += 8) p('#c9a227', bx, back + 2, 1, 1); // 단추
}
function lowTable(p, x, y, w, h) {
  p('#6b4e3a', x, y, w, h); p('#a9845f', x + 1, y + 1, w - 2, h - 2); p('#c8a07a', x + 1, y + 1, w - 2, 1);
  p('#f1f1f1', x + 4, y + 3, 3, 3); p('#fafafa', x + w - 10, y + 3, 6, 4);
}
function counter(p, x, y, w) {
  p('#6b4e3a', x, y, w, 14); p('#a9845f', x + 1, y + 1, w - 2, 11); p('#c8a07a', x + 1, y + 1, w - 2, 1);
  p('#2b2f36', x + 4, y + 2, 11, 9); p('#555b66', x + 6, y + 4, 7, 4); p('#e0a63f', x + 7, y + 5, 2, 1);
  p('#f1f1f1', x + 19, y + 4, 4, 4); p('#6b4226', x + 20, y + 5, 2, 2); p('#f1f1f1', x + 26, y + 5, 4, 4);
  if (w > 44) { p('#e8d5b5', x + 36, y + 3, 12, 7); p('#c98b4b', x + 37, y + 4, 3, 3); p('#d9a86a', x + 41, y + 4, 3, 3); p('#b5703a', x + 45, y + 5, 2, 2); } // 빵 접시
}
function cooler(p, x, y) { p('#b8bec7', x, y, 12, 12); p('#dfe4ea', x + 1, y + 1, 10, 10); p('#6fb4e3', x + 3, y + 3, 6, 6); p('#a9d6f3', x + 4, y + 4, 2, 2); }
function printer(p, x, y) { p('#9ea4ad', x, y, 18, 13); p('#d4d7dd', x + 1, y + 1, 16, 11); p('#ffffff', x + 4, y + 2, 10, 5); p('#c9ccd3', x + 5, y + 3, 8, 1); p('#3f9d5a', x + 14, y + 9, 2, 1); }
function vending(p, x, y) {
  p('#8e241e', x, y, 18, 12); p('#c0392b', x + 1, y + 1, 16, 10); p('#f5f5f5', x + 3, y + 3, 8, 6);
  p('#e0a63f', x + 4, y + 4, 2, 1); p('#2a9d8f', x + 7, y + 4, 2, 1); p('#3d5a80', x + 4, y + 6, 2, 1); p('#2b2f36', x + 13, y + 4, 2, 4);
}
function whiteboard(p, x, y, w) { p('#9aa1ab', x, y, w, 5); p('#fbfbfb', x + 1, y + 1, w - 2, 3); p('#3d5a80', x + 5, y + 2, 12, 1); p('#c0392b', x + w - 18, y + 2, 9, 1); }
function painting(p, x, y) { p('#8c6a4a', x, y, 30, 5); p('#9cc4e0', x + 2, y + 1, 26, 3); p('#5c9a5c', x + 2, y + 3, 26, 1); }
function stairs(p, s) {
  p('#8f97a3', s.x, s.y, s.w, s.h); p('#b9bec7', s.x + 1, s.y + 1, s.w - 2, s.h - 2);
  for (let sy = s.y + 4; sy < s.y + s.h - 2; sy += 5) p('#9aa2ae', s.x + 1, sy, s.w - 2, 1);
  p('#5b6270', s.x + 13, s.y + 8, 4, 22); p('#5b6270', s.x + 10, s.y + 11, 10, 2); p('#5b6270', s.x + 11, s.y + 10, 8, 1);
}
function longTable(p, t) {
  p('#4f3a2b', t.x, t.y, t.w, t.h); p('#8d6a50', t.x + 1, t.y + 1, t.w - 2, t.h - 2); p('#a07a5c', t.x + 1, t.y + 1, t.w - 2, 1);
  for (let x = t.x + 10; x < t.x + t.w - 12; x += 30) { p('#f4f4f5', x, t.y + 4, 8, 6); p('#f4f4f5', x + 14, t.y + t.h - 10, 8, 6); }
}
function roundTable(p, { cx, cy, r }) {
  for (let dy = -r; dy <= r; dy += 1) {
    const half = Math.round(Math.sqrt(r * r - dy * dy));
    p('#4f3a2b', cx - half, cy + dy, half * 2, 1);
    if (Math.abs(dy) < r) {
      const inner = Math.max(0, Math.round(Math.sqrt((r - 1) * (r - 1) - dy * dy)));
      p('#8d6a50', cx - inner, cy + dy, inner * 2, 1);
    }
  }
  p('#a07a5c', cx - 10, cy - r + 3, 20, 1);
  p('#f4f4f5', cx - 4, cy - 4, 8, 7); p('#c9ccd3', cx - 3, cy - 3, 6, 1);
}
function dining(p, x, y) {
  for (const [cx, cy] of [[x + 6, y], [x + 34, y], [x + 6, y + 30], [x + 34, y + 30]]) { p('#3f4450', cx, cy, 14, 10); p('#5c6270', cx + 1, cy + 1, 12, 8); }
  p('#6b4e3a', x, y + 9, 54, 22); p('#c8a07a', x + 1, y + 10, 52, 20); p('#d8b48e', x + 1, y + 10, 52, 1);
  p('#f1f1f1', x + 10, y + 14, 4, 4); p('#f1f1f1', x + 38, y + 22, 4, 4); p('#3f8f4f', x + 24, y + 16, 6, 6); p('#c0663a', x + 25, y + 21, 4, 2);
}
// TV 화면은 움직이니 drawTvScreen으로 매번 그린다
function tv(p, x, y, w) {
  p('#5e4433', x - 4, y + 4, w + 8, 5); p('#7a5a43', x - 3, y + 5, w + 6, 3); // 받침장
  p('#15171d', x, y, w, 6); p('#2b2f36', x + 1, y + 1, w - 2, 4);
}
export function drawTvScreen(ctx, f, t) {
  const p = (color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const scenes = [['#4f8ef7', '#9cc4e0', '#3f9d5a'], ['#e07a3f', '#f2b84b', '#c0392b'], ['#8e6bd1', '#d9648b', '#4f8ef7']];
  const [a, b, c] = scenes[Math.floor(t / 4000) % scenes.length];
  const x = f.x + 1;
  const y = f.y + 1;
  const w = f.w - 2;
  p(a, x, y, w, 4);
  p(b, x + ((Math.floor(t / 250) * 3) % (w - 8)), y + 1, 8, 2);
  p(c, x, y + 3, w, 1);
}
function beanbag(p, x, y, tone) {
  const [dark, mid, light] = tone ? ['#1f6f66', '#2a9d8f', '#59c2b6'] : ['#8e241e', '#c0392b', '#e06a5c'];
  p(dark, x + 2, y, 12, 13); p(dark, x, y + 2, 16, 9);
  p(mid, x + 3, y + 1, 10, 11); p(mid, x + 1, y + 3, 14, 7);
  p(light, x + 4, y + 2, 4, 2); p(dark, x + 5, y + 7, 6, 3);
}
function arcade(p, x, y, tone) {
  const body = tone ? '#3d5a80' : '#8e6bd1';
  p('#15171d', x, y, 16, 18); p(body, x + 1, y + 1, 14, 16);
  p('#15171d', x + 2, y + 2, 12, 7); p(tone ? '#f2b84b' : '#4ccb7a', x + 3, y + 3, 10, 5);
  p('#ffffff', x + 5, y + 4, 2, 1); p('#ffffff', x + 9, y + 6, 2, 1);
  p('#2b2f36', x + 2, y + 11, 12, 4); p('#c0392b', x + 4, y + 12, 2, 2); p('#f2b84b', x + 9, y + 12, 2, 2); p('#4f8ef7', x + 12, y + 12, 1, 2);
}
function pingpong(p, x, y, w, h) {
  p('#1d4f3a', x, y, w, h); p('#2f7a5a', x + 1, y + 1, w - 2, h - 2);
  p('#f4f4f5', x + 1, y + 1, w - 2, 1); p('#f4f4f5', x + 1, y + h - 2, w - 2, 1); p('#f4f4f5', x + 1, y + 1, 1, h - 2); p('#f4f4f5', x + w - 2, y + 1, 1, h - 2);
  p('#c9e4d6', x + 2, y + Math.floor(h / 2), w - 4, 1);
  p('#dfe4ea', x + Math.floor(w / 2), y - 2, 1, h + 4); p('#8f97a3', x + Math.floor(w / 2), y - 2, 1, 1); p('#8f97a3', x + Math.floor(w / 2), y + h + 1, 1, 1);
}
export function drawBall(ctx, f, t) {
  const k = (t % 1400) / 700;
  const s = k <= 1 ? k : 2 - k;
  const bx = Math.round(f.x + 3 + s * (f.w - 8));
  const by = Math.round(f.y + f.h / 2 - 5 - Math.sin(s * Math.PI) * 3 + (k <= 1 ? 2 : -2));
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(bx, Math.round(f.y + f.h / 2 + (k <= 1 ? 2 : -2)), 2, 1);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(bx, by, 2, 2);
}
// 창틀(돌)과 그 위의 난
function sill(p, x, y, w, h) { p('#a9a397', x, y, w, h); p('#d6d1c6', x, y, w, h - 2); p('#e6e2d9', x, y, w, 1); }
function orchid(p, x, y, tone) {
  p('#c9ccd3', x + 3, y + 10, 7, 6); p('#f4f6f8', x + 4, y + 10, 5, 5); // 화분
  p('#2f7a3f', x, y + 11, 4, 2); p('#3f8f4f', x + 9, y + 11, 4, 2); p('#2f7a3f', x + 2, y + 13, 2, 1); // 잎
  p('#5c7a3a', x + 6, y + 3, 1, 8); p('#5c7a3a', x + 7, y + 2, 2, 1); // 꽃대
  const [petal, heart] = tone ? ['#f3c6e0', '#c0567e'] : ['#ffffff', '#e0a63f'];
  for (const [fx, fy] of [[x + 2, y + 1], [x + 8, y], [x + 4, y + 5], [x + 9, y + 4]]) { p(petal, fx, fy, 3, 3); p(heart, fx + 1, fy + 1); }
}

const DRAW = {
  dining: (p, f) => dining(p, f.x, f.y),
  plant: (p, f) => plant(p, f.x, f.y),
  rug: (p, f) => (f.style === 'persian' ? persian : rug)(p, f.x, f.y, f.w, f.h),
  bookshelf: (p, f) => bookshelf(p, f.x, f.y, f.w),
  bookcase: (p, f) => bookcase(p, f.x, f.y, f.w),
  bookcase_v: (p, f) => bookcaseTall(p, f.x, f.y, f.w, f.h),
  trophy: (p, f) => trophy(p, f.x, f.y, f.w),
  globe: (p, f) => globe(p, f.x, f.y),
  putting: (p, f) => (f.h > f.w ? puttingTall : putting)(p, f.x, f.y, f.w, f.h),
  armchair: (p, f) => armchair(p, f.x, f.y),
  worldmap: (p, f) => worldmap(p, f.x, f.y, f.w, f.h),
  postit: (p, f) => postit(p, f.x, f.y, f.w, f.h),
  filecab: (p, f) => filecab(p, f.x, f.y),
  rack: (p, f) => rack(p, f.x, f.y, f.w, f.h),
  coffee: (p, f) => coffee(p, f.x, f.y),
  kanban: (p, f) => kanban(p, f.x, f.y),
  clock: (p, f) => clock(p, f.x, f.y),
  golfbag: (p, f) => golfbag(p, f.x, f.y),
  sofa: (p, f) => sofa(p, f.x, f.y, f.w, f.face, f.tone),
  table: (p, f) => lowTable(p, f.x, f.y, f.w, f.h),
  counter: (p, f) => counter(p, f.x, f.y, f.w),
  cooler: (p, f) => cooler(p, f.x, f.y),
  printer: (p, f) => printer(p, f.x, f.y),
  copier: (p, f) => copier(p, f.x, f.y),
  fax: (p, f) => fax(p, f.x, f.y),
  shredder: (p, f) => shredder(p, f.x, f.y),
  road: (p, f) => road(p, f.x, f.y, f.w, f.h),
  shops: (p, f) => shops(p, f.x, f.y, f.w, f.h),
  booth: (p, f) => booth(p, f.x, f.y, f.w, f.h),
  bench: (p, f) => bench(p, f.x, f.y, f.w),
  ashtray: (p, f) => ashtray(p, f.x, f.y),
  purifier: (p, f) => purifier(p, f.x, f.y),
  sign: (p, f) => sign(p, f.x, f.y, f.w, f.h),
  bikes: (p, f) => bikes(p, f.x, f.y, f.w),
  lamp: (p, f) => lamp(p, f.x, f.y),
  tree: (p, f) => tree(p, f.x, f.y),
  scooter: (p, f) => scooter(p, f.x, f.y),
  calendar: (p, f) => calendar(p, f.x, f.y),
  safe: (p, f) => safe(p, f.x, f.y),
  binders: (p, f) => binders(p, f.x, f.y, f.w),
  fridge: (p, f) => fridge(p, f.x, f.y),
  snacks: (p, f) => snacks(p, f.x, f.y, f.h),
  bins: (p, f) => bins(p, f.x, f.y),
  vending: (p, f) => vending(p, f.x, f.y),
  whiteboard: (p, f) => whiteboard(p, f.x, f.y, f.w),
  painting: (p, f) => painting(p, f.x, f.y),
  tv: (p, f) => tv(p, f.x, f.y, f.w),
  beanbag: (p, f) => beanbag(p, f.x, f.y, f.tone),
  arcade: (p, f) => arcade(p, f.x, f.y, f.tone),
  pingpong: (p, f) => pingpong(p, f.x, f.y, f.w, f.h),
  sill: (p, f) => sill(p, f.x, f.y, f.w, f.h),
  orchid: (p, f) => orchid(p, f.x, f.y, f.tone),
  toilet: (p, f) => toilet(p, f.x, f.y),
  elevator: (p, f) => elevator(p, f.x, f.y, f.w, f.h),
  directory: (p, f) => directoryBoard(p, f.x, f.y, f.w, f.h),
  lobbysign: (p, f) => { p('#2f3340', f.x, f.y, f.w, f.h); p('#c9a227', f.x + 1, f.y + 1, f.w - 2, 1); p('#c9a227', f.x + 1, f.y + f.h - 2, f.w - 2, 1); },
  reception: (p, f) => reception(p, f.x, f.y, f.w, f.h),
  mailbox: (p, f) => { p('#8f97a3', f.x, f.y, f.w, f.h); for (let y = f.y + 2; y < f.y + f.h - 4; y += 7) { p('#c4cad3', f.x + 2, y, f.w - 4, 5); p('#5c6270', f.x + f.w - 5, y + 2, 2, 1); } },
  sculpture: (p, f) => { // 받침대 위 금빛 개미
    p('#8f97a3', f.x, f.y + 8, f.w, f.h - 8); p('#c9ced6', f.x + 1, f.y + 9, f.w - 2, f.h - 10);
    const c = f.x + Math.round(f.w / 2);
    p('#b8860b', c - 9, f.y + 2, 6, 6); p('#d4a92a', c - 3, f.y + 1, 6, 7); p('#b8860b', c + 3, f.y + 2, 7, 6);
    p('#8a6a10', c - 11, f.y + 7, 1, 3); p('#8a6a10', c - 1, f.y + 8, 1, 3); p('#8a6a10', c + 8, f.y + 7, 1, 3); p('#8a6a10', c - 10, f.y, 2, 1);
  },
  busstop: (p, f) => { // 위에서 본 정류장 — 뒤쪽 광고판 · 유리 지붕 · 벤치 · 표지판 기둥
    p('#2b3440', f.x, f.y, f.w, 4); p('#f2d27a', f.x + 4, f.y + 1, 18, 2); p('#8fc3e6', f.x + 26, f.y + 1, 18, 2);
    p('#9fd0ee', f.x, f.y + 4, f.w, 6); p('#c4e6f6', f.x + 1, f.y + 5, f.w - 2, 1);
    p('#8d6a50', f.x + 6, f.y + 10, f.w - 12, 4); p('#7a5a43', f.x + 6, f.y + 13, f.w - 12, 1);
    p('#3a3f48', f.x + f.w - 3, f.y - 10, 2, f.h + 10); p('#2f6fb3', f.x + f.w - 6, f.y - 14, 8, 6); p('#ffffff', f.x + f.w - 4, f.y - 12, 4, 2);
  },
  tenantdoor: (p, f) => { p(f.color ?? '#5a5f6b', f.x, f.y, f.w, f.h); p('#c4e6f6', f.x + 1, f.y + 3, f.w - 2, f.h - 6); p('#f2d27a', f.x + 1, f.y + Math.round(f.h / 2), f.w - 2, 2); },
  gatepost: (p, f) => { p('#5c6270', f.x, f.y, f.w, f.h); p('#c9ced6', f.x + 1, f.y + 1, f.w - 2, f.h - 2); p('#2b2f36', f.x + 2, f.y + 2, f.w - 4, 3); },
  menuboard: (p, f) => { p('#2b2f36', f.x, f.y, f.w, f.h); for (let i = 0; i < 3; i += 1) { p('#f1f1f1', f.x + 3 + i * 20, f.y + 2, 12, 1); p('#d4b04a', f.x + 3 + i * 20, f.y + 5, 6, 1); } },
  cafe: (p, f) => cafe(p, f.x, f.y, f.w, f.h),
  bistro: (p, f) => { p('#3e2c22', f.x, f.y, f.w, f.h); p('#e9e2d4', f.x + 1, f.y + 1, f.w - 2, f.h - 2); p('#8a5a3a', f.x + 5, f.y + 5, 4, 4); p('#f1f1f1', f.x + 6, f.y + 6, 2, 2); },
  chair: (p, f) => { p('#3e2c22', f.x, f.y, f.w, f.h); p('#8d6a50', f.x + 1, f.y + 1, f.w - 2, f.h - 2); },
  autodoor: (p, f) => { p('#7f93a8', f.x, f.y, f.w, f.h); p('#c4e6f6', f.x + 1, f.y + 1, f.w / 2 - 2, f.h - 2); p('#c4e6f6', f.x + f.w / 2 + 1, f.y + 1, f.w / 2 - 2, f.h - 2); },
  stallH: (p, f) => { p('#7d8794', f.x, f.y, f.w, 2); p('#a9b2bd', f.x, f.y, f.w, 1); }, // 칸 사이 칸막이
  sink: (p, f) => sink(p, f.x, f.y, f.h),
  wcsign: (p, f) => wcsign(p, f.x, f.y, f.sex),
};

// ── 화장실 ─────────────────────────────────────
function toilet(p, x, y) { // 위에서 본 변기 — 오른쪽(벽)이 물탱크, 왼쪽을 본다
  p('#9aa2ae', x + 9, y, 5, 12); p('#eef1f5', x + 10, y + 1, 3, 10); p('#c9ced6', x + 11, y + 2, 1, 2);
  p('#9aa2ae', x, y + 1, 10, 10); p('#ffffff', x + 1, y + 2, 8, 8); p('#cfe3f1', x + 3, y + 4, 4, 4);
}
function sink(p, x, y, h) { // 왼쪽 벽에 붙은 세면대 (세로)
  p('#9aa2ae', x, y, 10, h); p('#e3e7ec', x, y + 1, 9, h - 2);
  for (let by = y + 3; by + 8 <= y + h - 2; by += 12) { p('#ffffff', x + 2, by, 6, 8); p('#bcd6e8', x + 4, by + 2, 2, 4); p('#7d8794', x + 1, by + 3, 1, 2); }
}
// 층별 안내 게시판: 나무 틀 · 코르크 바탕 · 네 귀퉁이에 핀으로 꽂은 쪽지 (가운데 "층별 안내" 이름표는 office.js 가 얹는다)
function directoryBoard(p, x, y, w, h) {
  p('#4a3426', x, y, w, h); p('#6b4e3a', x + 1, y + 1, w - 2, h - 2);
  p('#c49a6c', x + 2, y + 2, w - 4, h - 4);
  for (let i = 0; i < 14; i += 1) p('#b0855a', x + 3 + ((i * 11) % (w - 6)), y + 3 + ((i * 5) % (h - 6)), 1, 1); // 코르크 결
  for (const [c, nx, ny] of [['#f4f4f5', 3, 3], ['#ffe066', w - 10, 3], ['#8fd3ff', 4, h - 7], ['#ff9fb2', w - 11, h - 7]]) {
    p(c, x + nx, y + ny, 6, 4); p('#c0392b', x + nx + 2, y + ny, 2, 1); // 쪽지 · 빨간 핀
  }
}
function elevator(p, x, y, w, h) { // 위 벽에 붙은 엘리베이터 — 스테인리스 문 두 짝, 위엔 층 표시, 옆엔 호출 버튼
  p('#5c6270', x, y, w, h); p('#c9ced6', x + 2, y + 1, w - 4, h - 2); p('#9aa2ae', x + Math.round(w / 2), y + 1, 1, h - 2);
  p('#2b2f36', x + Math.round(w / 2) - 4, y - 5, 8, 4); p('#f2b84b', x + Math.round(w / 2) - 1, y - 4, 2, 2);
  p('#8f97a3', x + w + 1, y + 4, 3, 5); p('#f2b84b', x + w + 2, y + 5, 1, 1);
}
function cafe(p, x, y, w, h) { // 카페 카운터 — 위는 상판(커피 머신 · 컵 · 디저트 진열장), 앞은 나무 패널
  p('#3e2c22', x, y, w, h); p('#d7d2c8', x + 1, y + 1, w - 2, 7); p('#6b4a35', x + 1, y + 9, w - 2, h - 10);
  for (let px = x + 10; px < x + w - 4; px += 12) p('#5a3d2b', px, y + 10, 1, h - 12);
  p('#9aa2ae', x + 6, y + 1, 14, 6); p('#2b2f36', x + 8, y + 2, 3, 3); p('#2b2f36', x + 14, y + 2, 3, 3); // 커피 머신
  p('#f1f1f1', x + 26, y + 3, 3, 3); p('#f1f1f1', x + 31, y + 3, 3, 3);
  p('#c4e6f6', x + w - 34, y + 1, 26, 6); p('#e8b4b8', x + w - 31, y + 3, 4, 2); p('#f2d27a', x + w - 24, y + 3, 4, 2); p('#c98a5a', x + w - 17, y + 3, 4, 2); // 진열장
}
function reception(p, x, y, w, h) { // 안내 데스크 — 위는 상판, 앞은 나무 패널, 모니터 · 종
  p('#3e2c22', x, y, w, h); p('#d7d2c8', x + 1, y + 1, w - 2, 6); p('#8d6a50', x + 1, y + 8, w - 2, h - 9);
  for (let px = x + 8; px < x + w - 4; px += 14) p('#7a5a43', px, y + 9, 1, h - 11);
  p('#262a31', x + 14, y + 1, 12, 5); p('#f2b84b', x + w - 18, y + 2, 4, 3);
}
function wcsign(p, x, y, sex) { // 남(파랑) · 여(빨강)
  p(sex === 'w' ? '#c0392b' : '#2f6fb3', x, y, 12, 7);
  p('#ffffff', x + 5, y + 1, 2, 2);
  if (sex === 'w') { p('#ffffff', x + 4, y + 3, 4, 2); p('#ffffff', x + 3, y + 5, 6, 1); } else p('#ffffff', x + 4, y + 3, 4, 3);
}

// ── 바닥 · 벽 ─────────────────────────────────────
function tiles(p, x, y, w, h) {
  p(TILE[0], x, y, w, h);
  for (let ty = y; ty < y + h; ty += 16) for (let tx = x; tx < x + w; tx += 16) {
    if (((tx + ty) / 16) % 2 === 0) p(TILE[1], tx, ty, Math.min(16, x + w - tx), Math.min(16, y + h - ty));
  }
  for (let ty = y; ty < y + h; ty += 16) p(TILE[2], x, ty, w, 1);
}
function woodFloor(p, x, y, w, h) {
  p('#b98f68', x, y, w, h);
  for (let ly = y; ly < y + h; ly += 6) {
    p('#a87f5a', x, ly + 5, w, 1);
    const shift = ((ly - y) / 6) % 2 ? 20 : 0;
    for (let lx = x + shift; lx < x + w; lx += 40) p('#a87f5a', lx, ly, 1, 5);
    p('#c49b74', x, ly, w, 1);
  }
}
function marble(p, x, y, w, h) {
  p('#ebe8e2', x, y, w, h);
  for (let ty = y; ty < y + h; ty += 24) for (let tx = x; tx < x + w; tx += 24) {
    if (((tx - x) / 24 + (ty - y) / 24) % 2 === 0) p('#e3dfd7', tx, ty, Math.min(24, x + w - tx), Math.min(24, y + h - ty));
  }
  let seed = 11; // 늘 같은 무늬가 나오게
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < Math.floor((w * h) / 700); i += 1) { // 대리석 결
    let vx = x + Math.floor(rnd() * w);
    let vy = y + Math.floor(rnd() * h);
    const len = 6 + Math.floor(rnd() * 16);
    for (let k = 0; k < len && vx < x + w && vy < y + h; k += 1) {
      p(k % 5 === 0 ? '#bdb7ab' : '#cdc8bd', vx, vy);
      vx += 1;
      if (rnd() < 0.55) vy += 1;
    }
  }
  for (let ty = y; ty < y + h; ty += 24) p('#d6d2c9', x, ty, w, 1);
  for (let tx = x; tx < x + w; tx += 24) p('#d6d2c9', tx, y, 1, h);
}
function carpet(p, x, y, w, h, base, dot) {
  p(base, x, y, w, h);
  for (let ty = y + 2; ty < y + h; ty += 6) for (let tx = x + ((ty / 6) % 2 ? 3 : 0); tx < x + w; tx += 6) p(dot, tx, ty);
}
function wallRect(p, w) {
  p(WALL[1], w.x, w.y, w.w, w.h);
  if (w.dir === 'h') { p(WALL[0], w.x, w.y, w.w, 1); p(WALL[2], w.x, w.y + w.h - 1, w.w, 1); }
  else { p(WALL[0], w.x, w.y, 1, w.h); p(WALL[2], w.x + w.w - 1, w.y, 1, w.h); }
}
// 유리벽 · 통창: 얇은 틀, 하늘빛 유리, 일정 간격 창살
function glassRect(p, w, sky = false) {
  const glass = sky ? '#9fd0ee' : '#c4e6f6';
  p('#7f93a8', w.x, w.y, w.w, w.h);
  if (w.dir === 'h') {
    p(glass, w.x, w.y + 1, w.w, w.h - 2); p('#eef9ff', w.x, w.y + 1, w.w, 1);
    for (let x = w.x + 15; x < w.x + w.w - 2; x += 16) p('#7f93a8', x, w.y, 1, w.h);
  } else {
    p(glass, w.x + 1, w.y, w.w - 2, w.h); p('#eef9ff', w.x + 1, w.y, 1, w.h);
    for (let y = w.y + 15; y < w.y + w.h - 2; y += 16) p('#7f93a8', w.x, y, w.w, 1);
  }
}

export function drawScene(ctx, L) {
  const p = (color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  // 건물 둘레는 칠하지 않는다(투명) — 화면 테마의 무대 색(--stage-bg)이 비친다
  (L.marbleFloor ? marble : tiles)(p, L.left, L.top, L.right - L.left, L.wallY + 6 - L.top);
  const ZONE = { research: ['#bcd3cf', '#b3cac6', '#9fbab5'], plan: ['#cdc5dc', '#c4bcd3', '#ada4bf'], secretary: ['#c3cbdd', '#bac2d4', '#a3acc2'], dev: ['#c2c7cf', '#b9bfc8', '#a2a9b3'], wcm: ['#d3e3ec', '#c6d8e3', '#d3e3ec'], wcw: ['#f0dfe4', '#e7d2d8', '#f0dfe4'] };
  for (const z of L.zones ?? []) { // 팀 구역 바닥 · 테두리
    const [base, dot, line] = ZONE[z.theme] ?? ZONE.secretary;
    carpet(p, z.x, z.y, z.w, z.h, base, dot);
    p(line, z.x, z.y + z.h - 1, z.w, 1); p(line, z.x, z.y, 1, z.h); p(line, z.x + z.w - 1, z.y, 1, z.h);
  }
  for (const r of L.rooms) {
    if (r.kind === 'team') { // 서버실 같은 이중 바닥
      p('#c7ccd3', r.x, r.y, r.w, r.h);
      for (let ty = r.y; ty < r.y + r.h; ty += 12) p('#b3b9c2', r.x, ty, r.w, 1);
      for (let tx = r.x; tx < r.x + r.w; tx += 12) p('#b3b9c2', tx, r.y, 1, r.h);
    } else if (r.marble) marble(p, r.x, r.y, r.w, r.h);
    else if (r.kind === 'office' || r.kind === 'lounge') woodFloor(p, r.x, r.y, r.w, r.h);
    else if (r.kind === 'cabin') carpet(p, r.x, r.y, r.w, r.h, '#c3c9d4', '#b9bfcb');
    else if (r.kind === 'meeting') carpet(p, r.x, r.y, r.w, r.h, '#aeb9c4', '#a4afba');
    else if (r.kind === 'archive') carpet(p, r.x, r.y, r.w, r.h, '#b7b2a8', '#aea89d');
    else carpet(p, r.x, r.y, r.w, r.h, '#b9ad9c', '#b0a492');
  }
  for (const f of L.furniture.filter((v) => v.type === 'rug')) DRAW.rug(p, f);
  for (const r of L.rooms) {
    if (r.table) longTable(p, r.table);
    if (r.round) roundTable(p, r.round);
  }
  for (const f of L.furniture.filter((v) => v.type !== 'rug')) DRAW[f.type]?.(p, f);
  if (!L.single && !L.lobby) stairs(p, L.stairs); // 층이 하나면 입구 매트가 그 자리다 · 로비는 엘리베이터
  for (const w of L.walls) (w.glass ? glassRect(p, w) : wallRect(p, w));
  for (const w of L.windows) glassRect(p, w, true);
  if (L.floorNo === 1) { // 입구 매트 (층이 하나면 계단 자리)
    const my = L.single ? L.stairs.y + 2 : L.top + 33;
    p('#7d6e5c', L.left, my, 8, 20); p('#8f806c', L.left + 1, my + 1, 6, 18);
  }
}

// ── 1층 밖 ─────────────────────────────────────────
// 층이 하나면 입구로 나갈 수 있다(office.js 의 층 0). 위는 건물 벽(유리문 · 간판 · 창), 가운데는 보도(흡연 부스 · 벤치 · 자전거 · 가로수),
// 아래는 차도(차가 지나간다 — drawLive)와 길 건너 가게들. 높이는 사무실과 같고, 보도는 부스와 가로수 줄이 들어갈 만큼만 —
// 남는 높이는 건물 벽이 가져간다. 문 앞 발판(stairs)에서 다시 들어가고, 흡연 부스 안(smokeArea)에서 E 로 담배를 켜고 끈다
// ── 1층 로비 ──────────────────────────────────────
// 층이 하나면 사무실 입구 매트 → 로비(엘리베이터 앞) → 유리 정문 → 밖. 로비는 스피드 게이트 줄로 나뉜다 —
// 위(출입 구역): 엘리베이터 둘 · 층별 안내판 · 회사 간판. 아래(공용): 안내 데스크(안내개미가 출입을 확인한다), 카페(카운터 · 원형 테이블 둘),
// 대기 소파, 우편함, 화분. 게이트는 나만 막는다 — 오늘 비밀번호로 한 번 확인하면 그날은 찍고 지나간다(office.js). 직원은 출입증이 있다.
// links: 다른 층으로 이어지는 곳 { 층 번호: 사각형 } — 1 은 엘리베이터 앞, 밖은 정문 안쪽. gates: 게이트 칸(문짝) · seats: 안내 데스크 자리
export function makeLobby(org, inside, outsideNo = -1) {
  const { W, H } = inside;
  const top = 18;
  const left = 18;
  const right = W - 18;
  const bottom = H - 18;
  const L = {
    W, H, top, left, right, wallY: bottom - 6, floorNo: 0, single: false, lobby: true, marbleFloor: true,
    pods: [], rooms: [], zones: [], furniture: [], walls: [], windows: [], blockers: [], rest: [], groups: [], labels: [], doors: [], stalls: [], gates: [], seats: [],
  };
  const f = (...args) => { const it = item(...args); L.furniture.push(it); return it; };
  const wall = (x, y, w, h, glass = false) => L.walls.push({ x, y, w, h, dir: w > h ? 'h' : 'v', glass });
  const rest = (x, y, label, pose = 'stand', dir = 'up') => L.rest.push({ x, y, label, pose, dir, pair: '', owner: '', near: null });
  wall(left - 6, top - 6, right - left + 12, 6);
  wall(left - 6, top - 6, 6, bottom - top + 12);
  wall(right, top - 6, 6, bottom - top + 12);
  // 정문(유리 자동문)은 아래 벽 왼쪽 — 밖의 건물 문과 같은 자리. 나머지 아래 벽은 통유리
  const door = { x: 60, w: 30 };
  wall(left - 6, bottom, door.x - left + 6, 6, true);
  wall(door.x + door.w, bottom, right - door.x - door.w + 6, 6, true);
  f('autodoor', door.x, bottom, door.w, 6, false);
  f('rug', door.x - 4, bottom - 22, door.w + 8, 18, false);
  const cx = Math.round(W / 2);
  // 출입 구역: 엘리베이터 · 안내판 · 간판
  f('elevator', cx - 44, top, 36, 12);
  f('elevator', cx + 8, top, 36, 12);
  f('directory', cx - 116, top, 60, 16); // 층별 안내 게시판 — 이름표는 판 가운데에
  f('lobbysign', cx + 62, top, 96, 10);
  L.labels.push({ name: '층별 안내', x: cx - 86, y: top + 4, anchor: 'center', action: 'directory' }, { name: org.company?.name ?? '', x: cx + 70, y: top + 12 }); // 층별 안내: 누르면 켜진 사무실들 (office.js)
  L.links = {
    1: { x: cx - 50, y: top + 14, w: 100, h: 22 }, // 엘리베이터 앞
    [outsideNo]: { x: door.x, y: bottom - 26, w: door.w, h: 22 }, // 정문 안쪽
  };
  L.stairs = L.links[1];
  // 스피드 게이트: 가운데 세 칸(기둥 넷), 양옆은 유리 칸막이
  const gy = top + 58;
  const posts = [cx - 46, cx - 22, cx + 2, cx + 26];
  for (const px of posts) f('gatepost', px, gy - 4, 8, 14);
  for (let i = 0; i < 3; i += 1) L.gates.push({ x: posts[i] + 8, y: gy, w: 16, h: 6 });
  wall(left, gy, posts[0] - left, 6, true);
  wall(posts[3] + 8, gy, right - posts[3] - 8, 6, true);
  L.labels.push({ name: '출입 게이트', x: cx - 30, y: gy + 12 });
  // 안내 데스크: 게이트 앞을 보는 자리 — 안내개미(post 'lobby')가 앉는다
  const rx = cx - 160;
  const ry = gy + 44;
  f('reception', rx, ry, 96, 22);
  f('stool', rx + 38, ry - 22, 20, 20); // 안내개미 자리 (그림은 사람이 그린다)
  for (const s of org.staff) if (s.post === 'lobby') {
    if (s.gate) L.seats.push({ id: s.id, x: posts[3] + 18, y: gy + 28, dir: 'down', stand: true }); // 경비: 게이트 오른쪽 화분 바로 앞에서 정면을 보고 선다 (게이트 길은 비운다)
    else L.seats.push({ id: s.id, x: rx + 40, y: ry - 21, dir: 'down', stand: true }); // 안내: 데스크 앞 — 얼굴 · 머리 모양이 보이게
  }
  L.labels.push({ name: '안내', x: rx + 38, y: ry + 24 });
  // 카페: 게이트 오른쪽 아래 카운터(주문 자리), 그 아래 원형 테이블 둘(마주 앉는 자리)
  const kx = right - 132;
  const ky = gy + 24;
  f('menuboard', kx + 8, gy + 10, 60, 8, false);
  const counter = f('cafe', kx, ky, 112, 20);
  f('stool', kx, gy + 6, 112, ky - gy - 6); // 카운터 뒤 (바리스타 자리)
  org.staff.filter((s) => s.post === 'barista').slice(0, 2).forEach((s, i) => L.seats.push({ id: s.id, x: kx + 22 + i * 50, y: ky - 21, dir: 'down', stand: true }));
  rest(counter.x + 30, counter.y + 34, '주문', 'stand', 'up');
  rest(counter.x + 80, counter.y + 34, '주문', 'stand', 'up');
  L.labels.push({ name: '카페', x: kx + 2, y: ky - 12 });
  for (const [tx, ty] of [[kx - 34, ky + 64], [kx + 20, ky + 64], [kx + 74, ky + 64], [kx - 7, ky + 104], [kx + 47, ky + 104]]) {
    f('bistro', tx, ty, 14, 14);
    f('chair', tx - 14, ty + 1, 10, 12, false);
    f('chair', tx + 18, ty + 1, 10, 12, false);
    rest(tx - 9, ty + 7, '카페', 'sit', 'right');
    rest(tx + 23, ty + 7, '카페', 'sit', 'left');
  }
  // 대기 공간: 마주 보는 소파 둘 · 낮은 탁자 (쉬는 자리)
  const wx = cx - 120;
  const wy = bottom - 120;
  f('rug', wx - 8, wy - 6, 136, 92, false);
  const tw = 100;
  const sofaTop = f('sofa', wx + 10, wy, tw, 16, true, { tone: 'leather' });
  f('table', wx + 30, wy + 28, 60, 22);
  const sofaBottom = f('sofa', wx + 10, wy + 62, tw, 16, true, { tone: 'leather', face: 'up' });
  for (const dx of [28, 72]) { rest(sofaTop.x + dx, sofaTop.y + 19, '로비', 'sit', 'down'); rest(sofaBottom.x + dx, sofaBottom.y + 19, '로비', 'sit', 'up'); }
  // 입주사 문: 왼쪽 벽 셋 · 오른쪽 벽(카페 아래) 둘 — 들어가지는 않고, 문 앞에서 E 로 그 회사 새 소식 (office.js)
  L.tenants = [];
  const slots = [[left, gy + 74], [left, gy + 139], [left, gy + 204], [right - 4, gy + 140], [right - 4, gy + 196]];
  (org.tenants ?? []).slice(0, slots.length).forEach((t, i) => {
    const [dx, dy] = slots[i];
    const onLeft = dx === left;
    f('tenantdoor', dx, dy, 4, 28, true, { color: t.color });
    L.tenants.push({ id: t.id, name: t.name, product: t.product, color: t.color, zone: { x: onLeft ? left : right - 26, y: dy, w: 26, h: 28 } });
    L.labels.push({ name: t.product ? `${t.name} · ${t.product}` : t.name, x: onLeft ? left + 7 : right - 7, y: dy + 8, anchor: onLeft ? 'left' : 'right' });
  });
  // 채우기: 게이트 양옆 화분, 가운데 개미 조형물, 유리 벽 앞 벤치 둘
  f('plant', posts[0] - 26, gy + 10, 16, 21);
  f('plant', posts[3] + 18, gy + 10, 16, 21);
  f('sculpture', cx - 14, gy + 104, 28, 28);
  f('bench', cx + 40, bottom - 16, 40, 10);
  f('bench', cx + 100, bottom - 16, 40, 10);
  // 우편함 · 화분
  f('mailbox', left, gy + 250, 14, 56);
  for (const [px, py] of [[left + 4, top + 4], [right - 20, top + 4], [right - 20, bottom - 27]]) f('plant', px, py, 16, 21);
  // 서서 수다 떠는 자리 — 같은 회사 둘이 여기서 만나 얘기한다 (office.js 잡담)
  L.hangouts = [{ x: cx - 40, y: gy + 152 }, { x: cx + 20, y: gy + 152 }, { x: cx + 54, y: bottom - 30 }, { x: cx + 114, y: bottom - 30 }, { x: kx - 44, y: ky + 40 }];
  L.blockers.push(...L.walls, ...L.furniture.filter((v) => v.block));
  return L;
}

export function makeOutside(org, inside) {
  const { W, H } = inside;
  const left = 18;
  const right = W - 18;
  const bh = 56; // 흡연 부스 높이
  const acrossY = H - 52; // 길 건너 가게
  const roadY = acrossY - 64;
  const wallBottom = roadY - (14 + bh + 36);
  const L = {
    W, H, top: 18, left, right, wallY: H, floorNo: 0, single: true, outside: true, wallBottom, roadY,
    pods: [], rooms: [], zones: [], furniture: [], walls: [], windows: [], blockers: [], rest: [], groups: [], labels: [],
  };
  const f = (...args) => { const it = item(...args); L.furniture.push(it); return it; };
  L.door = { x: 60, w: 30 };
  L.stairs = { x: L.door.x, y: wallBottom, w: L.door.w, h: 16 }; // 문 앞 발판
  L.blockers.push({ x: 0, y: 0, w: W, h: wallBottom }); // 건물
  f('road', 0, roadY, W, acrossY - roadY);
  f('shops', 0, acrossY, W, H - acrossY);
  for (const [name, x] of [['편의점', 40], ['카페', 160], ['김밥집', 290], ['약국', 410]]) L.labels.push({ name, x, y: acrossY + 16 });
  // 흡연 부스: 건물 벽에 딱 붙인 유리벽, 입구는 아래(보도 쪽) 가운데. 안에 벤치 · 스탠드 재떨이 · 공기청정기.
  // 부스 아래와 정류장 지붕 사이로 사람이 지나간다 (정류장 줄을 뚫고 돌아가지 않게)
  const bw = 84;
  const bx = right - bw - 36;
  const by = wallBottom;
  const glass = (x, y, w, h) => L.walls.push({ x, y, w, h, dir: w > h ? 'h' : 'v', glass: true });
  glass(bx, by, bw, 4); glass(bx, by, 4, bh); glass(bx + bw - 4, by, 4, bh);
  glass(bx, by + bh - 4, 28, 4); glass(bx + bw - 28, by + bh - 4, 28, 4);
  f('booth', bx, by, bw, bh, false);
  L.smokeArea = { x: bx + 4, y: by + 4, w: bw - 8, h: bh - 8 };
  f('bench', bx + 18, by + 8, 48, 10);
  f('ashtray', bx + 10, by + 30, 8, 12);
  f('purifier', bx + bw - 22, by + bh - 26, 14, 18);
  L.labels.push({ name: '흡연 구역', x: bx + 2, y: by - 13 });
  // 보도 소품 (회사 이름 간판은 로비 안에만)
  f('bikes', 170, wallBottom + 8, 46, 16);
  for (const lx of [30, 288]) f('lamp', lx, roadY - 16, 6, 6); // 오른쪽 가로등은 버스 정류장 바로 왼쪽
  for (const tx of [108, 194]) f('tree', tx, roadY - 22, 18, 16); // 벤치 양옆 (14칸 띄워)
  // 버스 정류장: 유리 지붕 · 벤치 · 표지판. 저녁엔 다른 회사 사람들이 줄 서서 버스(office.js)를 타고, 아침엔 내려서 건물로 들어간다
  f('busstop', 300, roadY - 30, 64, 16);
  L.busStop = { x: 300, y: roadY - 8, w: 64 };
  L.busLane = roadY + 2; // 버스 전용차로 (도로 맨 위)
  L.labels.push({ name: '버스 정류장', x: 302, y: roadY - 44 });
  f('bench', 140, roadY - 22, 40, 10);
  f('scooter', bx + bw - 30, roadY - 17, 22, 12); // 흡연 부스 앞 도로가
  // 청소개미(post 'outside')는 평소엔 보이지 않는다 — 부르면 정문에서 나타나 달려오고, 끝나면 정문으로 나가 사라진다
  L.seats = [];
  for (const s of org.staff) if (s.post === 'outside') L.seats.push({ id: s.id, x: L.door.x + 5, y: wallBottom + 2, dir: 'down', hidden: true });
  L.blockers.push(...L.walls, ...L.furniture.filter((v) => v.block));
  return L;
}

export function drawOutside(ctx, L) {
  const p = (color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  // 보도블록 (어긋나게 깐 벽돌)
  p('#c9c3b8', 0, L.wallBottom, L.W, L.roadY - L.wallBottom);
  for (let y = L.wallBottom, r = 0; y < L.roadY; y += 8, r += 1) {
    p('#b8b1a5', 0, y, L.W, 1);
    for (let x = r % 2 ? 6 : 0; x < L.W; x += 12) p('#b8b1a5', x, y, 1, 8);
  }
  p('#8f8a80', 0, L.roadY - 3, L.W, 3); p('#a9a397', 0, L.roadY - 3, L.W, 1); // 연석
  // 건물: 유리 커튼월 고층 빌딩 — 위층은 푸른 유리 패널 격자(층마다 띠 · 반사), 1층은 높은 유리 로비(안이 밝다),
  // 정문은 가운데가 갈라지는 자동문(위에 센서), 옆에 밀어서 여는 유리문, 문 위엔 조명 달린 차양
  const wb = L.wallBottom;
  const lobbyTop = wb - 52;
  const GLASS = ['#5d8db3', '#6a9bc0', '#5a88ad', '#76a7cb', '#628fb6'];
  p('#22303d', 0, 0, L.W, wb);
  for (let y = 8, fl = 0; y < lobbyTop - 6; y += 22, fl += 1) {
    for (let x = 0, col = 0; x < L.W; x += 20, col += 1) {
      p(GLASS[(col + fl * 2) % GLASS.length], x + 1, y, 18, 18);
      p('#9cc6e4', x + 1, y, 18, 1);
      if ((col + fl) % 7 === 0) p('rgba(255,255,255,0.22)', x + 5, y + 3, 2, 12); // 반사 줄
    }
    p('#1a2530', 0, y + 18, L.W, 4); // 층 사이 띠
  }
  p('#3a4552', 0, 0, L.W, 7); p('#56626f', 0, 6, L.W, 1); // 옥상 난간
  p('#1a2530', 0, lobbyTop - 3, L.W, 3);
  for (let x = 0; x < L.W; x += 16) {
    p('#a8d0ea', x + 1, lobbyTop, 15, wb - lobbyTop); p('#d6ecf7', x + 1, lobbyTop, 15, 2); p('#f3e6c4', x + 1, lobbyTop + 30, 15, 2); // 1층 유리 · 안쪽 조명
    p('#2a3846', x, lobbyTop, 1, wb - lobbyTop);
  }
  const door = L.door;
  const push = { x: door.x + door.w + 8, w: 18 };
  p('#2b3440', door.x - 14, lobbyTop - 8, push.x + push.w + 14 - (door.x - 14), 6); // 차양
  for (let x = door.x - 10; x < push.x + push.w + 10; x += 10) p('#f2d27a', x, lobbyTop - 2, 2, 1);
  // 자동문 — 두 짝, 가운데 틈, 위에 센서(초록불)
  p('#3a4552', door.x - 2, wb - 40, door.w + 4, 40);
  p('#b9e0f5', door.x, wb - 38, door.w / 2 - 1, 38); p('#b9e0f5', door.x + door.w / 2 + 1, wb - 38, door.w / 2 - 1, 38);
  p('#e8f6fd', door.x + 2, wb - 35, 2, 28); p('#e8f6fd', door.x + door.w / 2 + 3, wb - 35, 2, 28);
  p('#1a2530', door.x + door.w / 2 - 1, wb - 38, 2, 38);
  p('#1a2530', door.x + door.w / 2 - 5, wb - 45, 10, 4); p('#4ccb7a', door.x + door.w / 2 - 1, wb - 44, 2, 2);
  // 밀어서 여는 문 — 한 짝, 세로 손잡이
  p('#3a4552', push.x - 1, wb - 40, push.w + 2, 40);
  p('#b9e0f5', push.x + 1, wb - 38, push.w - 2, 38); p('#e8f6fd', push.x + 3, wb - 35, 2, 28);
  p('#c9ced6', push.x + push.w - 6, wb - 27, 2, 14); p('#8f97a3', push.x + push.w - 6, wb - 27, 2, 1);
  p('#5b5148', L.stairs.x, L.stairs.y, L.stairs.w, L.stairs.h); p('#6e6357', L.stairs.x + 2, L.stairs.y + 2, L.stairs.w - 4, L.stairs.h - 4); // 발판
  for (const f of L.furniture) DRAW[f.type]?.(p, f);
  for (const w of L.walls) glassRect(p, w);
}

// 차도: 아스팔트, 가운데 점선, 문 앞 횡단보도 (차는 drawLive)
// 우측통행 — 위(건물 쪽)부터 버스 전용차로(파란 선) · 왼쪽으로 가는 차로 · 노란 중앙선 · 오른쪽으로 가는 차로
function road(p, x, y, w, h) {
  p('#3b3f46', x, y, w, h); p('#2f3339', x, y, w, 2);
  p('#2f6fb3', x, y + 21, w, 2); // 버스 전용차로
  const mid = y + 41;
  for (let lx = x + 4; lx < x + w; lx += 24) p('#e8d36a', lx, mid, 12, 2);
  for (let cy = y + 6; cy < y + h - 4; cy += 6) p('#e6e2d9', 52, cy, 46, 3);
}
// 길 건너: 건너편 보도 한 줄, 그 위로 가게 앞면(줄무늬 차양 · 쇼윈도 · 문). 가게 이름은 이름표로 얹는다
function shops(p, x, y, w, h) {
  p('#c9c3b8', x, y, w, 8); p('#8f8a80', x, y, w, 2);
  const fronts = [['#2a9d8f', '#f4f4f5'], ['#6b4e3a', '#e0a63f'], ['#c0392b', '#f4f4f5'], ['#3f8f4f', '#f4f4f5']];
  const sw = Math.floor(w / fronts.length);
  fronts.forEach(([main, stripe], i) => {
    const sx = x + i * sw;
    p('#d6d1c6', sx, y + 8, sw, h - 8); p('#b9b4aa', sx + sw - 2, y + 8, 2, h - 8);
    for (let ax = sx + 4; ax < sx + sw - 6; ax += 8) { p(main, ax, y + 10, 4, 8); p(stripe, ax + 4, y + 10, 4, 8); } // 차양
    p('#2f3340', sx + 8, y + 22, sw - 40, h - 26); p('#9fd0ee', sx + 10, y + 24, sw - 44, h - 30); // 쇼윈도
    p('#2f3340', sx + sw - 26, y + 22, 16, h - 22); p('#c4e6f6', sx + sw - 24, y + 24, 12, h - 24); // 문
  });
}
// 흡연 부스 바닥 · 지붕 그림자
function booth(p, x, y, w, h) {
  p('#a9a59c', x, y, w, h);
  for (let ty = y; ty < y + h; ty += 10) p('#9d998f', x, ty, w, 1);
  p('rgba(0,0,0,0.08)', x, y, w, 6);
}
function bench(p, x, y, w) {
  p('#4a4f58', x + 2, y + 8, 2, 2); p('#4a4f58', x + w - 4, y + 8, 2, 2);
  p('#6b4e3a', x, y, w, 8); for (let sy = y + 1; sy < y + 8; sy += 3) p('#a07a5c', x + 1, sy, w - 2, 2);
}
// 스탠드 재떨이: 은색 기둥, 위에 모래
function ashtray(p, x, y) {
  p('#7f8794', x + 2, y + 4, 4, 8); p('#c9ccd3', x + 3, y + 4, 1, 8);
  p('#7f8794', x, y, 8, 5); p('#d9cfb5', x + 1, y + 1, 6, 3); p('#f4f4f5', x + 2, y + 1, 2, 1); p('#e0663a', x + 5, y + 2, 1, 1);
}
function purifier(p, x, y) {
  p('#c9ccd3', x, y, 14, 18); p('#eef0f3', x + 1, y + 1, 12, 16);
  for (let gy = y + 3; gy < y + 12; gy += 2) p('#c9ccd3', x + 3, gy, 8, 1);
  p('#4ccb7a', x + 6, y + 14, 2, 1);
}
// 간판: 짙은 판, 금색 테두리 (글씨는 이름표로 얹는다)
function sign(p, x, y, w, h) { p('#c9a227', x, y, w, h); p('#2f3340', x + 1, y + 1, w - 2, h - 2); }
function bikes(p, x, y, w) {
  p('#8f97a3', x, y + 7, w, 2);
  for (const [bx, c] of [[x + 2, '#c0392b'], [x + 24, '#2a9d8f']]) {
    p('#2b2f36', bx, y + 2, 4, 4); p('#2b2f36', bx + 14, y + 2, 4, 4); p(c, bx + 3, y + 3, 12, 2); p(c, bx + 8, y, 2, 4); p('#2b2f36', bx + 7, y, 4, 1);
  }
}
// 가로등: 기둥 받침 (빛나는 머리는 위로)
function lamp(p, x, y) { p('#2f3340', x, y, 6, 6); p('#3a3f48', x + 2, y - 26, 2, 26); p('#3a3f48', x + 2, y - 26, 8, 2); p('#ffe9a8', x + 7, y - 25, 4, 3); }
// 가로수: 쇠 덮개 위로 둥근 잎
function tree(p, x, y) {
  p('#5d636d', x, y + 4, 18, 12); p('#6b717b', x + 1, y + 5, 16, 10); p('#6b4e3a', x + 7, y + 2, 4, 8);
  p('#2f7a3f', x - 3, y - 18, 24, 20); p('#3f8f4f', x - 1, y - 20, 20, 20); p('#4f9f5c', x + 2, y - 17, 6, 5); p('#5cb06b', x + 11, y - 12, 5, 4);
}
// 배달 스쿠터
function scooter(p, x, y) {
  p('#2b2f36', x, y + 8, 5, 4); p('#2b2f36', x + 17, y + 8, 5, 4);
  p('#e0663a', x + 3, y + 4, 16, 5); p('#c0392b', x + 12, y, 9, 6); p('#f4f4f5', x + 14, y + 1, 5, 2); p('#3a3f48', x + 2, y + 1, 2, 4);
}
// 위에서 본 차 (dir: 'right' · 'left')
function car(p, x, y, color, dir) {
  const front = dir === 'right' ? x + 22 : x + 2;
  p('#15171d', x + 4, y - 1, 5, 2); p('#15171d', x + 21, y - 1, 5, 2); p('#15171d', x + 4, y + 13, 5, 2); p('#15171d', x + 21, y + 13, 5, 2);
  p(color, x, y, 30, 14); p('rgba(255,255,255,0.18)', x + 1, y + 1, 28, 2);
  p('#2b3a4a', front, y + 2, 6, 10); p('#2b3a4a', dir === 'right' ? x + 4 : x + 20, y + 3, 5, 8); p('#9fd0ee', front + 1, y + 3, 4, 8);
  p('#ffe9a8', dir === 'right' ? x + 29 : x, y + 2, 1, 3); p('#ffe9a8', dir === 'right' ? x + 29 : x, y + 9, 1, 3);
}
