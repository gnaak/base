import { readFileSync } from 'node:fs';
import { makeLayout, makeLobby, makeOutside } from './public/scene.js';

const org = JSON.parse(readFileSync(new URL('./staff.json', import.meta.url), 'utf8'));
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
let bad = 0;

for (const aspect of [1.3, 1.58, 2.0, 2.6]) {
  for (const floor of org.floors) {
    const L = makeLayout(org, floor.no, aspect);
    for (const [bw, bh, tag] of [[10, 4, 'player'], [14, 6, 'roomy']]) {
      const blocked = (x, y) => {
        const box = { x: x - bw / 2, y: y - bh + 1, w: bw, h: bh };
        if (box.x < L.left || box.x + box.w > L.right || box.y < L.top || box.y + box.h > L.H - 18) return true;
        return L.blockers.some((b) => overlaps(box, b));
      };
      const sx = Math.round(L.stairs.x + L.stairs.w / 2);
      const sy = Math.round(L.stairs.y + L.stairs.h / 2);
      const seen = new Set([`${sx},${sy}`]);
      const q = [[sx, sy]];
      if (blocked(sx, sy)) { console.log(`[${tag}] ${aspect} ${floor.name} 계단이 막힘`); bad += 1; continue; }
      while (q.length) {
        const [x, y] = q.pop();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x + dx},${y + dy}`;
          if (seen.has(k) || blocked(x + dx, y + dy)) continue;
          seen.add(k);
          q.push([x + dx, y + dy]);
        }
      }
      const near = (x, y) => {
        for (let r = 0; r <= 8; r += 1) for (let dx = -r; dx <= r; dx += 1) for (let dy = -r; dy <= r; dy += 1) if (seen.has(`${Math.round(x + dx)},${Math.round(y + dy)}`)) return true;
        return false;
      };
      const targets = [];
      for (const pod of L.pods) {
        for (const d of pod.desks) targets.push([d.id, d.x + 20, d.face === 'down' ? d.y : d.y + 44]); // 마주 앉는 윗줄은 위에서 다가간다
        if (pod.lead) targets.push([pod.lead.id, pod.lead.x + 46, pod.lead.y + pod.lead.len / 2]);
      }
      for (const r of L.rooms) {
        // 책상 앞 — 임원 책상은 보는 쪽 앞 (office.js approachPoint 와 같다)
        for (const d of r.desks) targets.push(d.exec && d.dir === 'right' ? [d.id, d.x + 46, d.y + d.len / 2] : d.exec ? [d.id, d.x + 24, d.y + 46] : [d.id, d.x + 20, d.y + 44]);
        // 대표가 앉고 일어나는 의자 곁 (office.js chairPoint 와 같다)
        for (const d of r.desks.filter((v) => v.exec && org.staff.find((s) => s.id === v.id)?.human)) {
          targets.push(d.dir === 'right' ? [`${d.id} 의자`, d.x + 12, d.y + d.len / 2 - 16] : [`${d.id} 의자`, d.x + 40, d.y + 12]);
        }
        for (const s of r.seats) targets.push([s.id, s.x + 10, s.dir === 'down' ? s.y - 6 : s.y + 28]);
        targets.push([`${r.name} 문`, r.door + 14, r.y + 8]);
      }
      const miss = targets.filter(([, x, y]) => !near(x, y)).map(([id]) => id);
      if (miss.length) { bad += tag === 'player' ? 1 : 0; console.log(`[${tag}] ${aspect} ${floor.name} 못 가는 곳: ${miss.join(', ')}`); }
    }
    // 가구끼리 겹침, 서 있는 쉬는 자리가 가구 안
    const solid = L.furniture.filter((f) => f.block);
    for (let i = 0; i < solid.length; i += 1) for (let j = i + 1; j < solid.length; j += 1) {
      if (overlaps(solid[i], solid[j])) { console.log(`${aspect} ${floor.name} 겹침: ${solid[i].type} · ${solid[j].type}`); bad += 1; }
    }
    if (solid.some((f) => overlaps(f, L.stairs))) { console.log(`${aspect} ${floor.name} 계단 위 가구`); bad += 1; }
    for (const s of L.rest.filter((v) => v.pose === 'stand')) {
      const box = { x: s.x - 4, y: s.y - 3, w: 8, h: 3 };
      const hit = L.blockers.find((b) => overlaps(box, b));
      if (hit) { console.log(`${aspect} ${floor.name} 쉬는 자리(${s.label})가 막힌 곳 위`, hit.type ?? 'wall'); bad += 1; }
    }
    console.log(`${aspect} ${floor.name} H=${L.H} wall=${L.wallY} rooms=${L.rooms.map((r) => `${r.name}:${r.w}x${r.h}`).join(' ')} rest=${L.rest.length} stairs=${L.stairs.x},${L.stairs.y}`);
    // 층이 하나면 1층 로비: 엘리베이터 앞에서 정문 안쪽 · 대기 소파 곁까지 걸어갈 수 있는지, 가구가 겹치지 않는지
    if (L.single) {
      const B = makeLobby(org, L, -1);
      const bx = (x, y) => ({ x: x - 5, y: y - 3, w: 10, h: 4 });
      const blockedB = (x, y) => { const b = bx(x, y); return b.x < B.left || b.x + b.w > B.right || b.y < B.top || b.y + b.h > B.H - 18 || B.blockers.some((v) => overlaps(b, v)); };
      const mid = (r) => [Math.round(r.x + r.w / 2), Math.round(r.y + r.h / 2)];
      const from = mid(B.links[1]);
      if (blockedB(...from)) { console.log(`${aspect} 로비: 엘리베이터 앞이 막힘`); bad += 1; }
      const seen = new Set([from.join(',')]);
      const q = [from];
      while (q.length) {
        const [x, y] = q.pop();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x + dx},${y + dy}`;
          if (!seen.has(k) && !blockedB(x + dx, y + dy)) { seen.add(k); q.push([x + dx, y + dy]); }
        }
      }
      const reach = ([x, y], r = 10) => { for (let dx = -r; dx <= r; dx += 1) for (let dy = -r; dy <= r; dy += 1) if (seen.has(`${x + dx},${y + dy}`)) return true; return false; };
      if (!reach(mid(B.links[-1]), 4)) { console.log(`${aspect} 로비: 정문까지 못 감`); bad += 1; }
      for (const r of B.rest) if (!reach([r.x, r.y], 14)) { console.log(`${aspect} 로비: 소파(${r.x},${r.y}) 곁에 못 감`); bad += 1; }
      const solidB = B.furniture.filter((f) => f.block);
      for (let i = 0; i < solidB.length; i += 1) for (let j = i + 1; j < solidB.length; j += 1) {
        if (overlaps(solidB[i], solidB[j])) { console.log(`${aspect} 로비 겹침: ${solidB[i].type} · ${solidB[j].type}`); bad += 1; }
      }
    }
    // 층이 하나면 입구 밖: 문 앞 발판에서 흡연 부스 재떨이 옆까지 걸어갈 수 있는지
    if (L.single) {
      const O = makeOutside(org, L);
      const box = (x, y) => ({ x: x - 5, y: y - 3, w: 10, h: 4 });
      const blockedOut = (x, y) => {
        const b = box(x, y);
        return b.x < O.left || b.x + b.w > O.right || b.y < O.top || b.y + b.h > O.H - 18 || O.blockers.some((v) => overlaps(b, v));
      };
      const start = [Math.round(O.stairs.x + O.stairs.w / 2), Math.round(O.stairs.y + O.stairs.h / 2)];
      const seen = new Set([start.join(',')]);
      const q = [start];
      while (q.length) {
        const [x, y] = q.pop();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x + dx},${y + dy}`;
          if (!seen.has(k) && !blockedOut(x + dx, y + dy)) { seen.add(k); q.push([x + dx, y + dy]); }
        }
      }
      const a = O.smokeArea;
      const inBooth = [...seen].some((k) => { const [x, y] = k.split(',').map(Number); return x > a.x && x < a.x + a.w && y > a.y && y < a.y + a.h; });
      if (!inBooth) { console.log(`${aspect} 밖: 흡연 부스 안까지 못 감`); bad += 1; }
      const solidOut = O.furniture.filter((f) => f.block && f.type !== 'road');
      for (let i = 0; i < solidOut.length; i += 1) for (let j = i + 1; j < solidOut.length; j += 1) {
        if (overlaps(solidOut[i], solidOut[j])) { console.log(`${aspect} 밖 겹침: ${solidOut[i].type} · ${solidOut[j].type}`); bad += 1; }
      }
    }
  }
}
console.log(bad ? `문제 ${bad}건` : '모두 통과');
process.exit(bad ? 1 : 0);
