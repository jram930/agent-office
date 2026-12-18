'use strict';
// OFFICE_DEMO=1: made-up agents whose status changes every few seconds, to
// watch arrivals, desk work, breaks and departures without real agents.
// OFFICE_DEMO=still keeps every status fixed, for screenshots.

const ROSTER = [
  ['movable', 'claude', 'working', 'Answer the Slack thread'],
  ['child-runs', 'claude', 'waiting', 'Ticket from the Slack thread'],
  ['rfc-review', 'codex', 'working', 'Review the RFC draft'],
  ['dsl-versions', 'codex', 'idle', 'DSL version skew follow-up'],
  ['next-task', 'claude', 'idle', 'Pick up the next Linear ticket'],
  ['scheduled-trigger', 'claude', 'working', 'Scheduled trigger retries'],
  ['vibe-agent', 'claude', 'working', 'Agent Office'],
  ['release-notes', 'grok', 'idle', 'Draft release notes'],
  ['perf-pass', 'cursor', 'working', 'Editor render pass'],
  ['billing-fix', 'grok', 'waiting', 'Billing webhook retry'],
  ['docs-sweep', 'grok', 'idle', 'Docs sweep'],
  ['canvas-zoom', 'claude', 'idle', 'Canvas zoom bug'],
  ['flag-cleanup', 'codex', 'error', 'Remove stale flags'],
  ['helper-1', 'grok', 'idle', 'Inbox triage'],
  ['schema-diff', 'claude', 'idle', 'Schema diff check'],
];
const MODEL = { claude: ['claude-opus-5-5', 'xhigh'], codex: ['gpt-6.3-astra', 'high'] };
const STATUSES = ['working', 'working', 'working', 'waiting', 'idle', 'idle', 'done'];

function start(publish) {
  const still = process.env.OFFICE_DEMO === 'still';
  const agents = ROSTER.map(([name, source, status, title], i) => ({
    key: `demo:${i}`,
    source,
    status,
    name,
    sub: '',
    title,
    lastTool: 'Bash pnpm vitest run src/editor',
    lastAt: Date.now(),
    firstAt: Date.now() - 3_600_000,
    branch: `dev/${name}`,
    model: MODEL[source]?.[0] || '',
    effort: MODEL[source]?.[1] || '',
    about: source === 'grok' ? 'Triages the inbox each morning and files the tickets it finds.' : '',
    project: name,
    term: source === 'claude' || source === 'codex' ? { handle: 'demo', title: name } : null,
  }));
  const tick = () => {
    if (!still) {
      for (const a of agents) {
        if (Math.random() < 0.12) a.status = STATUSES[Math.floor(Math.random() * STATUSES.length)];
        if (a.status === 'done' && Math.random() < 0.15) a.status = 'working';
      }
    }
    const shown = agents.filter((a) => a.status !== 'done');
    publish({
      now: Date.now(),
      counts: {
        working: shown.filter((a) => a.status === 'working').length,
        waiting: shown.filter((a) => a.status === 'waiting').length,
        idle: shown.filter((a) => a.status === 'idle').length,
      },
      agents: agents.map((a) => ({ ...a })),
    });
  };
  tick();
  setInterval(tick, 2500);
}

module.exports = { start };
