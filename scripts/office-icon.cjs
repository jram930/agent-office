// Draws Agent Office's app icon with the office's own sprites.
// Usage: electron scripts/office-icon.cjs <out.png>
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const out = process.argv[process.argv.length - 1];
const lib = ['art.js', 'furniture.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'office', 'renderer', f), 'utf8')).join('\n');

// Runs in the page. A 64×64 scene, scaled 16× to 1024 without smoothing.
function draw() {
  const N = 64;
  const [c, g] = canvas(N, N);
  // Rounded square with a 6 px margin, as macOS icons have.
  const inside = (x, y) => {
    const m = 5;
    const r = 11;
    if (x < m || y < m || x >= N - m || y >= N - m) return false;
    const cx = Math.min(Math.max(x, m + r), N - m - r - 1);
    const cy = Math.min(Math.max(y, m + r), N - m - r - 1);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  const night = new Date(2026, 0, 1, 21, 0);
  const sky = paintSkyline(54, 26, skyAt(night));
  const [scene, sg] = canvas(N, N);
  sg.drawImage(sky, 5, 5);
  rect(sg, 5, 30, 54, 2, '#3d4452');
  for (let x = 5; x < 59; x += 18) rect(sg, x, 5, 1, 26, '#3d4452');
  for (let y = 32; y < N; y += 16) for (let x = 0; x < N; x += 16) paintFloorTile(sg, x, y, 'office', rng(x + y));
  const desk = bake(32, 34, (dg) => paintDesk(dg, 'north', 5));
  const look = { id: 'icon', skin: ['#efc39d', '#d6a27b'], hair: '#4a2f1d', hairStyle: 'short', outfit: 'tee', shirt: '#4f7cc9', pants: '#3b4252', shoes: '#2a2224', accent: '#c8323c', glasses: false };
  const chair = bake(14, 16, (cg) => paintChair(cg, 'down'));
  sg.drawImage(chair, 25, 30);
  sg.drawImage(person(look, 'sit', 'down', 2), 23, 21);
  sg.drawImage(desk, 16, 30);
  sg.drawImage(badge('claude'), 13, 23);
  sg.drawImage(balloon('alert'), 38, 15);
  const [o, og] = canvas(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!inside(x, y)) continue;
    const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
    if (edge) rect(og, x, y, 1, 1, '#2a2232');
  }
  og.save();
  og.beginPath();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
    if (inside(x, y) && !edge) og.rect(x, y, 1, 1);
  }
  og.clip();
  og.drawImage(scene, 0, 0);
  og.restore();
  const [big, bg] = canvas(1024, 1024);
  bg.drawImage(o, 0, 0, 1024, 1024);
  return big.toDataURL('image/png');
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true } });
  await win.loadURL('data:text/html,<!doctype html><title>icon</title>');
  const url = await win.webContents.executeJavaScript(`${lib}\n;(${draw})()`);
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
  app.quit();
});
