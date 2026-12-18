'use strict';
// Agent Office: the agents the collector (src/collector.js) finds in local
// files, drawn as people in an office.
const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Worker } = require('node:worker_threads');
const { execFile } = require('node:child_process');
const orca = require('../src/orca');

// Apps an agent without an Orca terminal opens in.
const APP_BUNDLE = { grok: 'com.anysphere.sand', cursor: 'com.todesktop.230313mzl4w4u92' };
const APP_NAME = { grok: 'Grok Bot', cursor: 'Grok Build' };
const ORCA_BUNDLE = 'com.stablyai.orca';

let win = null;
let worker = null;
let latest = null;
let quitting = false;

// The renderer gets what it draws and shows; Orca handles stay here.
function forRenderer(snap) {
  return {
    now: snap.now,
    counts: snap.counts,
    agents: snap.agents.map((a) => ({
      key: a.key,
      source: a.source,
      status: a.status,
      name: a.name,
      sub: a.sub,
      title: a.title,
      lastTool: a.lastTool,
      lastAt: a.lastAt,
      firstAt: a.firstAt,
      branch: a.branch,
      model: a.model,
      effort: a.effort,
      about: a.about,
      project: a.project,
      inOrca: !!a.term,
      openIn: a.term ? 'Orca' : APP_NAME[a.source] || '',
    })),
  };
}

// The default menu's zoom items would scale the page; the office scales
// itself to the window.
function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
      { role: 'windowMenu' },
    ]),
  );
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 1000,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#15131b',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    title: 'Agent Office',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: !process.env.OFFICE_CAPTURE,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('render-process-gone', (_e, d) => console.error('[renderer gone]', d.reason, d.exitCode));
  win.webContents.on('console-message', (e) => {
    if (process.env.OFFICE_EVAL && e.level !== 'info') console.log('[renderer]', e.message, `${path.basename(e.sourceId || '')}:${e.lineNumber}`);
  });
  win.once('ready-to-show', () => win.show());
  // Test hooks: OFFICE_EVAL runs a script in the page, and
  // OFFICE_CAPTURE=<file.png> saves a screenshot and quits.
  if (process.env.OFFICE_EVAL) setTimeout(() => win.webContents.executeJavaScript(process.env.OFFICE_EVAL).then((v) => v !== undefined && console.log('[OFFICE_EVAL]', JSON.stringify(v))).catch((err) => console.error('[OFFICE_EVAL]', err)), Number(process.env.OFFICE_EVAL_DELAY || 5500));
  if (process.env.OFFICE_CAPTURE) {
    setTimeout(async () => {
      win.webContents.invalidate();
      await new Promise((r) => setTimeout(r, 400));
      const img = await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
      fs.writeFileSync(process.env.OFFICE_CAPTURE, img.toPNG());
      quitting = true;
      app.quit();
    }, Number(process.env.OFFICE_CAPTURE_DELAY || 9000));
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function publish(snap) {
  latest = snap;
  if (win && !win.isDestroyed()) win.webContents.send('office:snapshot', forRenderer(snap));
}

function startCollector() {
  if (process.env.OFFICE_DEMO) {
    require('./demo').start(publish);
    return;
  }
  worker = new Worker(path.join(__dirname, '..', 'src', 'collector.js'));
  worker.on('message', (msg) => {
    if (msg.type === 'error') console.error('[collector]', msg.message);
    else if (msg.type === 'snapshot') publish(msg.snap);
  });
  worker.on('error', (err) => console.error('[collector crashed]', err));
  worker.on('exit', () => {
    if (!quitting) setTimeout(startCollector, 2000);
  });
}

const openBundle = (id) => new Promise((resolve) => execFile('/usr/bin/open', ['-b', id], (err) => resolve(!err)));

// A click on a person: an agent in an Orca terminal shows that terminal in
// Orca; a Grok Bot or Grok Build agent brings its app forward.
ipcMain.handle('office:open', async (_e, key) => {
  const a = latest?.agents.find((x) => x.key === key);
  if (!a) return { ok: false, error: 'That agent has left the office.' };
  if (a.key.startsWith('demo:')) return { ok: false, error: 'A demo agent has nothing to open.' };
  if (a.term?.handle && orca.isHandle(a.term.handle)) {
    const r = await orca.orcaJson(['terminal', 'switch', '--terminal', a.term.handle]);
    if (!r?.ok) return { ok: false, error: 'Orca did not switch to the terminal.' };
    await openBundle(ORCA_BUNDLE);
    return { ok: true, where: 'Orca' };
  }
  if (APP_BUNDLE[a.source]) {
    const ok = await openBundle(APP_BUNDLE[a.source]);
    return ok ? { ok: true, where: APP_NAME[a.source] } : { ok: false, error: `${APP_NAME[a.source]} is not installed.` };
  }
  return { ok: false, error: 'This agent is not running in an Orca terminal.' };
});
ipcMain.handle('office:latest', () => (latest ? forRenderer(latest) : null));

app.setName('Agent Office');
app.whenReady().then(() => {
  buildMenu();
  createWindow();
  startCollector();
  app.on('activate', () => {
    if (!win || win.isDestroyed()) createWindow();
    win.show();
    win.focus();
  });
});
app.on('before-quit', () => {
  quitting = true;
  worker?.terminate();
});
