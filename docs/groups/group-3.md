# Group 3: rules, brain, protected folders, undo, time machine

Two new buttons in the bar on the left: **Rules** and **Undo and look back**. Things that need an answer
appear above the tabs, so they are seen on every tab.

## What each feature does

| Feature | Switch (per person, in `.crewsync/room.json`) | Default |
|---|---|---|
| Room rules | My AI follows the room rules (`followRules`) | on |
| Project brain | Give my AI the project brain (`brain`) | on |
| Brain as a project file | Also keep it as a file in the project (`brainFile`) | **off** |
| Protected folders | Stop my AI at protected folders (`guardProtected`) | on |
| Undo | Keep versions so I can undo (`undo`) | on |
| Time machine | Keep snapshots for the time machine (`timeMachine`) | on |

**Room rules.** The host writes up to 2000 characters; everyone can read them. Every AI gets them with each
prompt (`remind.mjs`) and in `room_status`. New or changed rules show a notice until the person has opened
them, and their AI is told to mention it. Switching them off for your own AI writes a line in the room.

**Project brain.** The room's notes as one text, newest first, at most 9000 characters (the oldest drop out).
The `SessionStart` hook gives it to the AI; that changes no file. With the extra switch CrewSync also keeps
`.claude/rules/crewsync-brain.md`, which Claude Code loads by itself. It starts with a mark; a file without
that mark is never overwritten or removed. It goes away with the switch or on leaving the room, together
with the folders if they are empty. `CLAUDE.md` is never opened. Git shows the file as new. File sharing
leaves it out. Notes can now be removed by their writer or the host.

**Protected folders.** The host marks folders or files. The guard stops an AI's edit and the host gets
Allow once / Allow for an hour / No. "Once" is for exactly the files asked for and is spent when the guard
lets the edit through, even if the edit then fails. A "No" is repeated for 10 minutes. The host's own AI
has to ask too. Bash and PowerShell commands are read for redirects, file commands, `git` commands that
overwrite files, `sed -i`, `find -delete`, nested shells and one-line scripts.

**This is not a wall.** Not seen: a script file or program that writes by itself (`npm run migrate`), paths
built from variables, other MCP tools, `git pull`, `merge` and switching branch. The app says so too.

**When the relay can't be reached:** the last list of protected paths this laptop saw still holds, and an
hour that was already granted still counts. Everything else goes ahead, as before. Otherwise going offline
would be the way around it. A laptop that never saw the list has nothing to hold.

**Pausing sharing** turns all CrewSync hooks off, and so protection too.

**Undo.** `undo.mjs` copies a file before the AI changes it and notes what it became, grouped per request.
One click takes a whole request back: changed, made and deleted files, with a restore point first. When a
file was changed since (also between two of the AI's edits) nothing happens until the person picks "Undo the
rest" or "Undo anyway". "Put back" reverses an undo. With file sharing on, the crew gets the undo as a normal
change. A file the AI had made is offered for removal at teammates who brought it in (removed by itself only
with automatic mode on, and only an unchanged copy). A teammate's AI: "Ask to undo", they decide.
Kept in `.crewsync/undo`: at most 400 changes and 50 MB, on this laptop only. Secret-named files and files
over 2 MB are not copied.

**Time machine.** Snapshots one to five seconds after a change (a state that lasted less
may be missed), in `.crewsync/time`, at most 200 MB (oldest go
first) and 5000 files. Pick a moment, look around, come back. The present is saved first; a file whose
present version could not be saved is left alone. While away, file sharing stops and AI edits are stopped.
What you change meanwhile goes to a restore point. "Keep this version" makes the old one today's version.
Never in a snapshot: `.git`, ignored files (also nested `.gitignore` and `.git/info/exclude`), `.env` and
key files, files that look like they hold a key, files over 2 MB. It survives closing the app.

## Proof

All on this laptop with a local relay on port 8803; screenshots looked at. The scripts need Playwright beside
them (copy `g3-lib.mjs` and `g3-hooks.mjs` there with a `_` in front), `CREWSYNC_ROOT` and `CREWSYNC_RELAY`.

- `scripts/g3-rules-ai.mjs`, one session of real Claude Code (Opus 5.5) in Ben's window: it began a new file
  with the line the room rule asks for, named the launch city that was only in the room's notes, was stopped
  at `db/schema.sql`, made the change after Ana's "Allow once" and Ben's "Tell my AI", and was stopped again
  when it tried a shell command on the same file.
- `scripts/g3-look-back.mjs`, two windows, no AI (the edits go through the real hooks, called by the script):
  the rules notice, protection and its answer; undo of a request with a changed and a new file, also at the
  teammate; asking first when a file changed since; a teammate's undo request; going back to a moment,
  `.env` untouched, nothing old sent to the teammate, AI edits stopped, and back to exactly now.
- Automatic tests: `guardrails.test.*` in `packages/relay`, `packages/claude-plugin` and `apps/desktop`.

- `scripts/g3-buttons.mjs`, two windows, no AI: every switch and what it changes for the AI, "No", "Allow for
  an hour", "Undo the rest", "Undo anyway", "Put back", a teammate keeping or removing a taken-back file,
  "Keep this version", deleting the snapshots, and leaving the room (the brain file goes, `CLAUDE.md` stays).

Only tested automatically, not in a window: the relay being unreachable.

`astryx doctor --built dist` fails here on `src/astryx-themes.ts`. That is only Git's Windows line endings in
the checkout: with plain ones it passes with 0 failures.

## Not covered

- Gemini CLI: the hooks are wired (`agents.ts`), never run with a real Gemini.
- Undo sees edits and commands that plainly name a file, not what programs do. The time machine has those.
- Undo and the time machine cover this laptop's own copy. Moments use the room's clock: with a laptop
  clock that is minutes off, the wrong snapshot can be picked.
- After an undo, a teammate who keeps a made file can offer it again on reconnecting: deletions are still
  not shared in general.
- The relay trusts the member id in a message (this was so before). Someone in the room who writes their own
  client could pose as the host and answer a request.
- The online relay has to be redeployed before rules, protection and undo requests work there. An older app
  in the same room ignores them, so its AI is not stopped.

## Hot files touched

- `packages/shared/src/protocol.ts`: optional room fields, one union member, one parse case, the
  `withdrawn` peer message.
- `packages/relay/src/room-core.ts`: one case that calls `guardrails.ts`, one line when someone leaves.
- `packages/mcp/src/cli.ts`: `room_status` adds the rules and the protected list.
- `apps/desktop/electron/main.ts`: the file engine is made on demand, sharing waits while looking back, one
  setup call, one line on leave. `preload.ts`: `guard`.
- `apps/desktop/src/Workspace.tsx`: two panels, the notices, "Look back in time" by What's happening.
- `apps/desktop/electron/files.ts`: `savePoint`, `replace`, `savedIn`, `withdraw`, `forget`, `neverShared`.
- `packages/claude-plugin/hooks/hooks.json`: `Bash|PowerShell` for the guard, `start.mjs`, `undo.mjs`.
