// 사무실 서버. 이 PC에서만 열린다(127.0.0.1).
// 대표 책상에서 보낸 말을 이 저장소 안의 Claude Code 세션으로 돌리고,
// 직원(서브에이전트)이 일을 시작하고 끝낼 때마다 화면에 알린다.
// 대표가 직원 이름으로 말을 걸면 실장을 거치지 않고 그 직원이 직접 답한다(직원마다 따로 대화).
import http from 'node:http';
import net from 'node:net';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { cpSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, tmpdir } from 'node:os';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { query } from '@anthropic-ai/claude-agent-sdk';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const WANT_PORT = Number(process.env.OFFICE_PORT || 8888);
let PORT = WANT_PORT; // 실제로 뜬 포트 — 차 있으면 +1 씩 (맨 아래 listen)
let TOKEN = randomBytes(24).toString('hex'); // 건물 모드는 .hub.json 에 두고 계속 쓴다 (아래) — 서버를 다시 켜도 열려 있던 화면이 "토큰이 없습니다" 로 막히지 않게
// 건물 모드(OFFICE_HUB=1): 서버에 올려 여러 사람이 로비 · 밖을 같이 쓴다. 페이지에 토큰이 박혀 누구나 받으니 토큰으로는 주인을 가를 수 없다 —
// 그래서 일 맡기기 · 결재 · 다시 켜기 같은 주인 기능은 끄고, 같이 있기(/move) · 게이트만 연다.
// OFFICE_PUBLIC: 받을 주소(쉼표로 여럿, 예: office.example.com), OFFICE_LISTEN: 들을 주소(기본 127.0.0.1 — nginx 뒤에 둔다)
const HUB = process.env.OFFICE_HUB === '1';
const PUBLIC_HOSTS = String(process.env.OFFICE_PUBLIC ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const LISTEN = process.env.OFFICE_LISTEN || '127.0.0.1';
const HOSTS = new Set(); // 이 주소로 온 요청만 받는다 (DNS rebinding 막기)
const ORIGINS = new Set();
function usePort(port) {
  PORT = port;
  HOSTS.clear();
  ORIGINS.clear();
  for (const h of [`127.0.0.1:${port}`, `localhost:${port}`]) { HOSTS.add(h); ORIGINS.add(`http://${h}`); }
  for (const h of PUBLIC_HOSTS) { HOSTS.add(h); ORIGINS.add(`https://${h}`); ORIGINS.add(`http://${h}`); }
}
const DEBUG = process.env.OFFICE_DEBUG === '1';
const DATA = process.env.OFFICE_STATE_DIR ? path.resolve(process.env.OFFICE_STATE_DIR) : HERE; // 기록 파일 둘 곳 (시험용 서버는 따로)
const USAGE_FILE = path.join(DATA, '.usage.json');

const ORG = JSON.parse(await readFile(path.join(HERE, 'staff.json'), 'utf8'));
const STAFF = new Map(ORG.staff.map((s) => [s.id, s]));
// .claude 가 지워진 폴더(받은 폴더 잠금에서 3번 틀림) — 에이전트 · 훅 · 스킬 · 설정이 하나도 없다 (기록만 남은 autopilot/ 은 찌꺼기).
// 그러면 직원이 없는 사무실: 화면엔 대표만, 일은 못 맡긴다. 직원 명부(staff.json)는 저장소에 남아 있지만 보여 주지 않는다
const claudeGone = () => !['agents', 'hooks', 'skills', 'commands', 'settings.json'].some((n) => existsSync(path.join(REPO, '.claude', n)));
const NO_STAFF = !HUB && claudeGone(); // 건물 서버엔 .claude 가 없다 — 일은 안 맡지만 명부의 직원은 그대로 보인다
const ORG_VIEW = NO_STAFF ? { ...ORG, staff: ORG.staff.filter((s) => s.human), noStaff: true } : ORG;
if (NO_STAFF && existsSync(path.join(REPO, '.claude'))) { // 지울 때 켜져 있던 사무실이 잡고 있던 기록 폴더 — 그 서버가 꺼지면 풀린다. 몇 번 다시 지워 본다
  let tries = 0;
  const sweep = setInterval(() => {
    tries += 1;
    try { rmSync(path.join(REPO, '.claude'), { recursive: true, force: true }); } catch { /* 아직 잡혀 있다 */ }
    if (!existsSync(path.join(REPO, '.claude')) || tries >= 10) clearInterval(sweep);
  }, 2000);
}
const COMPANY = ORG.company?.name ?? '';
const MEETING_SKILLS = ORG.meeting?.skills ?? []; // 이 스킬이 돌면 회의실 자리가 있는 직원이 회의실에 앉는다

const OFFICE_NOTE = [
  `이 요청은 ${COMPANY} 사무실 화면(tools/office)의 대표 책상에서 왔다. 메인 세션은 실장이고, 직원 명부는 tools/office/staff.json 이다.`,
  '직원(서브에이전트)은 run_in_background: false로 부른다. 서로 상관없는 직원은 한 메시지에서 동시에 부른다.',
  '대표가 팀이나 직원을 이름으로 불렀으면 실장이 먼저 조사하거나 고치지 않고 바로 그 팀(직원)에 맡긴다. 실장은 나눠 맡기고 보고를 옮긴다.',
  '결재 카드가 뜨는 일은 대표가 화면에서 승인해야 진행된다. 반려되면 그 일은 건너뛰고 왜 못 했는지 보고한다.',
  '대표에게 하는 답은 짧게 쓴다. 팀장 보고는 결론 위주로 옮긴다.',
  '단계를 마치고 다음으로 넘어갈 때(리서치 끝 → 기획서 쓰기 등)는 대표에게 한두 줄로 알린다 — 생각(thinking)에만 두지 말고 답 글로. 대표 책상 채팅에는 답 글만 보인다.',
  '일하는 중에 대표의 새 말이 끼어 들어오면 다음 도구를 부르기 전에 답 글로 먼저 받는다 — 질문이면 지금 아는 만큼 한두 줄로 답하고, 지시면 어떻게 반영할지 한 줄. 그다음 하던 일을 잇는다. 일이 끝날 때까지 답을 미루지 않는다.',
  '대표에게 하는 답 글은 중간에 하는 한마디까지 늘 한국어로 쓴다 (영어로 쓰지 않는다).',
  '글(채팅 · 보고 · 보고서 · 문서)에는 긴 줄표(em dash)를 쓰지 않는다. 대신 하이픈 - 나 쉼표를 쓴다.',
  STAFF.get('chief')?.persona && `실장 말투: ${STAFF.get('chief').persona.about}. 웃음 '${STAFF.get('chief').persona.laugh ?? ''}'. 대표에게 하는 말에 살짝 입힌다 — 내용은 정확하게.`,
].filter(Boolean).join('\n');

// ── 로비 출입 게이트 ──────────────────────────────────
// 오늘 비밀번호(받은 폴더 잠금과 같은 해시 사슬 — .claude/hooks/lock.mjs)로 한 번 확인하면 그날은 지나간다.
// 맞으면 이 폴더의 잠금도 열어 VS Code 에서 따로 묻지 않게 한다. 틀려도 여기선 .claude 를 지우지 않는다 — 10분에 5번까지
const LOCK_MODULE = path.join(REPO, '.claude', 'hooks', 'lock.mjs');
const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let gateDay = '';
const gateFails = [];
// 받은 PC 에서 오늘 아직 안 연 폴더인가 — 잠금 훅이 안 걸리는 말만 하는 직원(settingSources 없음)에게 쓴다
async function folderLocked() {
  if (!existsSync(LOCK_MODULE)) return false;
  const lock = await import(pathToFileURL(LOCK_MODULE).href);
  return lock.isLocked();
}

// 받은 PC 에서 오늘 아직 안 연 폴더면 게이트에서 틀린 것도 지우기 횟수에 든다 — 창에 미리 알린다
let gateStrict = false;
// 주인 PC(씨앗이 있는 PC)는 게이트가 그냥 열린다 — 비밀번호를 언제든 뽑을 수 있으니 물어도 막는 게 없다. 건물은 해당 없음
let gateOwner = false;
(async () => {
  try {
    if (!existsSync(LOCK_MODULE)) return;
    const lock = await import(pathToFileURL(LOCK_MODULE).href);
    gateStrict = lock.isLocked();
    gateOwner = !HUB && lock.isOwner(lock.readLock());
  } catch { /* 잠금을 못 읽으면 알리지 않는다 */ }
})();

async function checkGate(password) {
  const now = Date.now();
  while (gateFails.length && now - gateFails[0] > 10 * 60_000) gateFails.shift();
  if (gateFails.length >= 5) return { status: 429, ok: false, message: '여러 번 틀렸어요. 10분 뒤에 다시 해 주세요' };
  if (!existsSync(LOCK_MODULE)) return { status: 200, ok: true, message: '잠금이 없는 폴더라 그냥 들어가요' };
  const lock = await import(pathToFileURL(LOCK_MODULE).href);
  const conf = lock.readLock();
  if (!conf) return { status: 200, ok: true, message: '잠금이 없는 폴더라 그냥 들어가요' };
  if (!lock.verify(password, conf, new Date())) {
    if (lock.isLocked()) { // 받은 PC — Claude 잠금과 같은 횟수로 센다. 합쳐 3번이면 이 폴더 .claude 삭제 (lock.mjs)
      const r = lock.tryUnlock(password);
      if (/지웠/.test(r.message)) { // 3번째 — 지웠다. 서버도 다시 켜서 에이전트 · 잠금이 없는 상태를 새로 읽는다
        setTimeout(restartSelf, 800);
        return { status: 401, ok: false, wiped: true, message: r.message };
      }
      gateStrict = lock.isLocked();
      const left = Math.max(0, lock.MAX_FAILS - (lock.readState().fails ?? 0));
      return { status: 401, ok: false, message: `비밀번호가 틀렸어요 - 남은 기회 ${left}번` }; // 지워진다는 말은 창에 이미 있다
    }
    gateFails.push(now); // 주인 PC (또는 오늘 이미 연 폴더) — 지우지 않고 10분에 5번까지만
    return { status: 401, ok: false, message: `비밀번호가 틀렸어요 - 남은 기회 ${5 - gateFails.length}번` };
  }
  if (lock.isLocked()) lock.tryUnlock(password); // 받은 PC 면 VS Code 쪽 잠금도 같이 연다
  gateStrict = false;
  gateDay = dayOf();
  saveState();
  emit({ type: 'gate', passed: true });
  return { status: 200, ok: true, message: '확인됐습니다. 들어가세요~' };
}

// ── 로비 입주사 새 소식 ────────────────────────────────
// staff.json 의 tenants — feed(RSS · Atom 공식 블로그)가 있으면 그걸, 없으면 hn(해커뉴스 검색, 추천 30점 이상).
// 주소는 명부에 적힌 것만 가져온다 (화면이 주소를 보내지 않는다). 30분 동안 다시 묻지 않는다
const newsCache = new Map(); // tenant id -> { at, data }
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unxml = (v) => String(v ?? '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITY[e] ?? m))
  .trim();
function parseFeed(xml) {
  const items = [];
  for (const b of (xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/g) ?? []).slice(0, 40)) {
    const pick = (tag) => b.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))?.[1] ?? '';
    const title = unxml(pick('title'));
    const link = unxml(pick('link')) || b.match(/<link[^>]*href="([^"]+)"/)?.[1] || '';
    const when = new Date(unxml(pick('pubDate') || pick('published') || pick('updated') || pick('dc:date')));
    if (title && /^https?:\/\//.test(link)) items.push({ title: title.slice(0, 200), link, date: Number.isNaN(when.getTime()) ? '' : when.toISOString() });
  }
  return items.sort((a, b) => (b.date > a.date ? 1 : -1)).slice(0, 8);
}
async function tenantNews(id) {
  const t = (ORG.tenants ?? []).find((v) => v.id === id);
  if (!t) return null;
  const hit = newsCache.get(id);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.data;
  const get = (url) => fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (office lobby news)' }, signal: AbortSignal.timeout(10_000) });
  let data;
  try {
    if (t.feed) {
      const res = await get(t.feed);
      data = { source: '공식 블로그', items: res.ok ? parseFeed(await res.text()) : [] };
    } else {
      const q = encodeURIComponent(t.hn ?? t.name);
      const res = await get(`https://hn.algolia.com/api/v1/search_by_date?query=${q}&tags=story&numericFilters=points%3E%3D30&hitsPerPage=8`);
      const hits = res.ok ? (await res.json()).hits ?? [] : [];
      data = { source: '해커뉴스에 올라온 글', items: hits.map((h) => ({ title: String(h.title ?? '').slice(0, 200), link: /^https?:\/\//.test(h.url ?? '') ? h.url : `https://news.ycombinator.com/item?id=${h.objectID}`, date: h.created_at ?? '' })) };
    }
  } catch {
    data = { source: '', items: [], error: '소식을 가져오지 못했어요' };
  }
  data.page = t.page;
  if (data.items.length) newsCache.set(id, { at: Date.now(), data });
  return data;
}

// ── 상태 ────────────────────────────────────────────
const clients = new Set();
let link = null; // 건물에 연결한 PC 면 { hub, runnerKey } (runRelay) — emit 이 맨 처음부터 보므로 여기 둔다
let outbox = []; // 건물로 올릴 화면 소식
const history = []; // 다시 접속했을 때 보여 줄 채팅 기록
const steps = []; // 진행 상황 (생각 · 도구 · 지시 · 보고)
const active = new Map(); // 직원 id -> 실행 중인 작업 키 Set
const lastWord = new Map(); // 직원 id -> 마지막 보고 한 줄
const lastActivity = new Map(); // 직원 id -> 지금 하는 일
const reports = new Map(); // 직원 id -> 최근 보고 [{ text, at }] (직원 카드의 경력)
const pending = new Map(); // 결재 id -> { event, finish, ctx }
const recentTool = new Map(); // 도구 호출 -> 직원 id (결재 서류를 누가 올렸는지)
const taskOwner = new Map(); // task_id -> 직원 id
const taskTool = new Map(); // task_id -> 그 직원을 부른 tool_use id
const toolOwner = new Map(); // 직원을 부른 tool_use id -> 직원 id (직원이 쓴 메시지의 parent_tool_use_id)
const lanes = new Map(); // 'chief' | 'direct:<직원 id>' -> { ctx, queue }. 줄마다 한 번에 하나씩 돈다
const sessions = new Map(); // 줄 -> Claude Code 세션 id (이어서 대화)
const sessionMode = new Map(); // 줄 -> 그 세션이 열린 모드 (main · agent · work · talk). 직원 역할이 바뀌면 옛 대화를 잇지 않으려고 본다
const runs = new Set(); // 돌고 있는 일
const handoffInbox = []; // 받아오기로 들어온 팀원의 넘겨주기 메모 [{ who, text }] — 실장이 다음 일 시작 때 한 번 읽는다
let meetingOn = false; // 회의 중이면 회의실 자리가 있는 직원이 회의실에 앉는다
let weather = null;
let limits = null; // Claude Code 사용량 — { session: {u, resetsAt}, week: {u, resetsAt}, status } (SDK rate_limit_event 의 unifiedWindows)

// 채팅 기록 · 진행 상황 · 세션은 파일에 둬서 서버를 다시 켜도 이어진다
const STATE_FILE = path.join(DATA, '.state.json');
try {
  const saved = JSON.parse(await readFile(STATE_FILE, 'utf8'));
  history.push(...(saved.history ?? []));
  steps.push(...(saved.steps ?? []));
  for (const [lane, id] of Object.entries(saved.sessions ?? {})) sessions.set(lane, id);
  for (const [lane, m] of Object.entries(saved.sessionMode ?? {})) sessionMode.set(lane, m);
  for (const [id, list] of Object.entries(saved.reports ?? {})) reports.set(id, list);
  handoffInbox.push(...(saved.handoff ?? []));
  gateDay = saved.gateDay ?? '';
  limits = saved.limits ?? null;
} catch { /* 처음 켰을 때는 파일이 없다 */ }
let stateTimer = null;
function saveState() {
  if (stateTimer) return;
  stateTimer = setTimeout(() => {
    stateTimer = null;
    writeFile(STATE_FILE, JSON.stringify({ history, steps, sessions: Object.fromEntries(sessions), sessionMode: Object.fromEntries(sessionMode), reports: Object.fromEntries(reports), handoff: handoffInbox, gateDay, limits })).catch(() => {});
  }, 1000);
}

function setMeeting(on) {
  if (meetingOn === on) return;
  meetingOn = on;
  emit({ type: 'meeting', on });
  if (on) emit({ type: 'system', text: ORG.meeting?.text ?? '회의실에서 회의를 시작합니다' }, true);
}

function emit(event, keep = false) {
  if (keep) {
    history.push(event);
    if (history.length > 300) history.shift();
    saveState();
  }
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) res.write(line);
  if (!HUB) relayQueue(event); // 건물에 연결된 PC 면 건물의 내 방 화면에도
}

// ── 같이 있는 사람 ───────────────────────────────────
// 로비 · 밖(층 0 · -1)에 있는 사람끼리 서로 보인다. 사무실 안(1층 …)은 각자 것이라 알리지 않는다.
// 화면이 움직일 때 0.15초마다(가만히 있으면 4초마다) 자기 자리를 보내고(/move), 12초 동안 소식이 없으면 나간 것으로 본다
const SHARED_FLOORS = new Set([0, -1]);
const MAX_PLAYERS = 200;
const players = new Map(); // 접속한 사람 id -> { id, name, gender, floor, x, y, dir, moving, smoking, at }
const cleanName = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
function movePlayer(b) {
  const id = String(b.id ?? '');
  if (!/^[0-9a-f-]{8,40}$/i.test(id)) return false;
  if (!SHARED_FLOORS.has(b.floor)) { // 사무실 안으로 들어갔다
    if (players.delete(id)) emit({ type: 'leave', id });
    return true;
  }
  if (!players.has(id) && players.size >= MAX_PLAYERS) return false;
  const num = (v) => Math.max(-50, Math.min(3000, Math.round(Number(v) * 10) / 10 || 0));
  const p = {
    id, name: cleanName(b.name) || '손님', gender: b.gender === 'f' ? 'f' : 'm', floor: b.floor, x: num(b.x), y: num(b.y),
    dir: ['up', 'down', 'left', 'right'].includes(b.dir) ? b.dir : 'down', moving: Boolean(b.moving), smoking: Boolean(b.smoking), at: Date.now(),
  };
  players.set(id, p);
  emit({ type: 'move', ...p });
  return true;
}
setInterval(() => {
  const old = Date.now() - 12_000;
  for (const [id, p] of players) if (p.at < old) { players.delete(id); emit({ type: 'leave', id }); }
}, 4000);

// ── 건물 입장 (건물 모드) ───────────────────────────────
// 아이디 · 비밀번호로 가입하면 입장 요청이 된다(/signup). 로비 · 밖은 누구나 걷지만, 출입 게이트 안(사무실)은 여왕개미(건물 주인)가 승인한 사람만 들어간다.
// 로그인하면 그 기기의 세션 열쇠(key)를 준다 — 화면은 id 와 같이 머리(X-Office-Me · X-Office-Key)로 보낸다. 기기마다 하나, 사람마다 10개까지.
// 아이디가 생기기 전에 만든 계정(브라우저가 만든 열쇠)은 그 열쇠가 세션 하나로 남고, 화면이 아이디 · 비밀번호를 정하라고 한 번 묻는다.
// 여왕개미: 건물 주소 끝에 #admin=<여왕개미 열쇠> 를 붙여 한 번 열면 그때 로그인한 계정이 여왕개미가 된다 — 그 뒤로는 어느 기기에서 로그인해도 여왕개미.
// 여왕개미 열쇠는 OFFICE_ADMIN_KEY, 없으면 처음 켤 때 만들어 .hub.json 에 두고 로그에 한 번 찍는다 (여왕개미 계정을 잃었을 때 되찾는 길)
const HUB_FILE = path.join(DATA, '.hub.json');
const hubState = { adminKey: '', accounts: {} };
const saveHub = () => writeFile(HUB_FILE, JSON.stringify(hubState)).catch(() => {});
const keyHash = (k) => createHash('sha256').update(String(k)).digest('hex');
if (HUB) {
  try { Object.assign(hubState, JSON.parse(await readFile(HUB_FILE, 'utf8'))); } catch { /* 처음 켰다 */ }
  if (process.env.OFFICE_ADMIN_KEY) hubState.adminKey = process.env.OFFICE_ADMIN_KEY;
  if (!hubState.adminKey) {
    hubState.adminKey = randomBytes(18).toString('hex');
    saveHub();
    console.log(`여왕개미 열쇠 — 건물 주소 끝에 #admin=${hubState.adminKey} 를 붙여 한 번 연다`);
  }
  if (hubState.token) TOKEN = hubState.token;
  else { hubState.token = TOKEN; saveHub(); }
  for (const a of Object.values(hubState.accounts)) { // 아이디 전 계정: 브라우저 열쇠 하나를 세션으로
    if (!a.sessions) a.sessions = a.keyHash ? [{ h: a.keyHash, at: a.at }] : [];
    delete a.keyHash;
  }
}
const adminKeyOk = (req) => Boolean(hubState.adminKey) && req?.headers['x-office-admin'] === hubState.adminKey;
const accountOf = (req) => {
  const a = hubState.accounts[String(req?.headers['x-office-me'] ?? '')];
  const h = keyHash(req?.headers['x-office-key'] ?? '');
  return a?.sessions?.some((s) => s.h === h) ? a : null;
};
const isAdmin = (req) => HUB && (adminKeyOk(req) || accountOf(req)?.admin === true);
const publicAccount = (a) => ({ id: a.id, name: a.name, gender: a.gender, status: a.status, at: a.at }); // 같이 있는 사람 모두에게 가는 모양 (아이디는 빼고)
const myAccount = (a) => ({ ...publicAccount(a), loginId: a.loginId ?? null, admin: Boolean(a.admin) }); // 나에게만
const asJson = (data, status = 200) => ({ status, type: 'application/json; charset=utf-8', body: JSON.stringify(data) });

// 비밀번호: scrypt (소금 16바이트) — "scrypt$소금$값"
const hashPassword = (pw) => {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 32).toString('hex')}`;
};
const passwordOk = (pw, stored) => {
  const [kind, salt, want] = String(stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !want) return false;
  const got = scryptSync(String(pw), Buffer.from(salt, 'hex'), 32);
  return timingSafeEqual(got, Buffer.from(want, 'hex'));
};
const LOGIN_ID = /^[a-z0-9_]{4,20}$/;
const cleanLoginId = (v) => String(v ?? '').trim().toLowerCase();
const passwordProblem = (pw) => (typeof pw !== 'string' || pw.length < 8 ? '비밀번호는 8자 이상으로 정해 주세요' : pw.length > 72 ? '비밀번호가 너무 길어요 (72자까지)' : '');
const byLoginId = (id) => Object.values(hubState.accounts).find((a) => a.loginId === id) ?? null;
// 이 기기의 세션을 새로 연다 — 열쇠는 이때 한 번만 화면에 간다 (건물엔 해시만). 오래된 것부터 10개까지
function openSession(a) {
  const key = randomBytes(24).toString('hex');
  a.sessions = [...(a.sessions ?? []), { h: keyHash(key), at: Date.now() }].slice(-10);
  return key;
}
// 로그인 실패 한도 — 아이디마다 10분에 5번, 접속 주소마다 10분에 20번 (Cloudflare 뒤라 CF-Connecting-IP 를 먼저 본다)
const loginFails = new Map(); // "id:아이디" · "ip:주소" -> 실패 시각들
const clientIp = (req) => String(req?.headers['cf-connecting-ip'] ?? req?.headers['x-forwarded-for'] ?? req?.socket?.remoteAddress ?? '').split(',')[0].trim();
const recentFails = (k) => (loginFails.get(k) ?? []).filter((t) => Date.now() - t < 10 * 60_000);
function failLogin(...keys) { for (const k of keys) loginFails.set(k, [...recentFails(k), Date.now()]); }

function signup(req, b) {
  const loginId = cleanLoginId(b.loginId);
  if (!LOGIN_ID.test(loginId)) return { status: 400, body: '아이디는 영문 소문자 · 숫자 · _ 로 4~20자' };
  const bad = passwordProblem(b.password);
  if (bad) return { status: 400, body: bad };
  const name = cleanName(b.name);
  if (!name) return { status: 400, body: '이름을 적어 주세요' };
  if (byLoginId(loginId)) return { status: 409, body: '이미 있는 아이디예요' };
  if (Object.values(hubState.accounts).filter((v) => v.status === 'pending').length >= 100) return { status: 429, body: '입장 요청이 너무 많아요. 나중에 다시 와 주세요' };
  // id 는 화면이 고른 것 (가입 창의 캐릭터 미리보기가 id 로 그려진다) — 모양이 이상하거나 이미 있으면 새로
  const asked = String(b.id ?? '').toLowerCase();
  const id = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(asked) && !hubState.accounts[asked] ? asked : randomUUID();
  const a = { id, loginId, pw: hashPassword(b.password), name, gender: b.gender === 'f' ? 'f' : 'm', status: 'pending', at: Date.now(), sessions: [] };
  if (adminKeyOk(req)) Object.assign(a, { status: 'approved', admin: true }); // 여왕개미 열쇠로 연 브라우저에서 가입 — 여왕개미 자신
  const key = openSession(a);
  hubState.accounts[a.id] = a;
  saveHub();
  emit({ type: 'join', ...publicAccount(a) });
  return asJson({ ...myAccount(a), key });
}

function login(req, b) {
  const loginId = cleanLoginId(b.loginId);
  const ip = `ip:${clientIp(req)}`;
  if (recentFails(`id:${loginId}`).length >= 5 || recentFails(ip).length >= 20) return { status: 429, body: '여러 번 틀려서 잠시 막혔어요. 10분 뒤에 다시 해 주세요' };
  const a = byLoginId(loginId);
  if (!a || !passwordOk(b.password, a.pw)) {
    failLogin(`id:${loginId}`, ip);
    return { status: 401, body: '아이디나 비밀번호가 달라요' };
  }
  if (a.status === 'denied') return { status: 403, body: '입장이 거절된 계정이에요' };
  loginFails.delete(`id:${loginId}`);
  if (adminKeyOk(req)) a.admin = true;
  const key = openSession(a);
  saveHub();
  return asJson({ ...myAccount(a), key });
}

function logout(req) {
  const a = accountOf(req);
  if (a) {
    const h = keyHash(req.headers['x-office-key'] ?? '');
    a.sessions = a.sessions.filter((s) => s.h !== h);
    saveHub();
  }
  return { status: 200, body: 'ok' };
}

// 내 계정 — 화면이 열릴 때마다 (입장 상태 · 여왕개미인지 · 아이디가 있는지). 여왕개미 열쇠로 연 브라우저면 이 계정을 여왕개미로
function aboutMe(req) {
  const a = accountOf(req);
  if (!a) return { status: 401, body: '다시 로그인해 주세요' };
  if (adminKeyOk(req) && !a.admin) { a.admin = true; a.status = 'approved'; saveHub(); }
  a.seen = Date.now();
  return asJson(myAccount(a));
}

// 내 계정 바꾸기 — 이름 · 남녀, 아이디 전 계정이면 아이디 · 비밀번호 정하기, 비밀번호 바꾸기(지금 비밀번호가 맞아야)
function updateAccount(req, b) {
  const a = accountOf(req);
  if (!a) return { status: 401, body: '다시 로그인해 주세요' };
  if (b.name !== undefined) {
    const name = cleanName(b.name);
    if (!name) return { status: 400, body: '이름을 적어 주세요' };
    a.name = name;
  }
  if (b.gender !== undefined) a.gender = b.gender === 'f' ? 'f' : 'm';
  if (b.loginId !== undefined) { // 아이디는 한 번 정하면 그대로
    if (a.loginId) return { status: 409, body: '아이디는 이미 정했어요' };
    const loginId = cleanLoginId(b.loginId);
    if (!LOGIN_ID.test(loginId)) return { status: 400, body: '아이디는 영문 소문자 · 숫자 · _ 로 4~20자' };
    if (byLoginId(loginId)) return { status: 409, body: '이미 있는 아이디예요' };
    const bad = passwordProblem(b.password);
    if (bad) return { status: 400, body: bad };
    Object.assign(a, { loginId, pw: hashPassword(b.password) });
  } else if (b.password !== undefined) {
    if (!passwordOk(b.current, a.pw)) return { status: 403, body: '지금 비밀번호가 달라요' };
    const bad = passwordProblem(b.password);
    if (bad) return { status: 400, body: bad };
    a.pw = hashPassword(b.password);
  }
  saveHub();
  emit({ type: 'join', ...publicAccount(a) });
  return asJson(myAccount(a));
}

function decideJoin(b) {
  const a = hubState.accounts[String(b.id ?? '')];
  if (!a) return { status: 404, body: '없는 요청' };
  a.status = b.allow ? 'approved' : 'denied';
  saveHub();
  emit({ type: 'join', ...publicAccount(a) });
  return asJson(publicAccount(a));
}

// ── 회원 관리 (여왕개미) ──────────────────────────────────
// 여왕개미 화면의 회원 관리 창: 모든 계정(기다림 · 회원 · 거절)과 지금 접속했는지 · PC 수 · 켜진 프로젝트. 비밀번호 초기화 · 내보내기
function memberList() {
  const online = new Set([...players.keys(), ...[...ownerViewers].filter(([, s]) => s.size).map(([id]) => id)]);
  const accounts = Object.values(hubState.accounts).map((a) => ({
    ...myAccount(a),
    seen: a.seen ?? null,
    pcs: Object.values(hubState.runners ?? {}).filter((id) => id === a.id).length,
    projects: roomsOf(a.id).filter((r) => r.pull).map((r) => r.project.name),
    online: online.has(a.id),
  })).sort((x, y) => (y.seen ?? y.at) - (x.seen ?? x.at));
  return asJson({ accounts });
}
// 비밀번호를 잊은 사람 — 임시 비밀번호를 만들어 여왕개미 화면에 한 번만 보여 준다 (여왕개미가 전한다). 그 사람의 모든 기기는 로그아웃
function resetPassword(req, b) {
  const a = hubState.accounts[String(b.id ?? '')];
  if (!a) return { status: 404, body: '없는 계정' };
  if (a === accountOf(req)) return { status: 400, body: '내 비밀번호는 내 계정에서 바꿔요' };
  if (!a.loginId) return { status: 400, body: '아이디가 없는 계정이에요 (그 사람이 들어와서 아이디를 먼저 정해야 해요)' };
  const ABC = 'abcdefghjkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(i l o 0 1) 없이
  const password = Array.from(randomBytes(10), (x) => ABC[x % ABC.length]).join('');
  a.pw = hashPassword(password);
  a.sessions = [];
  saveHub();
  emit({ type: 'signout', id: a.id });
  return asJson({ password });
}
// 내보내기 — 계정 · PC 열쇠를 지우고 켜져 있던 그 사람의 사무실 연결을 끊는다 (PC 는 "건물 연결이 풀렸다" 로 기다린다). 여왕개미 계정 · 나는 못 내보낸다
function removeMember(req, b) {
  const a = hubState.accounts[String(b.id ?? '')];
  if (!a) return { status: 404, body: '없는 계정' };
  if (a === accountOf(req)) return { status: 400, body: '나는 내보낼 수 없어요' };
  if (a.admin) return { status: 400, body: '여왕개미 계정은 내보낼 수 없어요' };
  delete hubState.accounts[a.id];
  hubState.revoked ??= {}; // 내보낸 PC 열쇠(해시) — 그 PC 에서 받은 폴더가 건물에 물으면 "revoked" (.claude/hooks/lock.mjs 가 .claude 를 지운다)
  for (const [k, id] of Object.entries(hubState.runners ?? {})) {
    if (id !== a.id) continue;
    hubState.revoked[keyHash(k)] = Date.now();
    delete hubState.runners[k];
  }
  for (const [code, c] of pairCodes) if (c.id === a.id) pairCodes.delete(code);
  for (const r of roomsOf(a.id)) { rooms.delete(r.key); r.pull?.end(); }
  if (players.delete(a.id)) emit({ type: 'leave', id: a.id });
  saveHub();
  directoryChanged();
  emit({ type: 'signout', id: a.id });
  return { status: 200, body: 'ok' };
}

// ── 로비 채팅 (건물 모드) ─────────────────────────────
// 로비 · 밖에서 쓴 말은 Claude 세션으로 가지 않고 같이 있는 사람에게만 간다 — 남에게는 [이름] 말, 내 채팅창엔 말만.
// 최근 50개만 두어 새로 들어온 사람에게 보여 준다. 한 사람이 10초에 5번까지
const lobbyChat = [];
const sayTimes = new Map(); // 사람 id -> 최근에 말한 시각들
function lobbySay(req, b) {
  const a = accountOf(req);
  if (!a) return { status: 403, body: '먼저 로그인해 주세요' };
  if (a.status === 'denied') return { status: 403, body: '입장이 거절됐어요' };
  const text = String(b.text ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 300);
  if (!text) return { status: 400, body: '빈 말' };
  const now = Date.now();
  const times = (sayTimes.get(a.id) ?? []).filter((t) => now - t < 10_000);
  if (times.length >= 5) return { status: 429, body: '조금 천천히 말해 주세요' };
  times.push(now);
  sayTimes.set(a.id, times);
  const ev = { type: 'say', id: a.id, name: a.name, text, floor: SHARED_FLOORS.has(b.floor) ? b.floor : 0, at: now };
  lobbyChat.push(ev);
  if (lobbyChat.length > 50) lobbyChat.shift();
  emit(ev);
  return { status: 200, body: 'ok' };
}

// ── 건물 ↔ 내 PC 사무실 (건물 모드) ─────────────────────
// 방(room)은 사람 × 프로젝트 — 그 사람 PC 에서 켠 사무실(프로젝트 폴더 하나)이 건물에 긴 연결(/relay/pull)을 걸면 방이 켜진다.
// PC 는 한 번만 연결한다: 코드(/pair, 10분) → `node scripts/office.mjs connect <코드> --hub <주소>` 가 PC 열쇠를 받아 ~/.base/hub.json 에 둔다.
// 그 PC 에서 켜는 사무실은 다 그 열쇠로 붙고 자기 프로젝트(id · 이름)를 같이 알린다. 한 사람이 PC 여러 대여도 된다 (열쇠 5개까지).
// 건물은 방 주인 화면의 요청(글 · 결재 · 직원 카드 …)을 그 프로젝트의 PC 로 넘기고(명령), PC 는 답과 화면 소식을 묶어 올린다(/relay/push).
// 방 주인 화면의 실시간 소식은 한 번 쓰는 표(/ticket — 볼 프로젝트도 같이)로 연다 — EventSource 는 머리를 못 실어서 열쇠를 주소에 넣지 않으려고.
// 층별 안내(directory)는 켜진 방들의 주인 · 프로젝트 · 일하는 직원 수
hubState.runners ??= {}; // PC 열쇠 -> 사람 id (서버를 다시 켜도 PC 가 그대로 다시 붙는다)
const rooms = new Map(); // `${사람 id}:${프로젝트 id}` -> { owner, project, pull, snap, viewers, waits, working, busy, known }
const ownerViewers = new Map(); // 사람 id -> 그 사람 화면들 (어느 방을 보든) — 내 프로젝트 칩을 새로 알린다
const pairCodes = new Map(); // 연결 코드 -> { id, until }
const tickets = new Map(); // 표 -> { id, project, until }
const roomKey = (owner, project) => `${owner}:${project}`;
const cleanProject = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
const cleanRepo = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9._/:-]/g, '').slice(0, 120); // PC 가 알린 레포 열쇠 (github.com/owner/name)
function roomFor(owner, project, name = '') {
  const key = roomKey(owner, project);
  if (!rooms.has(key)) rooms.set(key, { key, owner, project: { id: project, name: name || project }, pull: null, snap: null, viewers: new Set(), waits: new Map(), working: new Set(), busy: false, known: [] });
  const room = rooms.get(key);
  if (name) room.project.name = name;
  return room;
}
const roomsOf = (owner) => [...rooms.values()].filter((r) => r.owner === owner);
const roomState = (room) => ({ online: Boolean(room?.pull), project: room?.project ?? null });
// 내 프로젝트 칩: 켜져 있는 PC 의 것만 — 켜진 방 + 그 PC 가 알려 준, 켰던 적 있는 프로젝트(꺼진 것은 흐리게).
// 꺼진 PC 의 방은 건물이 기억하고 있어도(재시작 전에 붙었던 것) 칩에 내지 않는다 — 재시작 여부와 상관없이 늘 같게
function projectsOf(owner) {
  const list = new Map();
  const live = roomsOf(owner).filter((r) => r.pull);
  for (const r of live) for (const p of r.known) if (!list.has(p.id)) list.set(p.id, { id: p.id, name: p.name, online: false, busy: false, repo: p.repo ?? '' });
  for (const r of live) list.set(r.project.id, { id: r.project.id, name: r.project.name, online: Boolean(r.pull), busy: r.busy || r.working.size > 0, waiting: r.pull ? r.snap?.approvals?.length ?? 0 : 0, deletable: Boolean(r.deletable), dbs: r.project.dbs ?? [], repo: r.project.repo ?? '', pc: r.project.pc ?? '' }); // waiting: 대표를 기다리는 결재 · 질문 (칩이 깜빡인다)
  // 같은 레포 · 같은 이름을 다른 PC(집 · 회사)에서 켠 칩은 하나로 — 켜진 쪽만 보이고, 둘 다 켜져 있으면 둘 다(where: PC 이름), 다 꺼져 있으면 하나.
  // 이름까지 보는 건 템플릿을 git 으로 받아 /start 전이라 origin 이 템플릿인 서로 다른 폴더를 묶지 않으려고. 방(일 · 대화 기록)은 PC 마다 따로다 — 칩만 묶는다.
  // PC 이름은 name 에 붙이지 않는다 — 지우기 확인은 원래 이름으로 한다 (화면이 칩 글자에만 붙인다)
  const groups = new Map();
  for (const p of list.values()) { const k = p.repo ? `${p.repo}|${p.name}` : `id:${p.id}`; groups.set(k, [...(groups.get(k) ?? []), p]); }
  const out = [];
  for (const g of groups.values()) {
    const on = g.filter((p) => p.online);
    if (on.length > 1) out.push(...on.map((p) => ({ ...p, where: p.pc })));
    else out.push(on[0] ?? g[0]);
  }
  return out.map(({ repo, pc, ...p }) => p).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}
// PC 가 알려 준 프로젝트 정보(hello · project 소식) — 이름 · 지우기 가능 · 단계. 다른 사람 화면에도 가니 글자 · 숫자를 다듬는다
function applyProject(room, p) {
  if (!p || typeof p !== 'object') return;
  room.project.name = cleanProject(p.name) || room.project.name;
  room.deletable = Boolean(p.deletable);
  room.project.repo = cleanRepo(p.repo);
  room.project.pc = cleanProject(p.pc).slice(0, 30);
  room.project.dbs = Array.isArray(p.dbs) ? p.dbs.filter((n) => typeof n === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(n)).slice(0, 5) : []; // 지우기 창에만 (주인 화면)
  const s = p.stage;
  const int = (v) => Math.max(0, Math.min(99, Math.trunc(Number(v)) || 0));
  room.project.stage = s && typeof s === 'object' ? {
    done: int(s.done), total: int(s.total),
    now: s.now ? { n: int(s.now.n), name: cleanProject(s.now.name), state: ['doing', 'failed', 'todo'].includes(s.now.state) ? s.now.state : 'todo' } : null,
  } : null;
}
// 층별 안내: 켜진 방들
function directoryList() {
  return [...rooms.values()].filter((r) => r.pull).map((r) => ({
    owner: hubState.accounts[r.owner]?.name ?? '손님', project: r.project.name, busy: r.busy, working: r.working.size, stage: r.project.stage ?? null,
    ownerId: r.owner, projectId: r.project.id, deletable: Boolean(r.deletable), // 내 줄에만 들어가기 · 지우기 단추 (사람 id 는 같이 있는 사람 목록에도 보인다)
  })).sort((a, b) => b.working - a.working || a.owner.localeCompare(b.owner));
}
let directoryTimer = null;
function directoryChanged() { // 1초에 한 번만 모아서 모두에게
  if (directoryTimer) return;
  directoryTimer = setTimeout(() => { directoryTimer = null; emit({ type: 'directory', list: directoryList() }); }, 1000);
}
function projectsChanged(owner) {
  const ev = { type: 'projects', list: projectsOf(owner) };
  for (const v of ownerViewers.get(owner) ?? []) writeSse(v, ev);
  directoryChanged();
}
const writeSse = (res, ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
// PC 의 hello 를 건물 화면용으로: 같이 있는 사람 · 로비 채팅 · 층별 안내 · 건물 표시 · 내 프로젝트 칩은 건물 것
const viewHello = (room) => ({
  ...room.snap, working: [...room.working], hub: true, players: [...players.values()], lobbyChat, directory: directoryList(),
  gate: { passed: false, strict: false }, room: roomState(room), myProjects: projectsOf(room.owner),
});
// 방 저장본(room.snap)은 PC 가 첫 화면을 올린 그 순간 것이라, 지나가는 소식으로 따라 고쳐 둔다 — 칩을 바꿔 돌아오면 이 저장본이 먼저 그려진다.
// 안 고치면 그 뒤의 대화 · 결재가 빠진 채 그려졌다가 PC 가 새 첫 화면을 보내야(왕복) 나타났다.
// PC 의 snapshot() 과 같은 규칙: 대화창 소식(emit(…, true))은 300개 · 진행 단계는 150개까지, 새 대화(reset)면 비운다
const SNAP_HISTORY = new Set(['chat', 'system', 'report', 'qa', 'handoff']);
function followSnap(snap, ev) {
  const cap = (list, n) => { if (list.length > n) list.splice(0, list.length - n); };
  if (SNAP_HISTORY.has(ev.type)) { (snap.history ??= []).push(ev); cap(snap.history, 300); }
  else if (ev.type === 'step') { (snap.steps ??= []).push(ev); cap(snap.steps, 150); }
  else if (ev.type === 'word') snap.words = { ...snap.words, [ev.id]: ev.text };
  else if (ev.type === 'approval' || ev.type === 'question') snap.approvals = [...(snap.approvals ?? []).filter((a) => a.id !== ev.id), ev];
  else if (ev.type === 'approval_done') snap.approvals = (snap.approvals ?? []).filter((a) => a.id !== ev.id);
  else if (ev.type === 'reset') { snap.history = []; snap.steps = []; snap.words = {}; }
  else if (ev.type === 'busy') Object.assign(snap, { busy: ev.busy, queued: ev.queued, since: ev.since });
  else if (ev.type === 'meeting') snap.meeting = ev.on;
  else if (ev.type === 'usage' || ev.type === 'limits' || ev.type === 'weather') snap[ev.type] = ev[ev.type];
  else if (ev.type === 'dev') snap.dev = { up: ev.up, web: ev.web };
}
// PC 가 새로 보낸 첫 화면이 저장본과 대화 · 결재가 같으면 보는 사람에게 다시 보내지 않는다 (칩을 바꿀 때마다 대화 전체 · 사무실을 두 번 그렸다)
const sameView = (a, b) => JSON.stringify([a.history, a.approvals]) === JSON.stringify([b.history, b.approvals]);
// 결재 · 질문 목록을 PC 의 지금 것으로 맞춘다 — 달라진 것만 보는 사람에게 (끝난 것은 approval_done, 새 것은 그 카드).
// 소식 하나가 늦게 · 순서가 바뀌어 오거나 빠지면 건물 저장본에 끝난 질문이 남아 칩이 계속 깜빡이고 답한 카드가 안 닫혔다
function syncApprovals(room, list) {
  if (!room.snap || !Array.isArray(list)) return;
  const before = room.snap.approvals ?? [];
  const now = new Set(list.map((a) => a?.id));
  const had = new Set(before.map((a) => a.id));
  const gone = before.filter((a) => !now.has(a.id));
  const added = list.filter((a) => a?.id && !had.has(a.id));
  if (!gone.length && !added.length) return;
  room.snap.approvals = list;
  for (const v of room.viewers) {
    for (const a of gone) writeSse(v, { type: 'approval_done', id: a.id, allow: false });
    for (const a of added) writeSse(v, a);
  }
  projectsChanged(room.owner);
}
// 건물이 기다린다고 아는 방은 20초마다 PC 의 지금 화면을 받아 결재 · 질문만 맞춘다 (rid 가 heal: 로 시작 — 화면 전체는 다시 그리지 않는다)
const HEAL = 'heal:';
if (HUB) setInterval(() => {
  for (const room of rooms.values()) if (room.pull && room.snap?.approvals?.length) writeSse(room.pull, { type: 'snapshot', rid: `${HEAL}${randomUUID()}` });
}, 20_000).unref();
const lobbyHello = (owner, room = null) => ({ ...snapshot(), room: roomState(room), ...(owner ? { myProjects: projectsOf(owner) } : {}) });

function askRunner(room, cmd, ms = 30_000) {
  if (!room?.pull) return Promise.resolve({ status: 503, body: '내 PC 사무실이 꺼져 있어요 - 그 프로젝트 폴더에서 사무실을 켜 주세요' });
  const rid = randomUUID();
  return new Promise((done) => {
    const timer = setTimeout(() => { room.waits.delete(rid); done({ status: 504, body: '내 PC 사무실이 답하지 않아요' }); }, ms);
    room.waits.set(rid, (r) => { clearTimeout(timer); room.waits.delete(rid); done({ status: r.status, type: r.ctype, body: r.body }); });
    writeSse(room.pull, { ...cmd, rid });
  });
}

// 방 주인(승인된 사람)이 보고 있는 프로젝트(X-Office-Project)의 방
function ownRoom(req) {
  const a = accountOf(req);
  if (a?.status !== 'approved') return null;
  return rooms.get(roomKey(a.id, String(req.headers['x-office-project'] ?? ''))) ?? null;
}

function pairCode(req) {
  const a = accountOf(req);
  if (a?.status !== 'approved') return { status: 403, body: '여왕개미님 승인 뒤에 연결할 수 있어요' };
  const ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const code = Array.from(randomBytes(6), (b) => ABC[b % ABC.length]).join('');
  pairCodes.set(code, { id: a.id, until: Date.now() + 10 * 60_000 });
  const host = String(req.headers.host ?? '');
  const hub = `${PUBLIC_HOSTS.includes(host) ? 'https' : 'http'}://${host}`;
  return asJson({
    code, hub,
    install: `irm ${hub}/i/${code} | iex`, // 처음: 도구 설치 · 템플릿 받기 · 연결까지 (Windows, install.ps1) — 화면이 끝에 /폴더이름 을 붙인다
    installMac: `curl -fsSL ${hub}/m/${code} | bash`, // 같은 일 (macOS, install.sh)
    dir: process.env.OFFICE_INSTALL_DIR && !/[\\/]/.test(process.env.OFFICE_INSTALL_DIR) ? process.env.OFFICE_INSTALL_DIR : 'my-office', // 폴더 이름 칸의 처음 값
    command: `node scripts/office.mjs connect ${code} --hub ${hub}`, // 템플릿 폴더가 이미 있으면
    online: roomsOf(a.id).some((r) => r.pull),
  });
}

// 설치 스크립트 — install.ps1(Windows) · install.sh(macOS) 에 건물 주소 · 코드 · 템플릿 주소(OFFICE_TEMPLATE) ·
// 폴더(주소 끝에 사람이 고른 이름 → 없으면 OFFICE_INSTALL_DIR, 바탕화면 아래 이름 또는 전체 경로) · GitHub 레포(팀원이 공유 레포를 받을 때)를 넣어 준다.
// 폴더 · 레포는 주소의 경로로 받는다 (?d= 로 받으면 Mac 의 zsh 가 ? 를 파일 이름 패턴으로 읽어 멈춘다). iex · bash 로 도니 못 줄 때도 셸이 읽을 한 줄을 준다
async function serveInstaller(req, res, code, mac = false, dir = '', repo = '') {
  const ps = (s) => String(s).replace(/'/g, mac ? "'\\''" : "''"); // 작은따옴표 안에 넣을 값 (PowerShell · sh)
  const say = (text) => reply(res, 200, mac ? `printf '%s\\n' '${ps(text)}'\n` : `Write-Host '${ps(text)}' -ForegroundColor Red\n`, 'text/plain; charset=utf-8');
  const c = pairCodes.get(code);
  if (!c || c.until < Date.now()) return say('연결 코드가 없거나 시간이 지났어요 - 건물의 "내 PC 연결" 에서 새 코드를 받아 주세요');
  const host = String(req.headers.host ?? '');
  const hub = `${PUBLIC_HOSTS.includes(host) ? 'https' : 'http'}://${host}`;
  const body = (await readFile(path.join(HERE, mac ? 'install.sh' : 'install.ps1'), 'utf8')).replace(/\r\n/g, '\n') // Windows 에서 받은 파일이면 CRLF — bash 가 \r 에 걸린다
    .replace('__HUB__', () => ps(hub)).replace('__CODE__', () => ps(code))
    .replace('__TEMPLATE__', () => ps(process.env.OFFICE_TEMPLATE ?? '')).replace('__DIR__', () => ps(dir || process.env.OFFICE_INSTALL_DIR || 'my-office'))
    .replace('__REPO__', () => ps(repo || ''));
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

// 템플릿 압축본 — 저장소가 프라이빗이라 다른 PC 가 git clone 을 못 한다. 여왕개미가 base 를 git archive 로 묶어 건물에 올려 두면
// (OFFICE_TEMPLATE_FILE, 기본 template.tar.gz) 설치 줄이 여기서 받는다. 연결 코드가 살아 있을 때만 — 승인받은 사람만 받는다
function serveTemplate(res, code) {
  const c = pairCodes.get(code);
  if (!c || c.until < Date.now()) return reply(res, 404, '연결 코드가 없거나 시간이 지났어요');
  return sendTemplate(res);
}
function sendTemplate(res) {
  const file = process.env.OFFICE_TEMPLATE_FILE || path.join(DATA, 'template.tar.gz');
  if (!existsSync(file)) return reply(res, 404, '건물에 템플릿이 아직 없어요 (건물 관리자에게 알려 주세요)');
  res.writeHead(200, { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  createReadStream(file).pipe(res);
}

// ── 건물의 GitHub 로그인 — 내 PC 사무실이 없어도 내 GitHub 로 받을 수 있는 레포를 보여 준다 ──────
// 건물 주인이 GitHub OAuth 앱을 한 번 등록한다 (OFFICE_GITHUB_CLIENT_ID · OFFICE_GITHUB_CLIENT_SECRET, 콜백 <건물>/github/callback).
// 사람마다 등록하지 않는다 — 각자 승인만. 토큰은 목록(내 레포 · 조직 레포)만 받고 바로 버린다(어디에도 남기지 않는다).
// 목록은 그 사람 화면에만 15분 둔다. state 는 그 사람 · 한 번 · 10분
const GH_ID = process.env.OFFICE_GITHUB_CLIENT_ID ?? '';
const GH_SECRET = process.env.OFFICE_GITHUB_CLIENT_SECRET ?? '';
const ghStates = new Map(); // state -> { id, until }
const ghLists = new Map(); // 사람 id -> { me, repos, at }
// 이 앱의 GitHub 승인 화면 — 조직이 외부 앱을 막아 두면 그 조직 레포가 목록에 안 온다. 여기서 "Request" 하면 조직 관리자가 허용한다
const GH_APP = GH_ID ? `https://github.com/settings/connections/applications/${GH_ID}` : '';
function githubLoginStart(req) {
  const a = accountOf(req);
  if (a?.status !== 'approved') return { status: 403, body: '여왕개미님 승인 뒤에 쓸 수 있어요' };
  if (!GH_ID || !GH_SECRET) return { status: 503, body: 'GitHub 로그인이 아직 설정 안 됐어요 (건물 주인이 OAuth 앱을 등록해야 해요)' };
  for (const [k, v] of ghStates) if (v.until < Date.now()) ghStates.delete(k);
  if (ghStates.size > 500) return { status: 429, body: '잠시 뒤에 다시' };
  const state = randomBytes(16).toString('hex');
  ghStates.set(state, { id: a.id, until: Date.now() + 10 * 60_000 });
  const q = new URLSearchParams({ client_id: GH_ID, redirect_uri: `${originOf(req)}/github/callback`, scope: 'repo', state, allow_signup: 'false' });
  return asJson({ url: `https://github.com/login/oauth/authorize?${q}` });
}
function githubMyList(req) {
  const a = accountOf(req);
  const l = a && ghLists.get(a.id);
  return l && Date.now() - l.at < 15 * 60_000 ? asJson({ me: l.me, repos: l.repos, app: GH_APP }) : { status: 404, body: '없음' };
}
async function githubCallback(req, res, url) {
  const page = (title, text) => { // 승인 창 — 우리 말로 알리고 저절로 닫힌다 (닫을 수 없으면 건물 첫 화면으로)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title>`
      + `<body style="margin:0;display:grid;place-items:center;height:100vh;background:#161925;color:#e8e9ee;font:15px/1.6 system-ui,sans-serif;text-align:center">`
      + `<div><strong style="font-size:17px">${escapeHtml(title)}</strong><br><span style="color:#cfd2dc">${escapeHtml(text)}</span></div><script src="/gh-done.js"></script></body>`);
  };
  const st = ghStates.get(url.searchParams.get('state') ?? '');
  ghStates.delete(url.searchParams.get('state') ?? '');
  if (!st || st.until < Date.now()) return page('다시 해 주세요', '로그인 요청이 오래됐어요. 건물에서 GitHub 로 고르기를 다시 눌러 주세요');
  if (url.searchParams.get('error') || !url.searchParams.get('code')) return page('로그인을 취소했어요', '이 창은 닫아도 돼요');
  let token = '';
  try {
    const r = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: GH_ID, client_secret: GH_SECRET, code: url.searchParams.get('code'), redirect_uri: `${originOf(req)}/github/callback` }),
      signal: AbortSignal.timeout(20_000),
    });
    token = (await r.json().catch(() => ({}))).access_token ?? '';
  } catch { /* 아래에서 실패로 */ }
  if (!token) return page('로그인을 못 했어요', '건물에서 다시 눌러 주세요');
  try {
    const me = (await ghApi(token, '/user')).data?.login ?? '';
    const repos = [];
    for (let p = 1; p <= 3; p++) { // 최근에 올린 순으로 300개까지
      const r = await ghApi(token, `/user/repos?per_page=100&page=${p}&sort=pushed&affiliation=owner,collaborator,organization_member`);
      if (!r.ok || !Array.isArray(r.data)) break;
      repos.push(...r.data.map((x) => ({ full: x.full_name, owner: x.owner?.login ?? '', name: x.name, private: Boolean(x.private), desc: String(x.description ?? '').slice(0, 120), at: x.pushed_at ?? '' })));
      if (r.data.length < 100) break;
    }
    ghLists.set(st.id, { me, repos, at: Date.now() });
    console.log(`GitHub 로그인: ${me} · 레포 ${repos.length}개 (주인 ${new Set(repos.map((r) => r.owner)).size}곳)`);
    for (const v of ownerViewers.get(st.id) ?? []) writeSse(v, { type: 'ghrepos', me, repos, app: GH_APP });
    return page('GitHub 로그인됐어요', `${me} · 레포 ${repos.length}개를 건물 창에 보여 줬어요. 이 창은 저절로 닫혀요`);
  } finally {
    token = ''; // 목록만 받고 버린다
  }
}

function issueTicket(req, body) {
  const a = accountOf(req);
  if (!a) return { status: 403, body: '없는 사람' };
  const t = randomBytes(16).toString('hex');
  tickets.set(t, { id: a.id, project: String(body?.project ?? '').slice(0, 40), until: Date.now() + 60_000 });
  return asJson({ ticket: t });
}
const useTicket = (t) => {
  const v = tickets.get(String(t ?? ''));
  tickets.delete(String(t ?? ''));
  return v && v.until > Date.now() ? v : null;
};
// 설치 진행 — 설치 줄(install.ps1 · install.sh)과 connect(scripts/office.mjs)가 단계마다 알리면 그 사람 화면의 '내 PC 연결' 창에 실시간으로 보인다.
// 연결 코드로 받는다: 코드는 연결되면 지워지니, 처음 알린 때부터 30분은 설치(installs)로 기억한다. 코드를 아는 건 그 사람 PC 뿐이다
const INSTALL_STEPS = ['tools', 'claude', 'template', 'key', 'pack', 'light', 'link'];
const installs = new Map(); // 코드 -> { owner, steps: { 단계: { state, note } }, n, until }
function installProgress(code, b) {
  let ins = installs.get(code);
  if (!ins) {
    const c = pairCodes.get(code);
    if (!c || c.until < Date.now()) return { status: 404, body: '없는 코드' };
    ins = { owner: c.id, steps: {}, n: 0, until: Date.now() + 30 * 60_000 };
    installs.set(code, ins);
  }
  ins.n += 1;
  if (ins.until < Date.now() || ins.n > 300) return { status: 429, body: '그만' };
  const step = String(b?.step ?? '');
  if (!INSTALL_STEPS.includes(step)) return { status: 400, body: '모르는 단계' };
  const state = ['doing', 'done', 'failed'].includes(b.state) ? b.state : 'doing';
  ins.steps[step] = { state, note: String(b.note ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 200) };
  const ev = { type: 'install', code, steps: ins.steps };
  for (const v of ownerViewers.get(ins.owner) ?? []) writeSse(v, ev);
  return { status: 200, body: 'ok' };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of pairCodes) if (v.until < now) pairCodes.delete(k);
  for (const [k, v] of tickets) if (v.until < now) tickets.delete(k);
  for (const [k, v] of installs) if (v.until < now) installs.delete(k);
}, 60_000);

async function handleRelay(req, res, url) {
  const owner = hubState.runners[String(url.searchParams.get('k') ?? '')];
  if (req.method === 'POST' && url.pathname === '/relay/claim') { // PC: 연결 코드 → PC 열쇠
    const c = pairCodes.get(String((await readJson(req)).code ?? '').toUpperCase());
    if (!c || c.until < Date.now()) return reply(res, 404, '연결 코드가 없거나 시간이 지났어요 - 건물에서 새 코드를 받아 주세요');
    for (const [k, v] of pairCodes) if (v.id === c.id) pairCodes.delete(k); // 코드는 한 번만 — 그 사람의 다른 코드도 지운다
    const mine = Object.entries(hubState.runners).filter(([, id]) => id === c.id);
    for (const [k] of mine.slice(0, Math.max(0, mine.length - 4))) delete hubState.runners[k]; // 한 사람 PC 열쇠는 5개까지 (오래된 것부터)
    const key = randomBytes(24).toString('hex');
    hubState.runners[key] = c.id;
    saveHub();
    return send(res, asJson({ runnerKey: key }));
  }
  if (req.method === 'GET' && url.pathname === '/relay/check') { // 받은 폴더의 건물 확인(.claude/hooks/lock.mjs) — 이 PC 열쇠가 아직 승인된 회원 것인가
    const k = String(url.searchParams.get('k') ?? '');
    const state = owner && hubState.accounts[owner]?.status === 'approved' ? 'ok' : hubState.revoked?.[keyHash(k)] ? 'revoked' : 'unknown';
    return send(res, asJson({ state }));
  }
  if (req.method === 'GET' && url.pathname === '/relay/template') { // 사무실 새 단장(scripts/office.mjs refresh) — 승인된 회원의 PC 만
    if (!owner || hubState.accounts[owner]?.status !== 'approved') return reply(res, 403, '승인된 회원의 PC 만 새 단장할 수 있어요');
    return sendTemplate(res);
  }
  if (!owner) return reply(res, 403, '연결이 풀렸어요 - 건물에서 새 코드를 받아 다시 연결해 주세요');
  const pid = String(url.searchParams.get('p') ?? '');
  if (!/^[0-9a-f]{8,40}$/.test(pid)) return reply(res, 400, '프로젝트가 없어요 - 사무실을 새 버전으로 켜 주세요');
  const room = roomFor(owner, pid, cleanProject(url.searchParams.get('n')));
  if (req.method === 'GET' && url.pathname === '/relay/pull') { // PC 의 긴 연결: 건물 → PC 명령
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    room.pull?.end();
    room.pull = res;
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(ping);
      if (room.pull !== res) return;
      room.pull = null;
      room.snap = null;
      room.working.clear();
      room.busy = false;
      for (const v of room.viewers) writeSse(v, lobbyHello(owner, room)); // 방이 꺼졌다 — 로비 화면으로
      projectsChanged(owner);
    });
    writeSse(res, { type: 'snapshot' }); // 붙자마자 지금 화면을 받아 방 주인 화면에 보낸다
    projectsChanged(owner);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/relay/push') { // PC → 건물: 답 · 화면 소식
    const { events = [] } = await readJson(req, 8_000_000);
    for (const ev of Array.isArray(events) ? events : []) {
      if (ev?.type === 'reply') room.waits.get(ev.rid)?.(ev);
      else if (ev?.type === 'hello' && String(ev.rid ?? '').startsWith(HEAL)) syncApprovals(room, ev.approvals);
      else if (ev?.type === 'hello') {
        const same = room.snap && sameView(room.snap, ev);
        room.snap = ev;
        if (Array.isArray(ev.projects)) room.known = ev.projects.slice(0, 30).map((p) => ({ id: String(p?.id ?? '').slice(0, 40), name: cleanProject(p?.name), repo: cleanRepo(p?.repo) })).filter((p) => p.id);
        room.working = new Set(Array.isArray(ev.working) ? ev.working : []);
        room.busy = Boolean(ev.busy);
        applyProject(room, ev.project);
        if (!same) for (const v of room.viewers) writeSse(v, viewHello(room));
        projectsChanged(owner);
      } else if (ev?.type === 'project') { // 이름 · 단계가 바뀌었다
        applyProject(room, ev.project);
        projectsChanged(owner);
      } else if (ev?.type && !['move', 'leave', 'say', 'join', 'directory', 'projects'].includes(ev.type)) {
        if (ev.type === 'work') { if (ev.working && !ev.talk) room.working.add(ev.id); else room.working.delete(ev.id); directoryChanged(); }
        if (ev.type === 'busy') { room.busy = Boolean(ev.busy); projectsChanged(owner); }
        if (room.snap) followSnap(room.snap, ev);
        if (ev.type === 'approval' || ev.type === 'question' || ev.type === 'approval_done') projectsChanged(owner); // 칩의 기다리는 수 — 다른 방을 보고 있어도 안다
        for (const v of room.viewers) writeSse(v, ev);
      }
    }
    return reply(res, 200, 'ok');
  }
  return reply(res, 404, 'not found');
}

// ── 내 PC 사무실 → 건물 (주인 PC 쪽) ─────────────────────
// 건물 연결은 PC 에 한 번 — scripts/office.mjs connect 가 ~/.base/hub.json 에 { hub, runnerKey } 를 쓴다. 이 PC 에서 켜는 사무실(프로젝트 폴더)은
// 다 그걸로 건물에 긴 연결을 걸어 자기 프로젝트(id · 이름)를 알리고, 명령(지금 화면 · 글 · 결재 · 직원 카드 · 데이터)을 받아 처리하고,
// 화면 소식(emit)을 0.1초씩 묶어 올린다. 끊기면 1초 → 30초까지 늘려 다시 걸고, 연결 정보가 없으면 15초마다 생겼는지 본다 (나중에 connect 해도 붙게).
// 켜졌던 프로젝트는 ~/.base/projects.json 에 적어 두어 건물의 내 프로젝트 칩에 꺼진 것도 보인다
const BASE_HOME = path.join(homedir(), '.base');
const HUB_LINK = process.env.OFFICE_HUB_LINK || path.join(BASE_HOME, 'hub.json'); // 시험용 서버는 따로
const PROJECTS_FILE = process.env.OFFICE_PROJECTS_FILE || path.join(BASE_HOME, 'projects.json');
// 이 사무실의 프로젝트: id 는 폴더 경로로, 이름은 폴더 이름 — 기획 뒤에도 PROJECT.md 제목으로 바꾸지 않는다 (처음 지은 이름 그대로). stage 는 PROGRESS.md 의 phase 진행
function projectInfo() {
  const id = createHash('sha1').update(REPO.toLowerCase()).digest('hex').slice(0, 12);
  return { id, name: path.basename(REPO).slice(0, 40), deletable: existsSync(FROM_HUB), stage: stageOf(), dbs: dbNamesOf(REPO), repo: repoKey(), pc: hostname().slice(0, 30) };
}
// 같은 레포를 다른 PC 에서 켜도 건물이 칩 하나로 묶는 열쇠 — origin 주소를 github.com/owner/name 꼴로 (원격이 없으면 빈 값 · 폴더 id 로 따로)
let repoCache = null;
function repoKey() {
  if (repoCache && Date.now() - repoCache.at < 60_000) return repoCache.key;
  let url = '';
  try { url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: REPO, encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* git 이 없거나 원격이 없다 */ }
  const key = url.toLowerCase().replace(/^git@([^:]+):/, '$1/').replace(/^[a-z+]+:\/\//, '').replace(/^[^@/]+@/, '').replace(/\/+$/, '').replace(/\.git$/, '').slice(0, 120);
  repoCache = { at: Date.now(), key };
  return key;
}
// 그 프로젝트의 로컬 MySQL DB 이름 (/start 가 만든 셋) — backend/.env 의 local_mysql_db · test_mysql_db 와 frontend/e2e/env.ts 의 e2e DB.
// 그 두 줄만 본다 (다른 값 · 비밀값은 꺼내지 않는다). 템플릿 기본 이름은 여러 프로젝트가 같이 쓰니 뺀다 — prepare_local 의 KEEP_DBS 와 같다
const TEMPLATE_DBS = new Set(['db_example', 'db_base', 'db_base_test', 'db_base_e2e']);
function dbNamesOf(dir) {
  const names = [];
  try {
    for (const m of readFileSync(path.join(dir, 'backend', '.env'), 'utf8').matchAll(/^(?:local_mysql_db|test_mysql_db)=([A-Za-z0-9_]{1,64})\s*$/gm)) names.push(m[1]);
  } catch { /* 아직 /start 전 */ }
  try {
    const m = readFileSync(path.join(dir, 'frontend', 'e2e', 'env.ts'), 'utf8').match(/E2E_MYSQL_DB\s*\?\?\s*["']([A-Za-z0-9_]{1,64})["']/);
    if (m) names.push(m[1]);
  } catch { /* e2e 를 뺀 프로젝트 */ }
  return [...new Set(names)].filter((n) => !TEMPLATE_DBS.has(n.toLowerCase()));
}
// 프로젝트 지우기의 "DB 도 지우기" — 이 PC 의 다른 프로젝트(~/.base/projects.json)가 같은 이름을 쓰면 남긴다. 지우기는 그 프로젝트의 backend 로 (prepare_local)
function dropDatabases(names) {
  const others = new Set();
  try {
    for (const p of JSON.parse(readFileSync(PROJECTS_FILE, 'utf8'))) {
      if (p?.path && path.resolve(p.path).toLowerCase() !== REPO.toLowerCase()) for (const n of dbNamesOf(p.path)) others.add(n);
    }
  } catch { /* 목록이 없다 */ }
  const kept = names.filter((n) => others.has(n));
  const drop = names.filter((n) => !others.has(n));
  if (!drop.length) return { dropped: [], kept, failed: '' };
  try {
    const out = execFileSync('uv', ['--directory', 'backend', 'run', 'python', '-m', 'scripts.prepare_local', 'drop-databases', ...drop], {
      cwd: REPO, encoding: 'utf8', timeout: 90_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { dropped: [...out.matchAll(/^DB 지움 (\S+)/gm)].map((m) => m[1]), kept, failed: '' };
  } catch (err) {
    const out = String(err?.stdout || err?.stderr || err?.message || err).trim();
    const why = err?.code === 'ENOENT' ? 'uv 를 찾지 못했어요'
      : /invalid choice: 'drop-databases'/.test(out) ? '이 프로젝트의 backend/scripts/prepare_local.py 가 DB 지우기를 모르는 옛 버전이에요'
        : out.split('\n').pop();
    return { dropped: [], kept, failed: why.slice(0, 200) };
  }
}
// PROGRESS.md (plan 스킬 양식): "## phase N: 이름" 아래 "- 상태: ⬜ 대기 / 🔄 진행중 / ✅ 완료 / ❌ 실패".
// 몇 개 끝났는지와 지금 phase — 진행중 > 실패 > 첫 대기 순 (다 끝났으면 now 없음). 기획 전이면 null
function readPhases() {
  let text = '';
  try { text = readFileSync(path.join(REPO, 'PROGRESS.md'), 'utf8'); } catch { return []; }
  return [...text.matchAll(/^##\s*phase\s*(\d+)\s*[:：]\s*(.+?)\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/gim)].map(([, n, title, body]) => {
    const s = body.match(/상태\s*:\s*(.+)/)?.[1] ?? '';
    const state = /✅|완료/.test(s) ? 'done' : /🔄|진행/.test(s) ? 'doing' : /❌|실패/.test(s) ? 'failed' : 'todo';
    return { n: Number(n), name: title.slice(0, 40), state };
  });
}
function stageOf() {
  const phases = readPhases();
  if (!phases.length) return null;
  const now = phases.find((p) => p.state === 'doing') ?? phases.find((p) => p.state === 'failed') ?? phases.find((p) => p.state === 'todo') ?? null;
  return { done: phases.filter((p) => p.state === 'done').length, total: phases.length, now };
}

// 대표 책상 서류 뭉치 — 기획 산출물(/plan 이 만든 것)을 읽는다. 생성된 것만, 화이트리스트라 경로 조작이 안 된다
const DOC_LIST = [
  ['.morning-report/report.html', '아침 보고'], // 무인 실행 마무리의 브리핑 (morning-report 스킬 · 스크립트 없는 HTML — 화면이 iframe 에 그린다)
  ['PROJECT.md', '프로젝트'], ['PROGRESS.md', '진행'], ['DECISIONS.md', '결정'], ['PRD/00_brief.md', '브리프'],
  ['PRD/01_research/competitors.md', '리서치 · 경쟁'], ['PRD/01_research/ux.md', '리서치 · UX'], ['PRD/01_research/design.md', '리서치 · 디자인'],
  ['PRD/01_research/integrations.md', '리서치 · 연동'], ['PRD/01_research/regulations.md', '리서치 · 규제'],
  ['PRD/02_PRD.md', 'PRD'], ['PRD/03_PAGE.md', '페이지 맵'], ['PRD/04_DESIGN.md', '디자인'],
];
const docList = () => DOC_LIST.filter(([f]) => existsSync(path.join(REPO, f))).map(([f, label]) => ({ f, label }));
function docContent(f) {
  if (!DOC_LIST.some(([p]) => p === f)) return { status: 404, body: '없는 문서' };
  try { return asJson({ f, text: readFileSync(path.join(REPO, f), 'utf8').slice(0, 300_000) }); } catch { return { status: 404, body: '아직 없는 문서예요' }; }
}

// 건물 설치 줄(install.ps1 · install.sh)이 받은 폴더에 남기는 표시 — 건물 화면의 "프로젝트 지우기" 는 이 폴더만 지운다
const FROM_HUB = path.join(REPO, '.claude', 'autopilot', 'from-hub');

// 프로젝트 지우기 (건물 화면 → 이 PC 사무실). 사무실이 자기 폴더를 쓰는 중이라 스스로는 못 지운다 —
// 폴더 밖(임시 폴더)에서 도는 청소 프로그램을 띄우고 이 서버가 꺼지면, 청소 프로그램이 이 서버가 끝난 것을 보고 폴더를 지운다
function deleteProject(body) {
  const me = projectInfo();
  if (!me.deletable) return { status: 403, body: '건물 설치로 받은 폴더만 지울 수 있어요. 이 폴더는 사무실을 끄고(node scripts/office.mjs stop) 직접 지워 주세요' };
  // 이름은 폴더 이름이지만 예전 사무실이 건물에 알린 이름(PROJECT.md 제목)이 남아 있을 수 있다 — 지금 이름 · 마지막으로 알린 이름 · 폴더 이름 중 하나면 된다
  const names = [me.name, link?.project?.name, path.basename(REPO)];
  if (!names.includes(String(body?.confirm ?? '').trim())) return { status: 400, body: '프로젝트 이름이 달라요' };
  // 이 프로젝트의 개발 서버(백엔드 · 프론트)는 폴더 맨 위를 작업 폴더로 잡고 돈다 — 그대로면 Windows 가 하나도 못 지운다. 먼저 끈다
  // (DB 에 붙은 연결도 같이 끊긴다)
  if (existsSync(path.join(REPO, 'scripts', 'dev.mjs'))) {
    try { execFileSync(process.execPath, ['scripts/dev.mjs', 'stop'], { cwd: REPO, stdio: 'ignore', timeout: 20_000, windowsHide: true }); } catch { /* 안 떠 있다 */ }
  }
  // DB 는 폴더를 지우기 전에 — 지우는 데 그 프로젝트의 backend 가 필요하다. 못 지우면 폴더도 그대로 두고 멈춘다 (폴더가 없으면 DB 를 지울 길이 없다)
  const db = body?.dropDb && me.dbs.length ? dropDatabases(me.dbs) : { dropped: [], kept: [], failed: '' };
  if (db.failed) return { status: 409, body: `DB 를 못 지워서 멈췄어요 (${db.failed}). 폴더만 지우려면 'MySQL DB 도 지우기' 를 끄고 다시 눌러 주세요` };
  try { // 이 PC 의 프로젝트 목록에서 빼기
    const list = JSON.parse(readFileSync(PROJECTS_FILE, 'utf8'));
    if (Array.isArray(list)) writeFileSync(PROJECTS_FILE, `${JSON.stringify(list.filter((x) => x?.id !== me.id), null, 2)}
`);
  } catch { /* 목록이 없다 */ }
  // 청소 프로그램: 하나씩 지운다 — 잡힌 것(다른 프로그램이 연 파일 · 작업 폴더)은 건너뛰고 나머지는 다 (rmSync 한 번은 처음 막힌 데서 통째로 멈춘다).
  // git 파일은 읽기 전용이라 풀고 지운다. 1초마다 60번까지 — 남은 게 있으면 그 폴더를 연 프로그램을 닫고 사람이 지운다
  const cleaner = `
    const { chmodSync, existsSync, lstatSync, readdirSync, rmdirSync, unlinkSync } = require('node:fs');
    const { join } = require('node:path');
    const [pid, dir] = process.argv.slice(1);
    const alive = () => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
    const wipe = (p) => {
      let st;
      try { st = lstatSync(p); } catch { return; }
      if (st.isDirectory()) {
        let names = [];
        try { names = readdirSync(p); } catch { /* 못 읽는다 */ }
        for (const n of names) wipe(join(p, n));
        try { rmdirSync(p); } catch { /* 아직 잡혀 있다 */ }
      } else {
        try { unlinkSync(p); } catch { try { chmodSync(p, 0o666); unlinkSync(p); } catch { /* 아직 잡혀 있다 */ } }
      }
    };
    let tries = 0;
    const tick = () => {
      tries += 1;
      if (!alive()) wipe(dir);
      if (existsSync(dir) && tries < 60) setTimeout(tick, 1000);
    };
    setTimeout(tick, 1000);`;
  const child = spawn(process.execPath, ['-e', cleaner, String(process.pid), REPO], { cwd: tmpdir(), detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  setTimeout(() => { // 답이 건물로 간 뒤에 끈다
    for (const line of lanes.values()) line.queue.length = 0;
    for (const ctx of runs) ctx.abort.abort();
    process.exit(0);
  }, 1500);
  return { status: 202, type: 'application/json; charset=utf-8', body: JSON.stringify(db) };
}
// 이 PC 에서 켜졌던 프로젝트들 (add: 지금 이 사무실을 맨 앞에 적는다 — 없어진 폴더는 뺀다)
// 건물에서 뺀 프로젝트 — 칩의 × (폴더는 그대로). 그 폴더의 사무실은 켜져도 건물에 붙지 않는다 (다시 붙이려면 그 폴더에서 connect).
// projects.json 과 따로 둔다: 예전 사무실 코드는 이 파일을 모르니 projects.json 에서는 아예 빼야 칩에서 사라진다
const OFF_FILE = PROJECTS_FILE.replace(/\.json$/, '') + '-off.json';
const offIds = () => {
  try { return new Set(JSON.parse(readFileSync(OFF_FILE, 'utf8')).map((p) => p?.id).filter(Boolean)); } catch { return new Set(); }
};
function forgetProject(id) {
  id = String(id ?? '');
  if (!/^[0-9a-f]{8,40}$/.test(id)) return { status: 400, body: '프로젝트가 없어요' };
  let list = [];
  try { list = JSON.parse(readFileSync(PROJECTS_FILE, 'utf8')); } catch { /* 목록이 없다 */ }
  if (!Array.isArray(list)) list = [];
  const me = projectInfo();
  const hit = list.find((p) => p?.id === id) ?? (id === me.id ? { id, name: me.name, path: REPO } : { id });
  let off = [];
  try { off = JSON.parse(readFileSync(OFF_FILE, 'utf8')); } catch { /* 처음 */ }
  if (!Array.isArray(off)) off = [];
  try {
    mkdirSync(path.dirname(PROJECTS_FILE), { recursive: true });
    writeFileSync(OFF_FILE, `${JSON.stringify([{ id, name: hit.name, path: hit.path, at: new Date().toISOString() }, ...off.filter((p) => p?.id !== id)].slice(0, 100), null, 2)}\n`);
    writeFileSync(PROJECTS_FILE, `${JSON.stringify(list.filter((p) => p?.id !== id), null, 2)}\n`);
  } catch (err) {
    return { status: 500, body: `목록을 고치지 못했어요 - ${err.message}` };
  }
  if (id === me.id) { // 이 사무실 자신 — 소식은 더 보내지 않고(건물이 방을 다시 만들지 않게), 이 답이 간 뒤 긴 연결을 끊는다. runRelay 는 다시 붙지 않는다
    relayOff = true;
    setTimeout(() => relayAbort?.abort(), 300);
    console.log('건물에서 뺐다 — 다시 붙이려면 이 폴더에서 node scripts/office.mjs connect');
  }
  return { status: 200, body: 'ok' };
}

// 이 사무실 끄기 (건물 칩의 끄기) — 사무실 · 개발 서버가 폴더를 잡고 있어 옮기거나 지울 수 없을 때. 켜고 끄기는 하나로 본다:
// 꺼 두면 PC 를 켜도 저절로 켜지지 않게 시작프로그램에서도 빼고, 다시 켜면(startSibling) 저절로 켜기도 돌아온다
function stopOffice() {
  const run = (args) => {
    try { execFileSync(process.execPath, args, { cwd: REPO, stdio: 'ignore', timeout: 20_000, windowsHide: true }); } catch { /* 없거나 이미 꺼져 있다 */ }
  };
  if (existsSync(path.join(REPO, 'scripts', 'office.mjs'))) run(['scripts/office.mjs', 'autostart', 'off']);
  if (existsSync(path.join(REPO, 'scripts', 'dev.mjs'))) run(['scripts/dev.mjs', 'stop']); // 개발 서버도 폴더 맨 위를 작업 폴더로 잡고 돈다
  rmSync(path.join(REPO, '.claude', 'autopilot', 'office.json'), { force: true }); // office.mjs status 가 꺼짐으로 보게
  console.log('건물에서 껐다 — 다시 켜려면 건물의 흐린 칩을 누르거나 이 폴더에서 node scripts/office.mjs');
  setTimeout(() => { // 답이 건물로 간 뒤에 끈다
    for (const line of lanes.values()) line.queue.length = 0;
    for (const ctx of runs) ctx.abort.abort();
    process.exit(0);
  }, 1500);
  return { status: 202, body: 'ok' };
}

// 이 PC 의 다른 프로젝트 사무실 켜기 (건물의 꺼진 칩) — 이 PC 의 프로젝트 목록(사무실이 스스로 적은 projects.json)에 있는 폴더만.
// PC 를 켜면 저절로 켜지게도 다시 등록한다 (stopOffice 와 짝)
function startSibling(id) {
  id = String(id ?? '');
  let list = [];
  try { list = JSON.parse(readFileSync(PROJECTS_FILE, 'utf8')); } catch { /* 목록이 없다 */ }
  const hit = Array.isArray(list) ? list.find((p) => p?.id === id && typeof p.path === 'string') : null;
  if (!hit || id === projectInfo().id) return { status: 409, body: '이 PC 에서 켰던 프로젝트가 아니에요' };
  const script = path.join(hit.path, 'scripts', 'office.mjs');
  if (!existsSync(script)) return { status: 410, body: `그 폴더가 없어요 - 옮겼거나 지웠다면 옮긴 폴더에서 node scripts/office.mjs 로 켜 주세요 (${hit.path})` };
  try { execFileSync(process.execPath, [script, 'autostart'], { cwd: hit.path, stdio: 'ignore', timeout: 20_000, windowsHide: true }); } catch { /* 저절로 켜기만 못 했다 — 켜기는 한다 */ }
  spawn(process.execPath, [script], { cwd: hit.path, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return { status: 202, body: 'ok' };
}

function knownProjects(add = false) {
  let list = [];
  try { list = JSON.parse(readFileSync(PROJECTS_FILE, 'utf8')); } catch { /* 처음 */ }
  if (!Array.isArray(list)) list = [];
  const off = offIds();
  list = list.filter((p) => !off.has(p?.id));
  if (add && !off.has(projectInfo().id)) {
    const me = { ...projectInfo(), path: REPO, at: new Date().toISOString() };
    list = [me, ...list.filter((p) => p?.id && p.id !== me.id && p.path && existsSync(p.path))].slice(0, 30);
    try {
      mkdirSync(path.dirname(PROJECTS_FILE), { recursive: true });
      writeFileSync(PROJECTS_FILE, `${JSON.stringify(list, null, 2)}\n`);
    } catch { /* 못 적어도 붙는다 */ }
  }
  return list.filter((p) => p?.id && (!p.path || existsSync(p.path))).map((p) => ({ id: p.id, name: p.name, repo: p.repo ?? '' }));
}
const linkQuery = () => `k=${encodeURIComponent(link.runnerKey)}&p=${link.project.id}`;
function relayQueue(ev) {
  if (!link || ev.type === 'move' || ev.type === 'leave') return;
  outbox.push(ev);
  if (outbox.length === 1) setTimeout(relayFlush, 100);
}
function relayFlush() {
  const events = outbox;
  outbox = [];
  if (events.length && link && !relayOff) relayPush(events);
}
// 건물로 올리는 것은 한 줄로 — 앞의 것이 닿은 뒤에 다음 것을 보낸다. 따로 보내면 큰 첫 화면(hello)이 뒤의 작은 소식(approval_done)보다 늦게 닿아
// 건물에 끝난 질문이 되살아났다 (칩이 계속 깜빡이고, 답한 카드가 안 닫혔다). 못 보내면 1 · 2 · 4초 뒤 세 번까지 다시 보낸다
let relayChain = Promise.resolve();
const relaySend = async (body) => {
  for (let i = 0; ; i += 1) {
    try {
      // 한 줄이라 하나가 멈추면 뒤가 다 막힌다 — 60초에 끊는다
      const res = await fetch(`${link.hub}/relay/push?${linkQuery()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(60_000) });
      if (res.ok || res.status < 500 || i >= 3) return;
    } catch { if (i >= 3 || !link) return; }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
};
const relayPush = (events) => {
  const body = JSON.stringify({ events });
  relayChain = relayChain.then(() => (link ? relaySend(body) : undefined));
  return relayChain;
};

async function relayCommand(cmd) {
  if (cmd.type === 'snapshot') { // 아직 안 보낸 소식을 먼저 줄에 세운다 — 첫 화면보다 앞선 소식이 뒤에 닿아 두 번 쌓이지 않게
    rollDay();
    relayFlush();
    return relayPush([{ ...snapshot(), projects: knownProjects(), rid: cmd.rid }]);
  }
  let out = { status: 404, body: 'not found' };
  if (cmd.type === 'post') {
    out = { status: 200, type: 'text/plain; charset=utf-8', body: '' };
    const res = { writeHead(s, h) { out.status = s; out.type = h?.['Content-Type'] ?? out.type; }, end(b) { out.body = b == null ? '' : String(b); } };
    await handlePost(String(cmd.path ?? ''), cmd.body ?? {}, res, null);
  } else if (cmd.type === 'get') out = (await handleGet(String(cmd.path ?? ''), new URLSearchParams(String(cmd.query ?? '')))) ?? out;
  return relayPush([{ type: 'reply', rid: cmd.rid, status: out.status, ctype: out.type, body: out.body }]);
}

// 단계(PROGRESS.md) · DB · 레포는 일하는 중에 바뀐다 — 10초마다 보고 달라졌으면 건물에 다시 알린다 (층별 안내 · 내 프로젝트 칩)
let sentProject = '';
setInterval(() => {
  if (!link) return;
  const project = projectInfo();
  const now = JSON.stringify(project);
  if (now === sentProject) return;
  sentProject = now;
  link.project = project;
  relayQueue({ type: 'project', project });
}, 10_000).unref();

let relayAbort = null; // 건물에서 빼면 지금 긴 연결을 끊는다
let relayOff = false;
async function runRelay() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let wait = 1000;
  let refused = '';
  let failed = ''; // 같은 이유는 한 번만 로그에 — 다시 시도는 계속한다 (connect 가 이 로그를 사람에게 보여 준다)
  for (;;) {
    let saved = null;
    try { saved = JSON.parse(await readFile(HUB_LINK, 'utf8')); } catch { /* 아직 건물에 연결하지 않은 PC */ }
    if (!saved?.hub || !saved?.runnerKey || saved.runnerKey === refused) { link = null; await sleep(15_000); continue; }
    const project = projectInfo();
    if (offIds().has(project.id)) { link = null; await sleep(15_000); continue; } // 건물에서 뺀 폴더
    knownProjects(true);
    link = { hub: saved.hub, runnerKey: saved.runnerKey, project };
    sentProject = JSON.stringify(project); // 붙을 때 hello 가 싣고 간다
    relayAbort = new AbortController();
    relayOff = false;
    try {
      const res = await fetch(`${link.hub}/relay/pull?${linkQuery()}&n=${encodeURIComponent(project.name)}`, { headers: { Accept: 'text/event-stream' }, signal: relayAbort.signal });
      if (res.status === 403) { // 건물이 이 PC 열쇠를 모른다 — 새 코드로 connect 할 때까지 기다린다
        console.log(`건물 연결이 풀렸다 (${link.hub}) — 건물에서 새 코드를 받아 node scripts/office.mjs connect`);
        refused = saved.runnerKey;
        link = null;
        continue;
      }
      if (!res.ok || !res.body) throw new Error(`건물 ${res.status}`);
      console.log(`건물에 붙었다 — ${link.hub} · ${project.name}`);
      wait = 1000;
      failed = '';
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const data = buf.slice(0, i).split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
          buf = buf.slice(i + 2);
          if (data) relayCommand(JSON.parse(data)).catch((err) => console.error('건물 명령 처리 실패:', err?.message ?? err));
        }
      }
    } catch (err) {
      const why = String(err?.cause?.code ?? err?.message ?? err);
      if (!relayAbort.signal.aborted && (why !== failed || DEBUG)) console.error(`건물에 닿지 못했다 — ${link?.hub} (${why}) · 다시 시도한다`);
      failed = why;
    }
    await sleep(wait);
    wait = Math.min(30_000, wait * 2);
  }
}

function step(id, kind, text) {
  const flat = String(text ?? '').trim();
  if (!flat) return;
  const event = { type: 'step', id, kind, text: flat.length > 1500 ? `${flat.slice(0, 1499)}…` : flat, at: Date.now() };
  steps.push(event);
  if (steps.length > 150) steps.shift();
  saveState();
  emit(event);
}

function busyState() {
  const list = [...runs];
  return {
    busy: list.length > 0,
    queued: [...lanes.values()].reduce((n, l) => n + l.queue.length, 0),
    since: list.length ? Math.min(...list.map((c) => c.since)) : 0,
  };
}
const emitBusy = () => emit({ type: 'busy', ...busyState() });

function snapshot() {
  return {
    type: 'hello',
    org: ORG_VIEW,
    history,
    steps,
    usage,
    limits,
    weather,
    working: [...active].filter(([, keys]) => keys.size).map(([id]) => id),
    words: Object.fromEntries(lastWord),
    approvals: [...pending.values()].map((p) => p.event),
    meeting: meetingOn,
    gate: { passed: gateOwner || gateDay === dayOf(), strict: gateStrict },
    dev,
    hub: HUB,
    players: [...players.values()],
    ...(HUB ? { lobbyChat, directory: directoryList() } : { project: projectInfo(), github: githubInfo() }),
    ...busyState(),
  };
}

// ── 누가 일하나 ─────────────────────────────────────
// 직원 id 는 에이전트 이름과 같다. 한 에이전트를 여러 자리가 나눠 맡으면(리서치팀: plan-researcher 를 주제별로 동시에) staff 에 agent 를 적는다.
// 일 하나가 시작될 때 빈 자리 하나를 잡고(topic 이 맞는 자리 먼저), 끝나면 놓는다.
const agentOf = (s) => s.agent ?? s.id;
const POOLS = new Map(); // 에이전트 이름 -> 직원 id 들
for (const s of ORG.staff) if (!s.human) POOLS.set(agentOf(s), [...(POOLS.get(agentOf(s)) ?? []), s.id]);
const seats = new Map(); // 일 키 -> 직원 id
// 스킬을 맡은 자리(staff 의 skills) — 메인 세션이 그 스킬을 돌리는 동안 그 직원들이 일하는 모습으로 보인다
// (배포개미 = deploy, modules 는 공사개미 · 청소개미 둘 다)
const SKILL_STAFF = new Map(); // 스킬 -> 직원 id 들
for (const s of ORG.staff) for (const k of s.skills ?? []) SKILL_STAFF.set(k, [...(SKILL_STAFF.get(k) ?? []), s.id]);
const slashSkill = (text) => String(text ?? '').match(/^\/([\w-]+)/)?.[1] ?? '';
const unlinked = new Map(); // 에이전트 이름 -> 자리를 잡았지만 훅의 agent_id 와 아직 안 이은 일 키

function seatFor(agentType, key, hints = []) {
  if (!agentType) return 'chief';
  const pool = POOLS.get(agentType);
  if (!pool) return 'temp';
  if (pool.length === 1) return pool[0];
  if (key && seats.has(key)) return seats.get(key);
  const taken = new Set(seats.values());
  const free = pool.filter((id) => !taken.has(id));
  const choices = free.length ? free : pool;
  let id = null;
  for (const hint of hints) {
    const text = String(hint ?? '').toLowerCase();
    id = choices.find((x) => (STAFF.get(x).topic ?? []).some((t) => text.includes(t.toLowerCase())));
    if (id) break;
  }
  id ??= choices[0];
  if (key) {
    seats.set(key, id);
    trim(seats, 300);
  }
  return id;
}
const who = (agentType) => seatFor(agentType);

// 훅의 agent_id 를 메시지에서 잡아 둔 자리에 잇는다 (같은 에이전트가 여럿이면 먼저 맡긴 것부터)
function seatOfAgent(agentType, agentId, link = false) {
  const key = `agent:${agentId}`;
  if (seats.has(key)) return seats.get(key);
  if (!link || (POOLS.get(agentType)?.length ?? 0) < 2) return who(agentType);
  const from = (unlinked.get(agentType) ?? []).shift();
  const id = from && seats.has(from) ? seats.get(from) : seatFor(agentType, key);
  seats.set(key, id);
  return id;
}

const staffName = (id) => {
  const s = STAFF.get(id);
  if (!s) return String(id ?? '');
  return s.title && !s.name.endsWith(s.title) ? `${s.name} ${s.title}` : s.name;
};

// Claude Code 가 직원 보고 앞에 붙이는 안내([harness: …])는 보고가 아니다 — 말풍선 · 채팅에서 뗀다
const unharness = (text) => String(text ?? '').replace(/^\s*(?:\[harness:[^\]]*\]\s*)+/, '');

// 말풍선 한 줄: 보고의 앞부분만 — 첫 제목 · 굵은 줄 · 목록 · 표가 나오기 전까지를 마크다운 기호를 떼고 한 줄로.
// 그래도 200자를 넘으면 그 안의 마지막 문장 끝에서 자른다 (문장 끝이 너무 앞이면 …). 파일 이름의 _ 는 그대로 둔다
function oneLine(text, max = 200) {
  const lead = [];
  for (const l of unharness(text).replace(/```[\s\S]*?```/g, ' ').split('\n')) {
    if (lead.some((x) => x.trim()) && /^\s*(#{1,6}\s|\*\*|__|[-*+]\s|\d+[.)]\s|\|)/.test(l)) break;
    lead.push(l);
  }
  const flat = lead.join('\n')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\s)(#{1,6}|>)\s/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n[\s]*/g, '\n') // 문단이 바뀌는 자리는 줄 하나로 남긴다 (말풍선이 줄을 바꿔 보여 준다)
    .trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = Math.max(...['. ', '! ', '? ', '~ ', '요 ', '다 ', '\n'].map((s) => cut.lastIndexOf(s)));
  return end > max / 2 ? cut.slice(0, end + 1).trim() : `${cut.slice(0, max - 1)}…`;
}

// talk: 대표와 직접 대화 중. 화면에서 그 자리에 멈춰 답한다
function startWork(id, key, ctx, talk = false) {
  let keys = active.get(id);
  if (!keys) active.set(id, (keys = new Set()));
  const idle = keys.size === 0;
  keys.add(key);
  ctx?.started.push([id, key]);
  if (idle) { emit({ type: 'work', id, working: true, talk }); openSpan(id, 'work'); }
}

// 끝났다는 소식은 훅(SubagentStop)과 메시지(task_notification) 두 군데서 올 수 있다. 같은 보고는 한 번만 띄운다.
const lastWordAt = new Map();

function speak(id, word, report = true) {
  const line = word ? oneLine(word) : '';
  if (!line) return;
  if (lastWord.get(id) === line && Date.now() - (lastWordAt.get(id) ?? 0) < 60_000) return;
  lastWord.set(id, line);
  lastWordAt.set(id, Date.now());
  emit({ type: 'word', id, text: line });
  if (!report) return;
  // 대표 책상엔 그 직원 이름으로 — 첫 줄만 보이고 누르면 전체 보고 (화면의 접기)
  const full = unharness(word).trim().slice(0, 6000);
  emit({ type: 'report', who: id, line, text: full !== line ? full : '' }, true);
  step(id, 'report', line);
  reports.set(id, [{ text: line, at: Date.now() }, ...(reports.get(id) ?? [])].slice(0, 5));
  saveState();
}

function stopWork(id, key, word) {
  const keys = active.get(id);
  if (!keys?.has(key)) return;
  keys.delete(key);
  speak(id, word);
  if (keys.size === 0) {
    lastActivity.delete(id);
    emit({ type: 'work', id, working: false });
    closeSpan(id, 'work');
  }
}

function trim(map, max) {
  while (map.size > max) map.delete(map.keys().next().value);
}

// 스킬 개미(검사개미 · 배포개미 …)는 스킬이 긴 run(autopilot)에 묶여, 한 번 쓰면 run 끝까지 "일하는 중"으로 남는다
// (스킬은 inline 이라 끝을 알리는 신호가 없다). 스킬은 길어야 몇 분이니, 15분 넘게 열린 스킬 막대는 끝난 것으로 보고 닫는다.
// 다시 쓰면 그 스킬 키가 새로 열려 막대도 다시 뜬다. agent: 키(에이전트로 도는 직원)는 SubagentStop 이 닫으니 건드리지 않는다
setInterval(() => {
  const now = Date.now();
  for (const [id, keys] of active) {
    if (!STAFF.get(id)?.skills?.length) continue; // 스킬 개미만
    const span = openSpans.get(`${id}:work`);
    if (!span || now - span.start < 15 * 60_000) continue;
    for (const key of [...keys]) if (key.startsWith('skill:')) stopWork(id, key);
  }
}, 60_000).unref();

// ── 직접 부르기 ─────────────────────────────────────
// "깐깐개미 과장, …" "기획팀 깐깐개미 과장, …"처럼 직원 이름으로 시작하면 그 직원에게 바로 간다.
// 팀 이름만 부르거나("기획팀, …") 실장을 부르면 실장이 나눠 맡긴다.
// 직원 파일은 .claude/agents 아래 어디에 있어도 된다 (폴더는 사람이 보기 위한 정리)
// 직원 파일이 없어도 staff 에 talk 가 있으면 부를 수 있다 — 명부의 성격 · 말버릇으로 대답만 한다 (안내개미)
function agentFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? agentFiles(path.join(dir, e.name)) : e.name.endsWith('.md') ? [[e.name.slice(0, -3), path.join(dir, e.name)]] : []);
}
const AGENT_FILES = new Map(agentFiles(path.join(REPO, '.claude', 'agents'))); // 에이전트 이름 -> 파일
const AGENTS = new Set(AGENT_FILES.keys());
const DIRECT = [...STAFF.values()]
  .filter((s) => !s.human && (AGENTS.has(agentOf(s)) || s.talk))
  .sort((a, b) => b.name.length - a.name.length);
const PREFIXES = [...new Set(ORG.depts.map((d) => d.name))].sort((a, b) => b.length - a.length);

// 부른 직원과 나머지 말 — "시설 안내개미, 헤이~" → { id: 'guard', rest: '헤이~' } (채팅엔 [안내개미] 헤이~)
function splitTarget(text) {
  let t = text.trim();
  const tag = t.match(/^\[([^\]]{1,24})\]\s*/); // 말 걸기로 채운 [안내개미] 머리
  if (tag) {
    const key = tag[1].trim();
    const s = DIRECT.find((v) => v.name === key || staffName(v.id) === key);
    if (s) return { id: s.id, rest: t.slice(tag[0].length).trim() };
  }
  const dept = PREFIXES.find((p) => t.startsWith(p));
  if (dept) t = t.slice(dept.length).trimStart();
  for (const s of DIRECT) {
    if (!t.startsWith(s.name)) continue;
    let rest = t.slice(s.name.length).trimStart();
    if (s.title && rest.startsWith(s.title)) rest = rest.slice(s.title.length);
    if (!rest || /^[\s,.!?~·:]|^(님|아|야|씨)/.test(rest)) return { id: s.id, rest: rest.replace(/^(님|아|야|씨)?[\s,.!?~·:]*/, '').trim() };
  }
  return null;
}
const directTarget = (text) => splitTarget(text)?.id ?? null;

// 실장을 부른 말 — "[실장] …" · "실장, …". 화면엔 다른 직원처럼 [실장] 머리로 보이지만, 실장은 직접 부르는 자리(DIRECT)가 아니라
// 메인 세션이라 줄은 그대로 실장이다 (directTarget 은 null)
function chiefCall(text) {
  const name = STAFF.get('chief')?.name ?? '실장';
  const t = text.trim();
  const tag = t.match(/^\[([^\]]{1,24})\]\s*/);
  if (tag) return tag[1].trim() === name ? { id: 'chief', rest: t.slice(tag[0].length).trim() } : null;
  if (!t.startsWith(name)) return null;
  const rest = t.slice(name.length);
  return !rest || /^[\s,.!?~·:]|^(님|아|야|씨)/.test(rest) ? { id: 'chief', rest: rest.replace(/^(님|아|야|씨)?[\s,.!?~·:]*/, '').trim() } : null;
}

// 대표의 말 뒤에 붙이는 그 직원의 지금 모습. scene은 화면이 보내 준 것(쉬러 가는 중, 대표가 옆에 있음)
function officeNote(id, scene) {
  const s = STAFF.get(id);
  const seen = scene?.[id];
  const doing = lastActivity.get(id);
  const work = s.leave ? '휴직 중' : active.get(id)?.size ? `일하는 중${doing ? ` (${doing})` : ''}` : '맡은 일 없음';
  const word = lastWord.get(id);
  const parts = [`지금 모습: ${seen?.doing || '자기 자리'}`, work, `오늘 ${usage.today[id]?.calls ?? 0}번 일함`];
  if (seen?.near) parts.push('대표가 바로 옆에 와 있음');
  if (word) parts.push(`마지막 보고: ${word}`);
  return `(사무실 화면 메모 · ${parts.join(' · ')}. 화면 속 움직임은 사무실 연출이다)`;
}

// 직원(하위 에이전트)이 시작할 때 끼워 넣는 말투 — 명부(staff.json)의 성격 · 웃음 · 말끝으로 보고를 쓰게 한다.
// 사무실에서 맡긴 일에만 (VS Code 에서 부른 직원은 그대로). 내용은 바꾸지 않는다
function personaNote(id) {
  const p = STAFF.get(id)?.persona;
  if (!p) return '';
  return [
    `(사무실 연출) 너는 ${COMPANY} 사무실의 ${staffName(id)}다 — ${p.about}.`,
    `일하면서 하는 중간 말과 마지막 보고 모두 한국어로, 이 말투로 쓴다: 웃음은 ${p.laugh || '없음'}, 말끝은 ${p.end || '자연스럽게'}. 예: ${(p.lines ?? []).slice(0, 3).map((l) => `"${l}"`).join(' ')}`,
    '말투만 입힌다 — 파일 경로 · 숫자 · 출처 · 판단 · 미확인 항목 같은 내용은 그대로 빠짐없이 정확하게. 첫 줄은 한 문장 요약.',
  ].join('\n');
}

// 말만 하는 직원(talk)의 시스템 프롬프트. 도구가 없고 프로젝트 설정 · CLAUDE.md 를 싣지 않는다
function talkPrompt(s) {
  const p = s.persona ?? {};
  const dept = (id) => ORG.depts.find((d) => d.id === id)?.name ?? '';
  const roster = ORG.staff.filter((v) => !v.human && v.id !== s.id && v.id !== 'temp').map((v) => `${dept(v.dept)} ${staffName(v.id)}(${v.role})`).join(' · ');
  return [
    `너는 ${COMPANY} 사무실 ${dept(s.dept)}의 ${staffName(s.id)}다. 하는 일: ${s.role}.`,
    p.about && `성격: ${p.about}.`,
    `말버릇: 웃음은 ${p.laugh || '없음'}, 말끝은 ${p.end || '자연스럽게'}. 예: ${(p.lines ?? []).map((l) => `"${l}"`).join(' ')}`,
    `사무실 사람들: ${roster}. 로비에는 카페와 다른 회사들(${(ORG.tenants ?? []).map((t) => t.name).join(' · ')})이 있다.`,
    '말을 거는 사람은 이 회사 대표다. 한국어로, 그 성격 그대로 한두 문장(길어도 세 문장)으로 대답한다.',
    '도구가 없다 — 파일 · 코드 · 명령은 볼 수도 할 수도 없다. 일을 맡기려 하면 실장에게 말해 달라고 안내한다.',
    '선을 넘는 표현(노골적인 성적 묘사 · 모욕)은 하지 않는다.',
    '긴 줄표(em dash)는 쓰지 않고 하이픈이나 쉼표를 쓴다.',
  ].filter(Boolean).join('\n');
}

// ── 직원 카드 ───────────────────────────────────────
// 직원 파일(.claude/agents/**/<에이전트>.md)의 설명 · 도구 · 모델 · 원칙, staff.json 의 이름 뜻, 일한 기록으로 만든다
const TOOL_KO = {
  Read: '파일 읽기', Write: '새 파일 쓰기', Edit: '파일 고치기', MultiEdit: '파일 고치기', Glob: '파일 찾기', Grep: '내용 찾기',
  WebSearch: '웹 검색', WebFetch: '웹 페이지 읽기', Bash: '명령 실행', Agent: '직원 부르기', Task: '직원 부르기', Skill: '스킬', TodoWrite: '할 일 정리', ToolSearch: '도구 찾기',
};

function frontMatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: md };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: m[2] };
}

const plain = (text) => String(text ?? '').replace(/\*\*/g, '').replace(/`/g, '').trim();
// 제목이 맞는 첫 절의 글머리표 (최대 4개)
function section(body, titles) {
  for (const title of titles) {
    const m = body.match(new RegExp(`^## ${title}\\s*\\r?\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
    if (!m) continue;
    const items = m[1].split(/\r?\n/).filter((l) => /^[-*] /.test(l)).map((l) => plain(l.replace(/^[-*] /, '')).replace(/\s+/g, ' ')).filter(Boolean);
    if (items.length) return items.slice(0, 4).map((t) => (t.length > 110 ? `${t.slice(0, 109)}…` : t));
  }
  return [];
}

async function profile(id) {
  const s = STAFF.get(id);
  if (!s) return null;
  const card = {
    about: '', duties: [], rules: [], skills: [], model: '', source: '', meaning: s.meaning ?? '',
    today: usage.today[id] ?? { tokens: 0, calls: 0 }, total: usage.total[id] ?? { tokens: 0, calls: 0 },
    reports: reports.get(id) ?? [],
  };
  const file = s.human ? null : AGENT_FILES.get(agentOf(s));
  if (file) {
    try {
      const { meta, body } = frontMatter(await readFile(file, 'utf8'));
      card.about = plain(meta.description);
      card.duties = section(body, ['하는 일', '할 일', '원칙']);
      card.rules = section(body, ['규칙', '공통 규칙']);
      card.skills = meta.tools ? [...new Set(meta.tools.split(',').map((t) => TOOL_KO[t.trim()] ?? t.trim()).filter(Boolean))] : ['모든 도구'];
      card.model = meta.model ?? '';
      card.source = path.relative(REPO, file).split(path.sep).join('/');
    } catch { /* 파일을 못 읽으면 역할만 */ }
  }
  if (!file && s.skills?.length) {
    for (const k of s.skills) {
      const skillFile = [path.join(REPO, '.claude', 'skills', k, 'SKILL.md'), path.join(REPO, '.claude', 'commands', `${k}.md`)].find((f) => existsSync(f));
      if (!skillFile) continue;
      try {
        const { meta } = frontMatter(await readFile(skillFile, 'utf8'));
        card.about ||= plain(meta.description);
        card.source ||= path.relative(REPO, skillFile).split(path.sep).join('/');
      } catch { /* 못 읽으면 역할만 */ }
    }
    card.skills = s.skills.map((k) => `스킬 · ${k}`);
  }
  if (id === 'chief') {
    card.about = '메인 세션. 대표의 말을 팀에 나눠 맡기고 보고를 올린다. /plan · /autopilot · /verify 같은 스킬을 돌린다.';
    card.skills = ['모든 도구', '직원 부르기', '스킬'];
    card.source = 'CLAUDE.md';
  } else if (id === 'temp') {
    card.about = '명부에 없는 에이전트(general-purpose · Explore 등)가 하는 일을 대신 보여 준다.';
    card.skills = ['모든 도구'];
  } else if (!card.about) {
    card.about = s.role;
  }
  if (s.topic) card.about = `${s.role} 담당. ${card.about}`; // 한 에이전트를 주제별로 나눠 맡는 자리
  return card;
}

function cleanScene(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!STAFF.has(id) || !v || typeof v !== 'object') continue;
    out[id] = { doing: String(v.doing ?? '').slice(0, 60), near: Boolean(v.near) };
  }
  return out;
}

// ── 토큰 현황 ───────────────────────────────────────
// 직원별로 오늘과 누적을 센다. 토큰 = 입력 + 출력 + 캐시 읽기 + 캐시 쓰기.
// 메시지마다 오는 사용량으로 바로 올리고, 세션 주인 몫은 일이 끝날 때 결과의 사용량으로 맞춘다.
const today = () => new Date().toLocaleDateString('sv-SE');
let usage = { day: today(), today: {}, total: {} };
try {
  const saved = JSON.parse(await readFile(USAGE_FILE, 'utf8'));
  if (saved?.today && saved?.total) usage = saved;
} catch { /* 처음 켰을 때는 파일이 없다 */ }

const sumUsage = (u = {}) => (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
const cacheRead = (u = {}) => u.cache_read_input_tokens ?? 0; // 그중 캐시로 다시 읽은 것 (이미 본 문맥 — 요금이 싸다)
const msgTokens = new Map(); // message.id -> 지금까지 센 토큰
const msgCached = new Map(); // message.id -> 그중 캐시로 다시 읽은 것
const seenTool = new Set(); // 메시지 사용량이 들어온 직원 호출(tool_use id)
const memos = new Map(); // 직원 호출(tool_use id) -> 아직 채팅에 안 올린 중간 말 { id, text }
let usageTimer = null;
let saveTimer = null;

function rollDay() {
  if (usage.day === today()) return;
  usage.day = today();
  usage.today = {};
}

function bump(id, field, n) {
  if (!n || n < 0) return;
  rollDay();
  for (const bucket of [usage.today, usage.total]) {
    const row = (bucket[id] ??= { tokens: 0, calls: 0, cached: 0 });
    row[field] = (row[field] ?? 0) + n; // 예전 기록엔 cached 가 없다
    row.at = Date.now();
  }
  if (field === 'tokens' || field === 'cached') statHour(field, n); // 데이터 탭의 시간대별 그래프
  if (!usageTimer) usageTimer = setTimeout(() => { usageTimer = null; emit({ type: 'usage', usage }); }, 400);
  if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; writeFile(USAGE_FILE, JSON.stringify(usage)).catch(() => {}); }, 2000);
}
const addTokens = (id, n) => bump(id, 'tokens', n);
const addCall = (id) => bump(id, 'calls', 1);
const addCached = (id, n) => bump(id, 'cached', n);

// ── 데이터 (화면의 데이터 탭) ─────────────────────────────
// 시간대별 토큰 · 지시 하나당 토큰과 걸린 시간 · 개미별 일한 구간 · 기다린 구간(결재 · 질문) · 직원이 읽고 고친 파일을
// .stats.json 에 쌓는다 (시간대는 14일, 지시는 100개, 구간은 800개, 파일은 많이 본 1200개까지)
const STATS_FILE = path.join(DATA, '.stats.json');
const hourKey = (t = Date.now()) => { const d = new Date(t); return `${d.toLocaleDateString('sv-SE')} ${String(d.getHours()).padStart(2, '0')}`; };
let stats = { hours: {}, runs: [], spans: [], files: {} };
try {
  const saved = JSON.parse(await readFile(STATS_FILE, 'utf8'));
  if (saved?.hours) stats = { ...stats, ...saved };
  for (const s of stats.spans) if (!s.end) s.end = s.start; // 서버가 꺼질 때 열려 있던 구간 (언제 끝났는지 모른다)
} catch { /* 처음 켰을 때는 파일이 없다 */ }
let statsTimer = null;
function saveStats() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    const cut = hourKey(Date.now() - 14 * 86_400_000);
    for (const k of Object.keys(stats.hours)) if (k < cut) delete stats.hours[k];
    stats.runs = stats.runs.slice(-100);
    stats.spans = stats.spans.slice(-800);
    const files = Object.entries(stats.files);
    if (files.length > 1500) stats.files = Object.fromEntries(files.sort((a, b) => b[1].r + b[1].e - (a[1].r + a[1].e)).slice(0, 1200));
    writeFile(STATS_FILE, JSON.stringify(stats)).catch(() => {});
  }, 3000);
}
function statHour(field, n) {
  const h = (stats.hours[hourKey()] ??= { tokens: 0, cached: 0 });
  h[field] = (h[field] ?? 0) + n;
  saveStats();
}
const openSpans = new Map(); // `${id}:${kind}` -> 열려 있는 구간
function openSpan(id, kind) {
  const k = `${id}:${kind}`;
  if (openSpans.has(k)) return;
  const s = { id, kind, start: Date.now(), end: 0 };
  openSpans.set(k, s);
  stats.spans.push(s);
  saveStats();
}
function closeSpan(id, kind) {
  const s = openSpans.get(`${id}:${kind}`);
  if (!s) return;
  s.end = Date.now();
  openSpans.delete(`${id}:${kind}`);
  saveStats();
}
const READS = new Set(['Read']);
const WRITES = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
function touchFile(id, tool, input) {
  if (!READS.has(tool) && !WRITES.has(tool)) return;
  const p = rel(input?.file_path ?? input?.notebook_path);
  if (!p || p.startsWith('..') || path.isAbsolute(p)) return; // 저장소 안 파일만
  if (p === '__proto__' || p === 'constructor' || p === 'prototype') return; // 객체 키로 쓰면 꼬이는 이름
  const f = Object.hasOwn(stats.files, p) ? stats.files[p] : (stats.files[p] = { r: 0, e: 0, by: {} });
  f[READS.has(tool) ? 'r' : 'e'] += 1;
  f.by[id] = (f.by[id] ?? 0) + 1;
  saveStats();
}

// git 활동 — 최근 30일 커밋을 날짜 · 영역(맨 위 폴더) · 분류([개발] 등)로 센다. 1분 동안은 같은 답
const AREA = { frontend: '프론트', backend: '백엔드', 'tools/office': '사무실', '.claude': '에이전트 · 스킬', docs: '문서', infra: '인프라', deploy: '배포', scripts: '스크립트', '.github': 'CI' };
let gitCache = null;
function gitStats() {
  if (gitCache && Date.now() - gitCache.at < 60_000) return Promise.resolve(gitCache.data);
  return new Promise((resolve) => {
    execFile('git', ['log', '--since=30 days ago', '--numstat', '--date=short', '--format=@%ad\t%s'], { cwd: REPO, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, out) => {
      if (err) { resolve({ error: 'git 기록을 못 읽었어요' }); return; }
      const days = Object.create(null); // 커밋 제목의 [분류] 가 __proto__ 같은 이름이어도 꼬이지 않게
      const areas = Object.create(null);
      const kinds = Object.create(null);
      let day = null;
      let touched = new Set();
      const flush = () => { for (const a of touched) areas[a].commits += 1; touched = new Set(); };
      for (const line of out.split('\n')) {
        if (line.startsWith('@')) {
          flush();
          const [date, subject = ''] = line.slice(1).split('\t');
          day = (days[date] ??= { commits: 0, added: 0, deleted: 0 });
          day.commits += 1;
          const kind = subject.match(/^\[([^\]]+)\]/)?.[1] ?? '기타';
          kinds[kind] = (kinds[kind] ?? 0) + 1;
        } else if (day && /^(\d+|-)\t(\d+|-)\t/.test(line)) {
          const [a, d, file] = line.split('\t');
          const added = Number(a) || 0;
          const deleted = Number(d) || 0;
          day.added += added;
          day.deleted += deleted;
          const key = Object.keys(AREA).find((k) => file === k || file.startsWith(`${k}/`));
          const area = key ? AREA[key] : '그 밖';
          (areas[area] ??= { added: 0, deleted: 0, commits: 0 });
          areas[area].added += added;
          areas[area].deleted += deleted;
          touched.add(area);
        }
      }
      flush();
      gitCache = { at: Date.now(), data: { days, areas, kinds } };
      resolve(gitCache.data);
    });
  });
}

function countMessage(ctx, id, message, parent) {
  if (!message?.id || !message.usage) return;
  const n = sumUsage(message.usage);
  const prev = msgTokens.get(message.id) ?? 0;
  if (n <= prev) return;
  msgTokens.set(message.id, n);
  trim(msgTokens, 3000);
  addTokens(id, n - prev);
  const c = cacheRead(message.usage);
  const cPrev = msgCached.get(message.id) ?? 0;
  if (c > cPrev) { msgCached.set(message.id, c); trim(msgCached, 3000); addCached(id, c - cPrev); }
  ctx.tokens += n - prev; // 이 지시 하나에 든 토큰 (직원 몫까지)
  ctx.cached += Math.max(0, c - cPrev);
  if (parent) seenTool.add(parent);
  else {
    ctx.live += n - prev;
    ctx.liveCached += Math.max(0, c - cPrev); // 메인 몫의 캐시 (result 와 겹쳐 세지 않게)
  }
}

// ── 날씨 (Open-Meteo, 키 없음) ──────────────────────
async function fetchWeather() {
  const place = ORG.weather;
  if (!place) return;
  try {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({ latitude: place.lat, longitude: place.lon, current: 'temperature_2m,weather_code,is_day', timezone: 'auto' });
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { current } = await res.json();
    weather = { place: place.name, temp: Math.round(current.temperature_2m), code: current.weather_code, day: current.is_day === 1, at: current.time };
    emit({ type: 'weather', weather });
  } catch (err) {
    if (DEBUG) console.log('[weather]', err?.message ?? err);
  }
}

// ── GitHub 올리기 · 받아오기 ───────────────────────────
// 터미널 · gh 없이 사무실에서 저장소를 만들고 · 올리고 · 받는다. 로그인은 Git 에 딸린 자격 관리자(GCM)가 브라우저로 한 번 —
// 그 자격으로 레포 생성 · 목록(API) · 푸시까지. 비밀값(토큰)은 받아서 바로 쓰고 어디에도 남기지 · 찍지 않는다 (GCM 이 OS 에 안전하게 보관).
// 푸시는 사람이 누르는 일이다 (무인 개발은 로컬 커밋까지만 · 훅이 에이전트의 push 를 막는다). 이 길은 대표 책상 버튼 · 채팅뿐이다.
// 오래 걸리는 git(로그인 창 · 받기 · 올리기 · clone)은 비동기로 — 기다리는 동안 사무실 서버(화면 · 건물 연결)가 멈추지 않게. 짧은 상태 읽기만 동기
const gitOut = (args, opts = {}) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', windowsHide: true, timeout: opts.timeout ?? 20_000, ...opts }).trim();
const gitTry = (args, opts) => { try { return gitOut(args, opts); } catch { return null; } };
const gitRun = (args, { cwd = REPO, timeout = 120_000, input = '', env = process.env } = {}) => new Promise((done) => {
  const child = spawn('git', args, { cwd, env, windowsHide: true });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const timer = setTimeout(() => child.kill(), timeout);
  child.on('error', (e) => { clearTimeout(timer); done({ ok: false, out: '', err: String(e?.message ?? e) }); });
  child.on('close', (code) => { clearTimeout(timer); done({ ok: code === 0, out: out.trim(), err: err.trim() }); });
  child.stdin.end(input);
});
const gitErr = (r) => (r.err || r.out || '').replace(/\s+/g, ' ').slice(0, 200);

let githubCache = null; // { at, info } — snapshot 마다 git 을 부르지 않게 잠깐 담아 둔다
function githubInfo() {
  if (githubCache && Date.now() - githubCache.at < 8000) return githubCache.info;
  let info;
  if (gitTry(['--version'], { timeout: 5000 }) == null) info = { git: false };
  else {
    const name = gitTry(['config', 'user.name']);
    const email = gitTry(['config', 'user.email']);
    const remote = gitTry(['remote', 'get-url', 'origin']);
    info = {
      git: true,
      name, email, remote,
      repoUrl: remote ? remote.replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '') : null,
      branch: gitTry(['branch', '--show-current']) || 'main',
      dirty: Boolean(gitTry(['status', '--porcelain'])),
      hasCommit: gitTry(['rev-parse', '--verify', 'HEAD']) != null,
      placeholder: !name || name === 'me' || !email || email === 'me@localhost', // /start 가 임시로 잡아 둔 이름
      // 배포가 연결된 프로젝트 — main 에 올리면 CI 가 실제 사이트에 바로 배포한다 (화면이 올리기 전에 한 번 묻는다)
      deployLinked: existsSync(path.join(REPO, '.github', 'deploy-target.env')) || existsSync(path.join(REPO, 'infra', 'terraform.tfvars')),
      slug: (path.basename(REPO).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'my-project').slice(0, 90),
    };
  }
  githubCache = { at: Date.now(), info };
  return info;
}

// GCM 에게 github.com 자격을 묻는다. interactive 면 안 돼 있을 때 브라우저 로그인 창이 뜬다(처음 한 번). 토큰은 반환만 하고 로그에 남기지 않는다
async function ghToken({ interactive }) {
  const env = { ...process.env };
  if (!interactive) { env.GCM_INTERACTIVE = 'never'; env.GIT_TERMINAL_PROMPT = '0'; }
  const r = await gitRun(['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', env, timeout: interactive ? 180_000 : 8000 });
  return r.ok ? (r.out.match(/^password=(.+)$/m)?.[1]?.trim() ?? null) : null;
}

// GitHub 일은 한 번에 하나 (같은 git · 로그인 창을 겹쳐 쓰지 않게). 바로 202 를 주고 뒤에서 돈다 — 진행은 이벤트로
let githubJob = '';
const githubBusy = () => (githubJob ? { status: 409, body: '이미 GitHub 작업 중이에요' } : null);
function githubTask(kind, work) {
  githubJob = kind;
  work().catch((err) => console.error(`GitHub ${kind} 실패:`, err?.message ?? err)).finally(() => { githubJob = ''; });
  return { status: 202, body: 'ok' };
}

// GitHub 쪽 새 커밋을 합친다 (rebase 말고 merge — 기록을 다시 쓰지 않는다). 서로 다른 파일이면 git 이 알아서 합친다.
// 같은 줄을 둘 다 고쳐 충돌이면 합치기를 되돌리고(작업트리는 합치기 전 그대로) 그 파일들을 알린다
async function mergeRemote(branch) {
  const r = await gitRun(['merge', '-m', '[기타] GitHub - 받은 변경 합치기', `origin/${branch}`], { timeout: 60_000 });
  if (r.ok) return { ok: true };
  const conflicts = (await gitRun(['diff', '--name-only', '--diff-filter=U'])).out.split('\n').filter(Boolean);
  await gitRun(['merge', '--abort']);
  return { ok: false, conflicts, err: gitErr(r) };
}
const conflictNote = (m) => (m.conflicts.length
  ? `같은 곳을 둘 다 고쳐서 합치지 못했어요 (${m.conflicts.slice(0, 4).join(' · ')}${m.conflicts.length > 4 ? ` 외 ${m.conflicts.length - 4}개` : ''}) · 합치기 전으로 되돌려 두었어요`
  : `합치지 못했어요 · ${m.err}`);

async function ghApi(token, apiPath, init = {}) {
  const res = await fetch(`https://api.github.com${apiPath}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json',
      'User-Agent': 'ant-office', 'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers,
    },
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// ── 넘겨주기 메모 ───────────────────────────────────
// 같은 레포로 여럿이 일해도 대화(세션)는 각 PC 에만 있다. 올리기 할 때 실장이 "하던 일 · 다음 할 일 · 정한 것" 을
// handoff/<GitHub 아이디>.md 에 남긴다 — 사람마다 제 파일만 덮어써서 서로 충돌하지 않는다. 받아오기로 들어온 남의 메모는
// 채팅에 보이고, 실장이 다음 일을 시작할 때 한 번 읽는다. 프로젝트에서만 — 템플릿(base)은 .claude 를 추적해 .gitignore 에
// `.claude/` 줄이 없다 (scripts/fresh-git.mjs 의 started 와 같은 기준)
const HANDOFF_DIR = 'handoff';
const HANDOFF_FILE = /^handoff\/([A-Za-z0-9-]{1,39})\.md$/;
function isProject() {
  if (existsSync(path.join(REPO, '.claude', 'autopilot', 'imported'))) return true;
  const ignore = path.join(REPO, '.gitignore');
  return existsSync(ignore) && readFileSync(ignore, 'utf8').split(/\r?\n/).includes('.claude/');
}
// 메모의 재료 — 최근 채팅(대표 말 · 실장 · 직원 보고)과 아직 안 올린 커밋, 안 담은 변경, 내 지난 메모
function handoffMaterial(login, branch) {
  const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const chat = history.slice(-80).map((e) => {
    if (e.type === 'chat') return `${e.who === 'ceo' ? '대표' : staffName(e.who) || e.who}: ${clip(e.body ?? e.text, 500)}`;
    if (e.type === 'report') return `${staffName(e.who) || e.who} 보고: ${clip(e.text || e.line, 500)}`;
    if (e.type === 'qa') return (e.items ?? []).map((it) => `질문: ${clip(it.question, 200)} → 답: ${e.skipped ? '(안 함)' : clip(it.answer, 200)}`).join('\n');
    return '';
  }).filter(Boolean).join('\n').slice(-14_000);
  const base = gitTry(['rev-parse', '--verify', `origin/${branch}`]) ? `origin/${branch}..HEAD` : 'HEAD';
  const commits = gitTry(['log', '--format=%s', '-n', '25', base]) || '';
  const dirty = (gitTry(['status', '--porcelain']) || '').split('\n').filter(Boolean).slice(0, 30).join('\n');
  const mineFile = path.join(REPO, HANDOFF_DIR, `${login}.md`);
  const before = existsSync(mineFile) ? readFileSync(mineFile, 'utf8').replace(/\r\n/g, '\n').slice(0, 3000) : '';
  return { chat, commits, dirty, before, fresh: Boolean(commits || dirty) };
}
async function writeHandoff(login, branch) {
  const m = handoffMaterial(login, branch);
  if (!m.fresh) return { skipped: '새로 올릴 게 없어요' };
  if (await folderLocked()) return { skipped: '출입 확인 전이에요' };
  const prompt = [
    '같은 레포를 같이 쓰는 팀원이 이어서 일할 수 있게 넘겨주기 메모를 써라. 지금 GitHub 에 올리는 중이다 — 아래 커밋 · 파일은 이 메모와 함께 올라간다.',
    '아래 자료에 있는 것만 쓴다 (지어내지 않는다). 기능 · 화면 · 결정 단위로 쓰고, 커밋 메시지 · 파일 목록을 그대로 옮기지 않는다. 올리기 · 커밋 · 푸시 같은 git 상태는 쓰지 않는다.',
    '형식 (마크다운, 이 세 제목만):\n## 하던 일\n## 다음 할 일\n## 정한 것\n각 제목 아래 "- " 목록 1~6줄, 한 줄은 짧게. "정한 것" 은 무엇을 어떻게 정했는지, 이유가 자료에 있으면 이유도 (없으면 이유는 빼고 쓴다). 쓸 게 없으면 "- 없음". 개발자가 아니어도 읽게 쉬운 말로 — 설정 · 파일 이름은 꼭 필요할 때만 괄호로. 한 줄에 한 가지, 같은 것은 늘 같은 말로, 군더더기 수식어("매우" · "성공적으로")는 빼고 (CLAUDE.md 작업 원칙 5). 키 · 토큰 · 비밀번호 · 주소처럼 비밀일 수 있는 값은 쓰지 않는다. 메모만 출력.',
    m.before && `[내 지난 메모 — 이어지는 일이면 고쳐 쓰고, 끝난 일은 뺀다]\n${m.before}`,
    `[이번에 올리는 커밋]\n${m.commits || '없음'}`,
    `[이번에 같이 담기는 파일]\n${m.dirty || '없음'}`,
    `[최근 사무실 대화]\n${m.chat || '없음'}`,
  ].filter(Boolean).join('\n\n');
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 90_000);
  let text = '';
  try {
    for await (const msg of query({ prompt, options: {
      cwd: REPO, model: 'sonnet', tools: [], settingSources: [], strictMcpConfig: true, maxTurns: 1, abortController: abort,
      systemPrompt: `너는 ${COMPANY} 사무실의 실장이다. 짧고 정확하게 쓴다.`,
      canUseTool: async () => ({ behavior: 'deny', message: '메모만 쓴다.' }),
    } })) if (msg.type === 'result' && msg.subtype === 'success') text = String(msg.result ?? '').trim();
  } catch { /* 아래에서 건너뛴다 */ } finally { clearTimeout(timer); }
  if (!text) return { skipped: '실장이 메모를 못 썼어요' };
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
  const body = `# 넘겨주기 메모 · ${login}\n\n${stamp} · 다음에 이어서 하는 사람이 먼저 읽는다 (사무실이 올리기 할 때 쓴다)\n\n${text.slice(0, 6000)}\n`;
  mkdirSync(path.join(REPO, HANDOFF_DIR), { recursive: true });
  writeFileSync(path.join(REPO, HANDOFF_DIR, `${login}.md`), body);
  return { text: body };
}
// 받아서 합친 범위(before..after)에 들어온 남의 메모 — 채팅에 보이고, 실장이 다음 일 시작 때 한 번 읽는다
function takeHandoffs(before, after, skip = '') {
  if (!before || !after || before === after) return;
  const files = (gitTry(['diff', '--name-only', `${before}..${after}`, '--', `${HANDOFF_DIR}/`]) || '').split('\n');
  for (const f of files) {
    const who = HANDOFF_FILE.exec(f)?.[1];
    if (!who || who === skip || !existsSync(path.join(REPO, f))) continue;
    const text = readFileSync(path.join(REPO, f), 'utf8').replace(/\r\n/g, '\n').slice(0, 6000); // Windows 는 받을 때 CRLF 로 바뀐다
    handoffInbox.push({ who, text });
    emit({ type: 'handoff', who, text }, true);
  }
  while (handoffInbox.length > 5) handoffInbox.shift();
  saveState();
}

function startGithubPush(opts = {}) {
  if (NO_STAFF) return { status: 403, body: '직원이 없는 사무실이에요' };
  const step = (s, state, note = '') => emit({ type: 'github', step: s, state, note }); // 진행은 실시간만 (history 에 남겨 재접속 때 재생하지 않는다)
  return githubBusy() ?? githubTask('push', async () => {
    try {
      const info = githubInfo();
      if (!info.git) return step('login', 'failed', 'Git 이 없어요. 사무실을 다시 설치해 주세요');
      if (!info.hasCommit) return step('login', 'failed', '아직 커밋이 하나도 없어요. 대표 책상에 /start 로 시작해 주세요');
      if (runs.size) return step('login', 'failed', '일하는 중엔 올리지 않아요 - 반쯤 된 코드가 같이 올라가요. 끝난 뒤에 다시 눌러 주세요');
      step('login', 'doing', '로그인 창이 뜨면 GitHub 로 로그인해 주세요 (처음 한 번)');
      const token = await ghToken({ interactive: true });
      if (!token) return step('login', 'failed', 'GitHub 로그인을 못 했어요. 다시 눌러 주세요');
      const me = await ghApi(token, '/user');
      if (!me.ok) return step('login', 'failed', `GitHub 확인 실패 (${me.status})`);
      const login = me.data.login;
      step('login', 'done', `${login} 로 로그인됐어요`);
      if (info.placeholder) { // /start 가 임시로 잡은 이름(me) → 진짜 GitHub 이름으로
        gitTry(['config', 'user.name', me.data.name || login]);
        gitTry(['config', 'user.email', me.data.email || `${me.data.id}+${login}@users.noreply.github.com`]);
        step('name', 'done', `커밋 이름을 ${me.data.name || login} 로 맞췄어요`);
      }
      let remote = info.remote;
      let repoUrl = info.repoUrl;
      if (!remote) {
        const orgsRes = await ghApi(token, '/user/orgs'); // 내가 속한 조직 (개인 말고 여기에도 만들 수 있다)
        const orgLogins = Array.isArray(orgsRes.data) ? orgsRes.data.map((o) => o?.login).filter(Boolean) : [];
        const owner = String(opts.owner || '');
        if (!owner && orgLogins.length) return emit({ type: 'github', step: 'owner', state: 'choose', me: login, owners: [login, ...orgLogins] }); // 어디에 만들지 고르게 (개인 · 조직)
        if (owner && owner !== login && !orgLogins.includes(owner)) return step('repo', 'failed', `조직 ${owner} 에 만들 권한이 없어요`);
        const inOrg = Boolean(owner) && owner !== login; // 조직에 만드나
        const where = owner || login;
        step('repo', 'doing', `${where} 에 저장소를 만드는 중`);
        const name = (String(opts.name || '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90)) || info.slug;
        const made = await ghApi(token, inOrg ? `/orgs/${where}/repos` : '/user/repos', { method: 'POST', body: JSON.stringify({ name, private: true, description: projectInfo().name }) });
        if (made.ok) { remote = made.data.clone_url; repoUrl = made.data.html_url; }
        else if (made.status === 422) { // 같은 이름이 이미 있다 — 그걸 쓴다
          const ex = await ghApi(token, `/repos/${where}/${name}`);
          if (ex.ok) { remote = ex.data.clone_url; repoUrl = ex.data.html_url; }
        }
        if (!remote) return step('repo', 'failed', `저장소 생성 실패 (${made.status} · ${made.data?.message ?? ''})`);
        gitTry(['remote', 'add', 'origin', remote]);
        step('repo', 'done', repoUrl);
      }
      let memo = null; // 넘겨주기 메모 — 아래 "변경 담기" 에 같이 담긴다
      if (isProject()) {
        step('memo', 'doing', '실장이 넘겨주기 메모를 쓰는 중 · 팀원이 받아서 이어 볼 것');
        memo = await writeHandoff(login, info.branch).catch(() => ({ skipped: '메모를 못 썼어요' }));
        step('memo', 'done', memo.text ? `${HANDOFF_DIR}/${login}.md 에 남겼어요` : `메모는 건너뛰었어요 · ${memo.skipped}`);
      }
      if (gitTry(['status', '--porcelain'])) { // 안 담은 변경이 있으면 담아서 올린다
        step('commit', 'doing', '바뀐 것을 담는 중');
        await gitRun(['add', '-A']);
        await gitRun(['commit', '-m', String(opts.message || '[기타] 변경 올리기').slice(0, 200)], { timeout: 60_000 }); // 담을 게 없으면 그냥 지나간다
        step('commit', 'done');
      }
      // 팀원이 먼저 올린 게 있으면 받아서 합친 뒤 올린다 (안 그러면 GitHub 가 거절한다). 새 저장소면 받을 게 없다
      await gitRun(['fetch', 'origin'], { timeout: 120_000 });
      const behind = Number((await gitRun(['rev-list', '--count', `HEAD..origin/${info.branch}`])).out || 0);
      if (behind > 0) {
        step('sync', 'doing', `GitHub 쪽 새 변경 ${behind}개를 합치는 중`);
        const pre = gitTry(['rev-parse', 'HEAD']);
        const m = await mergeRemote(info.branch);
        if (!m.ok) return step('sync', 'failed', conflictNote(m));
        takeHandoffs(pre, gitTry(['rev-parse', 'HEAD']), login); // 팀원이 먼저 올린 메모
        step('sync', 'done', `GitHub 쪽 새 변경 ${behind}개를 합쳤어요`);
      }
      step('push', 'doing', '올리는 중');
      const p = await gitRun(['push', '-u', 'origin', 'HEAD'], { timeout: 180_000 });
      if (!p.ok) return step('push', 'failed', `올리기 실패 · ${gitErr(p)}`);
      githubCache = null; // 원격 · 변경 상태가 바뀌었다
      if (memo?.text) emit({ type: 'handoff', who: login, text: memo.text, mine: true }, true);
      emit({ type: 'github', step: 'push', state: 'done', note: repoUrl ?? '', url: repoUrl, branch: info.branch });
    } catch (err) {
      step('push', 'failed', String(err?.message ?? err).slice(0, 200));
    }
  });
}

// GitHub 에서 받아오기(pull) — 올리기의 짝. 앱 코드를 GitHub 최신으로 받아 합친다. .claude(사무실 런타임)는 git 밖이라 그대로 남는다(이 PC 엔 이미 있다).
// 일하는 중 · 안 올린 변경이 있으면 막는다 (합치다 꼬이지 않게). 사무실 코드(tools/office)가 바뀌었으면 ↻ 다시 켜기를 안내한다
function startGithubPull() {
  if (NO_STAFF) return { status: 403, body: '직원이 없는 사무실이에요' };
  const step = (s, state, note = '') => emit({ type: 'github', flow: 'pull', step: s, state, note });
  return githubBusy() ?? githubTask('pull', async () => {
    const info = githubInfo();
    if (!info.git || !info.hasCommit) return step('merge', 'failed', 'git 저장소가 아니에요');
    if (!info.remote) return step('merge', 'failed', '아직 GitHub 에 올린 적이 없어요. 먼저 올려 주세요');
    if (runs.size) return step('merge', 'failed', '일하는 중엔 받아올 수 없어요. 끝난 뒤에 다시');
    if (info.dirty) return step('merge', 'failed', '올리지 않은 변경이 있어요. 먼저 올리거나 정리해 주세요');
    const before = gitTry(['rev-parse', 'HEAD']);
    step('fetch', 'doing', 'GitHub 에서 받는 중');
    const f = await gitRun(['fetch', 'origin', info.branch], { timeout: 120_000 });
    if (!f.ok) return step('fetch', 'failed', `받기 실패 · ${gitErr(f)}`);
    step('fetch', 'done');
    step('merge', 'doing', '프로젝트에 합치는 중');
    const m = await mergeRemote(info.branch);
    if (!m.ok) return step('merge', 'failed', conflictNote(m));
    githubCache = null;
    const after = gitTry(['rev-parse', 'HEAD']);
    takeHandoffs(before, after); // 팀원이 남긴 넘겨주기 메모
    const changed = before && after && before !== after ? (gitTry(['diff', '--name-only', `${before}..${after}`]) || '').split('\n').filter(Boolean) : [];
    const officeChanged = changed.some((x) => x.startsWith('tools/office/') || x === 'scripts/office.mjs');
    // 패키지 · DB 표가 바뀌었는데 화면이 켜져 있으면 다시 켠다 — 켜면서 dev.mjs 가 이 PC 를 맞춘다 (npm install · alembic upgrade). 꺼져 있으면 다음에 켤 때 맞춘다
    const envChanged = changed.some((x) => /^frontend\/package(-lock)?\.json$|^backend\/(pyproject\.toml|uv\.lock|alembic\/versions\/)/.test(x));
    const relaunch = envChanged && dev.up;
    const note = changed.length ? `${changed.length}개 파일을 받아왔어요${officeChanged ? ' · 사무실 코드가 바뀌었어요 (↻ 다시 켜기)' : ''}${relaunch ? ' · 패키지 · DB 표가 바뀌어 화면을 다시 켜요' : ''}` : '이미 최신이에요';
    emit({ type: 'github', flow: 'pull', step: 'merge', state: 'done', note, done: true });
    if (relaunch) {
      try { execFileSync(process.execPath, ['scripts/dev.mjs', 'stop'], { cwd: REPO, stdio: 'ignore', timeout: 20_000, windowsHide: true }); } catch { /* 이미 꺼졌다 */ }
      await checkDev();
      startDev();
    }
  });
}

// 내 GitHub 레포 목록 (개인 · 조직 · 협업) — 다른 레포 받아오기 창. 로그인 창이 뜰 수 있어 바로 202, 목록은 'ghimport' 이벤트로
function startGithubRepos() {
  const say = (ev) => emit({ type: 'ghimport', ...ev });
  return githubBusy() ?? githubTask('repos', async () => {
    say({ step: 'list', state: 'doing', note: '레포 목록을 불러오는 중 · 처음이면 GitHub 로그인 창이 떠요' });
    const token = await ghToken({ interactive: true });
    if (!token) return say({ step: 'list', state: 'failed', note: 'GitHub 로그인을 못 했어요. 다시 눌러 주세요' });
    const me = (await ghApi(token, '/user')).data?.login ?? ''; // 개인 · 조직을 나눠 보여 주려고
    const repos = [];
    for (let page = 1; page <= 3; page++) { // 최근에 올린 순으로 300개까지
      const r = await ghApi(token, `/user/repos?per_page=100&page=${page}&sort=pushed&affiliation=owner,collaborator,organization_member`);
      if (!r.ok || !Array.isArray(r.data)) return say({ step: 'list', state: 'failed', note: `목록을 못 받았어요 (${r.status})` });
      repos.push(...r.data.map((x) => ({ full: x.full_name, owner: x.owner?.login ?? '', name: x.name, private: Boolean(x.private), desc: String(x.description ?? '').slice(0, 120), at: x.pushed_at ?? '' })));
      if (r.data.length < 100) break;
    }
    say({ step: 'list', state: 'done', repos, me });
  });
}

// GitHub 레포를 이 PC 에 받아 새 사무실로 — 팀원(기획자)이 공유 레포를 받는 길. 이 프로젝트 옆 폴더에 clone →
// .claude(개미 · 스킬 · 훅 — 프로젝트 레포엔 없다, git 밖)를 건물 템플릿에서 입힘 → 받아온 표시 → 새 사무실을 켠다(건물 연결이 있으면 저절로 붙는다).
// 레포의 추적 파일은 건드리지 않는다 — 팀원 작업트리가 깨끗해서 받자마자 갈라지지 않게. 사무실로 만든 적 없는 레포면 사무실 파일도 템플릿에서
const IMPORT_DIR = process.env.OFFICE_IMPORT_DIR || path.dirname(REPO); // 시험용 서버는 따로
const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const DIR_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
function startGithubImport(body = {}) {
  const repo = String(body.repo ?? '').trim();
  const name = String(body.dir || repo.split('/')[1] || '').trim();
  if (!REPO_RE.test(repo)) return { status: 400, body: '레포 주소는 주인/이름 이에요 (예: team/app)' };
  if (!DIR_RE.test(name)) return { status: 400, body: '폴더 이름은 영문 · 숫자 · - _ 만 (첫 글자는 영문 · 숫자)' };
  const target = path.join(IMPORT_DIR, name);
  if (existsSync(target)) return { status: 409, body: `${name} 폴더가 이미 있어요. 다른 이름으로 받아 주세요` };
  const say = (step, state, note = '', extra = {}) => emit({ type: 'ghimport', step, state, note, ...extra });
  return githubBusy() ?? githubTask('import', async () => {
    say('clone', 'doing', `${repo} 받는 중 · 처음이면 GitHub 로그인 창이 떠요`);
    const c = await gitRun(['clone', `https://github.com/${repo}.git`, target], { cwd: IMPORT_DIR, timeout: 15 * 60_000 });
    if (!c.ok) return say('clone', 'failed', `받지 못했어요 (주소 · 권한 · 로그인 확인) · ${gitErr(c)}`);
    say('clone', 'done', target);
    say('runtime', 'doing', '사무실(.claude) 입히는 중');
    const put = await adoptRuntime(target, repo);
    if (!put.ok) return say('runtime', 'failed', put.note);
    say('runtime', 'done', put.note);
    say('start', 'doing', '새 사무실 켜는 중 · 처음이면 짐(300MB) 푸느라 몇 분 걸려요');
    const s = await startOfficeAt(target, (note) => say('start', 'doing', note));
    if (!s.ok) return say('start', 'failed', s.note);
    const id = createHash('sha1').update(target.toLowerCase()).digest('hex').slice(0, 12); // 그 사무실의 프로젝트 id (projectInfo 와 같은 식)
    // .env 는 git 에 안 올라가 받은 폴더엔 없다 — 기획된 프로젝트면 새 사무실이 켜지며 /start(이 PC 준비)를 바로 시작한다 (prepImported)
    const note = existsSync(path.join(target, 'backend', '.env')) ? '새 사무실이 켜졌어요'
      : planned(target) ? '새 사무실이 켜졌어요 · 이 PC 준비(/start)를 그 사무실이 바로 시작해요 (설정 · DB, git 은 그대로)'
      : '새 사무실이 켜졌어요 · 그 사무실 대표 책상에 /start 를 보내 주세요';
    say('start', 'done', note, { done: true, id, name, dir: target, url: s.url });
  });
}

// 레포에 팀원 추가 — 기획자 같은 팀원을 이 프로젝트 레포의 협업자로 (레포 단위 · 조직 멤버로 넣지 않는다 — 그건 조직 관리 권한이 따로 필요).
// 대표의 GitHub 로그인(GCM)으로, 레포 관리자만 된다. 레포 주인 조직의 멤버면 바로 권한이 생기고(GitHub 204, 수락 없음),
// 조직 밖 사람이면 GitHub 가 초대 메일을 보내 본인이 수락해야 한다(201). username 이 없으면 목록만 (협업자 · 대기 초대 · 조직 멤버). 진행은 'ghteam' 이벤트로
const GH_USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
function startGithubTeam(body = {}) {
  const full = githubInfo().repoUrl?.match(/github\.com\/([^/]+\/[^/]+)$/)?.[1];
  if (!full) return { status: 400, body: '아직 GitHub 에 올린 적이 없어요. 먼저 올려 주세요' };
  const username = String(body.username ?? '').trim().replace(/^@/, '');
  if (username && !GH_USER_RE.test(username)) return { status: 400, body: 'GitHub 아이디는 영문 · 숫자 · - 예요' };
  const permission = body.permission === 'pull' ? 'pull' : 'push';
  const say = (ev) => emit({ type: 'ghteam', repo: full, ...ev });
  return githubBusy() ?? githubTask('team', async () => {
    const token = await ghToken({ interactive: true });
    if (!token) return say({ step: username ? 'invite' : 'list', state: 'failed', note: 'GitHub 로그인을 못 했어요. 다시 눌러 주세요' });
    const collabsOf = async () => {
      const c = await ghApi(token, `/repos/${full}/collaborators?per_page=100`);
      return c.ok && Array.isArray(c.data) ? c.data : null;
    };
    if (username) {
      say({ step: 'invite', state: 'doing', note: `${username} 추가하는 중` });
      const before = await collabsOf();
      if (before?.some((u) => u.login.toLowerCase() === username.toLowerCase())) say({ step: 'invite', state: 'done', note: `${username} 은(는) 이미 이 레포에 권한이 있어요` });
      else {
        const r = await ghApi(token, `/repos/${full}/collaborators/${username}`, { method: 'PUT', body: JSON.stringify({ permission }) });
        const note = r.status === 204 ? `${username} 을(를) 바로 추가했어요 · 조직 멤버라 수락 없이 지금 받아갈 수 있어요`
          : r.status === 201 ? `${username} 에게 초대를 보냈어요 · 조직 밖이라 GitHub 메일 · 알림에서 본인이 수락해야 받아갈 수 있어요`
          : r.status === 404 ? `${username} 이라는 GitHub 아이디를 찾지 못했어요`
          : r.status === 403 ? '이 레포의 관리자만 추가할 수 있어요'
          : `추가하지 못했어요 (${r.status} · ${r.data?.message ?? ''})`;
        say({ step: 'invite', state: r.status === 201 || r.status === 204 ? 'done' : 'failed', note });
      }
    }
    const owner = full.split('/')[0];
    const [collabs, i, m] = await Promise.all([collabsOf(), ghApi(token, `/repos/${full}/invitations?per_page=100`), ghApi(token, `/orgs/${owner}/members?per_page=100`)]);
    if (!collabs) return say({ step: 'list', state: 'failed', note: '협업자 목록은 레포 관리자만 볼 수 있어요' });
    say({
      step: 'list', state: 'done',
      collabs: collabs.map((u) => ({ login: u.login, role: u.role_name ?? '' })),
      invites: (Array.isArray(i.data) ? i.data : []).map((v) => ({ login: v.invitee?.login ?? '', role: v.permissions ?? '' })),
      members: m.ok && Array.isArray(m.data) ? m.data.map((u) => u.login) : [], // 레포 주인이 조직이면 그 멤버 — 바로 추가할 수 있다 (개인 레포면 빈 목록)
      hub: link?.hub ?? '', // 받기 링크의 건물 주소 (이 PC 에서 바로 볼 때)
    });
  });
}

// 받은 폴더에 사무실 런타임을 입힌다 — 건물 템플릿(연결돼 있으면)에서 .claude 전부(받은 폴더 잠금 · 무인 실행 상태 빼고).
// 건물에 닿지 않으면 이 사무실의 .claude 를 복사한다 (같은 템플릿에서 왔다). 받아온 표시는 /start 가 git 을 끊지 않게 한다
async function adoptRuntime(target, repo) {
  const needOffice = !existsSync(path.join(target, 'tools', 'office', 'server.mjs')); // 사무실로 만든 적 없는 레포
  const officeFile = (n) => n.startsWith('tools/office/') || n === 'scripts/office.mjs' || n === 'scripts/dev.mjs';
  let saved = null;
  try { saved = JSON.parse(await readFile(HUB_LINK, 'utf8')); } catch { /* 건물에 연결하지 않은 PC */ }
  let gz = null;
  if (saved?.hub && saved?.runnerKey) {
    try {
      const res = await fetch(`${saved.hub}/relay/template?k=${encodeURIComponent(saved.runnerKey)}`, { signal: AbortSignal.timeout(120_000) });
      if (res.ok) gz = Buffer.from(await res.arrayBuffer());
    } catch { /* 건물에 닿지 않는다 — 아래에서 복사 */ }
  }
  let how;
  if (gz) {
    const { untar } = await import(pathToFileURL(path.join(REPO, 'scripts', 'office.mjs')).href);
    const files = untar(gz, target, (n) => !n.split('/').includes('..') && n !== '.claude/hooks/lock.json' && !n.startsWith('.claude/autopilot/')
      && (n.startsWith('.claude/') || (needOffice && officeFile(n))));
    how = `건물 템플릿에서 · 파일 ${files.length}개`;
  } else {
    const skip = (p) => /[\\/]\.claude[\\/](autopilot|worktrees)([\\/]|$)|settings\.local\.json$|[\\/]hooks[\\/](lock\.json|\.lock-state\.json)$|[\\/]node_modules([\\/]|$)/.test(p);
    cpSync(path.join(REPO, '.claude'), path.join(target, '.claude'), { recursive: true, filter: (p) => !skip(p) });
    if (needOffice) {
      cpSync(path.join(REPO, 'tools', 'office'), path.join(target, 'tools', 'office'), { recursive: true, filter: (p) => !skip(p) });
      for (const f of ['office.mjs', 'dev.mjs']) cpSync(path.join(REPO, 'scripts', f), path.join(target, 'scripts', f));
    }
    how = '이 사무실의 .claude 를 복사';
  }
  if (!existsSync(path.join(target, '.claude', 'agents'))) return { ok: false, note: '.claude 를 입히지 못했어요' };
  if (!existsSync(path.join(target, 'tools', 'office', 'server.mjs'))) return { ok: false, note: '사무실 파일을 입히지 못했어요' };
  const auto = path.join(target, '.claude', 'autopilot');
  mkdirSync(auto, { recursive: true });
  if (gz) writeFileSync(path.join(auto, 'from-hub'), `${saved.hub}\n`); // 건물에서 받은 폴더 — 새 단장 · 프로젝트 지우기를 쓸 수 있다
  writeFileSync(path.join(auto, 'imported'), `${JSON.stringify({ repo, at: new Date().toISOString() })}\n`);
  return { ok: true, note: `${how}${needOffice ? ' · 사무실 파일도 넣었어요' : ''}` };
}

// 받은 폴더에서 사무실을 켠다 — scripts/office.mjs (처음이면 짐 300MB → 서버 → 건물 연결이 있으면 저절로 붙는다). 끝날 때까지 15초마다 알린다
function startOfficeAt(target, onTick) {
  return new Promise((done) => {
    const auto = path.join(target, '.claude', 'autopilot');
    let out = 'ignore';
    try { out = openSync(path.join(auto, 'import-start.log'), 'a'); } catch { /* 기록 없이 */ }
    const env = { ...process.env };
    delete env.OFFICE_PORT; // 새 사무실은 제 번호로
    delete env.OFFICE_STATE_DIR;
    const child = spawn(process.execPath, ['scripts/office.mjs'], { cwd: target, env, detached: true, stdio: ['ignore', out, out], windowsHide: true });
    const t0 = Date.now();
    const tick = setInterval(() => onTick(`짐 푸는 중 · ${Math.round((Date.now() - t0) / 1000)}초`), 15_000);
    const fin = (r) => { clearInterval(tick); done(r); };
    child.once('error', (e) => fin({ ok: false, note: `켜지 못했어요 · ${e?.message ?? e}` }));
    child.once('exit', (code) => {
      if (code !== 0) return fin({ ok: false, note: `켜지 못했어요 · 기록: ${path.join(auto, 'import-start.log')}` });
      let url = '';
      try { url = `http://localhost:${JSON.parse(readFileSync(path.join(auto, 'office.json'), 'utf8')).port}`; } catch { /* 번호를 모른다 */ }
      fin({ ok: true, url });
    });
    child.unref();
  });
}

// ── 도구 설명 ───────────────────────────────────────
function rel(p) {
  if (typeof p !== 'string') return '';
  const r = path.relative(REPO, path.resolve(REPO, p));
  return r.startsWith('..') ? p : r.split(path.sep).join('/');
}

// 진행 상황 · 기록에 남는 명령에서 비밀값처럼 보이는 것을 가린다 (KEY=값 · token: 값 · -p비밀번호)
const redact = (cmd) => String(cmd ?? '')
  .replace(/((?:key|secret|token|password|passwd|pwd|pw|webhook)\w*['"]?\s*[=:]\s*)(['"]?)[^\s'";]+\2/gi, '$1***')
  .replace(/(\s-p)(?!\s)\S+/g, '$1***');

function describe(tool, input = {}) {
  switch (tool) {
    case 'Read': return `읽는 중 · ${rel(input.file_path)}`;
    case 'Edit': case 'MultiEdit': return `고치는 중 · ${rel(input.file_path)}`;
    case 'Write': return `쓰는 중 · ${rel(input.file_path)}`;
    case 'Glob': case 'Grep': return `찾는 중 · ${input.pattern ?? ''}`;
    case 'WebSearch': return `검색 중 · ${input.query ?? ''}`;
    case 'WebFetch': {
      try { return `웹 읽는 중 · ${new URL(input.url).host}`; } catch { return '웹 읽는 중'; }
    }
    case 'Bash': case 'PowerShell': return `명령 · ${redact(input.command).slice(0, 60)}`;
    case 'Agent': case 'Task': return `맡기는 중 · ${agentLabel(input.subagent_type)}`;
    case 'Skill': return `스킬 · ${input.skill ?? input.name ?? ''}`;
    case 'TodoWrite': return '할 일 정리 중';
    default: return tool;
  }
}

// 맡기는 대상 — 여러 자리가 나눠 맡는 에이전트는 팀 이름으로
function agentLabel(agentType) {
  const pool = agentType ? POOLS.get(agentType) : null;
  if (!pool) return staffName('temp');
  if (pool.length === 1) return staffName(pool[0]);
  return ORG.depts.find((d) => d.id === STAFF.get(pool[0]).dept)?.name ?? agentType;
}

function todoText(input) {
  const mark = { completed: '✓', in_progress: '▸' };
  return (input?.todos ?? []).map((t) => `${mark[t.status] ?? '·'} ${t.content ?? ''}`).join('\n');
}

// ── 결재 ────────────────────────────────────────────
// 읽기·검색·직원 부르기는 바로 통과. 저장소 안의 일반 파일 수정도 통과.
// 회사 설정(.claude, CLAUDE.md, .git), 이 사무실 코드, 저장소 밖, 명령 실행은 대표 결재.
const SAFE = new Set(['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Agent', 'Task', 'TodoWrite', 'Skill', 'ToolSearch']);
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const PROTECTED = ['.claude', '.git', '.gitignore', 'CLAUDE.md', 'tools/office'];

function editOk(p) {
  if (typeof p !== 'string' || !p) return false;
  const r = path.relative(REPO, path.resolve(REPO, p));
  if (!r || r.startsWith('..') || path.isAbsolute(r)) return false;
  const norm = r.split(path.sep).join('/');
  if (norm.split('/').some((part) => part.startsWith('.env'))) return false;
  return !PROTECTED.some((x) => norm === x || norm.startsWith(`${x}/`));
}

const gitReadOnly = (cmd) =>
  typeof cmd === 'string' && /^git (status|log|diff|show|branch)( [^;&|<>`$()\n]*)?$/.test(cmd.trim());

const toolKey = (tool, input) => `${tool}:${JSON.stringify(input ?? {}).slice(0, 400)}`;

function canUseTool(ctx) {
  return async (tool, input, { signal }) => {
    if (tool === 'AskUserQuestion') return askQuestions(ctx, input, signal); // 결재가 아니라 대표에게 묻는 것
    if (SAFE.has(tool)) return { behavior: 'allow', updatedInput: input };
    if (EDITS.has(tool) && editOk(input.file_path ?? input.notebook_path)) return { behavior: 'allow', updatedInput: input };
    if (tool === 'Bash' && gitReadOnly(input.command)) return { behavior: 'allow', updatedInput: input };
    return askCeo(ctx, tool, input, signal);
  };
}

// ── 질문 (AskUserQuestion) ─────────────────────────────
// 직원이 선택지로 물으면 결재가 아니라 대표 책상에 질문 카드 — VS Code 처럼 선택지 단추 + 직접 입력.
// 고른 답을 answers(질문 글 → 답)로 돌려준다. 묻고 답한 것은 채팅에 남긴다 — 비밀번호를 묻는 질문의 답만 가린다
// 답을 가릴 질문(비밀번호 · 토큰 · 키 …). "키" 는 신장(키/몸무게 · 자녀 키)도 돼서, 암호키 뜻일 때(앞에 수식어가 붙을 때)만 — 제품 이름에 "키" 가 들어간 질문이 가려지지 않게
const secretQuestion = (q) => /비밀번호|비번|암호|패스워드|password|passphrase|토큰|token|secret|시크릿|credential|접속 ?정보|웹훅|웹후크|webhook|\bkeys?\b|(api|access|auth|secret|private|public|session|인증|공개|개인|서명|세션|액세스|엑세스|시크릿|비밀|암호)[\s_-]*키(?!보드)/i.test(`${q.header} ${q.question}`);
// 단추로 고른 답(선택지 글 · 여럿이면 ", " 로 이은 것)은 보인다 — 요약 확인 질문 글에 "API 키" 가 섞여도 "맞아요" 는 보이게.
// 선택지 글 자체가 키 · 주소처럼 생겼으면(빈칸 없는 16자 넘는 글 · http 주소) 그대로 가린다
const pickedOption = (q, a) => String(a ?? '').split(', ').every((x) => q.options.some((o) => o.label === x) && !/^https?:\/\/|^[\w\-.:/+=]{16,}$/i.test(x));
function askQuestions(ctx, input, signal) {
  const id = randomUUID();
  const by = recentTool.get(toolKey('AskUserQuestion', input)) ?? ctx.main;
  const asked = (Array.isArray(input?.questions) ? input.questions : []).slice(0, 4).filter((q) => String(q?.question ?? ''));
  const questions = asked.map((q) => ({
    question: String(q.question).slice(0, 4000), // 실장의 요약 확인처럼 긴 질문도 있다
    header: String(q?.header ?? '').slice(0, 30),
    multiSelect: Boolean(q?.multiSelect),
    options: (Array.isArray(q?.options) ? q.options : []).slice(0, 4).map((o) => ({ label: String(o?.label ?? '').slice(0, 80), description: String(o?.description ?? '').slice(0, 300) })),
  }));
  // 답은 원래 질문 글로 돌려준다 — Claude Code 는 질문 글로 답을 찾는다. 화면에 올린 글(잘렸을 수 있다)로 돌려주면 답이 빈 것으로 보여 다시 묻는다
  const original = new Map(questions.map((q, i) => [q.question, String(asked[i].question)]));
  const event = { type: 'question', id, who: by, questions };
  emit({ type: 'waiting', id: by, waiting: true });
  openSpan(by, 'wait'); // 데이터 탭 타임라인: 대표를 기다린 구간
  step(by, 'approval', `질문 · ${questions[0]?.question ?? ''}`);
  return new Promise((resolve) => {
    const finish = (allow, why, answers) => {
      if (!pending.delete(id)) return;
      emit({ type: 'approval_done', id, allow });
      emit({ type: 'waiting', id: by, waiting: false });
      closeSpan(by, 'wait');
      step(by, 'approval', allow ? '대표가 답했다' : '대표가 답하지 않고 닫았다');
      if (why !== '작업이 멈췄다.' && why !== '작업이 끝났다.') { // 대표가 답하거나 닫은 것만 채팅에
        const items = questions.map((q) => ({ header: q.header, question: q.question, answer: allow ? (secretQuestion(q) && !pickedOption(q, answers?.[q.question]) ? '••••' : answers?.[q.question] ?? '') : '' }));
        emit({ type: 'qa', who: by, items, skipped: !allow }, true);
      }
      const toTool = Object.fromEntries(Object.entries(answers ?? {}).map(([q, a]) => [original.get(q) ?? q, a]));
      resolve(allow ? { behavior: 'allow', updatedInput: { ...input, answers: toTool } } : { behavior: 'deny', message: why || '대표가 답하지 않고 닫았다.' });
    };
    pending.set(id, { event, finish, ctx });
    signal?.addEventListener('abort', () => finish(false, '작업이 멈췄다.'), { once: true });
    emit(event);
  });
}

function askCeo(ctx, tool, input, signal) {
  const id = randomUUID();
  const by = recentTool.get(toolKey(tool, input)) ?? ctx.main;
  const event = { type: 'approval', id, who: by, tool, text: describe(tool, input), detail: JSON.stringify(input, null, 2).slice(0, 1500) };
  emit({ type: 'waiting', id: by, waiting: true });
  openSpan(by, 'wait'); // 데이터 탭 타임라인: 대표를 기다린 구간
  step(by, 'approval', `결재 요청 · ${event.text}`);
  return new Promise((resolve) => {
    const finish = (allow, why) => {
      if (!pending.delete(id)) return;
      emit({ type: 'approval_done', id, allow });
      emit({ type: 'waiting', id: by, waiting: false });
      closeSpan(by, 'wait');
      emit({ type: 'system', text: `결재 ${allow ? '승인' : '반려'} · ${staffName(by)} · ${event.text}` }, true);
      step(by, 'approval', `결재 ${allow ? '승인' : '반려'} · ${event.text}`);
      resolve(allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: why || '대표가 반려했다.' });
    };
    pending.set(id, { event, finish, ctx });
    signal?.addEventListener('abort', () => finish(false, '작업이 멈췄다.'), { once: true });
    emit(event);
  });
}

// ── Claude Code 세션 ────────────────────────────────
const hook = (fn) => [{ hooks: [async (input) => { fn(input); return {}; }] }];

function onMessage(ctx, msg) {
  if (DEBUG) console.log('[msg]', ctx.lane, msg.type, msg.subtype ?? '', msg.parent_tool_use_id ?? '');
  if (msg.type === 'rate_limit_event') { // Claude Code 사용량 — 5시간 세션 · 7일 주간 사용률 (구독 한도)
    const w = msg.rate_limit_info?.unifiedWindows;
    const pick = (x) => (x && x.utilization != null ? { u: x.utilization, resetsAt: x.resetsAt ?? null } : null);
    const next = { session: pick(w?.five_hour), week: pick(w?.seven_day), status: msg.rate_limit_info?.status ?? 'allowed' };
    if (next.session || next.week) { limits = next; emit({ type: 'limits', limits }); saveState(); }
    return;
  }
  if (msg.type === 'system' && msg.subtype === 'init') {
    sessions.set(ctx.lane, msg.session_id);
    saveState();
    return;
  }
  if (msg.type === 'system' && msg.subtype === 'task_started' && msg.subagent_type) {
    const id = (msg.tool_use_id && toolOwner.get(msg.tool_use_id)) || seatFor(msg.subagent_type, `task:${msg.task_id}`, [msg.description]);
    taskOwner.set(msg.task_id, id);
    if (msg.tool_use_id) {
      taskTool.set(msg.task_id, msg.tool_use_id);
      toolOwner.set(msg.tool_use_id, id);
    }
    addCall(id);
    startWork(id, `task:${msg.task_id}`, ctx);
    step(ctx.main, 'call', `${staffName(id)}에게 맡김${msg.description ? ` · ${msg.description}` : ''}`);
    emit({ type: 'system', kind: 'call', text: `${staffName(ctx.main)} → ${staffName(id)}에게 맡김${msg.description ? ` · ${msg.description}` : ''}` }, true); // 채팅에도 회색 한 줄
    ctx.tasks.add(msg.task_id);
    lastActivity.set(ctx.main, '보고 기다리는 중'); // 맡긴 사람은 손을 놓고 기다린다
    emit({ type: 'activity', id: ctx.main, text: '보고 기다리는 중' });
    return;
  }
  if (msg.type === 'system' && msg.subtype === 'task_progress') {
    const id = taskOwner.get(msg.task_id);
    if (id && msg.summary) step(id, 'progress', msg.summary);
    return;
  }
  if (msg.type === 'system' && msg.subtype === 'task_notification') {
    const id = taskOwner.get(msg.task_id);
    if (!id) return;
    const tool = taskTool.get(msg.task_id);
    if (tool) memos.delete(tool); // 마지막 말은 보고로 뜬다
    if (!tool || !seenTool.has(tool)) { addTokens(id, msg.usage?.total_tokens ?? 0); ctx.tokens += msg.usage?.total_tokens ?? 0; } // 메시지 사용량이 안 들어왔을 때만
    taskOwner.delete(msg.task_id);
    taskTool.delete(msg.task_id);
    stopWork(id, `task:${msg.task_id}`, msg.summary);
    seats.delete(`task:${msg.task_id}`);
    if (tool) seats.delete(`tool:${tool}`);
    ctx.tasks.delete(msg.task_id);
    if (!ctx.tasks.size) {
      lastActivity.set(ctx.main, '보고 정리 중');
      emit({ type: 'activity', id: ctx.main, text: '보고 정리 중' });
    }
    return;
  }
  if (msg.type === 'assistant') {
    const parent = msg.parent_tool_use_id;
    const id = parent ? toolOwner.get(parent) ?? 'temp' : ctx.main;
    const held = parent && memos.get(parent); // 그 직원이 또 말했다 = 앞의 말은 중간 말 → 이제 채팅에
    if (held) { memos.delete(parent); emit({ type: 'chat', who: held.id, text: held.text, memo: true }, true); } // 중간 말은 화면에서 조금 작게
    for (const block of msg.message?.content ?? []) {
      if (block.type === 'thinking' && block.thinking?.trim()) step(id, 'think', block.thinking);
      else if (block.type === 'text' && block.text.trim()) {
        if (parent) {
          step(id, 'text', block.text);
          if (/[가-힣]/.test(block.text)) { memos.set(parent, { id, text: unharness(block.text) }); trim(memos, 100); } // 마지막 말이면 보고로 따로 뜬다 — 다음 말이 와야 올린다
        }
        else if (!/[가-힣]/.test(block.text) && block.text.length < 300) { // 한글 없는 짧은 중간 말(영어 혼잣말)은 진행 상황에만
          step(id, 'text', block.text);
          ctx.lastText = block.text; // 로그인 풀림 · 한도 안내도 이 모양으로 온다 — 턴이 실패로 끝나면 이유로 쓴다 (failReason)
        }
        else {
          emit({ type: 'chat', who: ctx.main, text: unharness(block.text) }, true);
          if (ctx.direct) speak(id, block.text, false);
        }
      } else if (block.type === 'tool_use' && (block.name === 'Agent' || block.name === 'Task')) {
        // 맡기는 말(description · prompt)에 주제가 있으면 그 주제 자리에 앉힌다
        const type = block.input?.subagent_type;
        const key = `tool:${block.id}`;
        toolOwner.set(block.id, type ? seatFor(type, key, [block.input?.description, String(block.input?.prompt ?? '').slice(0, 400)]) : 'temp');
        if ((POOLS.get(type)?.length ?? 0) > 1) unlinked.set(type, [...(unlinked.get(type) ?? []), key].slice(-20));
        trim(toolOwner, 400);
      }
    }
    countMessage(ctx, id, msg.message, parent);
    return;
  }
  if (msg.type === 'result') {
    if (msg.session_id) sessions.set(ctx.lane, msg.session_id);
    const final = sumUsage(msg.usage); // 세션 주인(메인 루프) 몫만 들어 있다
    if (final > ctx.live) { addTokens(ctx.main, final - ctx.live); ctx.tokens += final - ctx.live; }
    ctx.live = final;
    const finalCached = cacheRead(msg.usage);
    if (finalCached > ctx.liveCached) { addCached(ctx.main, finalCached - ctx.liveCached); ctx.cached += finalCached - ctx.liveCached; }
    ctx.liveCached = finalCached;
    const failed = msg.subtype !== 'success' || Boolean(msg.is_error);
    step(ctx.main, 'done', `${failed ? '멈춤' : '끝'} · ${Math.round((msg.duration_ms ?? 0) / 1000)}초`);
    const reason = failed && !ctx.stopped && !ctx.abort.signal.aborted ? failReason(msg, ctx) : '';
    if (reason) emit({ type: 'system', text: reason }, true);
    emit({ type: 'done', ok: !failed, reason, ms: msg.duration_ms });
  }
}

// 실패로 끝난 턴을 사람 말로 — 로그인 풀림 · 사용 한도 · 서버 불안정은 영어 짧은 말로만 와서 진행 상황에 묻힌다
function failReason(msg, ctx) {
  const raw = [msg.result, ...(Array.isArray(msg.errors) ? msg.errors : []), ctx.lastText].filter((s) => typeof s === 'string' && s.trim()).join(' · ');
  if (/not logged in|\/login|invalid api key|authenticat|oauth token|unauthori[sz]ed|\b401\b/i.test(raw)) {
    return '이 PC 의 Claude 로그인이 풀려서 멈췄어요 · PowerShell 에 claude 를 치고 /login 으로 다시 로그인한 뒤, 여기서 "이어서 해줘" 해 주세요';
  }
  if (/usage limit|hit your limit|limit reached|rate.?limit|resets?\b/i.test(raw)) {
    const epoch = raw.match(/\|(\d{10})\b/); // "…limit reached|1729660800"
    const at = epoch ? new Date(Number(epoch[1]) * 1000) : null;
    const resets = raw.match(/resets?\s+(?:at\s+)?([0-9][0-9:]*\s*(?:am|pm)?)/i)?.[1]?.trim(); // "…resets 3pm"
    const when = at ? ` · ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')} 에 풀려요` : resets ? ` · ${resets} 에 풀려요` : '';
    return `Claude 사용 한도에 걸려 멈췄어요${when} · 풀리면 "이어서 해줘" 해 주세요`;
  }
  if (/overloaded|\b5\d\d\b|api error|internal server|connection|timed? ?out|network|ECONN/i.test(raw)) {
    return 'Claude 서버가 잠깐 불안정해서 멈췄어요 · 조금 뒤에 "이어서 해줘" 해 주세요';
  }
  if (msg.subtype === 'error_max_turns') return '한 번에 할 수 있는 만큼 해서 멈췄어요 · "이어서 해줘" 하면 계속해요';
  return `일이 중간에 멈췄어요${raw ? ` (${raw.slice(0, 120)})` : ''} · "이어서 해줘" 하면 다시 해요`;
}

// 일하는 중에 온 말 — 줄에 세우지 않고 돌고 있는 세션에 바로 넣는다 (Claude Code 처럼 하던 일의 다음 단계에서 읽는다).
// 세션은 prompt 를 스트림(받은편지함)으로 받아 열려 있고, 받은 말에 다 답하면 닫는다 — 답에는 그 말의 uuid 가 찍혀 온다(user_message_uuid)
const officeClock = () => { const d = new Date(); return `(사무실 시각 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')})`; }; // 밤에 "좋은 아침" 하지 않게
const userMsg = (text, priority) => ({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, uuid: randomUUID(), ...(priority ? { priority } : {}) });
function makeInbox(first) {
  const items = [first];
  const waiting = new Set([first.uuid]); // 아직 답이 시작되지 않은 말
  let wake = null;
  let closed = false;
  const poke = () => { wake?.(); wake = null; };
  return {
    first: first.uuid,
    waiting,
    get closed() { return closed; },
    push(msg) { // 닫힌 뒤면 false — 부른 쪽이 줄에 세운다
      if (closed) return false;
      items.push(msg);
      waiting.add(msg.uuid);
      poke();
      return true;
    },
    close() { closed = true; poke(); },
    async *[Symbol.asyncIterator]() {
      while (true) {
        if (items.length) { yield items.shift(); continue; }
        if (closed) return;
        await new Promise((r) => { wake = r; });
      }
    },
  };
}

function submit(text, scene) {
  const target = directTarget(text);
  const lane = target ? `direct:${target}` : 'chief';
  if (!lanes.has(lane)) lanes.set(lane, { ctx: null, queue: [] });
  const line = lanes.get(lane);
  const whom = target ? staffName(target) : '실장';
  // 일하는 중이면 바로 넣는다. 스킬 · 명령(/…)은 새 일이라 앞 일이 끝난 뒤에 (줄)
  if (line.ctx?.inbox && !text.trim().startsWith('/') && line.ctx.inbox.push(userMsg([text, officeClock()].join('\n\n'), 'next'))) {
    step('ceo', 'ask', target ? `${whom}에게 · ${text}` : text);
    emit({ type: 'system', text: `${whom}에게 바로 전했어요 · 일을 멈추지 않고 중간에 읽고 답해요` }, true);
    return;
  }
  if (line.ctx) {
    line.queue.push({ text, scene });
    emit({ type: 'system', text: `${whom}이 앞의 일을 끝내면 바로 시작합니다 · 대기 ${line.queue.length}건` }, true);
    emitBusy();
  } else {
    run(lane, text, target, scene);
  }
}

// 무인 개발(/autopilot)은 phase 를 커밋하면 대화를 끝내고 게이트가 relay.json 을 남긴다 (.claude/hooks/autopilot-gate.mjs stopHook).
// 같은 대화로 이으면 phase 가 갈수록 대화가 부풀어 토큰이 몇 배가 된다 — 사무실이 새 대화로 `/autopilot 이어서` 를 부른다
const AUTOPILOT_DIR = path.join(REPO, '.claude', 'autopilot');
const autopilotState = () => {
  try { return JSON.parse(readFileSync(path.join(AUTOPILOT_DIR, 'state.json'), 'utf8')); } catch { return null; }
};
function takeRelay() {
  const file = path.join(AUTOPILOT_DIR, 'relay.json');
  let relay;
  try { relay = JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
  rmSync(file, { force: true });
  const state = autopilotState();
  return state?.active && state.runId === relay.runId && Date.now() - relay.at < 10 * 60_000 ? relay : null;
}
// 이 일 동안 무인 개발이 끝났다(다 했거나 멈췄다) — 끝난 시각은 게이트가 분 단위로 적는다
const autopilotEndedSince = (since) => {
  const state = autopilotState();
  const at = state && !state.active && state.finishedAt ? new Date(String(state.finishedAt).replace(' ', 'T')).getTime() : NaN;
  return at >= since - 60_000;
};

async function run(lane, text, target, scene) {
  const ctx = { lane, main: target ?? 'chief', direct: Boolean(target), abort: new AbortController(), since: Date.now(), live: 0, liveCached: 0, tokens: 0, cached: 0, started: [], tasks: new Set() };
  // 일을 시작하기 전의 모습으로 메모를 쓴다. 실장을 부른 말에도 실장 모습을 붙인다
  const note = target ? officeNote(target, scene) : chiefCall(text) || /^실장/.test(text) ? officeNote('chief', scene) : '';
  // 받아온 팀원의 넘겨주기 메모는 실장이 다음 일에 한 번 읽는다 (스킬 · 명령(/…)은 인자로 섞이지 않게 다음 말로 미룬다)
  const memos = !target && !text.trim().startsWith('/') ? handoffInbox.splice(0) : [];
  if (memos.length) saveState();
  const memoNote = memos.length ? `[팀원이 남긴 넘겨주기 메모 — 받아오기로 들어왔다. 이어서 할 때 참고하고, 대표의 이번 말이 우선이다]\n\n${memos.map((m) => m.text).join('\n\n')}` : '';
  const prompt = [text, note, memoNote, officeClock()].filter(Boolean).join('\n\n');
  ctx.inbox = makeInbox(userMsg(prompt)); // 일하는 중에 온 말도 이 세션으로 (submit)
  lanes.get(lane).ctx = ctx;
  runs.add(ctx);
  emitBusy();
  step('ceo', 'ask', target ? `${staffName(target)}에게 · ${text}` : text);
  addCall(ctx.main);
  startWork(ctx.main, `run:${ctx.since}`, ctx, ctx.direct);
  if (!target && MEETING_SKILLS.some((s) => text.startsWith(`/${s}`))) setMeeting(true);
  const typed = target ? '' : slashSkill(text); // "/deploy" 처럼 바로 친 스킬은 Skill 도구를 거치지 않는다
  for (const id of SKILL_STAFF.get(typed) ?? []) startWork(id, `skill:${typed}:${ctx.since}`, ctx);
  // 직원을 직접 부른 lane 은 역할(말만 talk · 일꾼 work · 에이전트 agent)로 세션을 연다. 역할이 바뀌면(경비개미가 말만 하던 자리 → 일꾼) 옛 대화를 잇지 않는다
  const s = target ? STAFF.get(target) : null;
  const hasAgent = s && AGENTS.has(agentOf(s));
  const talkOnly = Boolean(s && !hasAgent && !s.skills?.length); // 도구 · 스킬이 없는 직원 (안내개미)
  // 일꾼(스킬 든 직원)은 모드에 스킬 · 지시(brief)의 지문을 넣는다 — 그게 바뀌면 옛 대화를 잇지 않고 새 지시로 다시 시작한다
  const workSig = () => createHash('sha1').update(`${s.brief ?? ''}|${(s.skills ?? []).join(',')}|${s.model ?? ''}`).digest('hex').slice(0, 8);
  const mode = !s ? 'main' : hasAgent ? 'agent' : talkOnly ? 'talk' : `work:${workSig()}`;
  if (target && sessionMode.get(lane) !== mode) sessions.delete(lane);
  sessionMode.set(lane, mode);
  try {
    const options = {
      cwd: REPO,
      env: { ...process.env, BASE_OFFICE: '1' }, // 훅이 "사무실에서 온 세션" 으로 안다 — VS Code 용 첫 인사 문구 · 사무실 열기를 건너뛴다
      resume: sessions.get(lane),
      abortController: ctx.abort,
      settingSources: ['user', 'project', 'local'],
      thinking: { type: 'adaptive', display: 'summarized' }, // 생각 요약을 진행 상황에 띄운다
      forwardSubagentText: true, // 직원의 생각과 메모도 받는다
      agentProgressSummaries: true, // 직원별 한 줄 진행 상황
      canUseTool: canUseTool(ctx),
      // 무인 개발을 단계마다 잇는 실장은 Sonnet — 400턴쯤 도는 자리라 Opus 면 주간 사용량을 몇 배 빨리 쓴다.
      // 기획 · 보안 검토 · DB 모델은 그 직원의 모델(Opus) 그대로
      ...(!target && /^\/autopilot 이어서/.test(text) ? { model: 'sonnet' } : {}),
      hooks: {
        PreToolUse: hook((h) => {
          const id = h.agent_type ? seatOfAgent(h.agent_type, h.agent_id) : ctx.main;
          recentTool.set(toolKey(h.tool_name, h.tool_input), id);
          trim(recentTool, 200);
          const skill = h.tool_name === 'Skill' ? String(h.tool_input?.skill ?? '') : '';
          if (!target && MEETING_SKILLS.includes(skill)) setMeeting(true);
          for (const id of SKILL_STAFF.get(skill) ?? []) startWork(id, `skill:${skill}:${ctx.since}`, ctx); // 일이 끝나면 같이 쉰다
          const doing = describe(h.tool_name, h.tool_input);
          lastActivity.set(id, doing);
          touchFile(id, h.tool_name, h.tool_input); // 데이터 탭 코드 지도
          emit({ type: 'activity', id, text: doing });
          if (h.tool_name === 'TodoWrite') step(id, 'todo', todoText(h.tool_input));
          else if (h.tool_name !== 'Agent' && h.tool_name !== 'Task') step(id, 'tool', doing);
        }),
        SubagentStart: [{ hooks: [async (h) => { // 자리를 잡고, 그 개미의 말투를 끼워 넣는다 (보고가 개미 말투로)
          const id = seatOfAgent(h.agent_type, h.agent_id, true);
          startWork(id, `agent:${h.agent_id}`, ctx);
          const note = personaNote(id);
          return note ? { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: note } } : {};
        }] }],
        SubagentStop: hook((h) => {
          stopWork(seatOfAgent(h.agent_type, h.agent_id), `agent:${h.agent_id}`, h.last_assistant_message);
          seats.delete(`agent:${h.agent_id}`);
        }),
      },
      stderr: (data) => process.stderr.write(`[claude] ${data}`),
    };
    if (talkOnly) { // 말만 하는 직원 — 도구 · 스킬이 없다 (안내개미)
      if (await folderLocked()) { // 프로젝트 설정(잠금 훅) 없이 도는 세션이라, 잠긴 폴더면 여기서 막는다
        emit({ type: 'chat', who: target, text: '출입 확인부터 해 주세요~ 로비 게이트에서 오늘 비밀번호를 찍으면 얘기할 수 있어요.' }, true);
        return;
      }
      Object.assign(options, {
        systemPrompt: talkPrompt(s), model: 'sonnet', tools: [], settingSources: [], strictMcpConfig: true,
        canUseTool: async () => ({ behavior: 'deny', message: '말만 하는 자리다.' }),
      });
    } else if (hasAgent) options.agent = agentOf(s); // 그 직원이 세션 주인이 된다
    // 스킬은 있지만 에이전트 파일이 없는 직원(경비개미 = security) — 실장을 거치지 않고 claude_code 세션으로 그 스킬을 직접 돌린다
    else if (s) { // 스킬 든 직원(경비개미) — claude_code 세션으로 그 스킬을 직접. model 을 정해 두면 그 모델로 — 별칭(sonnet · opus) 아니면 정식 ID (경비개미는 승인받은 보안 점검이라 claude-opus-4-8 — opus 5.5 안전장치가 과하게 막는다)
      options.systemPrompt = { type: 'preset', preset: 'claude_code', append: `${OFFICE_NOTE}\n\n${personaNote(s.id)}\n맡은 일은 네 담당 스킬로 직접 처리한다: ${s.skills.map((k) => `/${k}`).join(' · ')}.${s.brief ? `\n${s.brief}` : ''}` };
      if (s.model) options.model = s.model;
    }
    else options.systemPrompt = { type: 'preset', preset: 'claude_code', append: OFFICE_NOTE };
    const { inbox } = ctx;
    const session = query({ prompt: inbox, options });
    ctx.session = session; // ■ 중지가 interrupt 로 지금 턴만 멈춘다 (프로세스를 죽이는 abort 보다 빠르다)
    let idle = null; // 답을 기다리는 말이 남은 채 턴이 끝났을 때 — 다음 턴이 안 오면 닫는다 (uuid 표식이 안 오는 경우의 안전장치)
    for await (const msg of session) {
      if (msg.type === 'assistant' && !msg.parent_tool_use_id) {
        if (idle) { clearTimeout(idle); idle = null; }
        if (msg.user_message_uuid) inbox.waiting.delete(msg.user_message_uuid);
      }
      onMessage(ctx, msg);
      if (msg.type === 'result') { // 턴 끝 — 이 턴이 답한 말들(끼워 넣어 합쳐진 말 포함)이 user_message_uuids 로 온다
        inbox.waiting.delete(inbox.first);
        for (const u of msg.user_message_uuids ?? []) inbox.waiting.delete(u);
        if (!inbox.waiting.size) inbox.close(); // 받은 말에 다 답했다 — 닫아야 세션이 끝난다 (안 닫으면 다음 말을 기다린다)
        else idle = setTimeout(() => inbox.close(), 20_000); // 다음 턴으로 넘어간 말이 있다 — 그 턴이 안 오면 닫는다
      }
    }
    clearTimeout(idle);
  } catch (err) {
    if (!ctx.abort.signal.aborted && !ctx.stopped) emit({ type: 'system', text: `오류 · ${err?.message ?? err}` }, true);
  } finally {
    ctx.inbox?.close(); // 늦게 온 말은 줄로 (submit 이 push 실패를 보고 줄에 세운다)
    for (const p of [...pending.values()]) if (p.ctx === ctx) p.finish(false, '작업이 끝났다.');
    for (const [id, key] of ctx.started) stopWork(id, key);
    if (!target) setMeeting(false);
    runs.delete(ctx);
    stats.runs.push({ at: ctx.since, ms: Date.now() - ctx.since, who: ctx.main, text: text.slice(0, 60), tokens: ctx.tokens, cached: ctx.cached, ok: !ctx.abort.signal.aborted && !ctx.stopped }); // 지시 하나
    saveStats();
    const line = lanes.get(lane);
    line.ctx = null;
    emitBusy();
    // 무인 개발: phase 를 커밋하고 끝난 대화는 새 대화로 다음 phase 를 잇는다 (기다리던 말보다 먼저 — 예전처럼 무인 개발이 끝난 뒤에 받는다).
    // 무인 개발이 끝났으면 다음 말도 새 대화로 — 부푼 대화에 한마디를 이어도 그 대화를 통째로 다시 읽는다
    if (!target && !ctx.stopped && !ctx.abort.signal.aborted) {
      const relay = takeRelay();
      if (relay) {
        sessions.delete(lane);
        saveState();
        emit({ type: 'system', text: relay.start
          ? `무인 개발을 켰어요 · ${relay.next}부터 새 대화로 시작해요 - 기획까지 쌓인 대화로 이어 가면 토큰이 몇 배로 들어서요`
          : `단계 하나를 마쳐 커밋했어요 · 다음(${relay.next})은 새 대화로 이어 가요 - 대화가 길어지면 토큰이 몇 배로 들어서요` }, true);
        line.queue.unshift({ text: '/autopilot 이어서', scene });
      } else if (autopilotEndedSince(ctx.since)) {
        sessions.delete(lane);
        saveState();
        emit({ type: 'system', text: '무인 개발이 끝났어요 · 다음 말씀은 새 대화로 받아요 (결과는 DECISIONS.md 에 있어요)' }, true);
      }
    }
    if (line.queue.length) {
      const next = line.queue.shift();
      run(lane, next.text, target, next.scene);
    }
    if (refreshWanted && !runs.size) startRefresh(); // 일이 다 끝났다 — 미뤄 둔 새 단장
  }
}

// ── HTTP ────────────────────────────────────────────
const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/office.css': ['public/office.css', 'text/css; charset=utf-8'],
  '/office.js': ['public/office.js', 'text/javascript; charset=utf-8'],
  '/theme.js': ['public/theme.js', 'text/javascript; charset=utf-8'],
  '/sprites.js': ['public/sprites.js', 'text/javascript; charset=utf-8'],
  '/scene.js': ['public/scene.js', 'text/javascript; charset=utf-8'],
  '/favicon.ico': ['public/favicon.ico', 'image/x-icon'],
  '/about': ['public/about.html', 'text/html; charset=utf-8'], // 소개 페이지 — 검색 · AI 가 읽는 글과 메타 (건물 첫 화면은 캔버스라 글이 없다)
  '/about.css': ['public/about.css', 'text/css; charset=utf-8'],
  '/about.js': ['public/about.js', 'text/javascript; charset=utf-8'],
  '/og.png': ['public/og.png', 'image/png'], // 링크 미리보기 그림 (1200×630)
  '/gh-done.js': ['public/gh-done.js', 'text/javascript; charset=utf-8'], // GitHub 승인 창이 저절로 닫히게
  '/vendor/marked.js': ['node_modules/marked/lib/marked.esm.js', 'text/javascript; charset=utf-8'],
  '/vendor/purify.js': ['node_modules/dompurify/dist/purify.es.mjs', 'text/javascript; charset=utf-8'],
};
// Cloudflare 앞단이 방문 통계(Web Analytics) 스크립트를 페이지에 끼워 넣는다 — 그 스크립트와 통계를 보내는 주소만 연다
const CSP = "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/pretendard@1.3.9/; font-src 'self' https://cdn.jsdelivr.net/npm/pretendard@1.3.9/; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function reply(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

async function readJson(req, limit = 64_000) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new Error('너무 깁니다');
  }
  return raw ? JSON.parse(raw) : {};
}

// 데이터를 주는 GET — 화면이 바로 부를 때와 건물을 거쳐 올 때(relayCommand) 둘 다 쓴다
async function handleGet(pathname, params) {
  if (pathname === '/news') {
    const data = await tenantNews(params.get('id') ?? '');
    return data ? asJson(data) : { status: 404, body: '없는 회사' };
  }
  if (pathname === '/stats' || pathname === '/git') { // 데이터 탭
    if (HUB) return { status: 403, body: '건물 서버에는 없어요' };
    return asJson(pathname === '/git' ? await gitStats() : { ...stats, spans: stats.spans.filter((s) => s.start > Date.now() - 2 * 86_400_000), usage });
  }
  if (pathname === '/docs') { // 대표 책상 서류 뭉치 — 생성된 기획 산출물 목록
    if (HUB) return { status: 403, body: '건물 서버에는 없어요' };
    return asJson({ docs: docList() });
  }
  if (pathname === '/doc') { // 그 문서 내용 (화이트리스트만)
    if (HUB) return { status: 403, body: '건물 서버에는 없어요' };
    return docContent(params.get('f') ?? '');
  }
  if (pathname === '/github/status') { // GitHub 올리기 모달 — git · 원격 · 커밋 이름 상태
    if (HUB) return { status: 403, body: '건물 서버에는 없어요' };
    return asJson(githubInfo());
  }
  if (pathname === '/profile') {
    const card = await profile(params.get('id') ?? '');
    return card ? asJson(card) : { status: 404, body: '없는 직원' };
  }
  return null;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// 이 요청이 들어온 주소 (건물 주소면 https — 앞단이 TLS 를 끝낸다). canonical · og:url · 사이트맵이 이걸로 — 코드에 도메인을 박지 않는다
const originOf = (req) => {
  const host = String(req?.headers.host ?? '');
  return `${PUBLIC_HOSTS.includes(host) ? 'https' : 'http'}://${host}`;
};
// 소개 페이지의 기준일 — about.html 을 고친(올린) 날
const updatedOn = async () => {
  try { return (await stat(path.join(HERE, 'public', 'about.html'))).mtime.toISOString().slice(0, 10); } catch { return new Date().toISOString().slice(0, 10); }
};
// 검색 등록 확인 메타 — 값은 각 검색 서비스의 사이트 등록 화면이 준다 (OFFICE_GOOGLE_VERIFY · OFFICE_NAVER_VERIFY)
const verifyMeta = () => [['google-site-verification', process.env.OFFICE_GOOGLE_VERIFY], ['naver-site-verification', process.env.OFFICE_NAVER_VERIFY]]
  .filter(([, v]) => v && /^[\w-]{6,100}$/.test(v)).map(([n, v]) => `<meta name="${n}" content="${v}">`).join('\n  ');

async function serveStatic(req, res, pathname) {
  const [file, type] = STATIC[pathname];
  const page = pathname === '/' || pathname === '/about';
  let body = await readFile(path.join(HERE, file), page ? 'utf8' : undefined);
  if (page) { // 함수로 넘겨 $ 치환 패턴을 막는다. 탭 제목은 회사 이름
    const updated = await updatedOn();
    body = body.replace('__OFFICE_TOKEN__', () => (pathname === '/' ? TOKEN : '')).replace('__VERIFY__', () => (HUB ? verifyMeta() : ''))
      .replaceAll('__COMPANY__', () => escapeHtml(COMPANY || '사무실')).replaceAll('__ORIGIN__', () => originOf(req)).replaceAll('__UPDATED__', () => updated);
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': pathname === '/og.png' ? 'public, max-age=86400' : 'no-store' }); // 화면 파일은 배포하면 바로 새것으로
  res.end(body);
}

// 따라 하기 안내(docs/guides) — 설치 · GitHub · 배포에서 막혔을 때 그 단계 안내를 띄운다. docs/guides 밖은 못 연다
const GUIDE_TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.gif': 'image/gif', '.md': 'text/plain; charset=utf-8' };
async function serveGuide(req, res, pathname) {
  const rel = pathname === '/guides' || pathname === '/guides/' ? 'index.html' : pathname.slice('/guides/'.length);
  const base = path.join(REPO, 'docs', 'guides');
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) return reply(res, 403, '안 돼요');
  const type = GUIDE_TYPES[path.extname(full).toLowerCase()];
  if (!type) return reply(res, 404, 'not found');
  let body;
  try { body = await readFile(full, type.startsWith('text') ? 'utf8' : undefined); }
  catch { return reply(res, 404, '없는 안내예요'); }
  res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  res.end(body);
}

// 검색 · AI 가 읽는 파일 — 건물만 열어 둔다 (내 PC 사무실은 다 막는다). 기계용 길(실시간 소식 · PC 연결 · 설치 줄 · 템플릿)은 뺀다
async function serveCrawl(req, res, pathname) {
  const origin = originOf(req);
  const text = (body, type = 'text/plain; charset=utf-8') => { res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=3600' }); res.end(body); };
  if (pathname === '/robots.txt') {
    if (!HUB) return text('User-agent: *\nDisallow: /\n');
    return text(['User-agent: *', 'Allow: /', ...['/events', '/relay/', '/i/', '/m/', '/t/', '/news', '/stats', '/git', '/profile'].map((p) => `Disallow: ${p}`), '', `Sitemap: ${origin}/sitemap.xml`, ''].join('\n'));
  }
  if (!HUB) return reply(res, 404, 'not found');
  const updated = await updatedOn();
  if (pathname === '/sitemap.xml') {
    const url = (loc, priority) => `  <url><loc>${origin}${loc}</loc><lastmod>${updated}</lastmod><priority>${priority}</priority></url>`;
    return text(['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', url('/about', '1.0'), url('/', '0.6'), '</urlset>', ''].join('\n'), 'application/xml; charset=utf-8');
  }
  const name = COMPANY || '사무실';
  return text([ // llms.txt — 생성 AI 가 읽는 요약. 소개 페이지(/about)에 보이는 사실만
    `# ${name}`, '',
    '> Claude Code 직원(에이전트)들이 기획부터 화면 · API · 테스트까지 만드는 도트 사무실. 가입하고 여왕개미(건물 주인) 승인을 받으면 설치 한 줄로 내 PC 사무실이 건물에 붙고, 대표 책상에 만들 것을 말하면 된다.', '',
    '## 소개', `- [${name} 소개](${origin}/about): 무엇인지 · 시작하는 법 · 직원들이 하는 일 · 자주 묻는 질문`, `- [건물 들어가기](${origin}/): 가입 · 로그인 (여왕개미 승인제)`, '',
    '## 핵심 사실',
    '- 시작: 가입하기 → 여왕개미 승인 → 출입 게이트에서 E(또는 설정의 내 PC 연결) → 나온 한 줄 붙여 넣기 → 대표 책상에 말하기',
    '- 설치: Windows 는 PowerShell, Mac 은 터미널에 한 줄. git · Node.js · Claude Code 설치부터 건물 연결까지 한 번에 (처음 PC 5~10분)',
    '- 일은 각자 PC 의 Claude Code 가 각자의 Claude 계정으로 한다. 건물에는 Claude 가 없고 화면만 보여 준다',
    '- 코드 · 데이터는 내 PC 의 프로젝트 폴더와 내 PC 의 MySQL 에 있다',
    '- 흐름: 말하기 → /start(범위 · 준비) → /plan(리서치 · 기획서 · 단계 계획) → /autopilot(단계마다 구현 · 테스트 · 커밋) → 아침 확인',
    '- 만드는 것: FastAPI + React 웹앱 — 로그인 · 세션 · 관리자 화면 · 배포 설정이 처음부터 들어 있다',
    '- 무인 개발이 넘지 않는 선: push · 운영 배포 · 실제 결제 키 (훅이 막는다). 로컬 커밋과 로컬 DB 까지',
    '', `기준일: ${updated}`, '',
  ].join('\n'), 'text/markdown; charset=utf-8');
}

function openEvents(req, res, url) {
  if (url.searchParams.get('t') !== TOKEN) return reply(res, 403, '토큰이 없습니다');
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  rollDay();
  // 건물: 표(ticket)로 누구 화면 · 어느 프로젝트인지 안다 — 그 프로젝트 사무실이 켜져 있으면 PC 의 화면을, 아니면 로비 화면을 보낸다
  // (고른 프로젝트가 꺼져 있으면 켜진 내 프로젝트 하나로)
  const t = HUB ? useTicket(url.searchParams.get('ticket')) : null;
  let room = t?.project ? rooms.get(roomKey(t.id, t.project)) ?? null : null;
  if (t && !room?.pull) room = roomsOf(t.id).find((r) => r.pull) ?? room;
  writeSse(res, !HUB ? snapshot() : room?.pull && room.snap ? viewHello(room) : lobbyHello(t?.id, room));
  clients.add(res);
  if (t) {
    if (!ownerViewers.has(t.id)) ownerViewers.set(t.id, new Set());
    ownerViewers.get(t.id).add(res);
  }
  if (room) {
    room.viewers.add(res);
    if (room.pull) writeSse(room.pull, { type: 'snapshot' }); // 마지막 화면이 오래됐을 수 있다 — 새로 받아 다시 보낸다
  }
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
    room?.viewers.delete(res);
    if (t) ownerViewers.get(t.id)?.delete(res);
  });
}

// VS Code 같은 다른 Claude Code 세션의 http 훅. 화면 움직임만 바꾼다.
const vsSkills = new Map(); // 세션 id -> 그 세션이 돌린 스킬 자리 [[직원 id, 일 키]]
function fromHook(h) {
  const type = typeof h.agent_type === 'string' ? h.agent_type.slice(0, 80) : '';
  const key = `vs:${String(h.agent_id ?? '').slice(0, 80)}`;
  const session = String(h.session_id ?? '').slice(0, 80);
  const skill = h.hook_event_name === 'PreToolUse' && h.tool_name === 'Skill' ? String(h.tool_input?.skill ?? '')
    : h.hook_event_name === 'UserPromptSubmit' ? slashSkill(h.prompt) : '';
  const work = `vs-skill:${session}:${skill}`;
  if (SKILL_STAFF.has(skill) && !(vsSkills.get(session) ?? []).some(([, k]) => k === work)) {
    for (const id of SKILL_STAFF.get(skill)) {
      vsSkills.set(session, [...(vsSkills.get(session) ?? []), [id, work]]);
      addCall(id);
      startWork(id, work);
    }
    trim(vsSkills, 100);
  }
  if (h.hook_event_name === 'Stop') {
    for (const [id, work] of vsSkills.get(session) ?? []) stopWork(id, work);
    vsSkills.delete(session);
  }
  if (h.hook_event_name === 'SubagentStart') {
    const id = seatFor(type, key);
    addCall(id);
    startWork(id, key);
  }
  if (h.hook_event_name === 'SubagentStop') {
    stopWork(seats.get(key) ?? who(type), key, typeof h.last_assistant_message === 'string' ? h.last_assistant_message : '');
    seats.delete(key);
  }
}

const HUB_POSTS = new Set(['/move', '/say', '/gate', '/signup', '/login', '/logout', '/me', '/account', '/pair', '/ticket', '/project/forget', '/project/start', '/admin/list', '/admin/decide', '/admin/reset', '/admin/remove', '/github/login', '/github/mylist']);

// 건물: 내 프로젝트 칩의 × — 그 프로젝트 사무실(켜져 있으면 그것, 꺼져 있으면 켜진 내 다른 사무실)에 알려 그 PC 목록에서 빼고, 건물의 방 · 칩에서도 뺀다
async function forgetHubProject(req, body) {
  const a = accountOf(req);
  if (!a) return { status: 403, body: '먼저 로그인해 주세요' };
  const id = String(body?.id ?? '');
  const mine = roomsOf(a.id);
  const target = mine.find((r) => r.project.id === id);
  const via = target?.pull ? target : mine.find((r) => r.pull);
  if (!via) return { status: 409, body: '켜진 내 PC 사무실이 있어야 뺄 수 있어요 - PC 에서 사무실을 켜 주세요' };
  const r = await askRunner(via, { type: 'post', path: '/project/forget', body: { id } });
  if (r.status === 404) return { status: 409, body: "그 PC 사무실이 예전 것이라 빼기를 몰라요 - 설정 톱니의 '사무실 새 단장' 뒤에 다시 해 주세요" };
  if (r.status !== 200) return r;
  if (target) rooms.delete(target.key);
  for (const other of roomsOf(a.id)) other.known = other.known.filter((p) => p.id !== id);
  projectsChanged(a.id);
  return { status: 200, body: 'ok' };
}
// 건물: 꺼진 칩 켜기 — 그 프로젝트를 아는(같은 PC 의) 켜진 내 사무실이 켠다. 그 PC 의 사무실이 다 꺼져 있으면 여기서는 못 켠다.
// 켜진 칩의 끄기는 따로 없다 — 다른 방 요청처럼 그 방(PC)으로 넘어가 /project/stop 이 된다
async function startHubProject(req, body) {
  const a = accountOf(req);
  if (!a) return { status: 403, body: '먼저 로그인해 주세요' };
  const id = String(body?.id ?? '');
  const mine = roomsOf(a.id);
  if (mine.some((r) => r.pull && r.project.id === id)) return { status: 200, body: '이미 켜져 있어요' };
  const via = mine.find((r) => r.pull && r.known.some((p) => p.id === id));
  if (!via) return { status: 409, body: '그 PC 에 켜진 사무실이 없어서 여기서 켤 수 없어요 - 그 프로젝트 폴더에서 node scripts/office.mjs 를 실행해 주세요' };
  const r = await askRunner(via, { type: 'post', path: '/project/start', body: { id } });
  if (r.status === 404) return { status: 409, body: "켜 줄 PC 사무실이 예전 것이라 켜기를 몰라요 - 그 사무실에서 설정 톱니의 '사무실 새 단장' 뒤에 다시 해 주세요" };
  return r;
}
const send = (res, r) => reply(res, r.status, r.body, r.type);

async function handlePost(pathname, body, res, req = null) {
  if (HUB && !HUB_POSTS.has(pathname)) return reply(res, 403, '건물 서버에서는 못 해요 - 일 맡기기 · 결재는 각자 PC 의 사무실에서');
  if (HUB && pathname === '/gate') { // 출입 게이트: 여왕개미가 승인한 사람만 (비밀번호 없음)
    const a = accountOf(req);
    if (isAdmin(req) || a?.status === 'approved') return send(res, asJson({ ok: true, message: '들어가세요~' }));
    const message = a?.status === 'denied' ? '입장이 거절됐어요' : a ? '여왕개미님 승인을 기다리는 중이에요' : '먼저 로그인해 주세요';
    return send(res, asJson({ ok: false, pending: a?.status === 'pending', message }, 403));
  }
  if (pathname.startsWith('/admin/') && !isAdmin(req)) return reply(res, 403, '여왕개미만 할 수 있어요');
  switch (pathname) {
    case '/move': {
      if (!HUB) return movePlayer(body) ? reply(res, 200, 'ok') : reply(res, 400, '잘못된 자리');
      const a = accountOf(req); // 건물: 로그인한 사람의 자리만 (이름 · 남녀도 계정 것)
      if (!a) return reply(res, 403, '먼저 로그인해 주세요');
      return movePlayer({ ...body, id: a.id, name: a.name, gender: a.gender }) ? reply(res, 200, 'ok') : reply(res, 400, '잘못된 자리');
    }
    case '/signup':
      return send(res, signup(req, body));
    case '/login':
      return send(res, login(req, body));
    case '/logout':
      return send(res, logout(req));
    case '/me':
      return send(res, aboutMe(req));
    case '/account':
      return send(res, updateAccount(req, body));
    case '/say':
      return send(res, lobbySay(req, body));
    case '/pair':
      return send(res, pairCode(req));
    case '/github/login': // 건물의 GitHub 로그인 시작 — 승인 주소
      return send(res, githubLoginStart(req));
    case '/github/mylist': // 15분 안에 받은 내 레포 목록 (다시 열 때 로그인 없이)
      return send(res, githubMyList(req));
    case '/ticket':
      return send(res, issueTicket(req, body));
    case '/admin/list':
      return send(res, memberList());
    case '/admin/decide':
      return send(res, decideJoin(body));
    case '/admin/reset':
      return send(res, resetPassword(req, body));
    case '/admin/remove':
      return send(res, removeMember(req, body));
    case '/dev/start':
      return send(res, startDev());
    case '/office/refresh':
      return send(res, refreshOffice());
    case '/github/push': { // GitHub 에 올리기 — 바로 202, 진행은 'github' 이벤트로 (로그인 창 · 긴 푸시 때문에 /chat 처럼 비동기)
      const r = startGithubPush(body ?? {});
      return reply(res, r.status, r.body);
    }
    case '/github/pull': { // GitHub 에서 받아오기 — 같은 방식 (flow: 'pull')
      const r = startGithubPull();
      return reply(res, r.status, r.body);
    }
    case '/github/repos': { // 다른 레포 받아오기 — 내 레포 목록 ('ghimport' 이벤트로)
      const r = startGithubRepos();
      return reply(res, r.status, r.body);
    }
    case '/github/import': { // 그 레포를 옆 폴더에 받아 새 사무실로 ('ghimport' 이벤트로)
      const r = startGithubImport(body ?? {});
      return reply(res, r.status, r.body);
    }
    case '/github/team': { // 레포 협업자 목록 · 팀원 초대 ('ghteam' 이벤트로)
      const r = startGithubTeam(body ?? {});
      return reply(res, r.status, r.body);
    }
    case '/project/forget': // 건물: 칩의 × · PC 사무실: 건물이 넘겨준 빼기
      return send(res, HUB ? await forgetHubProject(req, body) : forgetProject(body?.id));
    case '/project/start': // 건물: 꺼진 칩 켜기 · PC 사무실: 건물이 넘겨준, 이 PC 의 다른 프로젝트 켜기
      return send(res, HUB ? await startHubProject(req, body) : startSibling(body?.id));
    case '/project/stop': // 건물 칩의 끄기 (그 방으로 넘어온 것) — 이 사무실 · 개발 서버를 끈다
      return send(res, stopOffice());
    case '/chat': {
      if (NO_STAFF) return reply(res, 403, '직원이 없는 사무실이에요. 이 폴더의 .claude 가 지워져서 일을 맡길 수 없어요');
      const text = String(body.text ?? '').trim().slice(0, 8000);
      if (!text) return reply(res, 400, '빈 메시지');
      const hit = splitTarget(text) ?? chiefCall(text); // 직원(실장 포함)을 불렀으면 화면엔 [이름] 나머지 말
      emit({ type: 'chat', who: 'ceo', text, ...(hit ? { to: hit.id, body: hit.rest } : {}) }, true);
      submit(text, cleanScene(body.scene));
      return reply(res, 202, 'ok');
    }
    case '/gate': {
      const r = await checkGate(String(body.password ?? '').slice(0, 40));
      return reply(res, r.status, JSON.stringify({ ok: r.ok, message: r.message, wiped: Boolean(r.wiped) }), 'application/json; charset=utf-8');
    }
    case '/approve': {
      const item = pending.get(String(body.id ?? ''));
      if (!item) return reply(res, 404, '이미 처리된 결재입니다');
      if (item.event.type === 'question' && body.allow) { // 질문: 물은 질문의 답만 받는다
        const answers = {};
        for (const q of item.event.questions) {
          const a = body.answers?.[q.question];
          if (typeof a === 'string' && a.trim()) answers[q.question] = a.trim().slice(0, 500);
        }
        if (!Object.keys(answers).length) return reply(res, 400, '답이 없습니다');
        item.finish(true, '', answers);
      } else item.finish(Boolean(body.allow));
      return reply(res, 200, 'ok');
    }
    case '/stop': {
      for (const line of lanes.values()) line.queue.length = 0;
      if (runs.size) {
        for (const ctx of runs) {
          ctx.stopped = true;
          ctx.inbox?.close(); // 더 받지 않는다
          ctx.session?.interrupt?.().catch(() => {}); // 지금 턴만 멈춘다 (Claude Code 의 Esc)
          setTimeout(() => { if (runs.has(ctx)) ctx.abort.abort(); }, 4000); // 그래도 안 멈추면 프로세스째
        }
        emit({ type: 'system', text: '대표가 일을 멈췄습니다' }, true);
      }
      return reply(res, 200, 'ok');
    }
    case '/project/delete':
      return send(res, deleteProject(body));
    case '/restart': { // 화면의 ↻ — 일하는 중이면 한 번 더 확인받는다(force)
      if (runs.size && !body.force) return reply(res, 409, '일하는 중이에요');
      reply(res, 202, 'ok');
      setTimeout(restartSelf, 200);
      return;
    }
    case '/reset': {
      if (runs.size) return reply(res, 409, '일하는 중에는 새 대화를 열 수 없습니다');
      sessions.clear();
      history.length = 0;
      steps.length = 0;
      lastWord.clear();
      saveState();
      emit({ type: 'reset' });
      return reply(res, 200, 'ok');
    }
    default:
      return reply(res, 404, 'not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (!HOSTS.has(req.headers.host ?? '')) return reply(res, 421, '잘못된 주소');
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/events') return openEvents(req, res, url);
    if (HUB && url.pathname.startsWith('/relay/')) return await handleRelay(req, res, url); // 연결된 PC (토큰 대신 PC 열쇠)
    const inst = HUB && req.method === 'GET' ? url.pathname.match(/^\/([im])\/([0-9A-Z]{6})(?:\/([A-Za-z0-9][A-Za-z0-9._-]{0,39})(?:\/([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}))?)?$/i) : null;
    if (inst) return await serveInstaller(req, res, inst[2].toUpperCase(), inst[1] === 'm', inst[3], inst[4]); // 설치 한 줄 (i: Windows · m: macOS, 끝에 폴더 이름 · GitHub 레포)
    const prog = HUB && req.method === 'POST' ? url.pathname.match(/^\/i\/([0-9A-Z]{6})\/progress$/i) : null;
    if (prog) return send(res, installProgress(prog[1].toUpperCase(), await readJson(req, 4096))); // 설치 진행 (설치 줄 · connect 가 보낸다 — 토큰 대신 코드)
    if (HUB && req.method === 'GET' && /^\/t\/[0-9A-Z]{6}\.tar\.gz$/i.test(url.pathname)) return serveTemplate(res, url.pathname.slice(3, 9).toUpperCase()); // 템플릿 압축본
    if (req.method === 'GET' && ['/news', '/stats', '/git', '/profile', '/docs', '/doc', '/github/status'].includes(url.pathname)) {
      if (req.headers['x-office-token'] !== TOKEN) return reply(res, 403, '토큰이 없습니다');
      const room = HUB && url.pathname !== '/news' ? ownRoom(req) : null; // 내 PC 가 붙어 있으면 내 PC 의 직원 카드 · 데이터
      return send(res, room?.pull ? await askRunner(room, { type: 'get', path: url.pathname, query: url.search }) : await handleGet(url.pathname, url.searchParams));
    }
    if (HUB && req.method === 'GET' && url.pathname === '/github/callback') return await githubCallback(req, res, url); // GitHub 승인 창이 돌아오는 곳
    if (req.method === 'GET' && (url.pathname === '/guides' || url.pathname.startsWith('/guides/'))) return await serveGuide(req, res, url.pathname);
    if (req.method === 'GET' && STATIC[url.pathname]) return await serveStatic(req, res, url.pathname);
    if (req.method === 'GET' && ['/robots.txt', '/sitemap.xml', '/llms.txt'].includes(url.pathname)) return await serveCrawl(req, res, url.pathname);
    if (req.method === 'POST' && url.pathname === '/hook') {
      // VS Code 의 http 훅은 Origin 을 보내지 않는다 — Origin 이 붙었으면 브라우저(다른 웹사이트)가 보낸 가짜 보고다
      if (req.headers.origin || HUB) return reply(res, 403, '브라우저에서 온 훅');
      fromHook(await readJson(req));
      return reply(res, 200, '{}', 'application/json');
    }
    if (req.method === 'POST') {
      if (req.headers['x-office-token'] !== TOKEN) return reply(res, 403, '토큰이 없습니다');
      if (req.headers.origin && !ORIGINS.has(req.headers.origin)) return reply(res, 403, '다른 사이트에서 온 요청');
      const body = await readJson(req);
      if (HUB && !HUB_POSTS.has(url.pathname)) { // 글 · 결재 · 멈춤 … — 내 PC 사무실로 넘긴다
        const room = ownRoom(req);
        if (!room?.pull) return reply(res, room ? 503 : 403, room ? '내 PC 사무실이 꺼져 있어요 - PC 에서 사무실을 켜 주세요' : '내 PC 를 연결해야 일을 맡길 수 있어요');
        const r = await askRunner(room, { type: 'post', path: url.pathname, body });
        if (url.pathname === '/project/delete' && r.status === 202) { // 지운 프로젝트는 방 · 칩에서도 뺀다
          rooms.delete(room.key);
          for (const other of roomsOf(room.owner)) other.known = other.known.filter((p) => p.id !== room.project.id);
          projectsChanged(room.owner);
        }
        return send(res, r);
      }
      return await handlePost(url.pathname, body, res, req);
    }
    return reply(res, 404, 'not found');
  } catch (err) {
    return reply(res, 400, String(err?.message ?? err));
  }
});

// ── 다시 켜기 ───────────────────────────────────────
// 화면의 ↻: 하던 일을 멈추고 기록을 바로 쓴 뒤, 같은 포트로 새 서버를 창 없이 띄우고 이 서버는 끝난다.
// 하던 일은 대표 책상에서 "이어서 해줘" 하면 같은 세션으로 잇는다. scripts/office.mjs 의 상태 파일을 새 번호로 고쳐 둬서 stop · status 가 그대로 듣는다
function restartSelf() {
  for (const line of lanes.values()) line.queue.length = 0;
  for (const ctx of runs) ctx.abort.abort();
  const write = (file, data) => { try { writeFileSync(file, JSON.stringify(data)); } catch { /* 못 써도 다시 켠다 */ } };
  write(STATE_FILE, { history, steps, sessions: Object.fromEntries(sessions), sessionMode: Object.fromEntries(sessionMode), reports: Object.fromEntries(reports), gateDay, limits });
  write(USAGE_FILE, usage);
  write(STATS_FILE, stats);
  for (const res of clients) res.end();
  server.closeAllConnections?.();
  server.close(() => {
    try {
      // .claude 가 지워졌으면(받은 폴더 잠금에서 3번 틀림) 기록 · 상태 파일을 쓰지 않는다 — 쓰면 .claude 가 기록만 든 채 되살아난다
      const kept = !claudeGone();
      const dir = path.join(REPO, '.claude', 'autopilot');
      if (kept) mkdirSync(dir, { recursive: true });
      // 처음 띄운 창(cmd 의 >>)이 office.log 를 잠그고 있을 수 있다 — 그러면 다른 파일에, 그것도 안 되면 기록 없이
      let out = 'ignore';
      for (const name of kept ? ['office.log', 'office-restart.log'] : []) {
        try { out = openSync(path.join(dir, name), 'a'); break; } catch { /* 다음 파일 */ }
      }
      const child = spawn(process.execPath, [path.join(HERE, 'server.mjs')], {
        cwd: HERE, env: { ...process.env, OFFICE_PORT: String(PORT) }, detached: true, stdio: ['ignore', out, out], windowsHide: true,
      });
      child.unref();
      // 새 서버가 실제로 이 포트를 들을 때까지 기다렸다 끝난다. 바로 죽거나(문법 오류 등) 8초 안에 안 뜨면 이 서버가 다시 듣는다
      let gaveUp = false;
      const giveUp = (why) => {
        if (gaveUp) return;
        gaveUp = true;
        try { child.kill(); } catch { /* 이미 끝났다 */ }
        console.error(`다시 켜기 실패 (${why}) — 지금 서버를 그대로 쓴다`);
        listen(PORT);
      };
      child.once('error', (err) => giveUp(err?.message ?? 'spawn'));
      child.once('exit', (code) => giveUp(`새 서버가 바로 끝남 · ${code}`));
      const t0 = Date.now();
      (async () => {
        while (!gaveUp) {
          if (await portOpen(PORT, '127.0.0.1')) {
            if (kept) try { writeFileSync(path.join(dir, 'office.json'), `${JSON.stringify({ port: PORT, pid: child.pid, startedAt: new Date().toISOString() }, null, 2)}\n`); } catch { /* 상태 파일 없이도 돈다 */ }
            process.exit(0);
          }
          if (Date.now() - t0 > 8000) return giveUp('8초 안에 안 뜸');
          await new Promise((r) => setTimeout(r, 200));
        }
      })();
    } catch (err) { // 새 서버를 못 띄웠다 — 이 서버가 다시 듣는다 (죽지 않게)
      console.error('다시 켜기 실패 — 지금 서버를 그대로 쓴다:', err?.message ?? err);
      listen(PORT);
    }
  });
}

// ── 개발 서버 ────────────────────────────────────────
// scripts/dev.mjs 가 띄운 화면(3000 …)이 떠 있으면 대표 자리 모니터에 불이 들어오고, 모니터를 누르면 그 화면이 열린다. 10초마다 본다
let dev = { up: false, web: 0 };
const portOpen = (port, host) => new Promise((done) => {
  const s = net.connect({ port, host });
  const fin = (v) => { s.destroy(); done(v); };
  s.once('connect', () => fin(true));
  s.once('error', () => fin(false));
  s.setTimeout(800, () => fin(false));
});
async function checkDev() {
  let next = { up: false, web: 0 };
  try {
    const s = JSON.parse(await readFile(path.join(REPO, '.claude', 'autopilot', 'dev.json'), 'utf8'));
    const web = Number(s.web);
    if (web && ((await portOpen(web, '127.0.0.1')) || (await portOpen(web, '::1')))) next = { up: true, web }; // Vite 는 ::1 에만 뜰 수 있다
  } catch { /* 개발 서버를 안 띄웠다 */ }
  if (next.up !== dev.up || next.web !== dev.web) {
    dev = next;
    emit({ type: 'dev', ...dev });
  }
}

// 꺼진 모니터를 누르면 개발 서버를 켠다 — PC 를 껐다 켰거나 이어서 하는 중이면 화면이 꺼져 있다 (개미들은 검사만 하고 화면은 띄우지 않는다).
// scripts/dev.mjs 가 둘 다 띄우고 2분 안에 끝난다. 켜지면 모니터에 불, 못 켜면 그 까닭(로그 끝)을 채팅에
let devStarting = false;
function startDev() {
  if (dev.up) return asJson({ up: true, web: dev.web });
  if (!existsSync(path.join(REPO, 'scripts', 'dev.mjs'))) return { status: 404, body: '이 프로젝트에는 화면을 켜는 스크립트(scripts/dev.mjs)가 없어요' };
  if (devStarting) return { status: 202, body: '켜는 중이에요' };
  devStarting = true;
  // 대화 기록에 남긴다 — 화면이 혼자 띄우면 다른 프로젝트에 갔다 와서 대화를 새로 그릴 때 사라졌다 (said: 화면은 따로 안 띄운다)
  emit({ type: 'system', text: '만든 화면(개발 서버)을 켜는 중이에요 - 1분쯤 걸려요. 켜지면 모니터에 불이 들어와요' }, true);
  let out = '';
  const child = spawn(process.execPath, ['scripts/dev.mjs'], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const s of [child.stdout, child.stderr]) s.on('data', (b) => { out = (out + b).slice(-4000); });
  const done = async (code) => {
    devStarting = false;
    await checkDev();
    if (dev.up) emit({ type: 'system', text: `만든 화면을 켰어요 - 대표 자리 모니터를 누르면 열려요 (localhost:${dev.web})` }, true);
    else emit({ type: 'system', text: `화면을 켜지 못했어요${code ? ` (끝난 코드 ${code})` : ''} - ${out.trim().split('\n').slice(-3).join(' / ') || '까닭을 못 받았어요'}` }, true);
  };
  child.on('error', () => done(-1));
  child.on('close', (code) => done(code));
  return asJson({ starting: true, said: true }, 202);
}

// ── 사무실 새 단장 ───────────────────────────────────
// 건물 화면의 "사무실 새 단장" — 건물의 템플릿에서 사무실 · 직원(.claude)을 받아 덮고 다시 켠다 (scripts/office.mjs refresh).
// 일하는 중이면 지금 일이 끝난 뒤에. 다시 켜진 서버가 refreshed.json 을 보고 무엇이 바뀌었는지 채팅에 알린다
const REFRESHED = path.join(REPO, '.claude', 'autopilot', 'refreshed.json');
let refreshWanted = false;
let refreshing = false;
function refreshOffice() {
  if (!link) return { status: 400, body: '건물에 연결된 사무실만 새 단장할 수 있어요' };
  if (!existsSync(path.join(REPO, '.claude', 'autopilot', 'from-hub'))) return { status: 400, body: '건물 설치 줄로 받은 폴더만 새 단장할 수 있어요 - 이 폴더는 직접 고쳐 주세요' };
  if (refreshing || refreshWanted) return { status: 202, body: '새 단장을 준비하고 있어요' };
  if (runs.size) {
    refreshWanted = true;
    emit({ type: 'system', text: '지금 하는 일이 끝나면 사무실을 새 단장할게요 (잠깐 다시 켜져요)' }, true);
    return { status: 202, body: '일이 끝나면 새 단장해요' };
  }
  startRefresh();
  return { status: 202, body: '새 단장 중이에요' };
}
function startRefresh() {
  refreshWanted = false;
  refreshing = true;
  emit({ type: 'system', text: '사무실 새 단장 중이에요 - 건물에서 새 직원 · 사무실을 받아 오고 잠깐 다시 켜져요' }, true);
  const log = path.join(REPO, '.claude', 'autopilot', 'refresh.log');
  let out = 'ignore';
  try { out = openSync(log, 'w'); } catch { /* 기록 없이 */ }
  // 다시 켜지는 동안 이 서버가 먼저 끝나도 살아 있게 따로 띄운다 (출력은 파일로 — 파이프면 이 서버가 끝날 때 끊긴다)
  const child = spawn(process.execPath, ['scripts/office.mjs', 'refresh'], { cwd: REPO, detached: true, stdio: ['ignore', out, out], windowsHide: true });
  child.on('exit', (code) => {
    refreshing = false;
    if (!code) return; // 잘 끝났으면 곧 새 서버가 알린다
    let why = '';
    try { why = readFileSync(log, 'utf8').trim().split('\n').slice(-2).join(' / '); } catch { /* 기록이 없다 */ }
    emit({ type: 'system', text: `새 단장을 못 했어요 - ${why || `끝난 코드 ${code}`}` }, true);
  });
  child.unref();
}
function announceRefresh() {
  let r;
  try { r = JSON.parse(readFileSync(REFRESHED, 'utf8')); rmSync(REFRESHED); } catch { return; }
  const added = r.added?.length ? ` 새 직원: ${r.added.join(' · ')}.` : '';
  emit({ type: 'system', text: `사무실 새 단장을 마쳤어요.${added} 받아 온 파일 ${r.files ?? 0}개` }, true);
}

// 받아 온 프로젝트(.claude/autopilot/imported)를 이 PC 에서 처음 켜면 이 PC 준비(/start)를 바로 시작한다 — .env 는 git 에 안 올라가 받은 폴더엔 없어
// 화면을 켜면 설정 검사로 바로 멈췄다. /start 는 받아온 표시를 보고 git 은 그대로, 도구 · 이 PC 준비만 한다.
// 기획 서류가 있는 프로젝트만 (템플릿을 그대로 받았으면 무엇을 만들지부터라 사람이 시작한다). 한 번만 — 도중에 멈추면 사람이 /start 를 다시 보낸다
const planned = (dir) => existsSync(path.join(dir, 'PROJECT.md')) || existsSync(path.join(dir, 'PRD'));
function prepImported() {
  const auto = path.join(REPO, '.claude', 'autopilot');
  const started = path.join(auto, 'prep-started');
  if (HUB || NO_STAFF || !existsSync(path.join(auto, 'imported')) || existsSync(path.join(REPO, 'backend', '.env')) || existsSync(started) || !planned(REPO)) return;
  try { writeFileSync(started, `${new Date().toISOString()}\n`); } catch { return; }
  emit({ type: 'system', text: '받아 온 프로젝트라 이 PC 준비(/start)를 바로 시작할게요 - 설정 · DB 를 만들고 git 은 그대로 둬요' }, true);
  submit('/start', {});
}

// 포트가 차 있으면(다른 폴더의 사무실이 떠 있으면) 다음 번호로 — 10번까지 (8888 → 8889 → …)
function listen(port, left = 10) {
  usePort(port);
  const onListening = () => {
    server.off('error', onError);
    console.log(`${COMPANY} 사무실: http://localhost:${PORT}`);
    if (PORT !== WANT_PORT) console.log(`(VS Code 훅을 쓰면 훅 주소도 ${PORT} 로 — README "VS Code 에서 시킨 일도 보이게")`);
    console.log(`저장소: ${REPO}`);
    fetchWeather();
    setInterval(fetchWeather, 30 * 60_000);
    checkDev();
    setInterval(checkDev, 10_000);
    announceRefresh();
    prepImported();
  };
  const onError = (err) => {
    server.off('listening', onListening); // 실패한 시도의 "뜨면 할 일" 은 버린다 (안 그러면 다음 포트에서 두 번 돈다)
    if (err.code !== 'EADDRINUSE' || left <= 0) throw err;
    console.log(`포트 ${port} 은 이미 쓰는 중 — ${port + 1} 로 띄웁니다`);
    listen(port + 1, left - 1);
  };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(port, LISTEN);
}
listen(WANT_PORT);
if (!HUB) runRelay(); // 건물에 연결한 PC 면 (hub.json) 건물에 붙는다

process.on('SIGINT', () => {
  for (const ctx of runs) ctx.abort.abort();
  server.close();
  process.exit(0);
});
