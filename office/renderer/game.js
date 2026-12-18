'use strict';
/* Agent Office: each agent is a person. Working, waiting and failed agents
   sit at a desk; idle agents take a break; a new agent arrives by elevator
   and a finished one leaves by it. A click opens a card about the agent,
   with a button to its terminal or app. */

const STATUS_TEXT = { working: 'At work', waiting: 'Needs you', idle: 'On a break', error: 'Hit an error' };
// An agent idle this long gets up from its desk; one gone from the snapshot
// this long goes home. Both ride out a turn boundary or a missed read.
const IDLE_GRACE_MS = 25_000;
const GONE_GRACE_MS = 8_000;
// An agent that is not open in a terminal and has been idle (or failed) this
// long has gone home for the day; it comes back by elevator when it next does
// something. One open in a terminal stays however long it idles.
const HOME_AFTER_MS = 6 * 3_600_000;
// The collector reads some sources a few seconds after others, so agents
// found in the first moments are placed at once instead of arriving.
const SETTLE_MS = 30_000;
const bootAt = performance.now();
const SPEED = 44;

const world = buildWorld();
const [wc, wg] = canvas(world.W * 16, world.H * 16);
const screenEl = document.getElementById('screen');
const sg = screenEl.getContext('2d');
const $ = (id) => document.getElementById(id);

const actors = new Map();
const elevators = ELEVATORS.map((e) => ({ ...e, open: 0, holdUntil: 0 }));
const receptionist = { key: 'npc:reception', look: lookFor('reception-desk-3'), x: world.receptionist.px, y: world.receptionist.py, dir: 'down', pose: 'sit', frame: 0, alpha: 1, npc: true };
world.receptionist.occupant = receptionist.key;
const log = [];
let snap = null;
let firstSync = true;
let background = null;
let bgMinute = -1;
let hover = null;
let flash = null;
// The agent whose card is open, by key.
let selected = null;
const pong = { t: 0 };

// ---------- snapshots ----------

function onSnapshot(s) {
  if (!s) return;
  const now = performance.now();
  snap = s;
  const present = new Set();
  for (const a of s.agents) {
    if (!inOffice(a, s.now)) continue;
    present.add(a.key);
    let act = actors.get(a.key);
    if (!act) {
      act = makeActor(a, now);
      actors.set(a.key, act);
      if (firstSync || now - bootAt < SETTLE_MS) placeNow(act, now);
      else arrive(act, now);
      continue;
    }
    if (act.data.status !== a.status) statusChanged(act, act.data.status, a.status, now);
    act.data = a;
    act.goneSince = 0;
  }
  for (const act of actors.values()) if (!present.has(act.key) && !act.goneSince) act.goneSince = now;
  firstSync = false;
  renderHud();
  renderDialog();
  renderCard();
}

function inOffice(a, now) {
  if (a.status === 'done') return false;
  // A Codex reviewer or helper thread is part of the session that started it.
  if (a.source === 'codex' && a.sub && a.sub !== 'thread') return false;
  // Grok Build's cloud agents run on their own and are not shown.
  if (a.source === 'cursor' && a.sub === 'cloud') return false;
  if (a.status === 'working' || a.status === 'waiting' || a.inOrca) return true;
  return now - (a.lastAt || 0) < HOME_AFTER_MS;
}

function makeActor(a, now) {
  return {
    key: a.key,
    data: a,
    look: lookFor(a.key),
    x: 0,
    y: 0,
    dir: 'down',
    pose: 'stand',
    frame: 0,
    path: [],
    seat: null,
    target: null,
    place: null,
    desk: null,
    alpha: 1,
    fade: 0,
    leaving: false,
    goneSince: 0,
    idleSince: a.status === 'idle' ? -Infinity : now,
    walkT: 0,
    typing: true,
    typeFlip: now + 1500,
    emote: null,
    emoteUntil: 0,
    nextEmote: now + 4000 + Math.random() * 12_000,
    nextWander: now + 25_000 + Math.random() * 50_000,
    phase: Math.random() * 10,
  };
}

const nameOf = (act) => act.data?.name || 'someone';

function statusChanged(act, from, to, now) {
  if (to === 'idle') act.idleSince = now;
  if (to === 'waiting') narrate(`${nameOf(act)} needs you.`, 'wait');
  else if (to === 'error') narrate(`${nameOf(act)} hit an error.`, 'err');
  else if (to === 'working' && from === 'idle') narrate(`${nameOf(act)} went back to work.`);
}

function narrate(text, tone = '') {
  log.unshift({ text, tone, at: new Date() });
  log.length = Math.min(log.length, 6);
  if (!hover) renderDialog();
}

// ---------- where people go ----------

function wantedPlace(act, now) {
  if (act.goneSince && now - act.goneSince > GONE_GRACE_MS) return 'leave';
  const st = act.data.status;
  if (st === 'working' || st === 'waiting' || st === 'error') return 'desk';
  if (act.place === 'desk' && now - act.idleSince < IDLE_GRACE_MS) return 'desk';
  return 'lounge';
}

const seatsOf = (kind) => world.seats.filter((s) => s.kind === kind);
const DESKS = seatsOf('desk');
const OVERFLOW = seatsOf('overflow');
const LOUNGE = seatsOf('lounge');

function deskFor(act) {
  if (act.desk && act.desk.occupant === act.key) return act.desk;
  const order = (list) => {
    const h = hashStr(act.key) % list.length;
    return [...list.slice(h), ...list.slice(0, h)];
  };
  let seat = order(DESKS).find((s) => !s.occupant);
  if (!seat) {
    // Take the desk of someone who is away on a break.
    seat = DESKS.find((s) => {
      const o = actors.get(s.occupant);
      return o && o.place !== 'desk';
    });
    if (seat) {
      const o = actors.get(seat.occupant);
      if (o) o.desk = null;
      seat.occupant = null;
    }
  }
  if (!seat) seat = order(OVERFLOW).find((s) => !s.occupant);
  if (seat) {
    if (act.desk && act.desk !== seat && act.desk.occupant === act.key) act.desk.occupant = null;
    seat.occupant = act.key;
    act.desk = seat;
  }
  return seat;
}

function loungeFor(act, avoid) {
  const free = LOUNGE.filter((s) => !s.occupant && s !== avoid);
  if (!free.length) return null;
  const seat = free[Math.floor(Math.random() * free.length)];
  seat.occupant = act.key;
  return seat;
}

// Lets go of a lounge seat; a desk stays reserved until someone needs it.
function releaseLounge(act) {
  for (const s of [act.seat, act.target]) if (s && s.kind === 'lounge' && s.occupant === act.key) s.occupant = null;
}

function goTo(act, place) {
  let seat = null;
  if (place === 'desk') seat = deskFor(act);
  else if (place === 'lounge') seat = act.seat?.kind === 'lounge' ? act.seat : loungeFor(act);
  releaseLounge(act);
  if (seat && seat.kind === 'lounge') seat.occupant = act.key;
  act.place = place;
  if (!seat) {
    // Nowhere free to sit: stand about in the break room.
    seat = { kind: 'floor', ...freeFloor(35, 5, 54, 27), pose: 'stand', dir: 'down' };
  }
  walkTo(act, seat);
}

function freeFloor(x0, y0, x1, y1) {
  for (let i = 0; i < 60; i++) {
    const tx = x0 + Math.floor(Math.random() * (x1 - x0 + 1));
    const ty = y0 + Math.floor(Math.random() * (y1 - y0 + 1));
    if (!world.blocked[ty * world.W + tx]) return { tx, ty, px: tx * 16 + 8, py: ty * 16 + 13 };
  }
  return { tx: 44, ty: 20, px: 44 * 16 + 8, py: 20 * 16 + 13 };
}

const tileOf = (x, y) => ({ x: Math.max(0, Math.min(world.W - 1, Math.floor(x / 16))), y: Math.max(0, Math.min(world.H - 1, Math.floor(y / 16))) });

function walkTo(act, seat, final) {
  const t = tileOf(act.x, act.y);
  const path = findPath(world, t.x, t.y, seat.tx, seat.ty);
  act.target = seat;
  act.seat = null;
  if (!path) {
    act.x = seat.px;
    act.y = seat.py;
    act.path = [];
    settle(act);
    return;
  }
  act.path = path.slice(1).map((p) => ({ x: p.x * 16 + 8, y: p.y * 16 + 13 }));
  const end = final || { x: seat.px, y: seat.py };
  if (act.path.length) act.path[act.path.length - 1] = end;
  else act.path.push(end);
  act.pose = 'walk';
}

function settle(act) {
  const seat = act.target;
  act.target = null;
  if (!seat) return;
  act.seat = seat;
  act.x = seat.px;
  act.y = seat.py;
  act.pose = seat.pose === 'sit' ? 'sit' : 'stand';
  act.dir = seat.dir;
  act.frame = 0;
}

function placeNow(act, now) {
  const place = wantedPlace(act, now);
  const seat = place === 'desk' ? deskFor(act) : loungeFor(act);
  act.place = place;
  if (!seat) {
    const f = freeFloor(35, 5, 54, 27);
    act.target = { kind: 'floor', ...f, pose: 'stand', dir: 'down' };
  } else act.target = seat;
  settle(act);
}

function arrive(act, now) {
  const e = elevators[hashStr(act.key) % elevators.length];
  act.x = e.cx;
  act.y = 62;
  act.alpha = 0;
  act.fade = 1;
  act.dir = 'down';
  e.holdUntil = now + 1800;
  narrate(`${nameOf(act)} arrived${act.data.status === 'working' ? ' and got to work' : ''}.`);
  goTo(act, wantedPlace(act, now));
}

function leave(act) {
  act.leaving = true;
  act.place = 'leave';
  releaseLounge(act);
  if (act.desk?.occupant === act.key) act.desk.occupant = null;
  act.desk = null;
  const e = elevators[hashStr(act.key) % elevators.length];
  act.exit = e;
  walkTo(act, { tx: e.tx, ty: 4, px: e.cx, py: 62 });
  narrate(`${nameOf(act)} went home.`);
}

function think(now) {
  let walking = 0;
  for (const act of actors.values()) if (act.path.length) walking++;
  for (const act of actors.values()) {
    if (act.leaving) continue;
    const want = wantedPlace(act, now);
    if (want === 'leave') {
      leave(act);
      continue;
    }
    if (want !== act.place) {
      goTo(act, want);
      continue;
    }
    // Someone on a break wanders to another spot now and then.
    if (want === 'lounge' && act.seat && !act.path.length && now > act.nextWander) {
      act.nextWander = now + 30_000 + Math.random() * 60_000;
      if (walking < 3 && Math.random() < 0.45) {
        const next = loungeFor(act, act.seat);
        if (next) {
          releaseLounge(act);
          next.occupant = act.key;
          walkTo(act, next);
          walking++;
        }
      }
    }
  }
}

// ---------- animation ----------

function update(dt, now) {
  for (const act of [...actors.values()]) {
    if (act.fade) {
      act.alpha = Math.max(0, Math.min(1, act.alpha + act.fade * dt * 2.5));
      if (act.alpha >= 1 && act.fade > 0) act.fade = 0;
      if (act.alpha <= 0 && act.fade < 0) {
        actors.delete(act.key);
        if (hover?.actor === act) hover = null;
        if (selected === act.key) select(null);
        continue;
      }
    }
    if (act.path.length) {
      // The doors open as someone leaving walks up to them.
      if (act.leaving && Math.hypot(act.exit.cx - act.x, 62 - act.y) < 40) act.exit.holdUntil = Math.max(act.exit.holdUntil, now + 1500);
      const p = act.path[0];
      const dx = p.x - act.x;
      const dy = p.y - act.y;
      const dist = Math.hypot(dx, dy);
      const step = SPEED * dt;
      if (dist > 0.01) act.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      if (dist <= step) {
        act.x = p.x;
        act.y = p.y;
        act.path.shift();
      } else {
        act.x += (dx / dist) * step;
        act.y += (dy / dist) * step;
      }
      act.pose = 'walk';
      act.walkT += dt;
      act.frame = Math.floor(act.walkT * 7) % 4;
      if (!act.path.length) {
        if (act.leaving) {
          act.fade = -1;
          act.dir = 'up';
          act.pose = 'stand';
          act.exit.holdUntil = now + 1200;
        } else settle(act);
      }
      continue;
    }
    const st = act.data.status;
    const atDesk = act.seat && act.seat === act.desk;
    if (act.pose === 'sit') {
      if (atDesk && st === 'waiting') act.frame = 2;
      else if (atDesk && st === 'working') {
        if (now > act.typeFlip) {
          act.typing = !act.typing;
          act.typeFlip = now + (act.typing ? 1200 + Math.random() * 2600 : 500 + Math.random() * 1400);
        }
        act.frame = act.typing && Math.floor(now / 140 + act.phase) % 2 ? 1 : 0;
      } else act.frame = 0;
    } else if (act.seat?.game === 'pong' && pongLive()) {
      act.frame = Math.floor(now / 220 + (act.seat === world.pong.left ? 0 : 1)) % 2 ? 1 : 0;
      act.pose = 'walk';
    } else {
      act.pose = 'stand';
      act.frame = 0;
    }
    // Emotes while on a break.
    if (act.place === 'lounge' && act.seat && now > act.nextEmote) {
      act.nextEmote = now + 9000 + Math.random() * 16_000;
      const options = ['note', 'coffee', 'zzz', 'heart', 'idea', 'dots0'];
      act.emote = act.seat.emote && Math.random() < 0.6 ? act.seat.emote : options[Math.floor(Math.random() * options.length)];
      act.emoteUntil = now + 2600;
    }
  }
  // Receptionist types now and then.
  receptionist.frame = Math.floor(now / 2400) % 3 === 0 && Math.floor(now / 150) % 2 ? 1 : 0;
  for (const e of elevators) {
    const near = [...actors.values()].some((a) => Math.abs(a.x - e.cx) < 10 && a.y < 72);
    const want = near || now < e.holdUntil ? 1 : 0;
    e.open += Math.sign(want - e.open) * Math.min(Math.abs(want - e.open), dt * 2.2);
  }
}

function pongLive() {
  const l = world.pong.left.occupant;
  const r = world.pong.right.occupant;
  const al = l && actors.get(l);
  const ar = r && actors.get(r);
  return !!(al && ar && al.seat === world.pong.left && ar.seat === world.pong.right && !al.path.length && !ar.path.length);
}

// ---------- drawing ----------

function drawActor(g, act, hot) {
  const img = person(act.look, act.pose, act.dir, act.frame, hot);
  g.globalAlpha = act.alpha;
  if (act.pose !== 'sit') {
    g.globalAlpha = 0.18 * act.alpha;
    rect(g, Math.round(act.x) - 5, Math.round(act.y) - 1, 10, 2, INK);
    g.globalAlpha = act.alpha;
  }
  g.drawImage(img, Math.round(act.x) - MID, Math.round(act.y) - FEET);
  g.globalAlpha = 1;
}

// A desk's screen (or, from behind, its status light) shows what the person
// assigned to it is doing.
function drawDeskScreen(g, d, now) {
  const seat = d.seat;
  const occ = seat.occupant && actors.get(seat.occupant);
  const here = occ && occ.seat === seat;
  const st = occ?.data.status;
  const color = SOURCE_STYLE[occ?.data.source]?.color || '#5fc8cf';
  if (d.variant === 'north') {
    if (!occ) return;
    const blink = Math.floor(now / 500) % 2;
    const led = !here ? '#8a6a3a' : st === 'waiting' ? (blink ? '#ffd84a' : '#7a6a2a') : st === 'error' ? '#ff5a4a' : st === 'working' ? '#5fd38a' : '#5a8a6a';
    rect(g, d.led.x, d.led.y, 2, 1, led);
    return;
  }
  const sc = d.screen;
  if (!occ) {
    rect(g, sc.x, sc.y, sc.w, sc.h, '#262b37');
    rect(g, sc.x + 2, sc.y + 1, 3, 1, '#3a4152');
    return;
  }
  if (!here) {
    rect(g, sc.x, sc.y, sc.w, sc.h, '#11141e');
    const t = now / 1000 + d.seed % 7;
    const bx = Math.floor((Math.sin(t * 1.3) * 0.5 + 0.5) * (sc.w - 2));
    const by = Math.floor((Math.cos(t * 1.7) * 0.5 + 0.5) * (sc.h - 2));
    rect(g, sc.x + bx, sc.y + by, 2, 2, color);
    return;
  }
  if (st === 'error') {
    rect(g, sc.x, sc.y, sc.w, sc.h, '#4a1d26');
    for (let i = 0; i < 4; i++) rect(g, sc.x + 1, sc.y + 1 + i * 2, 4 + ((i * 5 + d.seed) % 9), 1, i === 1 ? '#ff6b5e' : '#c9707a');
    return;
  }
  if (st === 'waiting') {
    rect(g, sc.x, sc.y, sc.w, sc.h, '#262340');
    for (let i = 0; i < 3; i++) rect(g, sc.x + 1, sc.y + 1 + i * 2, 3 + ((i * 7 + d.seed) % 9), 1, '#8f8fb8');
    if (Math.floor(now / 450) % 2) rect(g, sc.x + 2, sc.y + 7, 3, 2, '#ffd84a');
    rect(g, sc.x + 6, sc.y + 8, 7, 1, '#ffd84a');
    return;
  }
  rect(g, sc.x, sc.y, sc.w, sc.h, '#1b2238');
  const scroll = st === 'working' ? Math.floor(now / 260 + (d.seed % 13)) : d.seed % 11;
  for (let i = 0; i < 5; i++) {
    const k = scroll + i;
    const hsh = (k * 2654435761 + d.seed) >>> 0;
    const indent = (hsh >>> 3) % 3;
    const len = 2 + ((hsh >>> 7) % (sc.w - 4 - indent * 2));
    const c = (hsh >>> 11) % 4 === 0 ? color : (hsh >>> 13) % 3 === 0 ? '#8fa0c0' : '#cfd6e6';
    rect(g, sc.x + 1 + indent * 2, sc.y + 1 + i * 2, Math.min(len, sc.w - 2 - indent * 2), 1, st === 'working' ? c : '#4c5878');
  }
}

function drawTv(g, now) {
  const s = world.tv.screen;
  rect(g, s.x, s.y, s.w, s.h, '#132036');
  const c = officeCounts();
  const scan = Math.floor(now / 90) % s.h;
  drawText(g, `WORK ${c.working}`, s.x + 2, s.y + 2, '#5fd38a');
  drawText(g, `NEED ${c.waiting}`, s.x + 2, s.y + 8, '#ffd84a');
  drawText(g, `IDLE ${c.idle}`, s.x + 2, s.y + 14, '#9ab8e8');
  g.globalAlpha = 0.12;
  rect(g, s.x, s.y + scan, s.w, 1, '#ffffff');
  g.globalAlpha = 1;
}

function drawArcades(g, now) {
  world.arcades.forEach((a, i) => {
    rect(g, a.x, a.y, a.w, a.h, '#14162b');
    const t = Math.floor(now / 120);
    for (let k = 0; k < 6; k++) {
      const hsh = ((t + k * 7 + i * 13) * 2654435761) >>> 0;
      rect(g, a.x + (hsh % a.w), a.y + ((hsh >>> 8) % a.h), 1, 1, ['#ff5fa2', '#5fd38a', '#ffd84a', '#5fc8cf'][k % 4]);
    }
    rect(g, a.x + 5 + Math.round(Math.sin(now / 400 + i) * 3), a.y + a.h - 2, 2, 1, '#f4f1ea');
  });
}

function drawElevators(g) {
  for (const e of elevators) {
    const x0 = e.cx - 11;
    const y0 = 28;
    const h = 36;
    rect(g, x0, y0, 22, h, '#2c2a35');
    rect(g, x0 + 2, y0 + h - 6, 18, 6, '#5b5764');
    rect(g, x0 + 4, y0 + 2, 14, 1, '#fff1c9');
    const gap = Math.round(11 * e.open);
    const doorW = 11 - gap;
    if (doorW > 0) {
      rect(g, x0, y0, doorW, h, '#c3cad3');
      rect(g, x0 + 22 - doorW, y0, doorW, h, '#c3cad3');
      rect(g, x0 + 1, y0, 1, h, '#dde3ea');
      rect(g, x0 + 22 - doorW + 1, y0, 1, h, '#dde3ea');
      rect(g, x0 + doorW - 1, y0, 1, h, '#8f98a3');
      rect(g, x0 + 22 - doorW, y0, 1, h, '#8f98a3');
    }
  }
}

function drawClock(g, date) {
  const cx = 168;
  const cy = 36;
  rect(g, cx - 6, cy - 8, 13, 17, INK);
  rect(g, cx - 8, cy - 6, 17, 13, INK);
  rect(g, cx - 7, cy - 7, 15, 15, INK);
  rect(g, cx - 5, cy - 7, 11, 15, '#f4f1ea');
  rect(g, cx - 7, cy - 5, 15, 11, '#f4f1ea');
  rect(g, cx - 6, cy - 6, 13, 13, '#f4f1ea');
  for (let i = 0; i < 12; i += 3) {
    const a = (i / 12) * Math.PI * 2;
    rect(g, Math.round(cx + Math.sin(a) * 6), Math.round(cy - Math.cos(a) * 6), 1, 1, '#8a8f9e');
  }
  const hand = (frac, len, color) => {
    const a = frac * Math.PI * 2;
    for (let k = 0; k <= len; k++) rect(g, Math.round(cx + Math.sin(a) * k), Math.round(cy - Math.cos(a) * k), 1, 1, color);
  };
  hand(((date.getHours() % 12) + date.getMinutes() / 60) / 12, 3, INK);
  hand(date.getMinutes() / 60, 5, INK);
  hand(date.getSeconds() / 60, 5, '#d6574e');
}

function drawPong(g, now) {
  if (!pongLive()) return;
  const l = world.pong.left;
  const r = world.pong.right;
  const period = 1.1;
  const t = (now / 1000) % (period * 2);
  const k = t < period ? t / period : 2 - t / period;
  const x0 = l.px + 8;
  const x1 = r.px - 8;
  const x = x0 + (x1 - x0) * k;
  const y = world.pong.y + 8 - Math.sin(k * Math.PI) * 10;
  rect(g, Math.round(x), Math.round(y), 2, 2, '#f8f4e8');
}

function drawLaptops(list) {
  for (const s of OVERFLOW) {
    const occ = s.occupant && actors.get(s.occupant);
    if (!occ || occ.seat !== s) continue;
    if (s.dir === 'down') {
      list.push({ sortY: 17 * 16 + 1, draw: (g) => {
        rect(g, s.px - 5, 15 * 16 - 3, 10, 7, '#9aa3ae');
        rect(g, s.px - 5, 15 * 16 - 3, 10, 1, '#c3cad3');
      } });
    } else {
      list.push({ sortY: s.py - 1, draw: (g) => {
        rect(g, s.px - 5, s.py - 22, 10, 7, '#2f3441');
        rect(g, s.px - 4, s.py - 21, 8, 5, SOURCE_STYLE[occ.data.source]?.color || '#5fc8cf');
      } });
    }
  }
}

function render(now) {
  const date = new Date();
  const minute = date.getHours() * 60 + date.getMinutes();
  if (!background || minute !== bgMinute) {
    background = paintBackground(world, date);
    bgMinute = minute;
  }
  wg.drawImage(background, 0, 0);
  drawElevators(wg);
  drawClock(wg, date);
  const list = world.items.map((it) => it);
  for (const act of actors.values()) list.push({ sortY: act.y, actor: act });
  list.push({ sortY: receptionist.y, actor: receptionist });
  drawLaptops(list);
  list.push({ sortY: world.pong.y + 14, draw: (g) => drawPong(g, now) });
  list.sort((a, b) => a.sortY - b.sortY);
  const hot = new Set([hover?.actor?.key, selected, flash && now < flash.until ? flash.key : null]);
  for (const it of list) {
    if (it.actor) drawActor(wg, it.actor, hot.has(it.actor.key));
    else if (it.draw) it.draw(wg);
    else {
      wg.drawImage(it.img, it.x, it.y);
      if (it.desk) drawDeskScreen(wg, it.desk, now);
    }
  }
  drawTv(wg, now);
  drawArcades(wg, now);

  sg.fillStyle = '#15131b';
  sg.fillRect(0, 0, screenEl.width, screenEl.height);
  const c = view.clip;
  sg.save();
  sg.beginPath();
  sg.rect(c.x, c.y, c.w, c.h);
  sg.clip();
  blitWorld();
  sg.restore();
  sg.imageSmoothingEnabled = false;
  drawOverlays(now);
  drawNames();
}

// ---------- fitting the floor to the window ----------
// The whole floor always shows, scaled to fit between the top bar and the
// dialog. A fractional scale goes through a whole-number copy first and is
// then smoothed down, so pixels stay even. Chips and balloons are drawn on
// the screen at a whole-number scale of at least 2 CSS pixels, so they stay
// readable in a small window.

const TOP_BAR = 52;
const DIALOG_H = 136;
const GAP = 10;
const BOTTOM = 12;
const SIDE = 12;
const view = { z: 1, os: 2, dpr: 1, ox: 0, oy: 0 };
// The outer wall is cut to a thin frame.
const CROP = 12;
const shown = { x: CROP, y: CROP, w: wc.width - CROP * 2, h: wc.height - CROP * 2 };
let sharp = null;
let sharpG = null;
let showNames = false;

function layout() {
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  screenEl.width = Math.round(w * dpr);
  screenEl.height = Math.round(h * dpr);
  screenEl.style.width = `${w}px`;
  screenEl.style.height = `${h}px`;
  const aw = w - SIDE * 2;
  const ah = Math.max(100, h - TOP_BAR - DIALOG_H - GAP - BOTTOM);
  const z = Math.min(aw / shown.w, ah / shown.h) * dpr;
  view.z = z;
  view.dpr = dpr;
  view.os = Math.max(Math.ceil(z - 0.05), 2 * dpr);
  const ww = (shown.w * z) / dpr;
  const wh = (shown.h * z) / dpr;
  const left = (w - ww) / 2;
  const top = TOP_BAR + (ah - wh) / 2;
  view.ox = Math.round(left * dpr - shown.x * z);
  view.oy = Math.round(top * dpr - shown.y * z);
  view.clip = { x: Math.round(left * dpr), y: Math.round(top * dpr), w: Math.round(ww * dpr), h: Math.round(wh * dpr) };
  const dlg = $('dialog');
  dlg.style.left = `${Math.round(left)}px`;
  dlg.style.width = `${Math.round(ww)}px`;
  dlg.style.top = `${Math.round(top + wh + GAP)}px`;
  dlg.style.height = `${DIALOG_H}px`;
  view.css = { left, top, w: ww, h: wh };
  placeCard();
}

function blitWorld() {
  const { z, ox, oy } = view;
  const w = Math.round(wc.width * z);
  const h = Math.round(wc.height * z);
  const k = Math.max(1, Math.floor(z));
  if (Math.abs(z - k) < 0.01) {
    sg.imageSmoothingEnabled = false;
    sg.drawImage(wc, ox, oy, w, h);
    return;
  }
  if (!sharp || sharp.width !== wc.width * k) [sharp, sharpG] = canvas(wc.width * k, wc.height * k);
  sharpG.imageSmoothingEnabled = false;
  sharpG.drawImage(wc, 0, 0, sharp.width, sharp.height);
  sg.imageSmoothingEnabled = true;
  sg.imageSmoothingQuality = 'high';
  sg.drawImage(sharp, ox, oy, w, h);
}

const worldToScreen = (x, y) => ({ x: view.ox + x * view.z, y: view.oy + y * view.z });
const toWorld = (e) => ({ x: (e.clientX * view.dpr - view.ox) / view.z, y: (e.clientY * view.dpr - view.oy) / view.z });

function drawScaled(img, x, y) {
  const k = view.os / (img.unit || 1);
  sg.drawImage(img, Math.round(x), Math.round(y), Math.round(img.width * k), Math.round(img.height * k));
}

// A chip for the app and a balloon for the status, above each head.
function drawOverlays(now) {
  const os = view.os;
  const list = [...actors.values()].filter((a) => a.alpha > 0.5).sort((a, b) => a.y - b.y);
  for (const act of list) {
    const p = worldToScreen(act.x, act.y - 21);
    const st = act.data.status;
    const atDesk = act.seat && act.seat === act.desk;
    sg.globalAlpha = act.alpha;
    drawScaled(badge(act.data.source), p.x - 15 * os, p.y - 11 * os);
    let b = null;
    let lift = 0;
    if (st === 'waiting') {
      b = balloon('alert');
      lift = Math.round(Math.abs(Math.sin(now / 180)) * 3);
    } else if (st === 'error') b = balloon('error');
    else if (st === 'working' && (atDesk || act.path.length)) b = balloon(`dots${Math.floor(now / 300) % 3}`, SOURCE_STYLE[act.data.source]?.color);
    else if (act.emote && now < act.emoteUntil) b = balloon(act.emote);
    if (b) drawScaled(b, p.x + os, p.y - (14 + lift) * os);
    sg.globalAlpha = 1;
  }
}

// Name tags are drawn on the screen at a fixed size.
function nameTag(text, color, x, y) {
  const d = view.dpr;
  sg.font = `600 ${16 * d}px Pixelify, monospace`;
  const w = Math.ceil(sg.measureText(text).width) + 14 * d;
  const h = 24 * d;
  const left = Math.round(Math.max(4 * d, Math.min(screenEl.width - w - 4 * d, x - w / 2)));
  const top = Math.round(y - h);
  sg.fillStyle = '#2a2232';
  sg.fillRect(left, top, w, h);
  sg.fillStyle = '#3b3346';
  sg.fillRect(left + 2 * d, top + 2 * d, w - 4 * d, h - 4 * d);
  sg.fillStyle = color;
  sg.textBaseline = 'middle';
  sg.fillText(text, left + 7 * d, top + h / 2 + d);
}

function drawNames() {
  const list = showNames ? [...actors.values()] : [hover?.actor, actors.get(selected)].filter((a, i, all) => a && actors.has(a.key) && all.indexOf(a) === i);
  for (const act of list.sort((a, b) => a.y - b.y)) {
    if (act.alpha < 0.5) continue;
    const p = worldToScreen(act.x, act.y - 21);
    nameTag(act.data.name, SOURCE_STYLE[act.data.source]?.color || '#f4f1ea', p.x, p.y - 15 * view.os);
  }
}

// ---------- input ----------

function hitTest(p) {
  let best = null;
  for (const act of [...actors.values(), receptionist]) {
    if (act.alpha < 0.5) continue;
    const x = act.x;
    const y = act.y;
    if (p.x >= x - 7 && p.x <= x + 7 && p.y >= y - 22 && p.y <= y - (act.pose === 'sit' ? 6 : 0)) {
      if (!best || act.y > best.y) best = act;
    }
  }
  if (best) return best.npc ? { npc: best } : { actor: best };
  for (const h of world.hotspots) if (p.x >= h.x && p.x < h.x + h.w && p.y >= h.y && p.y < h.y + h.h) return { spot: h };
  return null;
}

function setHover(hit) {
  const same = (hit?.actor && hit.actor === hover?.actor) || (hit?.spot && hit.spot === hover?.spot) || (hit?.npc && hover?.npc) || (!hit && !hover);
  if (same) return;
  hover = hit;
  renderDialog();
}

screenEl.addEventListener('mousemove', (e) => {
  const hit = hitTest(toWorld(e));
  setHover(hit);
  screenEl.style.cursor = hit?.actor ? 'pointer' : 'default';
});
screenEl.addEventListener('mouseleave', () => setHover(null));
screenEl.addEventListener('click', (e) => {
  const hit = hitTest(toWorld(e));
  select(hit?.actor || null);
});
window.addEventListener('keydown', (e) => {
  // A focused button already acts on Enter.
  if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
  if (e.key === 'n' || e.key === 'N') showNames = !showNames;
  else if (e.key === 'Escape') select(null);
  else if (e.key === 'Enter' && selected && !$('card-open').disabled) openActor(actors.get(selected));
  else if (e.key === 'Tab') {
    e.preventDefault();
    nextWaiting();
  }
});
$('card-close').addEventListener('click', () => select(null));
$('card-open').addEventListener('click', () => selected && actors.has(selected) && openActor(actors.get(selected)));

// Each press points at the next agent that needs you.
let waitIndex = -1;
function nextWaiting() {
  const list = [...actors.values()].filter((a) => a.data.status === 'waiting' && !a.leaving).sort((a, b) => a.x - b.x || a.y - b.y);
  if (!list.length) return;
  waitIndex = (waitIndex + 1) % list.length;
  const act = list[waitIndex];
  flash = { key: act.key, until: performance.now() + 2500 };
  hover = { actor: act };
  renderDialog();
  select(act);
}
$('c-wait').addEventListener('click', nextWaiting);

async function openActor(act) {
  if (!act) return;
  flash = { key: act.key, until: performance.now() + 1500 };
  setCardNote(act.key, 'Opening…');
  const r = await window.office.open(act.key);
  setCardNote(act.key, r?.ok ? `Opened in ${r.where}.` : r?.error || 'Could not open it.');
}

// ---------- the card ----------

let cardLeft = false;
let cardNote = { key: '', text: '' };
let cardHtml = '';

function select(act) {
  const key = act?.key || null;
  if (key !== selected) cardNote = { key: '', text: '' };
  selected = key;
  // The card covers the half of the floor the agent is not in.
  if (act && view.css) cardLeft = worldToScreen(act.x, act.y).x / view.dpr > view.css.left + view.css.w / 2;
  placeCard();
  renderCard();
}

function placeCard() {
  const r = view.css;
  if (!r) return;
  const card = $('card');
  const pad = 12;
  const w = Math.round(Math.min(560, Math.max(340, r.w * 0.42), r.w - pad * 2));
  card.style.width = `${w}px`;
  card.style.left = `${Math.round(cardLeft ? r.left + pad : r.left + r.w - w - pad)}px`;
  card.style.top = `${Math.round(r.top + pad)}px`;
  card.style.maxHeight = `${Math.round(r.h - pad * 2)}px`;
}

function setCardNote(key, text) {
  cardNote = { key, text };
  if (key === selected) $('card-note').textContent = text;
}

const EFFORT_TEXT = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
// claude-opus-5-5 reads "Claude Opus 5.5"; gpt-6.3-astra reads "GPT-6.3 Astra".
function modelName(m) {
  if (!m) return '';
  const c = m.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?=$|[-[])/);
  if (c) return `Claude ${cap(c[1])} ${c[2]}${c[3] ? `.${c[3]}` : ''}${m.includes('[1m]') ? ' (1M)' : ''}`;
  const g = m.match(/^gpt-([\d.]+)(?:-(.+))?$/);
  if (g) return `GPT-${g[1]}${g[2] ? ` ${g[2].split('-').map(cap).join(' ')}` : ''}`;
  return m;
}

function renderCard() {
  const card = $('card');
  const act = selected && actors.get(selected);
  if (!act) {
    card.hidden = true;
    cardHtml = '';
    return;
  }
  const a = act.data;
  const st = SOURCE_STYLE[a.source] || SOURCE_STYLE.claude;
  const facts = [];
  const fact = (k, v) => v && facts.push(`<dt>${k}</dt><dd title="${esc(v)}">${esc(v)}</dd>`);
  fact('Model', modelName(a.model));
  fact('Effort', EFFORT_TEXT[a.effort] || a.effort);
  fact('Project', [a.project, a.branch].filter(Boolean).join(' · '));
  fact('Started', a.firstAt ? ago(a.firstAt) : '');
  fact('Last active', ago(a.lastAt));
  const story = [];
  const add = (label, text) => text && story.push(`<h4>${label}</h4><p>${esc(text)}</p>`);
  if (a.source === 'grok') {
    add('Role', clip(a.about, 240));
    if (a.title && a.title !== a.about) add('Topic', clip(a.title, 160));
  } else add('Working on', clip(a.title, 160));
  if (a.status === 'working') add('Doing now', clip(a.lastTool, 140));
  const status = act.leaving ? 'Leaving' : STATUS_TEXT[a.status] || a.status;
  const html = [a.key, a.name, a.source, status, a.openIn, facts.join(''), story.join('')].join('\u0000');
  if (html === cardHtml && !card.hidden) return;
  if (!cardHtml.startsWith(`${a.key}\u0000`)) {
    const img = badge(a.source);
    const cv = $('card-badge');
    cv.width = img.width;
    cv.height = img.height;
    cv.getContext('2d').drawImage(img, 0, 0);
  }
  cardHtml = html;
  $('card-name').textContent = a.name;
  $('card-name').style.color = st.color;
  $('card-sub').innerHTML = `<span>${esc(st.label)}</span><span class="st st-${act.leaving ? 'done' : a.status}">${esc(status)}</span>`;
  $('card-facts').innerHTML = facts.join('');
  $('card-story').innerHTML = story.join('') || '<p>Nothing to show yet.</p>';
  const btn = $('card-open');
  btn.disabled = !a.openIn;
  btn.textContent = a.openIn === 'Orca' ? '▶ Open in Orca' : a.openIn ? `▶ Open ${a.openIn}` : 'Not in Orca';
  $('card-note').textContent = cardNote.key === a.key ? cardNote.text : a.openIn ? 'or press Enter' : 'Not open in an Orca terminal.';
  card.hidden = false;
}

// ---------- top bar and dialog ----------

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
function plain(s) {
  return String(s || '').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim();
}
function ago(t) {
  if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
function clip(s, n) {
  s = plain(s);
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function officeCounts() {
  const c = { working: 0, waiting: 0, idle: 0 };
  for (const act of actors.values()) if (!act.leaving && c[act.data.status] != null) c[act.data.status]++;
  return c;
}

function renderHud() {
  const c = officeCounts();
  $('n-work').textContent = c.working;
  $('n-wait').textContent = c.waiting;
  $('n-idle').textContent = c.idle;
  $('c-wait').classList.toggle('hot', c.waiting > 0);
}

let typeTimer = null;
let dialogKey = '';
function typewrite(el, text) {
  clearInterval(typeTimer);
  let i = 0;
  el.textContent = '';
  typeTimer = setInterval(() => {
    i = Math.min(text.length, i + 3);
    el.textContent = text.slice(0, i);
    if (i >= text.length) clearInterval(typeTimer);
  }, 16);
}

function setHint(text) {
  $('dlg-hint').textContent = text;
}

function renderDialog() {
  const head = $('dlg-head');
  const body = $('dlg-body');
  let key;
  let bodyText;
  let hint = '';
  if (hover?.actor) {
    const a = hover.actor.data;
    const st = SOURCE_STYLE[a.source] || SOURCE_STYLE.claude;
    key = `a:${a.key}:${a.status}:${a.title}:${a.lastTool}`;
    head.innerHTML = `<span class="nm" style="color:${st.color}">${esc(a.name)}</span><span class="src">${esc(st.label)}</span><span class="st st-${a.status}">${esc(STATUS_TEXT[a.status] || a.status)}</span><span class="ago">${esc(ago(a.lastAt))}</span>`;
    const title = clip(a.title, 70);
    if (a.status === 'waiting') bodyText = `${title ? `"${title}" ` : ''}Waiting on your reply.`;
    else if (a.status === 'working') bodyText = `${title ? `Working on "${title}". ` : ''}${clip(a.lastTool, 140)}`;
    else if (a.status === 'error') bodyText = `${title ? `"${title}" ` : ''}Stopped with an error.`;
    else bodyText = `${title ? `Last on "${title}". ` : ''}On a break since ${ago(a.lastAt) || 'a while'}.`;
    hint = 'Click for details';
  } else if (hover?.npc) {
    key = 'npc';
    head.innerHTML = '<span class="nm">Receptionist</span>';
    bodyText = 'Welcome to the 42nd floor. Your agents check in with me on the way in, and wave on the way out.';
  } else if (hover?.spot) {
    key = `s:${hover.spot.name}:${hover.spot.text}`;
    head.innerHTML = `<span class="nm">${esc(hover.spot.name)}</span>`;
    bodyText = hover.spot.text;
  } else {
    const c = officeCounts();
    key = `n:${log[0]?.text || ''}:${c.working}:${c.waiting}:${c.idle}`;
    head.innerHTML = '<span class="nm">Agent Office</span><span class="src">42nd floor</span>';
    const recent = log.slice(0, 2).map((l) => `${l.at.toTimeString().slice(0, 5)}  ${l.text}`).join('\n');
    bodyText = recent || (snap ? `${c.working} at work, ${c.waiting} waiting on you, ${c.idle} on a break. Point at someone to see what they are doing.` : 'Opening the office…');
    hint = snap ? 'Click a person for details · N names · Tab next to need you' : '';
  }
  if (key === dialogKey) return;
  dialogKey = key;
  typewrite(body, bodyText);
  setHint(hint);
}

// ---------- loop ----------

let last = performance.now();
let nextThink = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (now > nextThink) {
    think(now);
    nextThink = now + 250;
  }
  update(dt, now);
  render(now);
  const t = new Date();
  $('clock').textContent = t.toTimeString().slice(0, 5);
  requestAnimationFrame(frame);
}

window.addEventListener('resize', layout);
layout();
renderDialog();
window.office.onSnapshot(onSnapshot);
window.office.latest().then((s) => s && !snap && onSnapshot(s));
requestAnimationFrame(frame);
