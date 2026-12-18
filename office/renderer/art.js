'use strict';
/* Pixel art for Agent Office: palettes, a 3×5 font, people built from
   layered maps with an automatic outline, badges, speech balloons and the
   furniture painters. Each sprite is drawn once into a small canvas and
   reused. Sizes are world pixels; a tile is 16. */

const TILE = 16;
const INK = '#2a2232';

// ---------- colour and randomness ----------

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbHex(c) {
  return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
// f < 1 darkens, f > 1 moves toward white.
function shade(h, f) {
  const c = hexRgb(h);
  return rgbHex(f < 1 ? c.map((v) => v * f) : c.map((v) => v + (255 - v) * (f - 1)));
}
function mix(a, b, t) {
  const x = hexRgb(a);
  const y = hexRgb(b);
  return rgbHex(x.map((v, i) => v + (y[i] - v) * t));
}
function hashStr(s) {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed) {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  return [c, g];
}
function rect(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function bake(w, h, paint) {
  const [c, g] = canvas(w, h);
  paint(g);
  return c;
}

// ---------- 3×5 font ----------

const FONT = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'], B: ['##.', '#.#', '##.', '#.#', '##.'], C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'], E: ['###', '#..', '##.', '#..', '###'], F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'], H: ['#.#', '#.#', '###', '#.#', '#.#'], I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '.#.'], K: ['#.#', '#.#', '##.', '#.#', '#.#'], L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'], N: ['#..#', '##.#', '#.##', '#..#', '#..#'], O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'], Q: ['.#.', '#.#', '#.#', '##.', '.##'], R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'], T: ['###', '.#.', '.#.', '.#.', '.#.'], U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'], W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'], Z: ['###', '..#', '.#.', '#..', '###'],
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['##.', '..#', '.#.', '#..', '###'],
  3: ['##.', '..#', '.#.', '..#', '##.'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '##.', '..#', '##.'],
  6: ['.##', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '##.'],
  '-': ['...', '...', '###', '...', '...'], _: ['...', '...', '...', '...', '###'], '.': ['.', '.', '.', '.', '#'],
  ':': ['.', '#', '.', '#', '.'], '!': ['#', '#', '#', '.', '#'], '?': ['##.', '..#', '.#.', '...', '.#.'],
  '/': ['..#', '..#', '.#.', '#..', '#..'], ' ': ['..', '..', '..', '..', '..'], '·': ['.', '.', '#', '.', '.'],
  '+': ['...', '.#.', '###', '.#.', '...'], '#': ['#.#', '###', '#.#', '###', '#.#'], "'": ['#', '#', '.', '.', '.'],
  ',': ['.', '.', '.', '#', '#'], '(': ['.#', '#.', '#.', '#.', '.#'], ')': ['#.', '.#', '.#', '.#', '#.'],
};
const glyphOf = (ch) => FONT[ch] || FONT[ch.toUpperCase()] || FONT['?'];
function textWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += glyphOf(ch)[0].length + 1;
  return Math.max(0, w - 1);
}
function drawText(g, s, x, y, color) {
  g.fillStyle = color;
  for (const ch of String(s).toUpperCase()) {
    const gl = glyphOf(ch);
    for (let r = 0; r < 5; r++) for (let c = 0; c < gl[r].length; c++) if (gl[r][c] === '#') g.fillRect(x + c, y + r, 1, 1);
    x += gl[0].length + 1;
  }
}

// ---------- people ----------

const PAL = {
  skin: [['#f7d9c0', '#e2b597'], ['#efc39d', '#d6a27b'], ['#dba57c', '#c0865f'], ['#b97d56', '#9b6443'], ['#8d5a3c', '#734731'], ['#6b432c', '#56351f']],
  hair: ['#2b1d16', '#2b1d16', '#4a2f1d', '#7a4a26', '#c58a3c', '#e3c66d', '#a3a3ad', '#b5442f', '#34344a', '#d482a8', '#4f74c8', '#1f1f27'],
  shirt: ['#4f7cc9', '#d6574e', '#57a773', '#e3b341', '#8a63c9', '#e9e6df', '#3f4a5c', '#e07a3a', '#4fb3b3', '#c05080', '#7d8b3c', '#2d5d8f', '#f2a7b6'],
  jacket: ['#33384a', '#4a5568', '#5c4436', '#2d4a6b', '#6b6f78'],
  pants: ['#3b4252', '#2e3440', '#5b4a3a', '#4a5a7a', '#2f2f35', '#6b5d4f', '#36506e'],
  shoes: ['#2a2224', '#5a3a2a', '#ece9e2', '#3a3f4a'],
  accent: ['#c8323c', '#2f5fb3', '#2f8f5a', '#d9a521', '#6a3fa0'],
};

// A person's look follows from a stable key, so an agent keeps its face.
function lookFor(key) {
  const r = rng(hashStr(key));
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const hairStyle = pick(['short', 'short', 'long', 'bun', 'spiky', 'bob', 'buzz', 'long', 'short']);
  const outfit = pick(['tee', 'tee', 'tie', 'blazer', 'hoodie', hairStyle === 'long' || hairStyle === 'bun' || hairStyle === 'bob' ? 'dress' : 'tee']);
  return {
    id: key,
    skin: pick(PAL.skin),
    hair: pick(PAL.hair),
    hairStyle,
    outfit,
    shirt: outfit === 'blazer' ? pick(PAL.jacket) : outfit === 'tie' ? pick(['#eef0f3', '#dfe8f5', '#f3ebe0']) : pick(PAL.shirt),
    pants: pick(PAL.pants),
    shoes: pick(PAL.shoes),
    accent: pick(PAL.accent),
    glasses: r() < 0.28,
  };
}

// Maps are 12 columns wide; row 0 is the top of the head. The sprite grid
// is 18×28 with the figure at column 3, row 3, so hair can rise 3 rows above
// the head and a raised arm fits beside it. Feet rest on grid row 24, and
// the figure's centre is grid column 9.
const GW = 18;
const GH = 28;
const OX = 3;
const MID = 9;
const OY = 3;
const FEET = 24;

const HEAD = {
  down: ['...SSSSSS...', '.SSSSSSSSSS.', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSESSSSESSS', 'SSSESSSSESSS', 'SSSSSSSSSSSS', '.SSSSSSSSSS.', '..sSSSSSSs..'],
  up: ['...SSSSSS...', '.SSSSSSSSSS.', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', 'SSSSSSSSSSSS', '.SSSSSSSSSS.', '..sSSSSSSs..'],
  left: ['...SSSSSS...', '..SSSSSSSSS.', '.SSSSSSSSSSS', '.SSSSSSSSSSS', '.SSSSSSSSSSS', '.SSSSSSSSSSS', 'SSESSSSSSSSS', '.SESSSSSSSSS', '.SSSSSSSSSSS', '..SSSSSSSSS.', '...sSSSSSs..'],
};
const TORSO = {
  down: ['...CCCCCC...', '..CCCCCCCC..', '.cCCCCCCCCc.', '.cCCCCCCCCc.', '.SCCCCCCCCS.'],
  up: ['...CCCCCC...', '..CCCCCCCC..', '.cCCCCCCCCc.', '.cCCCCCCCCc.', '.SCCCCCCCCS.'],
  left: ['....CCCCC...', '...CCCCCCC..', '...CCcCCCC..', '...CCcCCCC..', '...CCSCCCC..'],
};
// Typing: hands forward on the desk (front) or elbows out (back).
const TORSO_TYPE = {
  down: ['...CCCCCC...', '..CCCCCCCC..', '.cCCCCCCCCc.', '.SCCCCCCCCS.', '..CCCCCCCC..'],
  up: ['...CCCCCC...', '..CCCCCCCC..', 'cCCCCCCCCCCc', 'cCCCCCCCCCCc', '..CCCCCCCC..'],
  left: ['....CCCCC...', '...CCCCCCC..', '..SccCCCCC..', '...CCCCCCC..', '...CCCCCCC..'],
};
const LEGS = {
  down: [
    ['..PPPPPPPP..', '..PPPppPPP..', '..PPP..PPP..', '..PPP..PPP..', '..KKK..KKK..'],
    ['..PPPPPPPP..', '..PPPppPPP..', '..PPP..PPP..', '..KKK..PPP..', '.......KKK..'],
    ['..PPPPPPPP..', '..PPPppPPP..', '..PPP..PPP..', '..PPP..KKK..', '..KKK.......'],
  ],
  left: [
    ['...PPPPPPP..', '...PPPPPPP..', '....PPPP....', '....PPPP....', '...KKKKK....'],
    ['...PPPPPPP..', '...PPPPPPP..', '...PP..PPP..', '..PP....PP..', '.KKK....KKK.'],
    ['...PPPPPPP..', '...PPPPPPP..', '....PPPP....', '....PPP.....', '...KKKK.....'],
  ],
};
LEGS.up = LEGS.down;
const SIT_LEGS = {
  down: ['..PPPPPPPP..', '..PPPPPPPP..', '..pPP..PPp..', '..KKK..KKK..'],
  up: ['..PPPPPPPP..', '..PPPPPPPP..'],
  left: ['...PPPPPPP..', '.PPPPPPPP...', '.PP.........', '.KKK........'],
};
// Walk cycle: stand, left step, stand, right step.
const WALK = [0, 1, 0, 2];

const HAIR_SHORT = {
  down: ['...HHHHHH...', '.HHHHHHHHHH.', 'HHHhhHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HH........HH', 'H..........H', 'H..........H'],
  up: ['...HHHHHH...', '.HHHHHHHHHH.', 'HHHHHHHHHHHH', 'HHHHHHhhHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', '.HHHHHHHHHH.', '.HHHHHHHHHH.', '.HHHHHHHHHH.', '..dHHHHHHd..'],
  left: ['...HHHHHH...', '..HHHHHHHHH.', '.HHHHHhhHHHH', '.HHHHHHHHHHH', '.HHHHHHHHHHH', '..H...HHHHHH', '......HHHHHH', '.......HHHHH', '.......HHHH.', '........dd..'],
};
const HAIR = {
  short: { top: 0, ...HAIR_SHORT },
  long: {
    top: 0,
    down: ['...HHHHHH...', '.HHHHHHHHHH.', 'HHHhhHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHH......HHH', 'HH........HH', 'HH........HH', 'HH........HH', 'HH........HH', 'HH........HH', 'HH........HH', 'HH........HH', '.d........d.'],
    up: ['...HHHHHH...', '.HHHHHHHHHH.', 'HHHHHHHHHHHH', 'HHHHHHhhHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', '.HHHHHHHHHH.', '.HHHHHHHHHH.', '..dHHHHHHd..'],
    left: ['...HHHHHH...', '..HHHHHHHHH.', '.HHHHHhhHHHH', '.HHHHHHHHHHH', '.HHHHHHHHHHH', '..H...HHHHHH', '......HHHHHH', '......HHHHHH', '......HHHHHH', '.....HHHHHHH', '......HHHHHH', '.......HHHHH', '.......HHHHH', '........dHH.'],
  },
  bob: {
    top: 0,
    down: ['...HHHHHH...', '.HHHHHHHHHH.', 'HHHhhHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HH........HH', 'HH........HH', 'HH........HH', 'HHH......HHH', '.dH......Hd.'],
    up: ['...HHHHHH...', '.HHHHHHHHHH.', 'HHHHHHHHHHHH', 'HHHHHHhhHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', 'HHHHHHHHHHHH', '.dHHHHHHHHd.'],
    left: ['...HHHHHH...', '..HHHHHHHHH.', '.HHHHHhhHHHH', '.HHHHHHHHHHH', '.HHHHHHHHHHH', '.HHH..HHHHHH', '......HHHHHH', '......HHHHHH', '......HHHHHH', '......HHHHH.', '.......dHH..'],
  },
  buzz: {
    top: 0,
    down: ['...dddddd...', '.dddddddddd.', 'dddddddddddd', 'dd........dd'],
    up: ['...dddddd...', '.dddddddddd.', 'dddddddddddd', 'dddddddddddd', 'dddddddddddd', 'dddddddddddd', '.dddddddddd.'],
    left: ['...dddddd...', '..ddddddddd.', '.ddddddddddd', '.....ddddddd', '.......ddddd', '........ddd.'],
  },
};
const BUN = { down: ['....HHHH....', '...HHhHHH...', '....HHHH....'], up: ['....HHHH....', '...HHhHHH...', '....HHHH....'], left: ['.......HHH..', '......HHhHH.', '.......HHH..'] };
const SPIKES = { down: ['............', '..H...H..H..', '..HH.HHH.HH.'], up: ['............', '..H...H..H..', '..HH.HHH.HH.'], left: ['............', '....H..H....', '...HH.HHH...'] };
HAIR.bun = { top: -3, down: [...BUN.down, ...HAIR_SHORT.down], up: [...BUN.up, ...HAIR_SHORT.up], left: [...BUN.left, ...HAIR_SHORT.left] };
HAIR.spiky = { top: -3, down: [...SPIKES.down, ...HAIR_SHORT.down], up: [...SPIKES.up, ...HAIR_SHORT.up], left: [...SPIKES.left, ...HAIR_SHORT.left] };

const OUTFIT = {
  tie: { down: [11, ['.....TT.....', '.....TT.....', '.....TT.....', '......T.....']] },
  blazer: { down: [11, ['....WWWW....', '.....WW.....', '.....TT.....', '......T.....']] },
  hoodie: { down: [12, ['....W..W....', '....W..W....']], up: [10, ['..CCCCCCCC..', '..cCCCCCCc..']] },
};
const GLASSES = { down: [6, ['..G.GGGG.G..', '..GGG..GGG..']], left: [6, ['.G.GGGG.....', '.GGG........']] };

function stamp(grid, rows, top) {
  rows.forEach((row, i) => {
    const y = OY + top + i;
    if (y < 0 || y >= GH) return;
    for (let c = 0; c < row.length; c++) if (row[c] !== '.') grid[y][OX + c] = row[c];
  });
}

// pose: stand | walk | sit. frame: walk 0-3; sit 0 rest, 1 typing, 2 hand up.
function personGrid(look, pose, dir, frame) {
  const side = dir === 'left' || dir === 'right';
  const d = side ? 'left' : dir;
  const grid = Array.from({ length: GH }, () => new Array(GW).fill('.'));
  stamp(grid, HEAD[d], 0);
  stamp(grid, pose === 'sit' && frame === 1 ? TORSO_TYPE[d] : TORSO[d], 11);
  if (pose === 'sit') stamp(grid, SIT_LEGS[d], 16);
  else stamp(grid, LEGS[d][pose === 'walk' ? WALK[frame % 4] : 0], 16);
  if (look.outfit === 'dress' && pose !== 'sit') {
    for (const y of [OY + 16, OY + 17]) for (let x = 0; x < GW; x++) if (grid[y][x] === 'P' || grid[y][x] === 'p') grid[y][x] = 'C';
    if (!side) {
      grid[OY + 17][OX + 1] = 'C';
      grid[OY + 17][OX + 10] = 'C';
    }
    for (let y = OY + 18; y < OY + 20; y++) for (let x = 0; x < GW; x++) if (grid[y][x] === 'P' || grid[y][x] === 'p') grid[y][x] = 's';
  }
  const hair = HAIR[look.hairStyle] || HAIR.short;
  stamp(grid, hair[d], hair.top);
  const o = OUTFIT[look.outfit]?.[d];
  if (o) stamp(grid, o[1], o[0]);
  if (look.glasses && GLASSES[d]) stamp(grid, GLASSES[d][1], GLASSES[d][0]);
  if (pose === 'sit' && frame === 2 && !side) {
    // One hand up: the right arm leaves the side and rises beside the head.
    for (let r = 13; r <= 15; r++) grid[OY + r][OX + 10] = r === 13 ? 'C' : '.';
    grid[OY + 11][OX + 10] = 'c';
    grid[OY + 11][OX + 11] = 'c';
    for (let r = 3; r <= 11; r++) {
      grid[OY + r][OX + 12] = r < 5 ? 'S' : 'c';
      grid[OY + r][OX + 13] = r < 5 ? 'S' : 'C';
    }
  }
  if (dir === 'right') for (const row of grid) row.reverse();
  return grid;
}

function paintGrid(grid, colors, outline) {
  const gh = grid.length;
  const gw = grid[0].length;
  const [c, g] = canvas(gw, gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const k = grid[y][x];
      if (k !== '.') rect(g, x, y, 1, 1, colors[k] || '#f0f');
      else if (outline) {
        const n = (yy, xx) => yy >= 0 && yy < gh && xx >= 0 && xx < gw && grid[yy][xx] !== '.';
        if (n(y - 1, x) || n(y + 1, x) || n(y, x - 1) || n(y, x + 1)) rect(g, x, y, 1, 1, outline);
      }
    }
  }
  return c;
}

const spriteCache = new Map();
function person(look, pose, dir, frame, hot) {
  const key = `${look.id}|${pose}|${dir}|${frame}|${hot ? 1 : 0}`;
  let c = spriteCache.get(key);
  if (!c) {
    const colors = {
      S: look.skin[0], s: look.skin[1], E: INK, G: INK,
      H: look.hair, h: shade(look.hair, 1.35), d: shade(look.hair, 0.72),
      C: look.shirt, c: shade(look.shirt, 0.8), P: look.pants, p: shade(look.pants, 0.78),
      K: look.shoes, W: '#f4f1ea', T: look.accent,
    };
    c = paintGrid(personGrid(look, pose, dir, frame), colors, hot ? '#ffe45c' : INK);
    spriteCache.set(key, c);
  }
  return c;
}

// ---------- badges and balloons ----------

// Each app's colour, and a chip drawn after its own app icon.
const SOURCE_STYLE = {
  claude: { color: '#d97757', label: 'Claude Code' },
  codex: { color: '#8a94f6', label: 'Codex' },
  cursor: { color: '#c3c6cf', label: 'Grok Build' },
  grok: { color: '#f4f4f6', label: 'Grok Bot' },
};
// 13×13 maps; `o` is the outline. Codex: the OpenAI knot on a white disc,
// sampled from the logo at twice the pixel density (`unit: 2`), since 13
// pixels cannot hold its strands. Claude Code: a cream spark on orange. Grok Bot: a white face with slanted
// eyes on black. Grok Build: a grey cube with a white top on black.
const CHIP = {
  claude: {
    rows: ['.ooooooooooo.', 'oHHHHHHHHHHHo', 'oCCCCCsCCCCCo', 'oCCsCCsCCsCCo', 'oCCCsCsCsCCCo', 'oCCCCsssCCCCo', 'oCsssssssssCo', 'oCCCCsssCCCCo', 'oCCCsCsCsCCCo', 'oCCsCCsCCsCCo', 'oCCCCCsCCCCCo', 'oCCCCCCCCCCCo', '.ooooooooooo.'],
    colors: { H: '#e8916f', C: '#d97757', s: '#fbf2e6' },
  },
  codex: {
    unit: 2,
    rows: [
      '..........oooooo..........',
      '.......oooooooooooo.......',
      '......ooooWWWWWWoooo......',
      '....ooooWgooooWWWWoooo....',
      '...oooWWoooggoooggWWooo...',
      '...ooWWgoWWWWgooooooWoo...',
      '..ooWWgooWWWoooWWWgooWoo..',
      '.oooWoooWWoooWWWWWWWogooo.',
      '.ooWooWoWWogWWgoogWWooWoo.',
      '.oogoWWoWWoWWooWgooWgoWoo.',
      'ooWooWWoWWoooooWWWooooWWoo',
      'ooWogWWoWWooWWoogWWWooWWoo',
      'ooWooWWogWoWWWWooogWWogWoo',
      'ooWgoWWgoooWWWWoWgoWWooWoo',
      'ooWWooWWWgooWWooWWoWWgoWoo',
      'ooWWooooWWWoooooWWoWWooWoo',
      '.ooWoggooggooWWoWWoWWogoo.',
      '.ooWooWWgoogWWgoWWoWooWoo.',
      '.ooogoWWWWWWWoooWWoooWooo.',
      '..ooWoogWWWoooWWWoogWWoo..',
      '...ooWoooooogWWWWogWWoo...',
      '...oooWWggoooggoooWWooo...',
      '....ooooWWWgoooogWoooo....',
      '......ooooWWWWWWoooo......',
      '.......oooooooooooo.......',
      '..........oooooo..........',
    ],
    colors: { W: '#f4f4f6', g: '#9a96a4' },
  },
  grok: {
    rows: ['.ooooooooooo.', 'oKKKKKKKKKKKo', 'oKKKKKKKKKKKo', 'oKKKWWWWWKKKo', 'oKWWWWWWWWKKo', 'oWWWWWWWKWWKo', 'oWWWWKWWKWWKo', 'oWWWWKWWWKWKo', 'oWWWWWKWWWWKo', 'oWWWWWWWWWWKo', 'oWWWWWWWWWKKo', 'oWWWWWWWWKKKo', '.ooooooooooo.'],
    colors: { K: '#16161a', W: '#f4f4f6' },
  },
  cursor: {
    rows: ['.ooooooooooo.', 'oKKKKKKKKKKKo', 'oKKKKKgKKKKKo', 'oKKKgWWWgKKKo', 'oKKgWWWWWgKKo', 'oKgWWWWWWWgKo', 'oKmmWWWWWddKo', 'oKmmmmgddddKo', 'oKmmmmgddddKo', 'oKmmmmgddddKo', 'oKKmmmgdddKKo', 'oKKKKmgdKKKKo', '.ooooooooooo.'],
    colors: { K: '#16161a', g: '#a4a6ae', W: '#f2f2f2', m: '#80828a', d: '#4c4e56' },
  },
};
const badgeCache = new Map();
function badge(source) {
  if (!badgeCache.has(source)) {
    const chip = CHIP[source] || CHIP.claude;
    const n = chip.rows.length;
    const img = bake(n, n, (g) =>
      chip.rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
          if (ch === '.') return;
          g.fillStyle = ch === 'o' ? INK : chip.colors[ch];
          g.fillRect(x, y, 1, 1);
        }),
      ),
    );
    // Image pixels per chip pixel; a chip is always 13 chip pixels wide.
    img.unit = chip.unit || 1;
    badgeCache.set(source, img);
  }
  return badgeCache.get(source);
}

const BALLOON = ['.WWWWWWWWW.', 'WWWWWWWWWWW', 'WWWWWWWWWWW', 'WWWWWWWWWWW', 'WWWWWWWWWWW', 'WWWWWWWWWWW', 'WWWWWWWWWWW', '.WWWWWWWWW.', '..WWW......', '..WW.......', '..W........'];
const EMOTE = {
  alert: { fill: '#ffd84a', ink: INK, rows: ['....##.....', '....##.....', '....##.....', '....##.....', '...........', '....##.....'] },
  error: { fill: '#ff6b5e', ink: '#fff7f2', rows: ['..#...#....', '...#.#.....', '....#......', '...#.#.....', '..#...#....', '...........'] },
  coffee: { fill: '#f4f1ea', ink: '#7a4a26', rows: ['...#.#.....', '..........', '..#####....', '..#####.#..', '..######...', '...###.....'] },
  note: { fill: '#f4f1ea', ink: '#5a5fb8', rows: ['.....###...', '.....#.#...', '.....#.....', '...###.....', '...##......', '...........'] },
  zzz: { fill: '#f4f1ea', ink: '#5a6a8a', rows: ['......###..', '.......#...', '......###..', '..####.....', '....#......', '..####.....'] },
  heart: { fill: '#f4f1ea', ink: '#e0506a', rows: ['..##.##....', '.#######...', '.#######...', '..#####....', '...###.....', '....#......'] },
  idea: { fill: '#f4f1ea', ink: '#e0a020', rows: ['...###.....', '..#####....', '..#####....', '...###.....', '...###.....', '....#......'] },
  dots0: { fill: '#f4f1ea', ink: '#8a8f9e', rows: ['...........', '...........', '.#..#..#...', '...........', '...........', '...........'] },
};
const balloonCache = new Map();
function balloon(kind, accent) {
  const key = `${kind}|${accent || ''}`;
  if (balloonCache.has(key)) return balloonCache.get(key);
  let c;
  if (kind.startsWith('dots')) {
    // The working balloon: three dots, one lit in the agent's colour.
    const lit = Number(kind.slice(4));
    const grid = BALLOON.map((r) => [...r]);
    c = paintGrid(padGrid(grid), { W: '#f4f1ea' }, INK);
    const g = c.getContext('2d');
    for (let i = 0; i < 3; i++) rect(g, 3 + i * 3, 5, 2, 2, i === lit ? accent || '#5fc8cf' : '#b9bcc7');
  } else {
    const e = EMOTE[kind];
    const grid = BALLOON.map((r) => [...r]);
    c = paintGrid(padGrid(grid), { W: e.fill }, INK);
    const g = c.getContext('2d');
    g.fillStyle = e.ink;
    e.rows.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && g.fillRect(1 + x, 2 + y, 1, 1)));
  }
  balloonCache.set(key, c);
  return c;
}
// One transparent pixel around a map, so its outline has room.
function padGrid(grid) {
  const w = grid[0].length + 2;
  return [new Array(w).fill('.'), ...grid.map((r) => ['.', ...r, '.']), new Array(w).fill('.')];
}

// A name plate: pixel text on a dark rounded plate.
const plateCache = new Map();
function plate(text, color) {
  const key = `${text}|${color}`;
  if (plateCache.has(key)) return plateCache.get(key);
  const w = textWidth(text) + 6;
  const c = bake(w, 9, (g) => {
    rect(g, 1, 0, w - 2, 9, INK);
    rect(g, 0, 1, w, 7, INK);
    rect(g, 1, 1, w - 2, 7, '#3b3346');
    rect(g, 1, 1, w - 2, 1, '#4d445b');
    drawText(g, text, 3, 2, color);
  });
  plateCache.set(key, c);
  return c;
}
