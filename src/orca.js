'use strict';
// Thin wrapper over the Orca CLI, used by the collector (to find which Orca
// terminal each agent runs in) and by office/main.js (to show that terminal).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const CLI = [
  process.env.ORCA_CLI,
  '/Applications/Orca.app/Contents/Resources/bin/orca',
  path.join(os.homedir(), 'Applications/Orca.app/Contents/Resources/bin/orca'),
].find((p) => p && fs.existsSync(p)) || null;

// The CLI reads ORCA_* variables to identify an agent caller. The office acts
// for the person at the keyboard, so it runs the CLI without them.
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ORCA_')));

function orcaJson(args, timeout = 8000) {
  if (!CLI) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(CLI, [...args, '--json'], { env: childEnv, timeout, maxBuffer: 16 * 1024 * 1024 }, (_err, stdout) => {
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}

const HANDLE_RE = /\bORCA_TERMINAL_HANDLE=(term_[0-9a-f-]{8,64})\b/;
const isHandle = (h) => typeof h === 'string' && /^term_[0-9a-f-]{8,64}$/.test(h);

module.exports = { CLI, orcaJson, HANDLE_RE, isHandle };
