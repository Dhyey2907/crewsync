# Milestone log

## Milestone 0: foundation (2026-12-18)

- Relay (Cloudflare Worker + Durable Object) runs locally with `npm run relay`. 5 unit tests for the room rules.
- MCP server starts over stdio in a project folder, joins the room, offers `room_status`.
- Electron window from the Astryx IDE template, with a real terminal (node-pty, no compiler needed on Windows).
- Checks: `npm test`, `node scripts/relay-smoke.mjs`, `node scripts/mcp-smoke.mjs`, `npx electron scripts/pty-check.cjs`.
- Screenshot: `docs/evidence/m0-window.png`.

## Milestone 1: two Claudes see each other's current task (2026-12-19)

- New MCP tool `set_task` (task + files). `room_status` shows each person's task, files, online state and recent activity.
- Proof with two real, headless Claude Code sessions (`claude -p`), each in its own folder with its own identity
  (`scripts/m1/setup.sh`, `scripts/m1/run.sh`, logs summarised by `scripts/m1/summarize.mjs`):
  1. Ana's Claude was asked to plan the hero. It called `room_status`, then `set_task` ("Planning landing page hero…", `src/pages/Home.tsx`).
  2. Ben's Claude was asked to *build the same hero*. It called `room_status`, saw Ana's task on the same file,
     did not edit anything, and asked whether to wait, take over or split the work.
  3. Ben's Claude then planned the trips API and called `set_task` for `server/routes/trips.ts`.
  4. Ana's Claude, asked "what is Ben working on?", answered from the room: the trips API, no overlap with the hero.
- The app's Room tab lists each person, their AI, online state, task and files: `docs/evidence/m1-window.png`.

Not covered yet:
- The start-of-task reminder was passed with `--append-system-prompt`; the real plugin that adds it is milestone 3.
- Sessions ran one after another, so the other person showed as offline with their last task. Two sessions online
  at the same time were not run.
- Both test people used the same Claude account on this laptop (two identities, two folders).
