'use strict';
/* Furniture, floors, walls and the city outside. Painters draw into a
   canvas at (0, 0); world.js bakes them once and places them. */

// ---------- floors ----------

function paintFloorTile(g, x, y, type, r) {
  switch (type) {
    case 'office': {
      rect(g, x, y, 16, 16, '#c4c7cc');
      rect(g, x, y, 16, 1, '#d5d7db');
      rect(g, x, y, 1, 16, '#d5d7db');
      rect(g, x + 15, y + 1, 1, 15, '#babdc3');
      rect(g, x + 1, y + 15, 15, 1, '#babdc3');
      for (let i = 0; i < 3; i++) rect(g, x + 2 + Math.floor(r() * 12), y + 2 + Math.floor(r() * 12), 1, 1, '#bcbfc5');
      break;
    }
    case 'lobby': {
      rect(g, x, y, 16, 16, '#e8e2d6');
      if ((x / 16) % 2 === 0) rect(g, x, y, 1, 16, '#d6cfc1');
      if ((y / 16) % 2 === 0) rect(g, x, y, 16, 1, '#d6cfc1');
      if (r() < 0.5) {
        let vx = x + Math.floor(r() * 16);
        for (let vy = y + 2; vy < y + 14; vy += 2) {
          rect(g, vx, vy, 1, 2, '#dcd4c6');
          vx += r() < 0.5 ? 1 : -1;
        }
      }
      break;
    }
    case 'wood': {
      const tones = ['#c99a66', '#c3915d', '#cd9f6c', '#bf8c57'];
      for (let row = 0; row < 4; row++) {
        const py = y + row * 4;
        rect(g, x, py, 16, 4, tones[(y / 4 + row) % 4]);
        rect(g, x, py + 3, 16, 1, '#ab7a49');
        const seam = (Math.floor(y / 4) + row) * 7 + x / 16 * 11;
        if (seam % 3 === 0) rect(g, x + (seam % 13) + 1, py, 1, 3, '#ab7a49');
      }
      if (r() < 0.25) rect(g, x + Math.floor(r() * 14), y + 1 + Math.floor(r() * 3) * 4, 2, 1, '#d6ab7a');
      break;
    }
    case 'meeting': {
      rect(g, x, y, 16, 16, '#6c7b99');
      for (let i = 0; i < 16; i += 4) for (let j = (i / 4) % 2 ? 2 : 0; j < 16; j += 4) rect(g, x + j, y + i, 1, 1, '#7787a5');
      break;
    }
    case 'kitchen': {
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) rect(g, x + j * 8, y + i * 8, 8, 8, (i + j) % 2 ? '#d3cdc1' : '#ece8e0');
      break;
    }
    default:
      rect(g, x, y, 16, 16, '#c4c7cc');
  }
}

function paintRug(g, x, y, w, h, base, border) {
  rect(g, x, y, w, h, border);
  rect(g, x + 2, y + 2, w - 4, h - 4, base);
  rect(g, x + 4, y + 4, w - 8, 1, shade(base, 1.2));
  rect(g, x + 4, y + h - 5, w - 8, 1, shade(base, 1.2));
  for (let i = x + 6; i < x + w - 6; i += 6) rect(g, i, y + h / 2 - 1, 2, 2, shade(base, 0.85));
}

// ---------- the city through the windows ----------

const SKY_KEYS = [
  // hour, sky top, sky bottom, near buildings, far buildings, window light share
  [0, '#0b1230', '#1b2452', '#161b2e', '#22294a', 0.55],
  [5, '#141a3c', '#3b3a66', '#1c2136', '#2b3052', 0.45],
  [6.5, '#5b6aa8', '#f2a477', '#4a4f6e', '#7a7aa0', 0.2],
  [8, '#7fbde6', '#cfe9f7', '#7b879c', '#a5b2c6', 0.04],
  [16.5, '#79b6e2', '#d4ecf7', '#7b879c', '#a5b2c6', 0.04],
  [18.5, '#4a4f8f', '#f08a5d', '#3d3f5c', '#6a6488', 0.25],
  [20, '#151b40', '#2e2a5c', '#191d31', '#272c4c', 0.5],
  [24, '#0b1230', '#1b2452', '#161b2e', '#22294a', 0.55],
];
function skyAt(date) {
  const h = date.getHours() + date.getMinutes() / 60;
  let i = 0;
  while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1][0] <= h) i++;
  const [h0, ...a] = SKY_KEYS[i];
  const [h1, ...b] = SKY_KEYS[i + 1];
  const t = Math.max(0, Math.min(1, (h - h0) / (h1 - h0)));
  return { top: mix(a[0], b[0], t), bottom: mix(a[1], b[1], t), near: mix(a[2], b[2], t), far: mix(a[3], b[3], t), lit: a[4] + (b[4] - a[4]) * t, night: h < 6.3 || h > 19.5, hour: h };
}

// A seeded skyline: far towers, near towers with window grids, water tanks
// and one tall spire.
function paintSkyline(w, h, sky) {
  return bake(w, h, (g) => {
    for (let y = 0; y < h; y += 3) rect(g, 0, y, w, 3, mix(sky.top, sky.bottom, y / h));
    const r = rng(42);
    if (sky.night) for (let i = 0; i < w / 6; i++) rect(g, Math.floor(r() * w), Math.floor(r() * h * 0.5), 1, 1, r() < 0.3 ? '#fff6d8' : '#9aa7d6');
    else if (sky.hour > 7 && sky.hour < 18) {
      for (const cx of [w * 0.18, w * 0.63]) {
        rect(g, cx, 7, 14, 3, '#f4fbff');
        rect(g, cx + 3, 5, 9, 2, '#f4fbff');
        rect(g, cx - 3, 9, 20, 2, '#e8f4fb');
      }
    }
    const towers = (count, minH, maxH, color, lights, wMin, wMax) => {
      let x = -4;
      while (x < w) {
        const bw = wMin + Math.floor(r() * (wMax - wMin));
        const bh = minH + Math.floor(r() * (maxH - minH));
        rect(g, x, h - bh, bw, bh, color);
        rect(g, x, h - bh, 1, bh, shade(color, 1.12));
        if (r() < 0.25) {
          rect(g, x + 2, h - bh - 4, 5, 4, shade(color, 0.85));
          rect(g, x + 3, h - bh - 6, 3, 2, shade(color, 0.85));
        }
        if (lights) {
          for (let wy = h - bh + 3; wy < h - 2; wy += 3) {
            for (let wx = x + 2; wx < x + bw - 2; wx += 3) {
              const on = r() < sky.lit;
              rect(g, wx, wy, 1, 1, on ? (r() < 0.8 ? '#ffd98a' : '#bfe3ff') : shade(color, sky.night ? 0.8 : 1.18));
            }
          }
        }
        x += bw + (r() < 0.3 ? 1 + Math.floor(r() * 3) : 0);
      }
      return count;
    };
    towers(0, 14, 30, sky.far, false, 8, 18);
    // The spire, far off.
    const sx = Math.floor(w * 0.71);
    rect(g, sx, h - 34, 10, 34, sky.far);
    rect(g, sx + 2, h - 38, 6, 4, sky.far);
    rect(g, sx + 3, h - 41, 4, 3, sky.far);
    rect(g, sx + 4, h - 46, 2, 5, sky.far);
    rect(g, sx + 4.5, h - 50, 1, 4, sky.far);
    towers(0, 8, 24, sky.near, true, 10, 22);
  });
}

// ---------- walls ----------

function paintWallFace(g, x, y, w) {
  rect(g, x, y, w, 48, '#e6dfd3');
  rect(g, x, y, w, 2, '#d3cbbd');
  rect(g, x, y + 44, w, 4, '#a89e91');
  rect(g, x, y + 43, w, 1, '#c0b7a9');
}
function paintWindows(g, x, y, w, skyline, skyOffset) {
  // Floor-to-ceiling glass with mullions every two tiles.
  g.drawImage(skyline, skyOffset, 0, w, 40, x, y + 4, w, 40);
  rect(g, x, y + 1, w, 3, '#3d4452');
  rect(g, x, y + 44, w, 3, '#3d4452');
  rect(g, x, y + 43, w, 1, '#8f99aa');
  for (let mx = x; mx <= x + w; mx += 32) rect(g, Math.min(mx, x + w - 2), y + 1, 2, 46, '#3d4452');
  g.globalAlpha = 0.12;
  for (let mx = x + 6; mx < x + w; mx += 32) {
    for (let i = 0; i < 10; i++) rect(g, mx + i, y + 34 - i * 3, 2, 3, '#ffffff');
  }
  g.globalAlpha = 1;
}

// ---------- desks and chairs ----------

// A desk is two tiles wide. Its canvas is 32×34 and sits 18 px above the
// footprint. 'south' desks face a worker who sits below them, so their
// screen faces us; 'north' desks show the back of the monitor.
const DESK_RISE = 18;
function paintDesk(g, variant, seed) {
  const r = rng(seed);
  if (variant === 'south') {
    rect(g, 0, 4, 32, 10, '#c3d0d8');
    rect(g, 0, 4, 32, 1, '#e3ecf1');
    rect(g, 0, 13, 32, 1, '#9fb0bb');
  }
  rect(g, 0, 14, 32, 14, '#dfbf8e');
  rect(g, 0, 14, 32, 1, '#ecd4a9');
  rect(g, 0, 27, 32, 1, '#c9a26c');
  rect(g, 0, 28, 32, 6, '#b88c57');
  rect(g, 0, 33, 32, 1, '#94703f');
  rect(g, 0, 28, 1, 6, '#a47c49');
  rect(g, 31, 28, 1, 6, '#a47c49');
  if (variant === 'south') {
    rect(g, 8, 1, 17, 13, '#2f3441');
    rect(g, 9, 2, 15, 1, '#454b5a');
    rect(g, 15, 14, 3, 3, '#4a5060');
    rect(g, 12, 17, 9, 1, '#4a5060');
    rect(g, 9, 20, 14, 3, '#d9dde3');
    for (let k = 10; k < 22; k += 2) rect(g, k, 21, 1, 1, '#b3b9c3');
    rect(g, 25, 21, 2, 2, '#d9dde3');
  } else {
    rect(g, 7, 5, 18, 14, '#7d8492');
    rect(g, 8, 6, 16, 12, '#a3aab6');
    rect(g, 8, 6, 16, 1, '#bcc2cc');
    for (let k = 10; k < 22; k += 3) rect(g, k, 9, 2, 1, '#8f96a3');
    rect(g, 14, 19, 4, 2, '#7d8492');
  }
  // Clutter: a mug, papers, a little plant or a photo.
  const mugs = ['#d6574e', '#4f7cc9', '#e3b341', '#f4f1ea', '#57a773'];
  const front = variant === 'south' ? 22 : 22;
  if (r() < 0.75) {
    const mx = r() < 0.5 ? 2 : 27;
    rect(g, mx, front - 2, 3, 4, mugs[Math.floor(r() * mugs.length)]);
    rect(g, mx + 3, front - 1, 1, 2, '#8a8f9e');
  }
  if (r() < 0.6) {
    const px = r() < 0.5 ? 3 : 22;
    rect(g, px, 24, 7, 3, '#f4f1ea');
    rect(g, px + 1, 25, 5, 1, '#c9ccd3');
  }
  if (r() < 0.35) {
    const px = r() < 0.5 ? 1 : 27;
    rect(g, px + 1, 12, 3, 3, '#b8693b');
    rect(g, px, 9, 5, 3, '#57a773');
    rect(g, px + 1, 8, 3, 1, '#6dbb5f');
  }
}

function paintChair(g, facing) {
  const back = '#3d4455';
  const seat = '#4b5367';
  if (facing === 'down') {
    rect(g, 2, 0, 10, 9, back);
    rect(g, 2, 0, 10, 1, '#5a6479');
    rect(g, 1, 8, 12, 4, seat);
    rect(g, 6, 12, 2, 2, '#2a2e38');
    rect(g, 3, 14, 8, 1, '#2a2e38');
  } else {
    rect(g, 1, 0, 12, 4, seat);
    rect(g, 2, 3, 10, 9, back);
    rect(g, 2, 3, 10, 1, '#5a6479');
    rect(g, 3, 11, 8, 1, '#30364a');
    rect(g, 6, 12, 2, 2, '#2a2e38');
    rect(g, 3, 14, 8, 1, '#2a2e38');
  }
}
function paintWoodChair(g, facing) {
  const wood = '#b07a4a';
  const dark = '#8a5c34';
  if (facing === 'down') {
    rect(g, 2, 0, 10, 7, wood);
    rect(g, 3, 2, 8, 1, dark);
    rect(g, 3, 4, 8, 1, dark);
    rect(g, 1, 7, 12, 4, '#c58d58');
    rect(g, 2, 11, 2, 4, dark);
    rect(g, 10, 11, 2, 4, dark);
  } else {
    rect(g, 1, 0, 12, 4, '#c58d58');
    rect(g, 2, 3, 10, 8, wood);
    rect(g, 3, 5, 8, 1, dark);
    rect(g, 3, 8, 8, 1, dark);
    rect(g, 2, 11, 2, 4, dark);
    rect(g, 10, 11, 2, 4, dark);
  }
}

// ---------- lounge ----------

function paintSofa(g, seats, facing, color) {
  const w = seats * 16;
  const hi = shade(color, 1.18);
  const lo = shade(color, 0.82);
  const deep = shade(color, 0.66);
  if (facing === 'down') {
    rect(g, 2, 0, w - 4, 11, color);
    rect(g, 2, 0, w - 4, 1, hi);
    rect(g, 4, 10, w - 8, 8, hi);
    for (let s = 1; s < seats; s++) rect(g, s * 16, 10, 1, 8, color);
    rect(g, 0, 4, 4, 16, lo);
    rect(g, w - 4, 4, 4, 16, lo);
    rect(g, 0, 4, 4, 1, color);
    rect(g, w - 4, 4, 4, 1, color);
    rect(g, 2, 18, w - 4, 3, deep);
    rect(g, 2, 21, 2, 2, '#3a2c22');
    rect(g, w - 4, 21, 2, 2, '#3a2c22');
  } else {
    rect(g, 4, 0, w - 8, 8, hi);
    rect(g, 0, 0, 4, 18, lo);
    rect(g, w - 4, 0, 4, 18, lo);
    rect(g, 2, 7, w - 4, 12, color);
    rect(g, 2, 7, w - 4, 1, hi);
    rect(g, 2, 19, w - 4, 2, deep);
  }
}
function paintArmchair(g, facing, color) {
  paintSofa(g, 1, facing, color);
}
function paintCoffeeTable(g, w) {
  rect(g, 0, 0, w, 9, '#8a5e3c');
  rect(g, 0, 0, w, 1, '#a5744c');
  rect(g, 0, 9, w, 3, '#6e4a2e');
  rect(g, 1, 12, 2, 2, '#4a3220');
  rect(g, w - 3, 12, 2, 2, '#4a3220');
  rect(g, 4, 2, 8, 5, '#e9e6df');
  rect(g, 5, 3, 6, 1, '#d6574e');
  rect(g, w - 10, 3, 4, 4, '#f4f1ea');
  rect(g, w - 9, 2, 2, 1, '#cfd3da');
}
function paintBeanbag(g, color) {
  rect(g, 2, 2, 12, 10, color);
  rect(g, 1, 4, 14, 7, color);
  rect(g, 3, 1, 10, 1, shade(color, 1.2));
  rect(g, 3, 3, 4, 2, shade(color, 1.25));
  rect(g, 1, 10, 14, 2, shade(color, 0.75));
}
function paintRoundTable(g) {
  rect(g, 3, 0, 26, 12, '#e8e1d3');
  rect(g, 1, 2, 30, 8, '#e8e1d3');
  rect(g, 3, 0, 26, 1, '#f6f1e7');
  rect(g, 1, 9, 30, 2, '#c9bda8');
  rect(g, 14, 11, 4, 6, '#6b6f78');
  rect(g, 10, 17, 12, 1, '#6b6f78');
  rect(g, 6, 3, 4, 3, '#f4f1ea');
  rect(g, 20, 4, 3, 4, '#d6574e');
}
function paintDiningTable(g, w) {
  rect(g, 0, 0, w, 12, '#e8e1d3');
  rect(g, 0, 0, w, 1, '#f6f1e7');
  rect(g, 0, 12, w, 3, '#c9bda8');
  rect(g, 2, 15, 2, 4, '#6b6f78');
  rect(g, w - 4, 15, 2, 4, '#6b6f78');
  const r = rng(w * 7);
  for (let i = 4; i < w - 8; i += 11) {
    if (r() < 0.5) {
      rect(g, i, 3, 7, 5, '#f4f1ea');
      rect(g, i + 2, 4, 3, 2, r() < 0.5 ? '#e07a3a' : '#57a773');
    } else {
      rect(g, i + 1, 3, 3, 4, ['#d6574e', '#4f7cc9', '#e3b341'][Math.floor(r() * 3)]);
    }
  }
}

// ---------- kitchen and appliances ----------

function paintCounter(g, w, top) {
  rect(g, 0, 0, w, 10, '#d9d5ce');
  rect(g, 0, 0, w, 1, '#ece9e3');
  rect(g, 0, 9, w, 1, '#b9b4ab');
  rect(g, 0, 10, w, 16, '#8c6b4c');
  for (let x = 0; x < w; x += 16) {
    rect(g, x + 1, 12, 14, 12, '#9a7856');
    rect(g, x + 7, 16, 2, 3, '#d9d5ce');
    rect(g, x, 10, 1, 16, '#6e5238');
  }
  rect(g, 0, 25, w, 1, '#5d442e');
  for (const item of top) {
    if (item.kind === 'sink') {
      rect(g, item.x, 2, 14, 6, '#9aa5b1');
      rect(g, item.x + 1, 3, 12, 4, '#7b8794');
      rect(g, item.x + 6, -3, 2, 6, '#b9c1ca');
      rect(g, item.x + 6, -3, 5, 2, '#b9c1ca');
    } else if (item.kind === 'coffee') {
      rect(g, item.x, -10, 11, 16, '#2c2b31');
      rect(g, item.x + 1, -9, 9, 2, '#46454e');
      rect(g, item.x + 2, -5, 2, 1, '#ff5a4a');
      rect(g, item.x + 6, -5, 2, 1, '#5fd38a');
      rect(g, item.x + 3, -1, 5, 6, '#6a4a2a');
      rect(g, item.x + 3, -1, 5, 1, '#b9c1ca');
    } else if (item.kind === 'microwave') {
      rect(g, item.x, -6, 16, 11, '#e6e6e6');
      rect(g, item.x + 2, -4, 9, 7, '#30343c');
      rect(g, item.x + 12, -4, 2, 7, '#bfc4cb');
      rect(g, item.x + 12, -3, 2, 1, '#5fd38a');
    } else if (item.kind === 'toaster') {
      rect(g, item.x, -3, 10, 7, '#c8ced6');
      rect(g, item.x + 2, -3, 2, 1, '#3a3f4a');
      rect(g, item.x + 6, -3, 2, 1, '#3a3f4a');
    } else if (item.kind === 'fruit') {
      rect(g, item.x, 2, 10, 4, '#e9e6df');
      rect(g, item.x + 1, 0, 3, 3, '#e3b341');
      rect(g, item.x + 4, 0, 3, 3, '#d6574e');
      rect(g, item.x + 7, 1, 2, 2, '#57a773');
    }
  }
}
function paintFridge(g) {
  rect(g, 0, 0, 16, 36, '#e5e9ed');
  rect(g, 13, 0, 3, 36, '#cbd1d8');
  rect(g, 0, 0, 16, 1, '#f5f7f9');
  rect(g, 0, 12, 16, 1, '#a9b1ba');
  rect(g, 2, 4, 1, 6, '#8f98a3');
  rect(g, 2, 15, 1, 10, '#8f98a3');
  rect(g, 5, 18, 3, 3, '#e3b341');
  rect(g, 9, 20, 3, 4, '#4f7cc9');
  rect(g, 0, 34, 16, 2, '#7b848f');
}
function paintVending(g, body, seed) {
  const r = rng(seed);
  rect(g, 0, 0, 16, 36, body);
  rect(g, 0, 0, 16, 1, shade(body, 1.25));
  rect(g, 15, 0, 1, 36, shade(body, 0.75));
  rect(g, 2, 3, 9, 22, '#9bd2ea');
  for (let row = 0; row < 5; row++) {
    for (let c = 0; c < 3; c++) rect(g, 3 + c * 3, 5 + row * 4, 2, 3, ['#e3b341', '#d6574e', '#57a773', '#4f7cc9', '#f4f1ea', '#8a63c9'][Math.floor(r() * 6)]);
    rect(g, 2, 8 + row * 4, 9, 1, '#6c9db3');
  }
  rect(g, 3, 4, 1, 18, '#d8f1fb');
  rect(g, 12, 5, 3, 3, '#2a2232');
  rect(g, 12, 10, 3, 6, shade(body, 0.8));
  for (let i = 0; i < 3; i++) rect(g, 13, 11 + i * 2, 1, 1, '#f4f1ea');
  rect(g, 2, 28, 12, 4, '#2a2232');
  rect(g, 0, 34, 16, 2, shade(body, 0.6));
}
function paintWaterCooler(g) {
  rect(g, 2, 0, 8, 9, '#9fd3f2');
  rect(g, 3, 1, 2, 6, '#d5effc');
  rect(g, 4, 9, 4, 1, '#7fb8d8');
  rect(g, 1, 10, 10, 13, '#e9ecef');
  rect(g, 9, 10, 2, 13, '#cfd5db');
  rect(g, 3, 13, 2, 2, '#4f7cc9');
  rect(g, 7, 13, 2, 2, '#d6574e');
  rect(g, 1, 22, 10, 1, '#a9b1ba');
}
function paintPrinter(g) {
  rect(g, 0, 4, 24, 16, '#d7dbe0');
  rect(g, 0, 4, 24, 1, '#eef0f2');
  rect(g, 2, 0, 18, 5, '#eef0f2');
  rect(g, 4, 1, 12, 2, '#f8f8f6');
  rect(g, 18, 7, 4, 2, '#5fd38a');
  rect(g, 2, 9, 14, 2, '#3a3f4a');
  rect(g, 4, 11, 12, 3, '#f8f8f6');
  rect(g, 0, 19, 24, 1, '#a9b1ba');
  rect(g, 1, 20, 22, 8, '#c3c8cf');
  rect(g, 3, 22, 18, 1, '#a9b1ba');
  rect(g, 3, 25, 18, 1, '#a9b1ba');
}
function paintWhiteboard(g, seed) {
  const r = rng(seed);
  rect(g, 0, 0, 32, 22, '#a7adb6');
  rect(g, 1, 1, 30, 19, '#f7f7f5');
  const pens = ['#2f5fb3', '#d6574e', '#2f8f5a', '#2a2232'];
  for (let i = 0; i < 5; i++) {
    const c = pens[Math.floor(r() * pens.length)];
    const x = 3 + Math.floor(r() * 18);
    const y = 3 + Math.floor(r() * 12);
    rect(g, x, y, 6 + Math.floor(r() * 5), 3, c);
    rect(g, x + 1, y + 1, 4 + Math.floor(r() * 3), 1, '#f7f7f5');
    if (r() < 0.6) rect(g, x + 8, y + 1, 5, 1, c);
  }
  rect(g, 1, 20, 30, 2, '#8f959e');
  rect(g, 4, 20, 3, 1, '#d6574e');
  rect(g, 9, 20, 3, 1, '#2f5fb3');
  rect(g, 3, 22, 2, 8, '#7d838c');
  rect(g, 27, 22, 2, 8, '#7d838c');
  rect(g, 0, 29, 8, 1, '#7d838c');
  rect(g, 24, 29, 8, 1, '#7d838c');
}
function paintBookshelf(g, w, seed) {
  const r = rng(seed);
  rect(g, 0, 0, w, 32, '#7a5236');
  rect(g, 0, 0, w, 1, '#9a6c48');
  for (let s = 0; s < 3; s++) {
    const y = 2 + s * 10;
    rect(g, 2, y, w - 4, 8, '#4a3220');
    let x = 3;
    while (x < w - 4) {
      const bw = 2 + Math.floor(r() * 2);
      const bh = 5 + Math.floor(r() * 3);
      rect(g, x, y + 8 - bh, bw, bh, ['#c8323c', '#2f5fb3', '#e3b341', '#2f8f5a', '#e9e6df', '#8a63c9', '#e07a3a'][Math.floor(r() * 7)]);
      x += bw + (r() < 0.2 ? 2 : 0);
    }
    rect(g, 1, y + 8, w - 2, 2, '#9a6c48');
  }
}
function paintFiling(g) {
  rect(g, 0, 0, 14, 22, '#a5acb6');
  rect(g, 0, 0, 14, 1, '#c3c8cf');
  for (let i = 0; i < 3; i++) {
    rect(g, 1, 2 + i * 7, 12, 6, '#b6bcc5');
    rect(g, 5, 4 + i * 7, 4, 1, '#7d848f');
  }
  rect(g, 0, 21, 14, 1, '#7d848f');
}
function paintPlant(g, tall, seed) {
  const r = rng(seed);
  const h = tall ? 30 : 20;
  const potY = h - 8;
  const greens = ['#3f7f45', '#4f9a52', '#6dbb5f'];
  const blob = (cx, cy, rad, c) => {
    for (let y = -rad; y <= rad; y++) {
      const span = Math.round(Math.sqrt(rad * rad - y * y));
      rect(g, cx - span, cy + y, span * 2 + 1, 1, c);
    }
  };
  if (tall) {
    rect(g, 7, 8, 2, potY - 8, '#6b4a2e');
    for (let i = 0; i < 6; i++) blob(3 + Math.floor(r() * 10), 3 + Math.floor(r() * 14), 3 + Math.floor(r() * 2), greens[i % 3]);
    for (let i = 0; i < 4; i++) rect(g, 3 + Math.floor(r() * 10), 2 + Math.floor(r() * 16), 2, 1, '#8fd479');
  } else {
    for (let i = 0; i < 5; i++) blob(4 + Math.floor(r() * 8), 4 + Math.floor(r() * 7), 3, greens[i % 3]);
    rect(g, 6, 2, 2, 1, '#8fd479');
  }
  rect(g, 3, potY, 10, 2, '#cf8250');
  rect(g, 4, potY + 2, 8, 6, '#b8693b');
  rect(g, 4, potY + 7, 8, 1, '#94522c');
}
function paintPingPong(g) {
  rect(g, 0, 0, 48, 22, '#2f7f55');
  rect(g, 0, 0, 48, 1, '#4c9c70');
  rect(g, 1, 1, 46, 1, '#e9ecef');
  rect(g, 1, 20, 46, 1, '#e9ecef');
  rect(g, 1, 1, 1, 20, '#e9ecef');
  rect(g, 46, 1, 1, 20, '#e9ecef');
  rect(g, 2, 10, 44, 1, '#cfe3d6');
  rect(g, 23, -3, 2, 24, '#e9ecef');
  rect(g, 23, -3, 2, 1, '#9aa3ad');
  rect(g, 0, 22, 48, 3, '#215c3d');
  rect(g, 3, 25, 2, 4, '#3a3f4a');
  rect(g, 43, 25, 2, 4, '#3a3f4a');
}
function paintArcade(g, body) {
  rect(g, 0, 0, 16, 32, body);
  rect(g, 0, 0, 16, 5, '#ff5fa2');
  rect(g, 2, 1, 12, 3, '#ffd84a');
  rect(g, 2, 6, 12, 10, '#14162b');
  rect(g, 0, 17, 16, 5, shade(body, 1.2));
  rect(g, 4, 18, 2, 2, '#2a2232');
  rect(g, 9, 18, 2, 2, '#ff5a4a');
  rect(g, 12, 18, 2, 2, '#5fd38a');
  rect(g, 15, 0, 1, 32, shade(body, 0.7));
  rect(g, 3, 24, 10, 6, shade(body, 0.8));
}
function paintTvStand(g) {
  rect(g, 0, 0, 40, 24, '#1f2029');
  rect(g, 1, 1, 38, 1, '#3a3c48');
  rect(g, 18, 24, 4, 3, '#2a2b35');
  rect(g, 2, 27, 36, 10, '#7a5236');
  rect(g, 2, 27, 36, 1, '#9a6c48');
  rect(g, 4, 30, 14, 5, '#5c3e28');
  rect(g, 22, 30, 14, 5, '#5c3e28');
}
function paintReception(g, w) {
  rect(g, 0, 0, w, 6, '#efe9df');
  rect(g, 0, 0, w, 1, '#fbf8f2');
  rect(g, 0, 6, w, 18, '#4b3f5c');
  rect(g, 0, 6, w, 1, '#6a5c80');
  rect(g, 0, 23, w, 1, '#2f2838');
  const px = w / 2 - 14;
  rect(g, px, 10, 28, 9, '#c9a24a');
  rect(g, px + 1, 11, 26, 7, '#2f2838');
  drawText(g, 'A.O.', px + 7, 12, '#e9c76a');
  rect(g, 6, -5, 12, 7, '#2f3441');
  rect(g, 7, -4, 10, 5, '#5c8fd6');
  rect(g, w - 14, -1, 8, 3, '#f4f1ea');
}
function paintMeetingTable(g, w, h) {
  rect(g, 2, 0, w - 4, h, '#7a5236');
  rect(g, 0, 2, w, h - 4, '#7a5236');
  rect(g, 2, 0, w - 4, 1, '#98694a');
  rect(g, 0, h - 4, w, 4, '#5c3e28');
  rect(g, 2, h - 1, w - 4, 1, '#4a3220');
  rect(g, w / 2 - 6, h / 2 - 5, 12, 5, '#2f3441');
  rect(g, w / 2 - 5, h / 2 - 4, 10, 3, '#4c5263');
}
function paintStool(g) {
  rect(g, 2, 0, 10, 4, '#3a3f4a');
  rect(g, 2, 0, 10, 1, '#565c6b');
  rect(g, 6, 4, 2, 7, '#8f98a3');
  rect(g, 3, 11, 8, 1, '#8f98a3');
}
function paintHighTable(g) {
  rect(g, 0, 0, 32, 8, '#efe9df');
  rect(g, 0, 0, 32, 1, '#fbf8f2');
  rect(g, 0, 8, 32, 2, '#c9bda8');
  rect(g, 14, 10, 4, 12, '#6b6f78');
  rect(g, 9, 22, 14, 1, '#6b6f78');
  rect(g, 4, 2, 6, 4, '#2f3441');
  rect(g, 5, 3, 4, 2, '#5c8fd6');
  rect(g, 22, 2, 3, 4, '#4f7cc9');
}
