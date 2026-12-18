'use strict';
/* The 42nd floor: a 56×30 tile map. West: elevator lobby, a glass meeting
   room and a reading nook. Middle: the open office, six pods of four desks.
   East: the break room with a kitchen, dining tables, a TV lounge and games.

   buildWorld() returns what the game needs: a baked background, drawables
   sorted by their base line, seats with their pose, the walkable grid and
   the things a person can examine. */

const MAP_W = 56;
const MAP_H = 30;
const ELEVATORS = [
  { cx: 56, tx: 3 },
  { cx: 120, tx: 7 },
];

function buildWorld() {
  const W = MAP_W;
  const H = MAP_H;
  const floor = Array.from({ length: H }, () => new Array(W).fill('office'));
  const blocked = new Uint8Array(W * H);
  const items = [];
  const seats = [];
  const hotspots = [];
  const screens = [];
  const rugs = [];

  const block = (tx, ty, w = 1, h = 1) => {
    for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) if (x >= 0 && y >= 0 && x < W && y < H) blocked[y * W + x] = 1;
  };
  const zone = (x0, y0, x1, y1, type) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) floor[y][x] = type;
  };
  const put = (img, x, y, sortY, extra = {}) => {
    const it = { img, x, y, sortY, ...extra };
    items.push(it);
    return it;
  };
  const hot = (x, y, w, h, name, text) => hotspots.push({ x, y, w, h, name, text });
  const addSeat = (s) => {
    const seat = { occupant: null, ...s };
    seats.push(seat);
    return seat;
  };
  const stand = (tx, ty, dir, extra = {}) => addSeat({ kind: 'lounge', tx, ty, px: tx * 16 + 8, py: ty * 16 + 13, pose: 'stand', dir, ...extra });

  // ---- walls and floors ----
  block(0, 0, W, 4);
  block(0, 0, 1, H);
  block(W - 1, 0, 1, H);
  block(0, H - 1, W, 1);
  zone(1, 4, 11, 11, 'lobby');
  zone(1, 13, 10, 20, 'meeting');
  zone(35, 4, 54, 28, 'wood');
  zone(35, 4, 46, 6, 'kitchen');

  // ---- lobby ----
  const sign = bake(32, 18, (g) => {
    rect(g, 0, 0, 32, 18, '#c9a24a');
    rect(g, 1, 1, 30, 16, '#2f2838');
    drawText(g, 'AGENT', 6, 3, '#e9c76a');
    drawText(g, 'OFFICE', 5, 10, '#e9c76a');
  });
  hot(72, 22, 32, 18, 'Sign', 'AGENT OFFICE, 42nd floor. Every agent you run comes to work here.');
  for (const e of ELEVATORS) hot(e.cx - 11, 20, 22, 44, 'Elevator', 'Agents arrive by elevator when they start and leave the same way when their session ends.');
  const recW = 64;
  const reception = bake(recW, 34, (g) => {
    g.translate(0, 8);
    paintReception(g, recW);
  });
  put(reception, 32, 9 * 16 - 18, 10 * 16);
  block(2, 9, 4, 1);
  hot(32, 9 * 16 - 18, recW, 34, 'Reception', 'Reception. Visitors sign in here. Nobody has visited since the agents moved in.');
  const receptionist = addSeat({ kind: 'reception', tx: 3, ty: 8, px: 64, py: 8 * 16 + 11, pose: 'sit', dir: 'down' });
  put(bake(14, 16, (g) => paintChair(g, 'down')), 57, 8 * 16 - 4, receptionist.py - 1);
  block(3, 8, 2, 1);
  const lobbyChair = (tx) => {
    const s = addSeat({ kind: 'lounge', tx, ty: 6, px: tx * 16 + 8, py: 6 * 16 + 9, pose: 'sit', dir: 'down' });
    put(bake(16, 24, (g) => paintArmchair(g, 'down', '#8a63c9')), tx * 16, 6 * 16 - 8, 6 * 16 + 1);
    block(tx, 6);
    return s;
  };
  lobbyChair(8);
  lobbyChair(10);
  put(bake(14, 14, (g) => paintCoffeeTable(g, 14)), 9 * 16 + 1, 6 * 16 + 2, 7 * 16);
  block(9, 6);
  for (const [tx, ty, tall] of [[1, 4, true], [11, 4, true], [1, 11, false], [10, 11, false]]) plant(tx, ty, tall);

  // ---- meeting room (glass) ----
  const glassH = bake(16, 20, (g) => {
    rect(g, 0, 0, 16, 2, '#8f9aa8');
    g.globalAlpha = 0.35;
    rect(g, 0, 2, 16, 15, '#bfe3f2');
    g.globalAlpha = 0.6;
    rect(g, 3, 4, 1, 10, '#ffffff');
    rect(g, 5, 4, 1, 6, '#ffffff');
    g.globalAlpha = 1;
    rect(g, 0, 17, 16, 3, '#8f9aa8');
  });
  const glassV = bake(4, 32, (g) => {
    rect(g, 0, 0, 4, 32, '#8f9aa8');
    g.globalAlpha = 0.5;
    rect(g, 1, 2, 2, 28, '#bfe3f2');
    g.globalAlpha = 1;
  });
  for (let x = 1; x <= 10; x++) {
    if (x !== 8) {
      put(glassH, x * 16, 12 * 16 - 6, 12 * 16 + 13);
      block(x, 12);
    }
    put(glassH, x * 16, 21 * 16 - 6, 21 * 16 + 13);
    block(x, 21);
  }
  for (let y = 12; y <= 21; y++) {
    put(glassV, 11 * 16 + 6, y * 16 - 16, y * 16 + 14);
    block(11, y);
  }
  put(bake(4, 20, (g) => rect(g, 0, 0, 4, 20, '#8f9aa8')), 8 * 16 - 2, 12 * 16 - 6, 12 * 16 + 13);
  put(bake(4, 20, (g) => rect(g, 0, 0, 4, 20, '#8f9aa8')), 9 * 16 - 2, 12 * 16 - 6, 12 * 16 + 13);
  const table = bake(96, 32, (g) => paintMeetingTable(g, 96, 30));
  put(table, 3 * 16, 15 * 16 - 4, 17 * 16);
  block(3, 15, 6, 2);
  hot(3 * 16, 15 * 16 - 4, 96, 32, 'Meeting room', 'The meeting room. When every desk is taken, agents bring a laptop in here.');
  for (let x = 3; x <= 8; x++) {
    const n = addSeat({ kind: 'overflow', tx: x, ty: 14, px: x * 16 + 8, py: 14 * 16 + 11, pose: 'sit', dir: 'down' });
    n.chair = put(bake(14, 16, (g) => paintChair(g, 'down')), x * 16 + 1, 14 * 16 - 4, n.py - 1);
    const s = addSeat({ kind: 'overflow', tx: x, ty: 17, px: x * 16 + 8, py: 17 * 16 + 9, pose: 'sit', dir: 'up' });
    s.chair = put(bake(14, 16, (g) => paintChair(g, 'up')), x * 16 + 1, s.py - 7, s.py + 1);
    block(x, 14);
    block(x, 17);
  }
  plant(1, 13, true);
  plant(10, 20, false);

  // ---- reading nook ----
  for (const tx of [1, 3]) {
    put(bake(32, 32, (g) => paintBookshelf(g, 32, tx * 13)), tx * 16, 22 * 16 - 16, 23 * 16);
    block(tx, 22, 2, 1);
    hot(tx * 16, 22 * 16 - 16, 32, 32, 'Bookshelf', 'Engineering books, a few novels, and a binder labelled "RUNBOOKS (OLD)".');
    stand(tx + 1, 23, 'up');
  }
  put(bake(24, 28, paintPrinter), 6 * 16 + 4, 22 * 16 - 12, 23 * 16);
  block(6, 22, 2, 1);
  hot(6 * 16 + 4, 22 * 16 - 12, 24, 28, 'Printer', 'The printer. It is out of toner, as it has always been.');
  for (const tx of [9, 10]) {
    put(bake(14, 22, paintFiling), tx * 16 + 1, 22 * 16 - 6, 23 * 16);
    block(tx, 22);
  }
  sofa(2, 25, 3, 'down', '#57a773');
  put(bake(32, 14, (g) => paintCoffeeTable(g, 32)), 2 * 16 + 8, 27 * 16, 28 * 16);
  block(2, 27, 3, 1);
  cooler(7, 25);
  plant(10, 28, true);

  // ---- open office: six pods of four desks ----
  const desks = [];
  for (const y0 of [6, 14]) {
    for (const x0 of [14, 21, 28]) {
      for (const side of [0, 2]) {
        const cx = (x0 + side + 1) * 16;
        // North desk: the worker sits above it, facing down.
        const nd = { variant: 'north', x: (x0 + side) * 16, y: (y0 + 1) * 16, seed: hashStr(`${x0},${y0},${side},n`) };
        nd.item = put(bake(32, 34, (g) => paintDesk(g, 'north', nd.seed)), nd.x, nd.y - DESK_RISE, (y0 + 2) * 16, { desk: nd });
        nd.seat = addSeat({ kind: 'desk', tx: x0 + side, ty: y0, px: cx, py: y0 * 16 + 11, pose: 'sit', dir: 'down', desk: nd });
        nd.seat.chair = put(bake(14, 16, (g) => paintChair(g, 'down')), cx - 7, y0 * 16 - 4, nd.seat.py - 1);
        nd.led = { x: cx - 1, y: y0 * 16 + 16 - DESK_RISE + 8 };
        // South desk: the worker sits below it, facing up at the screen.
        const sd = { variant: 'south', x: (x0 + side) * 16, y: (y0 + 2) * 16, seed: hashStr(`${x0},${y0},${side},s`) };
        sd.item = put(bake(32, 34, (g) => paintDesk(g, 'south', sd.seed)), sd.x, sd.y - DESK_RISE, (y0 + 3) * 16, { desk: sd });
        sd.seat = addSeat({ kind: 'desk', tx: x0 + side, ty: y0 + 3, px: cx, py: (y0 + 3) * 16 + 3, pose: 'sit', dir: 'up', desk: sd });
        sd.seat.chair = put(bake(14, 16, (g) => paintChair(g, 'up')), cx - 7, sd.seat.py - 7, sd.seat.py + 1);
        sd.screen = { x: sd.x + 9, y: sd.y - DESK_RISE + 2, w: 15, h: 10 };
        desks.push(nd, sd);
        screens.push(sd);
      }
      block(x0, y0, 4, 4);
    }
  }
  for (const tx of [19, 26, 33]) plant(tx, 4, tx % 2 === 0);
  // Collaboration corner.
  for (const tx of [13, 24]) {
    put(bake(32, 30, (g) => paintWhiteboard(g, tx)), tx * 16, 20 * 16 - 16, 21 * 16);
    block(tx, 20, 2, 1);
    hot(tx * 16, 20 * 16 - 16, 32, 30, 'Whiteboard', tx === 13 ? 'An architecture diagram. Three boxes are labelled "TODO".' : 'A sprint board. Someone has drawn a small cat in the Done column.');
    stand(tx, 21, 'up');
  }
  sofa(15, 23, 3, 'down', '#d6574e');
  put(bake(32, 14, (g) => paintCoffeeTable(g, 32)), 15 * 16 + 8, 25 * 16 - 2, 26 * 16);
  block(15, 25, 3, 1);
  sofa(15, 27, 3, 'up', '#d6574e');
  put(bake(32, 24, paintHighTable), 22 * 16, 24 * 16 - 12, 25 * 16);
  block(22, 24, 2, 1);
  stand(21, 24, 'right');
  stand(24, 24, 'left');
  stand(22, 25, 'up');
  stand(23, 25, 'up');
  put(bake(24, 28, paintPrinter), 29 * 16 + 4, 20 * 16 - 12, 21 * 16);
  block(29, 20, 2, 1);
  hot(29 * 16 + 4, 20 * 16 - 12, 24, 28, 'Printer', 'Another printer. It only prints the first page.');
  for (const tx of [31, 32]) {
    put(bake(14, 22, paintFiling), tx * 16 + 1, 20 * 16 - 6, 21 * 16);
    block(tx, 20);
  }
  cooler(27, 20);
  for (const [tx, ty] of [[12, 28], [20, 28], [33, 28], [33, 12], [12, 12]]) plant(tx, ty, ty === 28);
  // Planters along the break room's edge, with gaps to walk through.
  for (const ty of [5, 6, 7, 15, 16, 17, 25, 26]) plant(34, ty, false);

  // ---- break room ----
  const counterTop = [{ kind: 'coffee', x: 4 }, { kind: 'sink', x: 33 }, { kind: 'microwave', x: 64 }, { kind: 'toaster', x: 98 }, { kind: 'fruit', x: 114 }];
  put(bake(128, 40, (g) => {
    g.translate(0, 12);
    paintCounter(g, 128, counterTop);
  }), 36 * 16, 4 * 16 - 20, 5 * 16);
  block(36, 4, 8, 1);
  hot(36 * 16, 4 * 16 - 20, 16, 30, 'Coffee machine', 'The coffee machine. It makes one kind of coffee, and makes it loudly.');
  hot(36 * 16 + 60, 4 * 16 - 20, 20, 30, 'Microwave', 'Someone microwaved fish in here once. The office remembers.');
  stand(36, 5, 'up', { emote: 'coffee' });
  stand(38, 5, 'up');
  stand(40, 5, 'up');
  stand(42, 5, 'up', { emote: 'coffee' });
  put(bake(16, 36, paintFridge), 45 * 16, 4 * 16 - 20, 5 * 16);
  block(45, 4);
  hot(45 * 16, 4 * 16 - 20, 16, 36, 'Fridge', 'A fridge full of labelled lunches and one unlabelled yogurt nobody will touch.');
  for (const [tx, body] of [[47, '#c9443d'], [48, '#3d6fc9']]) {
    put(bake(16, 36, (g) => paintVending(g, body, tx)), tx * 16, 4 * 16 - 20, 5 * 16);
    block(tx, 4);
    hot(tx * 16, 4 * 16 - 20, 16, 36, 'Vending machine', tx === 47 ? 'Chips, pretzels, and a granola bar that has been here since launch.' : 'Sparkling water in eleven flavours that all taste like sparkling water.');
    stand(tx, 5, 'up');
  }
  cooler(50, 4, 5);
  plant(53, 4, true);
  stand(52, 5, 'up', { emote: 'idea' });
  hot(13 * 16, 18, 16 * 40, 44, 'Window', 'Midtown Manhattan, forty-two floors down. The view follows the time of day.');
  // Dining tables.
  for (const x0 of [37, 42]) {
    put(bake(48, 20, (g) => paintDiningTable(g, 48)), x0 * 16, 8 * 16 - 8, 9 * 16);
    block(x0, 8, 3, 1);
    for (let x = x0; x < x0 + 3; x++) {
      const n = addSeat({ kind: 'lounge', tx: x, ty: 7, px: x * 16 + 8, py: 7 * 16 + 11, pose: 'sit', dir: 'down', emote: 'heart' });
      n.chair = put(bake(14, 16, (g) => paintWoodChair(g, 'down')), x * 16 + 1, 7 * 16 - 2, n.py - 1);
      const s = addSeat({ kind: 'lounge', tx: x, ty: 9, px: x * 16 + 8, py: 9 * 16 + 9, pose: 'sit', dir: 'up' });
      s.chair = put(bake(14, 16, (g) => paintWoodChair(g, 'up')), x * 16 + 1, s.py - 6, s.py + 1);
      block(x, 7);
      block(x, 9);
    }
  }
  // TV lounge.
  const tv = { x: 40 * 16 + 4, y: 12 * 16 - 26 };
  put(bake(40, 37, paintTvStand), tv.x, tv.y, 13 * 16);
  block(40, 12, 3, 1);
  tv.screen = { x: tv.x + 2, y: tv.y + 2, w: 36, h: 20 };
  hot(tv.x, tv.y, 40, 37, 'TV', 'The break room TV. It shows the office numbers, which is not the most relaxing channel.');
  paintRugLater(37, 13, 9, 5, '#8a63c9', '#6a4a9a');
  sofa(38, 16, 3, 'up', '#3d6fc9');
  sofa(42, 16, 3, 'up', '#3d6fc9');
  // A second sofa corner.
  paintRugLater(47, 13, 5, 6, '#e3b341', '#b78a22');
  sofa(47, 14, 3, 'down', '#e07a3a');
  put(bake(32, 14, (g) => paintCoffeeTable(g, 32)), 47 * 16 + 8, 16 * 16 - 2, 17 * 16);
  block(47, 16, 3, 1);
  for (const tx of [47, 49]) sofa(tx, 18, 1, 'up', '#e07a3a');
  // Games.
  const pong = { x: 38 * 16, y: 22 * 16 - 4 };
  put(bake(48, 30, (g) => {
    g.translate(0, 3);
    paintPingPong(g);
  }), pong.x, pong.y - 3, 24 * 16);
  block(38, 22, 3, 2);
  hot(pong.x, pong.y, 48, 28, 'Ping-pong table', 'The ping-pong table. Two agents on a break will play a rally.');
  pong.left = stand(37, 22, 'right', { game: 'pong' });
  pong.right = stand(41, 22, 'left', { game: 'pong' });
  const arcades = [];
  for (const [tx, body] of [[45, '#5a3a9a'], [46, '#2d5d8f']]) {
    put(bake(16, 32, (g) => paintArcade(g, body)), tx * 16, 21 * 16 - 16, 22 * 16);
    block(tx, 21);
    arcades.push({ x: tx * 16 + 2, y: 21 * 16 - 10, w: 12, h: 10 });
    hot(tx * 16, 21 * 16 - 16, 16, 32, 'Arcade cabinet', tx === 45 ? 'A space shooter. The high score belongs to "CLAUDE".' : 'A racing game. The high score belongs to "CODEX".');
    stand(tx, 22, 'up', { game: 'arcade' });
  }
  for (const [tx, ty, color] of [[49, 22, '#d6574e'], [51, 22, '#4f7cc9'], [49, 25, '#57a773'], [51, 25, '#e3b341']]) {
    addSeat({ kind: 'lounge', tx, ty, px: tx * 16 + 8, py: ty * 16 + 12, pose: 'sit', dir: 'down', emote: 'zzz' });
    put(bake(16, 12, (g) => paintBeanbag(g, color)), tx * 16, ty * 16 + 3, ty * 16 + 2);
    block(tx, ty);
  }
  put(bake(32, 32, (g) => paintBookshelf(g, 32, 99)), 52 * 16, 20 * 16 - 16, 21 * 16);
  block(52, 20, 2, 1);
  hot(52 * 16, 20 * 16 - 16, 32, 32, 'Bookshelf', 'Board games with missing pieces and a stack of old hackathon T-shirts.');
  for (const [tx, ty] of [[35, 28], [54, 28], [54, 12], [35, 12], [44, 28]]) plant(tx, ty, ty === 28);

  // ---- helpers that place a piece and its seats ----
  function plant(tx, ty, tall) {
    const h = tall ? 30 : 20;
    put(bake(16, h, (g) => paintPlant(g, tall, tx * 31 + ty)), tx * 16, ty * 16 + 14 - h, ty * 16 + 14);
    block(tx, ty);
    hot(tx * 16 + 2, ty * 16 + 14 - h, 12, h, 'Plant', ['A ficus. Someone waters it. Probably.', 'A snake plant, thriving on neglect.', 'A fern. It has opinions about the air conditioning.'][(tx + ty) % 3]);
  }
  function sofa(tx, ty, n, facing, color) {
    const img = bake(n * 16, 24, (g) => paintSofa(g, n, facing, color));
    if (facing === 'down') {
      put(img, tx * 16, ty * 16 - 8, ty * 16 + 1);
      for (let i = 0; i < n; i++) addSeat({ kind: 'lounge', tx: tx + i, ty, px: (tx + i) * 16 + 8, py: ty * 16 + 9, pose: 'sit', dir: 'down', emote: 'note' });
    } else {
      // Seen from behind: the cushions are behind the sitter, the back in front.
      for (let i = 0; i < n; i++) addSeat({ kind: 'lounge', tx: tx + i, ty, px: (tx + i) * 16 + 8, py: ty * 16 + 8, pose: 'sit', dir: 'up' });
      put(bake(n * 16, 8, (g) => g.drawImage(img, 0, 0)), tx * 16, ty * 16 - 4, ty * 16 - 1);
      put(bake(n * 16, 16, (g) => g.drawImage(img, 0, -8)), tx * 16, ty * 16 + 4, ty * 16 + 9);
    }
    block(tx, ty, n, 1);
  }
  function cooler(tx, ty, spotY) {
    put(bake(12, 23, paintWaterCooler), tx * 16 + 2, ty * 16 - 9, ty * 16 + 14);
    block(tx, ty);
    hot(tx * 16 + 2, ty * 16 - 9, 12, 23, 'Water cooler', 'The water cooler, where the real decisions get made.');
    stand(tx, spotY || ty + 1, 'up');
  }
  function paintRugLater(tx, ty, w, h, base, border) {
    rugs.push([tx * 16 + 2, ty * 16 + 2, w * 16 - 4, h * 16 - 4, base, border]);
  }

  return { W, H, floor, blocked, items, seats, hotspots, desks, screens, receptionist, tv, pong, arcades, rugs, signImg: sign };
}

// The floor, walls and windows, baked once (and again when the sky changes).
function paintBackground(world, date) {
  const { W, H, floor } = world;
  const sky = skyAt(date);
  const skyline = paintSkyline(W * 16, 40, sky);
  return bake(W * 16, H * 16, (g) => {
    const r = rng(11);
    for (let y = 4; y < H - 1; y++) for (let x = 1; x < W - 1; x++) paintFloorTile(g, x * 16, y * 16, floor[y][x], r);
    for (const [x, y, w, h, base, border] of world.rugs) paintRug(g, x, y, w, h, base, border);
    // Lobby runner rug toward the office.
    paintRug(g, 2 * 16 + 4, 5 * 16 + 2, 7 * 16 - 8, 16, '#8f3b3b', '#6a2a2a');
    // North wall: lobby wall with elevators, then glass all the way east.
    rect(g, 0, 0, W * 16, 16, '#48424f');
    rect(g, 0, 14, W * 16, 2, '#5d5666');
    paintWallFace(g, 16, 16, 11 * 16);
    paintWindows(g, 12 * 16, 16, (W - 13) * 16, skyline, 12 * 16);
    rect(g, 12 * 16 - 2, 16, 2, 48, '#3d4452');
    for (const e of ELEVATORS) {
      rect(g, e.cx - 14, 19, 28, 45, '#7b8490');
      rect(g, e.cx - 13, 20, 26, 44, '#9aa3ae');
      rect(g, e.cx - 6, 21, 12, 5, '#2a2232');
      drawText(g, '42', e.cx - 3, 21, '#ff6a4a');
      rect(g, e.cx + 15, 38, 4, 8, '#7b8490');
      rect(g, e.cx + 16, 39, 2, 2, '#f4f1ea');
      rect(g, e.cx + 16, 43, 2, 2, '#f4f1ea');
    }
    g.drawImage(world.signImg, 72, 22);
    // Side and south walls.
    rect(g, 0, 0, 16, H * 16, '#48424f');
    rect(g, 14, 64, 2, H * 16 - 80, '#5d5666');
    rect(g, (W - 1) * 16, 0, 16, H * 16, '#48424f');
    rect(g, (W - 1) * 16, 64, 2, H * 16 - 80, '#5d5666');
    rect(g, 0, (H - 1) * 16, W * 16, 16, '#48424f');
    rect(g, 16, (H - 1) * 16, (W - 2) * 16, 2, '#5d5666');
    // Contact shadows under the north wall.
    g.globalAlpha = 0.12;
    rect(g, 16, 64, (W - 2) * 16, 3, '#2a2232');
    g.globalAlpha = 1;
  });
}

// ---------- paths ----------

// A* over the tile grid, four directions. The start and the goal may be
// blocked tiles (a chair is a blocked tile you can sit on).
function findPath(world, sx, sy, gx, gy) {
  const { W, H, blocked } = world;
  const idx = (x, y) => y * W + x;
  const start = idx(sx, sy);
  const goal = idx(gx, gy);
  if (start === goal) return [{ x: sx, y: sy }];
  const g = new Float64Array(W * H).fill(Infinity);
  const from = new Int32Array(W * H).fill(-1);
  const open = [start];
  const inOpen = new Uint8Array(W * H);
  const f = new Float64Array(W * H).fill(Infinity);
  g[start] = 0;
  f[start] = Math.abs(sx - gx) + Math.abs(sy - gy);
  inOpen[start] = 1;
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    inOpen[cur] = 0;
    if (cur === goal) break;
    const cx = cur % W;
    const cy = (cur - cx) / W;
    const prev = from[cur];
    const pdx = prev < 0 ? 0 : cx - (prev % W);
    const pdy = prev < 0 ? 0 : cy - Math.floor(prev / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = idx(nx, ny);
      if (blocked[n] && n !== goal) continue;
      // A turn costs a little, so people walk in long straight lines.
      const ng = g[cur] + 1 + (prev >= 0 && (dx !== pdx || dy !== pdy) ? 0.3 : 0);
      if (ng < g[n]) {
        g[n] = ng;
        from[n] = cur;
        f[n] = ng + Math.abs(nx - gx) + Math.abs(ny - gy);
        if (!inOpen[n]) {
          open.push(n);
          inOpen[n] = 1;
        }
      }
    }
  }
  if (from[goal] < 0) return null;
  const path = [];
  for (let c = goal; c !== -1; c = from[c]) path.push({ x: c % W, y: Math.floor(c / W) });
  return path.reverse();
}
