# Group 7: planning and progress

Every switch below is in **Sharing**, under "Planning and progress".

| Feature | What it does | Switch (default) |
| --- | --- | --- |
| Kick-off wizard | Board tab, "Kick off a project": describe the project, your own AI proposes tasks, notes and roles. You edit and tick; nothing reaches the room until you press Add. | Kick-off and room templates (on, this laptop). The AI only runs when you press the button. |
| Room templates | "Start with" on the Create card: hackathon, school project, side project. Opens the same tick-and-edit list, once. No AI. | Same switch |
| Goal and deadline | The host sets a goal and a date. Progress is finished board tasks. One quiet line when it is slipping. | No goal until the host sets one; Goal nudges (on, this laptop) |
| Milestones and streaks | One line, closable, no motion and no names: goal reached, bug list cleared (after at least 3 fixes), 3, 5, 7, 14, 21, 30 or 50 days in a row. | Milestones (on, this laptop). Streaks need daily totals. |
| Weekly usage report | Tokens and cost per person this week or last, what it was mostly on, the total and an even split. | Include my AI usage (off, each person decides) |
| Stats dashboard | Progress tab: finished tasks and bugs, handoffs, AI usage and busiest files over 2 or 8 weeks, as charts or a table. | Keep daily totals (off, host decides; turning it off erases them) |

## How it works
- **Daily totals, not history.** The room keeps one small record per day: at most 56 days and 40 KB, five files
  per finished day, and the per-task usage split for 14 days. Over the size limit, the oldest days go first.
- **Time zones.** A room's days run midnight to midnight in the host's time zone from when totals were switched
  on. A goal ends at midnight at the end of its day in the zone it was set in; others see it in their own time.
  Daylight saving changes are handled.
- **Usage.** Claude Code only reports a running total per session. The turn-end hook now also sends the session id
  and its start, and the relay adds up only what is new. A session already running when someone starts sharing
  counts from that moment. Turning sharing off, or leaving, takes that person's figures out.
- **The relay** checks every new message; only the host can change the goal and the daily totals.

## What isn't covered
- Usage misses the cost of each session's last answer (Claude Code reports it one answer late), anything before
  someone started sharing, work outside the project, `@ai` questions, Split work, kick-off plans and other AIs.
  Costs are Claude Code's estimate, not a bill. A forked session could be counted twice. A turn's usage all goes
  to one task.
- Busiest files counts edits by AIs, not by hand.
- Finished tasks removed from the board drop out of the goal's progress.
- **Gap for group 3 (room rules):** templates carry their rules as plain notes starting "Rule: ". Nothing enforces
  them. Once room rules exist, templates should set those instead.
- Roles are only given to people already in the room; a suggested role isn't kept for someone who joins later.
- The charts are our own small SVG: Astryx has none, and a chart library would have changed the lockfile.

## Shared files touched
- `packages/shared/src/protocol.ts`: optional `goal`, `milestones`, `track` in the room; new messages; session on `usage`.
- `packages/relay/src/room-core.ts`: one-line counting calls and one grouped `case`; logic is in `relay/src/tracking.ts`.
- `packages/claude-plugin/hooks/turn-end.mjs`: session id and start. `packages/mcp/src/describe.ts`: a goal line in room_status.
- `electron/main.ts`, `electron/preload.ts`: one kick-off call.
- `src/Workspace.tsx`: Progress tab, kick-off button, goal and milestone lines, switches. `src/RoomAccess.tsx`: template picker.

## Proof
- **Seeded window proof**, `scripts/tracking-seeded.mjs`, 23 checks, no AI: two windows on a stand-in relay
  (`scripts/seeded-relay.ts`, the real room rules starting from seven weeks of made-up days). Covers the goal, a
  goal set in Los Angeles, the nudge, milestones, charts, table, weekly report, joining and leaving the report,
  the switches and erasing the totals.
- **Real relay window proof**, `scripts/kickoff-templates.mjs`, 7 checks (`NO_AI=1` skips the two that ask Claude):
  template, edit and untick, goal, daily totals, kick-off switch. One small real Claude answer: 7 tasks in 17 s.
- **Tests:** `packages/relay/test/tracking.test.ts` (messages, dates and daylight saving, totals, size limits,
  usage, plans, templates) and `packages/claude-plugin/test/usage-session.test.mjs` (what the hook sends).
- **Not tested:** a real Claude session's usage going all the way into the weekly report (the hook and the relay
  are tested separately), two real laptops in different time zones, a real week passing, and the notes and roles
  part of the AI's plan (only a task was added from it; the template proof covers adding notes and roles).
- The running session total on each person's card was there before this group and shows to the crew whether or not
  they join the report. The switch says so.
