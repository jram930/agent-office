# Agent Office

Your coding agents as people in a pixel-art office on the 42nd floor of a Midtown high-rise: Claude Code,
Codex, Grok Build (formerly Cursor) and Grok Bot. A working agent sits at a desk, an idle one takes a break,
and a new one arrives by elevator. It is a Mac app that reads files on this Mac and sends nothing over the
network.

<img width="1506" height="1006" alt="image" src="https://github.com/user-attachments/assets/e90901f4-5afd-4a55-a052-b221cd8e11fa" />

## Run

```sh
npm install
npm start               # run from source
npm run demo            # 15 made-up agents whose statuses change
npm run dist            # build and install ~/Applications/Agent Office.app
npm run icon            # redraw build/office.icns from the office's own sprites
npm run probe           # print one collector pass in the terminal
```

`OFFICE_DEMO=still npm start` keeps the made-up agents' statuses fixed, for screenshots.

## In the office

- Working, waiting and errored agents sit at a desk. An agent on a break goes to the break room, the sofas or
  the reading nook after 25 seconds idle. A new agent arrives by elevator and walks to a desk; a finished one
  goes home. An idle agent with no activity for 6 hours is not shown.
- Above each person: a chip for the app (Claude Code, Codex, Grok Build, Grok Bot) and a balloon for the
  status: `…` working, `!` needs you, `✕` error. People on a break sometimes show coffee, a note or `zzz`.
- Hover over a person for the dialog at the bottom: name, app, status, and what it is doing.
- Click a person for a card: model and effort (Claude Code and Codex; Grok Bot does not record them), project
  and branch, when it started, its session title and, while it works, the command it is running. The card's
  button (or `Enter`) opens its terminal in Orca; a Grok Bot agent opens
  Grok Bot. `Esc`, `✕` or a click on the floor closes it.
- The whole floor scales to fit the window. `N` shows every name. `Tab`, or a click on the "need you" count,
  opens the card of the next agent waiting on you.

## Where the data comes from

| Source | Read from |
| --- | --- |
| Claude Code | `~/.claude/sessions/*.json` (live sessions, busy/idle) and `~/.claude/projects/*/*.jsonl` (transcripts) |
| Codex | `~/.codex/state_5.sqlite` (threads) and each thread's rollout `.jsonl` |
| Grok Build | `Cursor.app`'s `state.vscdb` (local composers; the app and its folder still carry the Cursor name) |
| Grok Bot | `~/Library/Application Support/Grok Bot/sand-client-persistence` (roster, transcripts) |

A Claude or Codex agent working in an Orca workspace is named after that workspace (`orca worktree list`).
Other agents keep their session name, or their folder name. A Codex thread open in an Orca terminal stays in
the office however long it idles; one that closes goes home.

"Needs you" means a Claude session waiting on a prompt, or one whose last reply ends in a question; a Codex
thread that asked for input or approval; or a Grok Bot agent marked as awaiting your reply.

## Code

`src/collector.js` (worker thread) reads the sources above every 2.5 s and posts a snapshot; `src/orca.js`
wraps the Orca CLI. `office/main.js` runs the window and click-to-open. In `office/renderer/`: `world.js`
(floor plan, seats, paths), `game.js` (people, scaling, dialog, card), `art.js` (sprites, app chips, pixel
font) and `furniture.js` (furniture painters).

The app chips are small pixel renditions of each app's logo; the logos belong to their owners.
