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

## Milestone 2: shared notes (2026-12-19)

- New MCP tools `add_note` (decision, discovery, dont-redo) and `read_notes` (filter by kind or words).
  `room_status` already lists notes, so every AI sees them before a task.
- Notes that look like keys, tokens or passwords are refused, both in the MCP server and in the relay
  (`looksSecret` in `packages/shared`). 2 new relay tests (7 total).
- The app's Notes panel lists every note with its kind and author and lets a person add one by hand.
  It blocks secret-looking text before it can be shared. The app is locked to its dark look.
- Proof (room `m2-proof`, real headless Claude Code sessions plus the real app window):
  1. Ana told her Claude that sign-in was finished in `server/auth.ts` and that dates are `'YYYY-MM-DD'` text.
     Her Claude saved both as notes on its own (one dont-redo, one decision).
  2. Ana, as a person, typed a note in her CrewSync window (driven by Playwright): "Money amounts are whole
     rupees stored as integers". A pasted API key was blocked first.
  3. Ben's Claude was asked to write `createTrip` with a start date, end date, budget and sign-in check.
     It read the room and followed all three notes: dates as `'YYYY-MM-DD'` text, budget as integer rupees,
     and it used `currentUser(req)` instead of building sign-in again. Then it added its own dont-redo note.
  4. Ana's Claude, asked whether anyone had built `createTrip`, answered from Ben's note.
- Screenshot of Ben's Notes panel: `docs/evidence/m2-window.png`.

Not covered yet:
- Files don't move between laptops until milestone 7. Ben's Claude could not see `server/auth.ts`, so it guessed
  `currentUser` was synchronous (it is async in Ana's copy) and said itself the file won't compile until it has
  Ana's code.
- The secret check is a pattern guard for accidents, not a guarantee.
- Notes can't be edited or removed yet.
- The start-of-task reminder still came from the test runner, not the plugin (milestone 3).

## Milestone 3: claims (2026-12-19)

- New MCP tools `claim_files` (paths, reason, minutes) and `release_files`. A refused claim names the holder,
  their reason and the minutes left.
- Claude Code plugin (`packages/claude-plugin`):
  - **Edit guard** (PreToolUse on Edit, Write, MultiEdit, NotebookEdit): if another person holds the file, the edit
    is stopped and Claude is told who holds it and why. Otherwise the file is claimed for 20 minutes. Outside a room,
    with sharing off, or with the relay unreachable, nothing is blocked.
  - **Room reminder** (UserPromptSubmit): replaces the reminder the test runner used to pass by hand.
  - 6 hook tests run the real hook scripts against the live relay.
- Bug found and fixed: a hook's 20-minute auto-claim cut Ana's 60-minute claim down to 20. Claiming again now extends
  a claim but never shortens it (new relay test, 8 total).
- The app's Claims panel lists every claim with its holder, reason and minutes left, with Release on your own.
- Proof (room `m3-proof`, real headless Claude Code sessions loading the real plugin with `--plugin-dir`, no reminder
  passed by hand):
  1. Ana's Claude built the hero. Prompted only by the plugin, it read the room, set its task, claimed the file,
     edited it, left a dont-redo note, released the file and cleared its task.
  2. Ana's Claude started a longer task and kept `src/pages/Home.tsx` claimed.
  3. Ben's Claude was asked to change the headline in that file. It tried to claim it, was refused, and made no edit.
  4. Ben's Claude with **no CrewSync tools at all**, told to just make the edit, tried `Edit`. The plugin's hook
     stopped it ("claimed by Ana (test) for …"). Ben's file was unchanged.
  5. Ana's Claude released the file. Ben's Claude then claimed it, made the edit, noted it and released it.
  6. In Ana's window (driven by Playwright) the Claims panel showed both claims, Release only on hers, and releasing
     it left Ben's claim in place.
- Screenshot: `docs/evidence/m3-window.png`.

Not covered yet:
- Only Claude Code is blocked *before* an edit. Other AI tools (milestone 8) can only be told about claims.
- A person editing by hand in their own editor is not stopped; that needs the file watcher (milestone 7).
- Claims are per file path, not per folder or line range.
- The plugin's hooks run without the MCP server, but the plugin does not yet start the MCP server itself;
  test runs passed `--mcp-config`.
- The plugin tests need the local relay running.
