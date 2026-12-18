'use strict';
// Reads local agent state for Claude Code, Codex, Grok Build (Cursor.app) and Grok Bot and
// posts one snapshot every TICK_MS. Runs as a worker thread from office/main.js, or
// standalone (`npm run probe`) to print one snapshot summary.
// Everything is read-only and stays on this machine.

const { parentPort, isMainThread } = require('node:worker_threads');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { orcaJson, HANDLE_RE, isHandle } = require('./orca');

const HOME = os.homedir();
const PATHS = {
  claudeProjects: path.join(HOME, '.claude/projects'),
  claudeSessions: path.join(HOME, '.claude/sessions'),
  codexDb: path.join(HOME, '.codex/state_5.sqlite'),
  cursorDb: path.join(HOME, 'Library/Application Support/Cursor/User/globalStorage/state.vscdb'),
  grokDir: path.join(HOME, 'Library/Application Support/Grok Bot/sand-client-persistence'),
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const TICK_MS = 2500;
const INITIAL_TAIL_BYTES = 4 * 1024 * 1024;
const MAX_EVENTS = 40_000;
const SOURCES = ['claude', 'codex', 'cursor', 'grok'];
const TOOL_CATS = ['shell', 'read', 'edit', 'search', 'web', 'mcp', 'agent', 'other'];
const STATUS_RANK = { waiting: 0, working: 1, idle: 2, error: 3, done: 4 };

const sessions = new Map();
let events = [];
let eventSeq = 0;
let eventsDirty = false;
const tokenMinutes = new Map();
const tails = new Map();
const claudeFiles = new Map();
const claudeDirMtimes = new Map();
const blobMtimes = new Map();
const grokNames = new Map();
const apps = { claude: false, codex: false, cursor: false, grok: false };
const clock = { discovery: 0, proc: 0, codex: 0, cursor: 0, orca: 0 };
let lastSentSeq = 0;
let prevStatus = new Map();
let firstSnapshot = true;

// ---------- helpers ----------

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
const tidyPath = (p) => String(p || '').split(HOME).join('~');
const endsWithQuestion = (s) => /\?\s*[)*_`"']*\s*$/.test(String(s || '').trim());

function firstMeaningfulLine(s) {
  for (const line of String(s || '').split('\n')) {
    const l = line.trim();
    if (l && !l.startsWith('//') && !l.startsWith('#')) return l;
  }
  return '';
}

function toolCategory(name) {
  const n = String(name || '').toLowerCase();
  if (n.startsWith('mcp__') || n.includes('mcp')) return 'mcp';
  if (/(web|fetch|browser|http|url)/.test(n)) return 'web';
  if (/^(bash|shell|exec|local_shell|run_terminal|terminal|killshell|monitor)/.test(n)) return 'shell';
  if (/(edit|write|apply_patch|create_file|str_replace|notebookedit)/.test(n)) return 'edit';
  if (/(grep|search|glob|find)/.test(n)) return 'search';
  if (/^(read|view|cat|list|ls|notebookread)/.test(n)) return 'read';
  if (/(agent|task|spawn|send_message|sendmessage|subagent|workflow)/.test(n)) return 'agent';
  return 'other';
}

function shortToolName(name) {
  if (!String(name).startsWith('mcp__')) return name;
  const parts = name.split('__');
  const server = (parts[1] || '').replace(/^claude_ai_/, '').replace(/^plugin_[^_]+_/, '');
  return `${server}.${parts.slice(2).join('__')}`;
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function run(cmd, args, maxBuffer = 32 * 1024 * 1024) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer, timeout: 8000 }, (err, stdout) => resolve(err ? null : stdout));
  });
}

async function sqliteJson(db, sql) {
  const out = await run('/usr/bin/sqlite3', ['-readonly', '-json', db, sql]);
  if (out == null) return null;
  try {
    return out.trim() ? JSON.parse(out) : [];
  } catch {
    return null;
  }
}

function session(source, id) {
  const key = `${source}:${id}`;
  let s = sessions.get(key);
  if (!s) {
    s = {
      key, source, id,
      name: '', title: '', cwd: '', branch: '', model: '', effort: '', about: '', sub: '',
      live: false, wasLive: false, liveStatus: '', running: false, waiting: false,
      firstAt: 0, lastAt: 0, lastKind: '', lastText: '', lastTool: '',
      tokens: 0, tools: 0, unread: 0,
      seen: new Set(),
    };
    sessions.set(key, s);
  }
  return s;
}

function push(s, t, kind, cat, label, detail, cmd) {
  if (!t || Number.isNaN(t)) return;
  events.push({
    id: ++eventSeq, t, source: s.source, key: s.key, kind, cat,
    label: clip(label, 40), detail: clip(detail, 180), cmd: cmd ? clip(cmd, 220) : undefined,
  });
  eventsDirty = true;
  if (t >= s.lastAt) {
    s.lastAt = t;
    s.lastKind = kind;
  }
  if (!s.firstAt || t < s.firstAt) s.firstAt = t;
}

function addTokens(s, t, n) {
  if (!t || !n || n < 0) return;
  s.tokens += n;
  const m = Math.floor(t / MIN);
  let b = tokenMinutes.get(m);
  if (!b) tokenMinutes.set(m, (b = { claude: 0, codex: 0, cursor: 0, grok: 0 }));
  b[s.source] += n;
}

// Reads bytes appended to a JSONL file since the last call. The first read of a
// large file starts INITIAL_TAIL_BYTES from the end and drops the partial line.
async function readNew(file, onLine) {
  let st;
  try {
    st = await fsp.stat(file);
  } catch {
    tails.delete(file);
    return null;
  }
  let f = tails.get(file);
  if (!f) {
    const start = Math.max(0, st.size - INITIAL_TAIL_BYTES);
    f = { offset: start, rest: '', skipFirst: start > 0, decoder: new StringDecoder('utf8') };
    tails.set(file, f);
  }
  if (st.size < f.offset) Object.assign(f, { offset: 0, rest: '', skipFirst: false, decoder: new StringDecoder('utf8') });
  if (st.size === f.offset) return st;
  const fh = await fsp.open(file, 'r');
  try {
    const len = st.size - f.offset;
    const buf = Buffer.allocUnsafe(len);
    const { bytesRead } = await fh.read(buf, 0, len, f.offset);
    f.offset += bytesRead;
    const lines = (f.rest + f.decoder.write(buf.subarray(0, bytesRead))).split('\n');
    f.rest = lines.pop();
    if (f.skipFirst) {
      lines.shift();
      f.skipFirst = false;
    }
    for (const line of lines) if (line) onLine(line);
  } finally {
    await fh.close();
  }
  return st;
}

// ---------- Claude Code ----------

async function pollClaudeLive() {
  for (const s of sessions.values()) if (s.source === 'claude') s.live = false;
  let names = [];
  try {
    names = await fsp.readdir(PATHS.claudeSessions);
  } catch {
    return;
  }
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    let j;
    try {
      j = JSON.parse(await fsp.readFile(path.join(PATHS.claudeSessions, n), 'utf8'));
    } catch {
      continue;
    }
    if (!j?.sessionId || !pidAlive(j.pid)) continue;
    const s = session('claude', j.sessionId);
    s.live = true;
    s.wasLive = true;
    s.liveStatus = j.status || '';
    s.name = j.name || s.name;
    s.cwd = j.cwd || s.cwd;
    s.pid = j.pid;
    s.sub = j.entrypoint || 'cli';
    if (!s.firstAt && j.startedAt) s.firstAt = j.startedAt;
    apps.claude = true;
    if (j.cwd) {
      const file = path.join(PATHS.claudeProjects, j.cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${j.sessionId}.jsonl`);
      s.file = file;
      if (!claudeFiles.has(file)) claudeFiles.set(file, j.sessionId);
    }
  }
}

async function discoverClaude(now) {
  if (now - clock.discovery > 5 * MIN) {
    claudeDirMtimes.clear();
    clock.discovery = now;
  }
  let dirs = [];
  try {
    dirs = await fsp.readdir(PATHS.claudeProjects, { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const dp = path.join(PATHS.claudeProjects, d.name);
    const st = await fsp.stat(dp).catch(() => null);
    if (!st || claudeDirMtimes.get(dp) === st.mtimeMs) continue;
    claudeDirMtimes.set(dp, st.mtimeMs);
    const names = await fsp.readdir(dp).catch(() => []);
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue;
      const fp = path.join(dp, n);
      if (claudeFiles.has(fp)) continue;
      const fst = await fsp.stat(fp).catch(() => null);
      if (fst && now - fst.mtimeMs < DAY) claudeFiles.set(fp, n.slice(0, -6));
    }
  }
}

async function pollClaudeTranscripts(now) {
  await discoverClaude(now);
  for (const [file, sid] of claudeFiles) {
    const st = await readNew(file, (line) => onClaudeLine(sid, line));
    if (!st || now - st.mtimeMs > DAY) {
      claudeFiles.delete(file);
      tails.delete(file);
    }
  }
}

function onClaudeLine(fileSessionId, line) {
  const isTitle = line.startsWith('{"type":"ai-title"');
  const isAssistant = !isTitle && line.includes('"type":"assistant"');
  const isUser = !isTitle && !isAssistant && line.includes('"type":"user"');
  if (!isTitle && !isAssistant && !isUser) return;
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return;
  }
  const s = session('claude', j.sessionId || fileSessionId);
  if (j.type === 'ai-title') {
    if (j.aiTitle) s.title = j.aiTitle;
    return;
  }
  if (j.type !== 'assistant' && j.type !== 'user') return;
  const t = Date.parse(j.timestamp);
  if (j.cwd) s.cwd = j.cwd;
  if (j.gitBranch && j.gitBranch !== 'HEAD') s.branch = j.gitBranch;
  const m = j.message || {};

  if (j.type === 'assistant') {
    if (m.model && !m.model.startsWith('<')) s.model = m.model;
    if (j.effort) s.effort = j.effort;
    if (m.usage && m.id && !s.seen.has(m.id)) {
      s.seen.add(m.id);
      if (s.seen.size > 5000) s.seen.clear();
      const u = m.usage;
      addTokens(s, t, (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0));
    }
    for (const b of m.content || []) {
      if (b.type === 'tool_use') claudeTool(s, t, b, j.isSidechain);
      else if (b.type === 'text' && b.text?.trim() && !j.isSidechain) {
        s.lastText = b.text;
        push(s, t, 'reply', 'reply', 'reply', firstMeaningfulLine(b.text) || b.text);
      }
    }
    return;
  }

  if (j.isMeta || j.isSidechain) return;
  const c = m.content;
  if (Array.isArray(c) && c.some((b) => b.type === 'tool_result')) {
    for (const b of c) {
      if (b.type === 'tool_result' && b.is_error) {
        const txt = typeof b.content === 'string' ? b.content : (b.content || []).map((x) => x.text || '').join(' ');
        push(s, t, 'error', 'other', 'error', firstMeaningfulLine(txt) || 'tool error');
      }
    }
    return;
  }
  if (j.isCompactSummary) return;
  const text = (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join(' ') : '').trim();
  if (!text || text.startsWith('<') || text.startsWith('[Request interrupted') || text.startsWith('This session is being continued from a previous conversation')) return;
  s.lastUser = text;
  push(s, t, 'prompt', 'prompt', 'you', text);
}

function claudeTool(s, t, b, sidechain) {
  const name = b.name || 'tool';
  const input = b.input || {};
  const cat = toolCategory(name);
  let detail;
  if (typeof input.command === 'string') detail = input.command;
  else if (input.file_path || input.notebook_path || input.path) detail = tidyPath(input.file_path || input.notebook_path || input.path);
  else if (input.pattern) detail = input.pattern;
  else detail = input.url || input.query || input.description || input.prompt || input.skill || input.subject || JSON.stringify(input);
  const label = shortToolName(name);
  s.tools++;
  s.lastTool = `${label} ${clip(detail, 70)}`;
  const cmd = cat === 'shell' && typeof input.command === 'string' ? input.command : undefined;
  push(s, t, 'tool', cat, sidechain ? `↳${label}` : label, detail, cmd);
}

// ---------- Codex ----------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A thread whose codex process is still running in an Orca terminal is
// loaded however long it has been idle, like a running Claude session.
async function pollCodex(now) {
  const since = now - DAY;
  const open = [...orca.codexThreads.keys()].filter((id) => UUID_RE.test(id));
  const alsoOpen = open.length ? ` or id in (${open.map((id) => `'${id}'`).join(',')})` : '';
  const rows = await sqliteJson(
    PATHS.codexDb,
    `select id, title, cwd, git_branch as branch, model, reasoning_effort as effort, tokens_used as tokens,
       coalesce(updated_at_ms, updated_at * 1000) as updatedAt,
       coalesce(created_at_ms, created_at * 1000) as createdAt,
       rollout_path as rollout, agent_nickname as nick, agent_role as role,
       archived, thread_source as threadSource
     from threads where coalesce(updated_at_ms, updated_at * 1000) > ${since}${alsoOpen}
     order by updatedAt desc limit 120`,
  );
  if (!rows) return;
  for (const r of rows) {
    const s = session('codex', r.id);
    s.title = clip(r.title || s.title, 140);
    s.cwd = r.cwd || s.cwd;
    s.branch = r.branch || s.branch;
    s.model = r.model || s.model;
    s.effort = r.effort || s.effort;
    s.name = r.nick || s.name;
    s.sub = r.role || (r.threadSource && r.threadSource !== 'user' ? r.threadSource : 'thread');
    s.archived = !!r.archived;
    if (!s.firstAt && r.createdAt) s.firstAt = r.createdAt;
    if (r.rollout) {
      s.file = r.rollout;
      if (!tails.has(r.rollout)) await seedCodexTurn(r.rollout, s);
      await readNew(r.rollout, (line) => onCodexLine(s, line));
    }
  }
  for (const s of sessions.values()) {
    if (s.source !== 'codex') continue;
    s.live = s.sub === 'thread' && orca.codexThreads.has(s.id);
    if (s.live) s.wasLive = true;
  }
}

// A long Codex turn can write more than INITIAL_TAIL_BYTES, which puts its
// start before the part of the file the first read covers. Before that read,
// the last turn start or end ahead of it is found by reading backwards, so a
// turn already under way shows as running.
const TURN_MARKS = ['task_started', 'task_complete', 'turn_aborted'].map((t) => [t, Buffer.from(`"type":"event_msg","payload":{"type":"${t}"`)]);
const SEED_CHUNK = 1024 * 1024;
const SEED_LIMIT = 64 * 1024 * 1024;
async function seedCodexTurn(file, s) {
  const st = await fsp.stat(file).catch(() => null);
  if (!st || st.size <= INITIAL_TAIL_BYTES) return;
  const overlap = 64;
  const buf = Buffer.allocUnsafe(SEED_CHUNK + overlap);
  const fh = await fsp.open(file, 'r');
  try {
    let end = st.size - INITIAL_TAIL_BYTES;
    const stop = Math.max(0, end - SEED_LIMIT);
    while (end > stop) {
      const start = Math.max(stop, end - SEED_CHUNK);
      const { bytesRead } = await fh.read(buf, 0, Math.min(end + overlap, st.size) - start, start);
      const chunk = buf.subarray(0, bytesRead);
      let at = -1;
      let kind = '';
      for (const [t, mark] of TURN_MARKS) {
        const i = chunk.lastIndexOf(mark);
        if (i > at) [at, kind] = [i, t];
      }
      if (kind) {
        s.running = kind === 'task_started';
        return;
      }
      end = start;
    }
  } finally {
    await fh.close();
  }
}

function onCodexLine(s, line) {
  const head = line.slice(0, 120);
  if (/"type":"(world_state|session_meta|turn_context)"/.test(head)) return;
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return;
  }
  const t = Date.parse(j.timestamp);
  const p = j.payload || {};
  if (j.type === 'token_usage_record') {
    const u = p.usage || {};
    addTokens(s, t, (u.input_tokens || 0) - (u.cached_input_tokens || 0) + (u.output_tokens || 0));
    return;
  }
  if (j.type === 'event_msg') {
    switch (p.type) {
      case 'task_started':
        s.running = true;
        s.waiting = false;
        break;
      case 'task_complete':
        s.running = false;
        s.waiting = false;
        if (p.last_agent_message) s.lastText = p.last_agent_message;
        push(s, t, 'done', 'done', 'done', firstMeaningfulLine(p.last_agent_message) || 'turn complete');
        break;
      case 'turn_aborted':
        s.running = false;
        push(s, t, 'error', 'other', 'aborted', 'turn aborted');
        break;
      case 'error':
        push(s, t, 'error', 'other', 'error', p.message || 'error');
        break;
      default:
        if (/approval/.test(p.type || '')) {
          s.waiting = true;
          push(s, t, 'ask', 'ask', 'approve?', [].concat(p.command || []).join(' ') || p.reason || p.type);
        }
    }
    return;
  }
  if (j.type !== 'response_item') return;
  if (p.type === 'message') {
    const text = (p.content || []).map((c) => c.text || '').join(' ').trim();
    if (!text) return;
    if (p.role === 'user' && !text.startsWith('<')) {
      s.waiting = false;
      s.lastUser = text;
      push(s, t, 'prompt', 'prompt', 'you', text);
    } else if (p.role === 'assistant') {
      s.lastText = text;
      push(s, t, 'reply', 'reply', 'reply', firstMeaningfulLine(text) || text);
    }
    return;
  }
  if (p.type !== 'function_call' && p.type !== 'custom_tool_call' && p.type !== 'local_shell_call') return;
  const name = p.name || (p.type === 'local_shell_call' ? 'shell' : 'tool');
  const input = p.type === 'custom_tool_call' ? p.input : p.arguments;
  let args = null;
  if (typeof input === 'string' && input.trim().startsWith('{')) {
    try {
      args = JSON.parse(input);
    } catch {}
  }
  if (/request_user_input/.test(name)) {
    s.waiting = true;
    push(s, t, 'ask', 'ask', 'ask', args?.question || args?.prompt || args?.message || 'needs your input');
    return;
  }
  let cmd;
  if (p.type === 'local_shell_call') cmd = [].concat(p.action?.command || []).join(' ');
  if (!cmd && args) cmd = Array.isArray(args.command) ? args.command.join(' ') : args.cmd || (typeof args.command === 'string' ? args.command : undefined);
  if (!cmd && typeof input === 'string') {
    const m = input.match(/\bcmd\s*:\s*(["'`])((?:\\.|(?!\1).){1,400})\1/);
    if (m) cmd = m[2];
  }
  if (cmd) cmd = cmd.replace(/^(?:\/bin\/)?(?:bash|zsh|sh) -l?c /, '');
  const cat = cmd ? 'shell' : toolCategory(name);
  const detail = cmd || (args ? args.message || args.prompt || args.description || args.path || JSON.stringify(args) : firstMeaningfulLine(input));
  s.tools++;
  s.lastTool = `${name} ${clip(detail, 70)}`;
  push(s, t, 'tool', cat, name, detail, cmd);
}

// ---------- Grok Build: Cursor.app's local composers ----------

async function pollCursor(now) {
  const rows = await sqliteJson(
    PATHS.cursorDb,
    `select substr(key, 14) as id,
       json_extract(value, '$.name') as name,
       json_extract(value, '$.status') as status,
       coalesce(json_extract(value, '$.lastUpdatedAt'), json_extract(value, '$.createdAt')) as at,
       json_extract(value, '$.unifiedMode') as mode,
       json_extract(value, '$.totalLinesAdded') as added,
       json_extract(value, '$.totalLinesRemoved') as removed
     from cursorDiskKV
     where key like 'composerData:%' and key <> 'composerData:empty-state-draft'`,
  );
  if (!rows) return;
  for (const r of rows) {
    const at = Number(r.at) || 0;
    if (!at) continue;
    const s = session('cursor', r.id);
    s.title = r.name || 'untitled composer';
    s.name = 'composer';
    s.sub = r.mode || 'agent';
    s.running = r.status === 'generating';
    if (at > s.lastAt && now - at < DAY) push(s, at, 'tool', 'edit', 'composer', `${s.title} (+${r.added || 0} −${r.removed || 0})`);
    if (at > s.lastAt) s.lastAt = at;
  }
}

// ---------- Grok Bot (and the Grok Build cloud agents it launches) ----------

function grokKey(file) {
  if (grokNames.has(file)) return grokNames.get(file);
  let key = null;
  if (file.endsWith('.blob')) {
    const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    const bytes = [];
    for (const ch of file.slice(0, -5).toUpperCase()) {
      const v = alpha.indexOf(ch);
      if (v < 0) {
        bytes.length = 0;
        break;
      }
      value = (value << 5) | v;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    if (bytes.length) key = Buffer.from(bytes).toString('utf8');
  }
  grokNames.set(file, key);
  return key;
}

async function readBlobIfChanged(file) {
  const full = path.join(PATHS.grokDir, file);
  const st = await fsp.stat(full).catch(() => null);
  if (!st || blobMtimes.get(full) === st.mtimeMs) return null;
  blobMtimes.set(full, st.mtimeMs);
  try {
    return JSON.parse(await fsp.readFile(full, 'utf8')).value ?? null;
  } catch {
    return null;
  }
}

async function pollGrok(now) {
  let names;
  try {
    names = await fsp.readdir(PATHS.grokDir);
  } catch {
    return;
  }
  const keyed = names.map((n) => [grokKey(n), n]).filter(([k]) => k);
  for (const [k, n] of keyed) {
    if (!k.endsWith('.roster.last-roster')) continue;
    const v = await readBlobIfChanged(n);
    if (v) onGrokRoster(v);
  }
  for (const [k, n] of keyed) {
    if (k.endsWith('.cloud-agents.infos')) {
      const v = await readBlobIfChanged(n);
      if (v) onCursorCloud(v, now);
      continue;
    }
    const m = k.match(/\.transcript\.replicas\.([0-9a-f-]{36})$/);
    if (m) {
      const v = await readBlobIfChanged(n);
      if (v) onGrokTranscript(m[1], v);
    }
  }
}

function onGrokRoster(v) {
  for (const r of v.rows || []) {
    if (r.isRemovedFromSidebar) continue;
    const s = session('grok', r.id);
    s.name = r.name || s.name;
    s.color = r.avatarColor;
    s.sub = r.isGroup ? 'group' : 'agent';
    s.title = clip(r.title || r.description || '', 140);
    s.about = clip(r.description || '', 240);
    s.lastText = r.lastEntry?.text || r.lastEntry?.sessionPreview?.text || s.lastText;
    s.waiting = !!r.awaitingUserResponse;
    s.unread = r.unreadCount || 0;
    const at = r.lastActivityAt || r.updatedAt || 0;
    if (at > s.lastAt) s.lastAt = at;
  }
}

function onGrokTranscript(id, v) {
  const s = session('grok', id);
  for (const e of v.entries || []) {
    if (!(e.seq > (s.maxSeq ?? -1))) continue;
    s.maxSeq = e.seq;
    const t = e.timestampMs;
    const msg = e.message || {};
    const text = typeof msg.content === 'string' ? msg.content : '';
    if (e.kind === 'send-message') {
      if (msg.type === 'cursor-agent') {
        s.tools++;
        push(s, t, 'tool', 'agent', 'cursor-agent', msg.title || 'launched a Grok Build cloud agent');
      } else if (msg.type === 'secret-request') push(s, t, 'ask', 'ask', 'secret?', 'asked for a credential');
      else push(s, t, 'reply', 'reply', 'reply', firstMeaningfulLine(text) || msg.type || 'message');
    } else if (e.kind === 'message') push(s, t, 'prompt', 'prompt', 'you', text || 'message');
  }
}

function onCursorCloud(v, now) {
  for (const e of v.entries || []) {
    const i = e.info || {};
    const at = i.lastActivityAtMs || i.updatedAtMs || 0;
    if (!at || now - at > DAY) continue;
    const s = session('cursor', i.bcId || e.bcId);
    s.sub = 'cloud';
    s.name = 'cloud agent';
    s.title = i.name || 'Grok Build cloud agent';
    s.cloudStatus = i.status || '';
    s.running = /run|creat|pend|start|progress|queue/i.test(s.cloudStatus);
    s.branch = i.branchName || s.branch;
    s.pr = i.prNumber || null;
    s.linesAdded = i.linesAdded || 0;
    s.linesRemoved = i.linesRemoved || 0;
    if (!s.startSeen) {
      s.startSeen = true;
      if (s.running) push(s, at, 'tool', 'agent', 'cloud run', s.title);
    }
    if (i.status === 'finished' && !s.doneSeen) {
      s.doneSeen = true;
      push(s, at, 'done', 'done', 'done', s.title + (s.pr ? ` · PR #${s.pr}` : ''));
    }
    if (at > s.lastAt) s.lastAt = at;
  }
}

// ---------- processes ----------

async function scanProcesses() {
  const out = await run('/bin/ps', ['-axo', 'comm=']);
  if (out == null) return;
  const lines = out.split('\n').map((l) => l.trim());
  apps.codex = lines.some((l) => /(^|\/)codex$/i.test(l) || l.includes('Codex.app/Contents/MacOS/'));
  apps.cursor = lines.some((l) => l.includes('Cursor.app/Contents/MacOS/'));
  apps.grok = lines.some((l) => l.includes('Grok Bot.app/Contents/MacOS/'));
  apps.claude = lines.some((l) => /(^|\/)claude$/.test(l)) || [...sessions.values()].some((s) => s.source === 'claude' && s.live);
}

// ---------- Orca terminals ----------
// Orca sets ORCA_TERMINAL_HANDLE in each terminal it starts, so a running
// claude or codex process names the Orca terminal it lives in. Only that
// variable is taken from the process environment; the rest is dropped unread.

const orca = { handles: new Map(), pidHandle: new Map(), codexThreads: new Map(), workspaces: [], workspacesAt: 0, busy: false, lsofAt: 0, okAt: 0 };
const ORCA_GRACE_MS = 20_000;

// Orca's workspace names, longest path first so a nested workspace wins. A
// failed list keeps the names from the last one.
async function pollWorkspaces(now) {
  const list = (await orcaJson(['worktree', 'list']))?.result?.worktrees;
  if (!Array.isArray(list)) return;
  orca.workspaces = list
    .filter((w) => typeof w.path === 'string' && typeof w.displayName === 'string' && w.displayName.trim())
    .map((w) => ({ path: w.path.replace(/\/+$/, ''), name: w.displayName.trim() }))
    .sort((a, b) => b.path.length - a.path.length);
  orca.workspacesAt = now;
}

const workspaceName = (cwd) => (cwd && orca.workspaces.find((w) => cwd === w.path || cwd.startsWith(w.path + '/'))?.name) || '';

// Builds new maps and swaps them in at the end, so a snapshot taken while a
// poll is in flight sees the previous links. A failed list keeps them for
// ORCA_GRACE_MS before dropping them.
async function pollOrca(now) {
  if (now - orca.workspacesAt > 30_000) await pollWorkspaces(now);
  const list = (await orcaJson(['terminal', 'list']))?.result?.terminals;
  if (!Array.isArray(list)) {
    if (now - orca.okAt > ORCA_GRACE_MS) {
      orca.handles = new Map();
      orca.pidHandle = new Map();
      orca.codexThreads = new Map();
    }
    return;
  }
  const handles = new Map();
  for (const t of list) {
    if (t.connected && t.writable && !t.orphaned && isHandle(t.handle)) handles.set(t.handle, t.title || '');
  }
  const ps = await run('/bin/ps', ['-axo', 'pid=,comm=']);
  const agentPids = [];
  const codexPids = new Set();
  for (const line of String(ps || '').split('\n')) {
    const m = /^\s*(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    const base = path.basename(m[2].trim());
    if (base === 'claude' || base === 'codex') agentPids.push(m[1]);
    if (base === 'codex') codexPids.add(m[1]);
  }
  const pidHandle = new Map();
  if (agentPids.length) {
    const env = await run('/bin/ps', ['-E', '-ww', '-o', 'pid=,command=', '-p', agentPids.join(',')]);
    for (const line of String(env || '').split('\n')) {
      const pid = /^\s*(\d+)\s/.exec(line)?.[1];
      const h = HANDLE_RE.exec(line)?.[1];
      if (pid && h && handles.has(h)) pidHandle.set(Number(pid), h);
    }
  }
  // A codex process keeps its threads' rollout files open; the file name ends
  // with the thread id.
  let codexThreads = orca.codexThreads;
  const linkedCodex = [...codexPids].filter((p) => pidHandle.has(Number(p)));
  if (!linkedCodex.length) {
    codexThreads = new Map();
  } else if (now - orca.lsofAt > 10_000) {
    orca.lsofAt = now;
    const out = await run('/usr/sbin/lsof', ['-p', linkedCodex.join(','), '-Fpn']);
    if (out != null) {
      codexThreads = new Map();
      let handle = null;
      for (const line of out.split('\n')) {
        if (line[0] === 'p') handle = pidHandle.get(Number(line.slice(1))) || null;
        const id = line[0] === 'n' && /rollout-[^/]*?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(line)?.[1];
        if (handle && id) codexThreads.set(id, handle);
      }
    }
  }
  Object.assign(orca, { handles, pidHandle, codexThreads, okAt: now });
}

function termOf(s) {
  let handle = null;
  if (s.source === 'claude' && s.live && s.pid) handle = orca.pidHandle.get(s.pid);
  else if (s.source === 'codex' && s.sub === 'thread') handle = orca.codexThreads.get(s.id);
  return handle && orca.handles.has(handle) ? { handle, title: orca.handles.get(handle), file: s.file || null } : null;
}

// ---------- snapshot ----------

// A Claude or Codex session whose process was seen running and has since
// exited is done, however recent its last activity.
function statusOf(s, now) {
  const age = now - (s.lastAt || 0);
  if (s.wasLive && !s.live && (s.source === 'claude' || s.source === 'codex')) return 'done';
  switch (s.source) {
    case 'claude':
      if (s.live) {
        if (s.liveStatus === 'busy') return 'working';
        if (s.liveStatus && s.liveStatus !== 'idle') return 'waiting';
        return s.lastKind === 'reply' && endsWithQuestion(s.lastText) ? 'waiting' : 'idle';
      }
      return age < 2 * MIN ? 'working' : 'done';
    case 'codex':
      if (s.waiting) return 'waiting';
      if (s.running && age < 20 * MIN) return 'working';
      if (s.lastKind === 'done' && endsWithQuestion(s.lastText) && age < 3 * HOUR) return 'waiting';
      return age < 2 * HOUR ? 'idle' : 'done';
    case 'cursor':
      if (s.sub === 'cloud') {
        if (s.running) return 'working';
        return /fail|error|cancel/i.test(s.cloudStatus || '') ? 'error' : 'done';
      }
      if (s.running && age < 20 * MIN) return 'working';
      return age < 2 * HOUR ? 'idle' : 'done';
    case 'grok':
      if (s.waiting) return 'waiting';
      return age < 3 * MIN ? 'working' : 'idle';
    default:
      return 'idle';
  }
}

function bucketize(list, start, size, count, pick) {
  const out = Array.from({ length: count }, () => pick.init());
  for (const e of list) {
    const i = Math.floor((e.t - start) / size);
    if (i >= 0 && i < count) pick.add(out[i], e);
  }
  return out;
}

// Drops leading `cd <dir> &&` hops so the command that does the work leads.
function stripCd(cmd) {
  return cmd.replace(/^(\s*cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*)+/, '');
}

function classifyCommand(cmd) {
  const c = cmd.toLowerCase();
  if (/\brm\s+-[a-z]*r[a-z]*f|\bsudo\b|push\s+(-f|--force)|reset\s+--hard|chmod\s+777|\bdrop\s+table|kubectl\s+delete|clean\s+-[a-z]*f/.test(c)) return 'danger';
  if (/\bgit\s+push|\bgt\s+(submit|ss|sync)\b|\bgh\s+pr\s+(create|merge)|\bnpm\s+publish|\bhelm\s+(upgrade|install)|\bvercel\s+(deploy|--prod)/.test(c)) return 'ship';
  const head = stripCd(c);
  const first = head.split(/\s*(?:&&|\|\||;|\|)\s*/)[0];
  if (/\b(vitest|jest|pytest|tsc|oxlint|typecheck|playwright|lint(:\S+)?|test(:\S+)?)\b/.test(first)) return 'test';
  if (/^(git|gt|gh)\b/.test(first)) return 'git';
  if (/^(curl|wget|ssh|scp|kubectl|aws|http)\b/.test(first)) return 'net';
  if (/^(cat|ls|grep|rg|find|sed -n|head|tail|wc|jq|less|tree|stat|which|echo|pwd|sqlite3)\b/.test(first)) return 'read';
  return 'run';
}

function buildSnapshot(now) {
  if (eventsDirty) {
    events.sort((a, b) => a.t - b.t);
    eventsDirty = false;
  }
  const cutoff = now - DAY;
  let drop = 0;
  while (drop < events.length && events[drop].t < cutoff) drop++;
  if (drop) events = events.slice(drop);
  if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS);
  for (const m of tokenMinutes.keys()) if (m * MIN < cutoff) tokenMinutes.delete(m);

  const agents = [];
  const bySource = Object.fromEntries(SOURCES.map((k) => [k, { sessions24h: 0, live: 0, working: 0, waiting: 0, idle: 0, events1h: 0, tokens24h: 0, lastAt: 0, app: apps[k] }]));
  const alerts = [];
  const nextStatus = new Map();
  for (const s of sessions.values()) {
    let status = statusOf(s, now);
    // An agent still open in an Orca terminal is waiting at its prompt.
    if (status === 'done' && termOf(s)) status = 'idle';
    nextStatus.set(s.key, status);
    const prev = prevStatus.get(s.key);
    if (!firstSnapshot && status === 'waiting' && prev && prev !== 'waiting') alerts.push(s.key);
    if (now - (s.lastAt || 0) > DAY && !s.live) continue;
    if (s.source === 'claude' && !s.lastAt && !s.live) continue;
    const src = bySource[s.source];
    src.sessions24h++;
    if (s.live) src.live++;
    if (status === 'working') src.working++;
    if (status === 'waiting') src.waiting++;
    if (status === 'idle') src.idle++;
    src.lastAt = Math.max(src.lastAt, s.lastAt || 0);
    agents.push({ s, status });
  }
  prevStatus = nextStatus;

  agents.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || (b.s.lastAt || 0) - (a.s.lastAt || 0));
  const top = agents.slice(0, 60);

  const recentByKey = new Map(top.map(({ s }) => [s.key, []]));
  for (let i = events.length - 1; i >= 0; i--) {
    const arr = recentByKey.get(events[i].key);
    if (arr && arr.length < 16) arr.push(events[i]);
  }

  const hourAgo = now - HOUR;
  const kinds1h = { prompt: 0, tool: 0, reply: 0, done: 0, ask: 0, error: 0 };
  for (const e of events) {
    if (e.t < hourAgo) continue;
    bySource[e.source].events1h++;
    if (e.kind in kinds1h) kinds1h[e.kind]++;
  }
  for (const b of tokenMinutes.values()) for (const k of SOURCES) bySource[k].tokens24h += b[k];

  // Agent-hours today: per session, gaps of ≤ 5 min between events count as
  // working time; each isolated burst adds 30 s.
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const lastByKey = new Map();
  let activeMs = 0;
  const perAgentMs = new Map();
  for (const e of events) {
    if (e.t < midnight.getTime()) continue;
    const prev = lastByKey.get(e.key);
    const add = prev != null && e.t - prev <= 5 * MIN ? e.t - prev : 30_000;
    activeMs += add;
    perAgentMs.set(e.key, (perAgentMs.get(e.key) || 0) + add);
    lastByKey.set(e.key, e.t);
  }
  const perAgentHours = [...perAgentMs.values()].map((ms) => ms / HOUR).sort((a, b) => a - b);

  const minuteStart = Math.floor(now / MIN) * MIN - 89 * MIN;
  const activity = bucketize(events, minuteStart, MIN, 90, {
    init: () => ({ claude: 0, codex: 0, cursor: 0, grok: 0 }),
    add: (b, e) => b[e.source]++,
  });
  const tokens = Array.from({ length: 90 }, (_, i) => {
    const b = tokenMinutes.get(Math.floor(minuteStart / MIN) + i);
    return b ? { ...b } : { claude: 0, codex: 0, cursor: 0, grok: 0 };
  });
  const day = bucketize(events, now - DAY, 30 * MIN, 48, { init: () => ({ n: 0 }), add: (b) => b.n++ }).map((b) => b.n);
  const heatStart = Math.floor(now / (5 * MIN)) * 5 * MIN - 35 * 5 * MIN;
  const heat = bucketize(events.filter((e) => e.kind === 'tool'), heatStart, 5 * MIN, 36, {
    init: () => Object.fromEntries(TOOL_CATS.map((c) => [c, 0])),
    add: (b, e) => {
      b[TOOL_CATS.includes(e.cat) ? e.cat : 'other']++;
    },
  });

  const nameOf = (s) => {
    const project = s.cwd ? path.basename(s.cwd) : '';
    if (s.source === 'grok' || s.source === 'cursor') return s.name || s.sub;
    return workspaceName(s.cwd) || s.name || project || s.id.slice(0, 8);
  };
  const keyNames = new Map(agents.map(({ s }) => [s.key, nameOf(s)]));
  const decorate = (e) => ({ ...e, agent: keyNames.get(e.key) || '' });

  const trace = [];
  for (let i = events.length - 1; i >= 0 && trace.length < 120; i--) trace.push(decorate(events[i]));
  const shell = [];
  const shellCounts = { danger: 0, ship: 0, test: 0, git: 0, net: 0, read: 0, run: 0 };
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (!e.cmd) continue;
    const cls = classifyCommand(e.cmd);
    shellCounts[cls]++;
    if (shell.length < 40) shell.push({ ...decorate(e), cmd: stripCd(e.cmd), cls });
  }
  let toolsToday = 0;
  let errorsToday = 0;
  for (const e of events) {
    if (e.t < midnight.getTime()) continue;
    if (e.kind === 'tool') toolsToday++;
    else if (e.kind === 'error') errorsToday++;
  }

  const fresh = firstSnapshot ? [] : events.filter((e) => e.id > lastSentSeq && e.t > now - 2 * MIN).slice(-80).map((e) => ({ source: e.source, cat: e.cat, kind: e.kind }));
  lastSentSeq = eventSeq;

  const agentOut = top.map(({ s, status }) => ({
    key: s.key,
    source: s.source,
    status,
    name: nameOf(s),
    project: s.cwd ? path.basename(s.cwd) : '',
    cwd: tidyPath(s.cwd),
    branch: s.branch,
    model: s.model,
    effort: s.effort,
    about: s.about,
    sub: s.sub,
    title: clip(s.title, 160),
    lastText: clip(s.lastText, 280),
    lastUser: clip(s.lastUser, 200),
    lastTool: clip(s.lastTool, 120),
    lastAt: s.lastAt,
    firstAt: s.firstAt,
    tokens: s.tokens,
    tools: s.tools,
    unread: s.unread,
    pr: s.pr || null,
    color: s.color || null,
    term: termOf(s),
    recent: (recentByKey.get(s.key) || []).map(decorate),
  }));
  const alertAgents = alerts.map((k) => agentOut.find((a) => a.key === k)).filter(Boolean);
  firstSnapshot = false;

  return {
    now,
    user: os.userInfo().username,
    host: os.hostname().replace(/\.local$|\.lan$/, ''),
    apps: { ...apps },
    sources: bySource,
    agents: agentOut,
    counts: {
      working: agents.filter((a) => a.status === 'working').length,
      waiting: agents.filter((a) => a.status === 'waiting').length,
      idle: agents.filter((a) => a.status === 'idle').length,
      sessions24h: agents.length,
      tokens24h: SOURCES.reduce((n, k) => n + bySource[k].tokens24h, 0),
      toolsToday,
      errorsToday,
      events24h: events.length,
      agentHoursToday: activeMs / HOUR,
      agentsToday: perAgentHours.length,
      medianAgentHours: perAgentHours.length ? perAgentHours[Math.floor(perAgentHours.length / 2)] : 0,
    },
    kinds1h,
    series: { minuteStart, activity, tokens, day, heatStart, heat },
    trace,
    shell,
    shellCounts,
    fresh,
    alerts: alertAgents,
  };
}

// ---------- loop ----------

async function collect() {
  const now = Date.now();
  if (now - clock.proc > 5000) {
    clock.proc = now;
    await scanProcesses();
  }
  await pollClaudeLive();
  await pollClaudeTranscripts(now);
  if (now - clock.codex > 4000) {
    clock.codex = now;
    await pollCodex(now);
  }
  if (now - clock.cursor > 15_000) {
    clock.cursor = now;
    await pollCursor(now);
  }
  await pollGrok(now);
  if (now - clock.orca > 5000 && !orca.busy) {
    clock.orca = now;
    orca.busy = true;
    const done = pollOrca(now).finally(() => (orca.busy = false));
    if (isMainThread) await done;
  }
}

async function loop() {
  const started = performance.now();
  try {
    await collect();
  } catch (err) {
    parentPort?.postMessage({ type: 'error', message: String(err?.stack || err) });
  }
  const snap = buildSnapshot(Date.now());
  snap.collectMs = Math.round(performance.now() - started);
  parentPort.postMessage({ type: 'snapshot', snap });
  setTimeout(loop, TICK_MS);
}

if (isMainThread) {
  (async () => {
    const t0 = performance.now();
    await collect();
    const snap = buildSnapshot(Date.now());
    const ms = Math.round(performance.now() - t0);
    console.log(`collected in ${ms} ms · events ${snap.counts.events24h} · agents ${snap.agents.length}`);
    console.log('apps', snap.apps);
    console.log('counts', snap.counts);
    for (const k of SOURCES) console.log(k.padEnd(7), snap.sources[k]);
    for (const a of snap.agents.slice(0, 14)) {
      console.log(`${a.status.padEnd(8)} ${a.source.padEnd(7)} ${String(a.name).padEnd(22).slice(0, 22)} ${a.term ? 'ORCA ' : '     '}${clip(a.title || a.lastText, 60)}`);
    }
    console.log('trace');
    for (const e of snap.trace.slice(0, 10)) console.log(new Date(e.t).toTimeString().slice(0, 8), e.source.padEnd(7), e.label.padEnd(16).slice(0, 16), clip(e.detail, 70));
    console.log('shell', snap.shellCounts);
    for (const e of snap.shell.slice(0, 6)) console.log(e.cls.padEnd(7), clip(e.cmd, 90));
  })();
} else {
  loop();
}
