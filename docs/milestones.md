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

## Milestone 4: live window with real terminals (2026-12-20)

- **Start Claude Code** button: starts real Claude Code in your own CrewSync terminal, already connected to the room
  (the CrewSync plugin plus a generated MCP config in `.crewsync/claude-mcp.json`). CrewSync's own tools are allowed
  without a prompt; everything else asks as usual.
- **Terminal sharing:** what your terminal shows is sent to the room in small batches, with keys and passwords
  blanked out first (`redactSecrets`). Others watch it read-only in the **Terminals** tab. The relay passes it on
  and keeps only the last 32,000 characters per person in memory for latecomers; it is never saved.
  A **Let the room watch my terminal** switch (on by default, shown as "Room can watch") stops it at once.
- **Live feed:** a new plugin hook (PostToolUse) reports each edit and command in one line
  ("wrote src/lib/format.ts", "ran: npm test"). The Room tab shows the last 12 steps from everyone.
- The terminal no longer inherits the Claude Code session markers of whatever opened CrewSync.
- 4 new tests: 2 relay (terminal pass-through, buffer cap), 1 hook (activity lines, secrets hidden), plus the
  redaction rule. Totals: 10 relay, 7 plugin.
- Proof (`scripts/m4-two-windows.mjs`, Playwright driving two real CrewSync windows on screen 1 at the same time):
  1. Ana's and Ben's windows both connected ("2 online"). Each pressed **Start Claude Code**, answered Claude's
     folder-trust question and typed a task.
  2. Ana's Claude added a footer to `src/pages/Home.tsx`; Ben's Claude wrote `formatRupees` in `src/lib/format.ts`
     and ran it to check. Both worked at the same time; the room log interleaves their steps within seconds
     (claimed, wrote, ran, note, released, finished).
  3. Ben's Terminals tab showed Ana's terminal live, and Ana's showed Ben's.
- Screenshots: `docs/evidence/m4-ben-terminals.png`, `docs/evidence/m4-ben-room.png`.

Not covered yet:
- The test pinned `--model claude-opus-5-5` and `--permission-mode acceptEdits` (through `CREWSYNC_AI_ARGS`, test only).
  The default model on this laptop asked for usage credits; normal use leaves model and permissions to the person.
- The watched terminal re-wraps to the viewer's pane width, so full-screen programs can look off when sizes differ.
- Redaction works on batches of output; a secret split across two batches could slip through.
- Only Claude Code has a Start button; other AIs are milestone 8.
- The CrewSync parts are found relative to the repo, so the app must run from this repo for now (packaging later).
- The red "hook failed" lines in the screenshots come from hooks in this laptop's own Claude Code settings
  (Coucou, Codenotch and one on port 43822), not from CrewSync.

## Milestone 5: handoff and "ask across" (2026-12-20)

- **Handoffs** in the room: task, what's done, what's next, files. Only the person it was handed to can take it
  over or turn it down. Taking over makes it their task, moves the giver's claims on those files to them and clears
  the giver's task. Handoffs with secret-looking text are refused. 2 new relay tests (12 total).
- New MCP tools: `hand_off`, `accept_handoff` (list, take over or turn down, returns the full context plus related
  notes) and `ask_log` (what a person did, by hours back or words). `room_status` lists handoffs waiting for you.
- The plugin's reminder now tells Claude when something was handed to you (1 new hook test, 8 total).
- In the window: a **Hand off my task** dialog (who, task, done, next) and a notice with **Take it over** /
  **Turn down** for tasks handed to you.
- Proof (room `m5-room`, real headless Claude Code with the plugin, plus two real windows):
  1. Ana's Claude started `src/pages/Trips.tsx` (list with title and dates), then, as asked, handed the rest to
     Ben with a precise "done" and "next".
  2. Ben's window showed the handoff with Take it over / Turn down (`docs/evidence/m5-ben-handoff.png`).
  3. Ben's Claude, asked only "Anything waiting for me?", found it, took it over (Ana's claim moved to Ben), added
     the budget column with `formatRupees` and the empty-state message, released the file and left a note.
  4. Ana's Claude, asked "What did Ben change today?", used `ask_log` and answered correctly.
  5. In the windows, Ana handed a task off with the dialog and Ben clicked Take it over: Ben got the task and the
     claim (`docs/evidence/m5-ana-dialog.png`, `docs/evidence/m5-ben-took-over.png`).

Not covered yet:
- Ben's copy of `Trips.tsx` was copied over by hand, standing in for file sharing (milestone 7).
- You can only hand off to someone who has joined the room. The first attempt, to a person who had never joined,
  failed; Ana's Claude fell back to leaving the instructions as a note.
- `ask_log` answers from the room log, which keeps the last 200 entries; older history is lost.

## Milestone 6: invite, leave and "what's shared" (2026-12-20)

- **Create a room:** the relay makes a new room with a random id (`room-` + 16 characters). Rooms made this way are
  invite only: the creator, members and invited people get in, nobody else. The room's state is hidden from
  non-members. (Rooms made the old way, by the first hello, stay open; only tests use them.)
- **Invite codes** like `MLD7-8U7-PHC`: made by a member, work once, for 24 hours, typed in any case or spacing.
  Each code lives in its own small Durable Object on the relay.
- **Leave:** the room releases the person's claims, closes their open handoffs, drops their terminal, closes every
  connection they have (app and MCP server) and refuses them until a new invite. They stay in the history, marked
  as left, so old entries still show their name.
- **On the leaving laptop**, the room settings file is deleted. The MCP server watches it and disconnects at once;
  the hooks read it on every call, so they stop too. Turning **Share this project** off pauses the same way.
- **In the window:** a first-run name screen, a "Create a room / Join with a code" screen, an **Invite** button with
  the code and its expiry, and a **Sharing** panel (the cog) with the two sharing switches, exactly what leaves the
  laptop, what is never sent, and **Leave room**.
- Tests: 2 new relay tests (14 total) and a live invite check (`scripts/invite-smoke.mjs`, 14 checks: random room id,
  strangers refused, state hidden, codes work once, made-up codes fail, leaving closes connections and refuses return).
- Proof (`scripts/m6-invite-leave.mjs`, Playwright driving two real windows on screen 1, both starting with no name
  and no room; output in `docs/evidence/m6-run.txt`, all 9 checks passed):
  1. Ana typed her name, created a room and made an invite code.
  2. Ben typed his name and joined with the code (typed in lower case); Ana's window showed 2 online.
  3. Ben started real Claude Code from his window; it set its task and claimed `src/lib/dates.ts`; Ana saw the claim.
  4. Ben clicked **Leave room** while his Claude was still running. Within about a second Ana's window showed 1 online,
     his claim gone and his terminal gone; Ben's window went back to "not in a room" with nothing left from the room.
  5. Ben's still-running Claude then called `room_status` and got "This project is not in a CrewSync room".

Not covered yet:
- Membership is proved by the member id (a random id on each laptop). Anyone who copies another person's
  `identity.json` could act as them. Real sign-in keys come later.
- The relay address is typed in by hand (it defaults to this laptop's test relay). Hosting it on Cloudflare is not
  done and needs your OK.
- `.crewsync/` holds the room settings in your project folder; CrewSync does not add it to `.gitignore` for you yet.
- Leaving is only as fast as each laptop's connection: about a second here, on one laptop.
- During testing the relay started with `nohup` died once partway through a run; it is now run as a proper
  background task. The relay itself showed no error.

## Milestone 7: files between laptops without Git (2026-12-21)

- **File sharing** (off until you turn it on in the new **Files** panel; it explains what it does first). When you save
  a file, its new version goes to everyone in the room; their saves come to you. No Git, no GitHub.
- **Never sent:** `.crewsync/`, `.git/`, `node_modules/`, `.env` files, key files (`.pem`, `.key`, `id_rsa`, …),
  anything in the project's `.gitignore`, files over 2 MB, and files whose text looks like it holds a key or password.
  The Files panel lists everything held back and why. The receiving side refuses those too, and refuses any path that
  tries to leave the project.
- **The relay only passes files along** (a new `peer` message, sent to the others or to one person). It never stores,
  logs or reads them. Files go in 192 KB pieces and are checked against their sha256 when they arrive.
- **Catching up:** when you connect or turn sharing on, CrewSync asks the others what they have and requests anything
  you don't, so a newcomer gets the project.
- **Bringing changes in:** changes wait under **Incoming** with **Bring in** / **Bring all in**, or come in by
  themselves with **Bring in changes automatically**. The Room tab says "Ana changed N files" with **Review**.
- **Conflicts:** a file changed on both sides since the last version both had never comes in by itself. You pick
  **Take theirs** or **Keep mine**.
- **Restore points:** saved by themselves before anything is overwritten (and before going back). **Go back** puts
  the files back. Going back is not sent to the room.
- Bug found and fixed: one record served as both "last version I sent" and "last version we both had", so after
  sharing your own edit a friend's different edit would have overwritten yours without asking. They are now separate.
- Bug found and fixed: changing a setting (like turning file sharing on) reconnected the window to the room, so
  everyone briefly showed as offline. It now reconnects only when the room, sharing or your name changes.
- Tests: 1 new relay test (15 total); 4 file-engine tests that run two engines in two temp folders
  (`apps/desktop/test/files.test.ts`): newcomer catch-up with nothing secret or ignored sent (the `.env` file is never
  even named), automatic bring-in, conflict plus take-theirs plus go-back, and paths that try to leave the project.
- Proof (`scripts/m7-files.mjs`, Playwright driving two real windows on screen 1, all 10 checks passed,
  `docs/evidence/m7-run.txt`):
  1. Ana and Ben in one room; both turned file sharing on.
  2. Ben was offered Ana's 2 shareable files and brought them in; `src/a.ts` arrived byte for byte.
  3. `.env`, `dist/bundle.js`, `private-notes.txt` (both in `.gitignore`) and `src/config.ts` (holds a key) never
     reached Ben's folder, nor his incoming store.
  4. With automatic mode on, Ana's real Claude Code added `double()` to `src/a.ts`; the change came into Ben's folder
     by itself.
  5. Both changed `src/a.ts`: Ben saw a conflict and kept his version until he picked; **Take theirs** brought Ana's in;
     **Go back** restored his.
- Screenshots: `docs/evidence/m7-ben-incoming.png`, `m7-ana-not-shared.png`, `m7-ben-feed.png`, `m7-ben-conflict.png`,
  `m7-ben-restore.png`.

Not covered yet:
- Files pass through the relay without end-to-end encryption. The relay does not keep them, but whoever runs it could
  read them in transit. Encrypting with a key only the room's people hold is the next privacy step.
- Deleted and renamed files are not shared yet; only saved files are.
- Catching up only works while someone who has the files is online. Nothing is kept for people who are offline.
- Only the project's top-level `.gitignore` is read; `.gitignore` files in subfolders are not.
- Going back to a restore point changes only your copy; to share that version, save the file again.
- Very large projects were not tried; every catch-up sends whole files.

## Milestone 8: other AIs, Gemini CLI (2026-12-21)

Scope you chose: Gemini CLI only (OpenCode and Ollama skipped). Then, when Google refused your login, you chose to
finish without a live Gemini model.

- **Start Gemini CLI** button next to **Start Claude Code**. The window shows a Start button only for AI tools that are
  installed (looked up on this laptop's PATH).
- Gemini joins the room through the same parts as Claude Code: CrewSync writes its MCP server and the plugin's three
  hooks into the project's `.gemini/settings.json` (merged with anything already there, no duplicates when started
  again, and taken out again when you leave the room). Gemini refuses a settings file in a folder an administrator
  doesn't own, so a private file in `.crewsync` is not an option.
- The hooks run for Gemini with `--for=gemini`: the edit guard covers Gemini's `write_file` and `replace` and answers
  in Gemini's format (`{"decision": "deny", "reason": ...}`); the activity hook reports `write_file`, `replace` and
  `run_shell_command`; the reminder runs as Gemini's `BeforeAgent` hook.
- The room shows the AI actually in use: the MCP server and hooks read `CREWSYNC_AGENT`, so Ben shows as `gemini-cli`.
- `.gemini/` is never file-shared (it holds paths that only make sense on one laptop).
- Gemini is started as `gemini.cmd` on Windows: PowerShell's script policy blocked npm's `gemini.ps1` shim here.
- Tests: 1 new hook test (Gemini's deny format and activity lines; 9 total), 2 settings tests (merge, no duplicates,
  clean removal), 1 file-sharing test (`.gemini` never shared). Desktop tests: 7.
- Proof (`scripts/m8-gemini-window.mjs`, two real windows on screen 1, all 4 checks passed):
  1. Ben's window offered **Start Claude Code** and **Start Gemini CLI**.
  2. Pressing **Start Gemini CLI** wrote the settings (MCP server plus 3 hooks) and started Gemini CLI in Ben's CrewSync
     terminal (`docs/evidence/m8-ben-gemini.png`).
  3. Gemini's CrewSync connection joined the room: Ana's window listed Ben as `gemini-cli · Online`
     (`docs/evidence/m8-ana-sees-gemini.png`). From a terminal, `gemini mcp list` showed `crewsync … Connected`.

Not tested (and why):
- **No live Gemini work.** Google answered this laptop's personal login with "This client is no longer supported for
  Gemini Code Assist for individuals. To continue using Gemini, please migrate to the Antigravity suite of products."
  So Gemini never ran a model: it never called CrewSync's tools, and its edit guard and reminder never fired inside a
  real Gemini session. They were tested by feeding them Gemini-format input directly. A Gemini API key (or another
  supported sign-in) is needed for a live run.
- Gemini's hook config format was taken from its docs and `gemini mcp list`; only the MCP server part was confirmed
  by Gemini itself.
- OpenCode and Ollama were not built or tested (skipped). Other AI tools are not covered.
- Gemini asks whether to trust the project folder before it reads `.gemini/settings.json`; CrewSync leaves that answer
  to the person.

## Milestone 9: chat, backups, notices, task split, usage, preview (2026-12-21)

- **Room chat** (Chat panel): messages are kept by the room (last 300), so they wait for people who are away. Secret-looking
  messages are refused. **@ai**: start a message with `@ai` and your own Claude Code answers in the chat, running once in the
  background on your own plan with read-only room tools (`room_status`, `read_notes`, `ask_log`, `chat_read`). Your AI's answers
  show as "Your AI" to you and "<name>'s AI" to others. Two new MCP tools, `chat_read` and `chat_post`, let any AI use the chat.
- **AI chat backups** (off by default, switch in the Sharing panel): after each Claude turn a new plugin hook (Stop) sends the last
  12 turns of the chat, text only (no tool output), with secret-looking turns dropped, capped at 16,000 characters. When someone is
  offline, the Room tab says so and offers **Read their last chat**. Leaving the room deletes your backup.
- **Online/offline notices** (switch in the Sharing panel, on by default; nothing is sent): a desktop notice when a teammate goes
  offline (mentioning their backup if there is one) or comes back.
- **Split work** (Room tab): say what to build; your Claude reads the room and proposes one task per person with a reason. **Send
  to everyone** sets your own task and gives each friend theirs as a handoff they can take over or turn down, and posts a summary in
  the chat.
- **Usage**: the same Stop hook reports what your AI has used this session: tokens counted from Claude's replies, plus the cost
  once Claude Code has recorded it (it writes its cost record just after the hook, so the first turn shows tokens only). The crew
  table shows "$0.42 · 1.2M tokens this session".
- **Preview the app**: runs the project's `dev` (or `start`) script in a Preview terminal tab, spots the local address it prints,
  and opens it in the browser.
- Fixes found while testing: preview and Gemini are started through `npm.cmd` / `gemini.cmd`, because PowerShell's script policy
  blocks npm's `.ps1` shims here; usage no longer waits for a cost record that is written after the hook.
- Tests: 2 new relay tests (17 total), 1 new hook test (usage plus opt-in backup; 10 total).
- Proof (`scripts/m9-together.mjs`, two real windows on screen 1, real Claude Code three times, all 10 checks passed,
  `docs/evidence/m9-run.txt`):
  1. Ben's chat message reached Ana. Ana asked "@ai what did Ben just ask in the chat?" and her Claude answered in the chat:
     'Ben asked: "Should trips have a budget field?"'.
  2. Ben turned backups on and his real Claude finished a turn: Ana saw "336k tokens this session" for Ben.
  3. Ben's window went away: Ana got the desktop notice "Ben (test) went offline. Their last AI chat backup is kept in the room.",
     and **Read their last chat** showed what Ben asked his AI and its answer.
  4. Ana wrote while Ben was away; when he came back the message was waiting, and Ana got "Ben (test) is back online."
  5. Ana's Claude split "Add a shared packing list to each trip" into one task each; Ben received his as a handoff.
  6. **Preview the app** ran `npm run dev`, found `http://localhost:5199/`, and the app answered 200.
- Screenshots: `docs/evidence/m9-chat.png`, `m9-backup.png`, `m9-split.png`, `m9-preview.png`.

Not covered yet:
- The usage meter shows what was **used**, not what is **left**: Claude Code does not record the remaining allowance.
- @ai, split work, usage and backups work with Claude Code only. Gemini CLI has the chat tools but could not be run live (milestone 8).
- @ai and split work use the person's default Claude model unless set otherwise; the test pinned Opus 5.5 because this laptop's
  default asks for usage credits.
- Backups are only as fresh as the last finished turn: a laptop that dies mid-answer loses that answer.
- Desktop notices were captured in the test, not shown on screen; how Windows displays them was not checked.
- Preview runs one script and opens the first local address it prints; projects with several servers are not handled.

## Teammates' AIs give each other work (2026-12-21)

- New switch in the Sharing panel, **Let teammates' AIs give my AI work** (off by default). With it on,
  a task handed to you (by a person, Split work, or their AI with `hand_off`) is taken over by your
  CrewSync without you clicking anything and typed into the AI in your CrewSync terminal. If Claude Code
  isn't running there yet, CrewSync starts it with the task as its first message.
- The task tells your AI to report back when it's done: it hands a `Report: <task>` back to the sender.
  If the sender has the switch on too, their AI gets the report, checks the work and tells its person
  what changed, and is told not to hand anything back unless asked. Reading a report doesn't change the
  reader's own task or claim the files.
- At most 5 tasks an hour are taken over automatically, so two AIs can't keep handing work back and forth
  for ever; beyond that the task waits for the person as before. Only tasks handed after the switch was
  turned on are picked up.
- Fixed while testing: Windows PowerShell 5 split the first message at double quotes, so they are turned
  into single quotes when Claude is started with a task.
- Proof (`scripts/auto-work.mjs`, two real windows on screen 1, real Claude Code on both, 7/7,
  `docs/evidence/auto-work-run.txt`): Ana typed "Hand this to Ben (test)'s AI ... create packing.txt".
  Ana's Claude handed it over; Ben's CrewSync took it over and started his Claude, which wrote
  packing.txt and reported back; Ana's CrewSync gave her Claude the report, and it checked Ben's file.
  Nobody clicked anything in Ben's window except Claude's one-time "trust this folder" question.

Not covered yet:
- Your AI still asks your permission for edits and commands as it normally would (the test allowed edits);
  if you're away, the task waits at that question.
- Only Claude Code is fed automatically; Gemini CLI isn't.
- Claude's one-time "trust this folder" question has to be answered by the person the first time.
- How long it takes depends on each Claude: in the runs, Ana's Claude took between 9 seconds and 4.5
  minutes to make the handoff.

## The host manages the team (2026-12-21)

- The person who creates a room is its **host** (a Host badge in the crew table). Each person's row has a
  three-dot menu:
  - **Message privately** (everyone): opens the chat with that person picked in the new **To** box.
    Private messages are kept by the relay but only sent to the two people; nobody else's app or AI
    ever receives them. AIs can send them too (`chat_post` with `to`).
  - **Make host** (host only): hands hosting to that person.
  - **Remove from room** (host only, asks first): the same clean-up as leaving (claims released, open
    handoffs closed, terminal and AI chat backup dropped), their connection is closed at once, their app
    says "<host> removed you from the room" and forgets the room, and they need a new invite to come back.
- **Only I can invite people** (host only switch): other people's Invite button turns off with a line
  saying why; the relay refuses their invite requests too.
- If the host leaves, hosting passes to whoever has been in the room longest, preferring people online.
  Rooms made before this get the earliest person still in them as host.
- `room_status` shows who hosts; `chat_read` marks private messages.
- Tests: 2 new relay tests (19 total).
- Proof (`scripts/host-team.mjs`, three real windows on screen 1, 9/9, no AI needed): Ana created the room
  and is host; her private message reached Ben marked "Private to you" and never reached Cat; with
  "Only I can invite people" on, Ben's Invite button was off; Ana removed Cat, whose window showed the
  notice and went back to the join screen; Ben had no Remove option until Ana made him host.

Not covered yet:
- No way to rename the room or close it for everyone.
- The online relay on Cloudflare and the released installer don't have this yet (needs a redeploy and a
  new release).
- The auto-work test (above) wasn't run again after these changes; they don't touch that code.

## Friendly redesign, opening without questions, and live AI status (2026-12-21)

- **Look:** a CrewSync theme (the neutral theme with a violet accent and softer corners, in
  `src/themes/crew`). People are front and centre as cards, one colour per teammate that is the same on
  everyone's screen, with what they work on, their files and what they just did. "Your crew" and
  "What's happening" in the middle, chat on the left, the terminal tucked into a bar at the bottom that
  opens when you start your AI, preview, or a teammate's AI hands you work. A top bar holds the project,
  who is online and the main actions. Decorative badges are gone (Astryx: badges are for counts).
- **No folder question at start:** the installed app opens the last project, or a `CrewSync` folder in
  your user folder the first time. The project name in the top bar opens another folder (the app restarts
  in it).
- **Live AI status:** each card shows what that person's AI is doing: thinking, the file it edited or the
  command it ran, waiting for its person's OK, or finished. Reported by the plugin's hooks (a new
  Notification hook for "needs your permission"); the edit reports that already existed carry it, so no
  extra calls per tool use.
- **"Your AI needs you":** when your AI stops to ask for your OK, a desktop notice and a banner with
  "Show terminal" (the terminal opens by itself).
- **Daily limit for auto-work** ($1, $3, $5, $10 or none, under the auto-work switch): CrewSync adds up
  what your AI used today from its usage reports; past the limit, tasks handed to you wait for you, with a
  notice.
- **Everything can be turned off:** "Show my crew what my AI is doing" (off: your AI's state is cleared
  and the hooks stop reporting it) and "Alert me when my AI needs me".
- Tests: relay 20 (new: AI state), plugin 10. Window proofs: `scripts/host-team.mjs` 9/9 on the new
  cards; `scripts/auto-work.mjs` 7/7 with real Claude and the hidden terminal; `scripts/ai-state.mjs` 6/6
  with real Claude in normal permission mode: Ana's card showed Ben's AI working, then "waiting for Ben's
  OK"; Ben got the notice and banner; after he allowed it the file was written and the card said
  finished; over a $1 limit a handed task stayed open for Ben. `scripts/first-start.mjs` 3/3 on the built
  app.

Not covered yet:
- This laptop's own Claude settings allow everything, so the proof ran Claude with
  `--setting-sources project`; on a laptop whose settings allow edits, Claude never asks and there is
  nothing to alert.
- The limit counts dollars Claude Code reports; Claude Code writes its cost a turn late, and a plan
  without cost figures (only tokens) is not limited.
- The theme names a font ("Figtree") through the neutral theme; no font change was made.

## Live file tree and reviewing a teammate's changes (2026-12-21)

- **Project files** (new side view): the project as a tree (no .git, node_modules, .crewsync or anything
  in .gitignore; at most 3000 files), with each teammate's face on the files they are on: claimed, named
  in their task, or edited by their AI in the last ten minutes, with the reason under the file. Folders
  with someone in them open by themselves. Refreshes every few seconds and whenever the room changes.
  Off switch: "Show who's on which file".
- **Review** (File sharing): every incoming version has a Review button that shows the change line by line
  (yours with -, theirs with +), then **Bring it in**, **Say no, keep mine** or **Decide later**.
- Proof (`scripts/tree-review.mjs`, two windows, 4/4): Ana's tree showed Ben on Trips.tsx with "claimed
  it: trip filters"; the switch hid it; Ben changed App.tsx and Ana's Review showed the changed line;
  "Say no" left Ana's file as it was.
- Not covered: the tree is this laptop's files plus files teammates are on; a review shows text files only
  (images and other files say so).

## Task board, bug inbox, roles and clash warning (2026-12-21)

- **Board** tab: tasks and bugs in To do / Doing / Done (filter Everything, Tasks, Bugs). Anyone adds a
  task or reports a bug (secret-looking text refused); take it, give it back, mark it done; whoever added
  it or the host can remove it. Someone leaving puts their task back on the board.
- **Roles** (Frontend, Backend, Tests, Design, Docs): your own on the Board tab, anyone's by the host
  from the ⋯ menu. Shown on cards; your AI's reminder tells it its role; the board offers matching tasks
  first, bugs before tasks.
- **AI tools:** `board`, `take_task` (next free one, or a given id), `finish_task` (or give back),
  `add_to_board` (tasks and bugs). `room_status` shows the board and roles.
- **Clash warning:** `set_task` tells the AI when its files are the same file or in the same folder as
  someone else's (task files or claims); a teammate's card says "Also on X, like you" or "Working near
  you, in folder".
- **Keep my AI on board tasks** (switch, off by default): when your AI is free and you have no board
  task, CrewSync takes the next one that suits you and types it into your AI, which finishes it with
  `finish_task`. At most 5 an hour and within the daily limit.
- Tests: relay 22. Proof (`scripts/board-roles.mjs`, two windows, real Claude, 5/5): the clash warning on
  Ana's card; three items on the board; Ben (Backend) turned on the switch and touched nothing else: his
  AI fixed the README bug first, then took the Backend task, did it, and both were marked done; the
  Frontend task stayed for someone else.
- Not covered: Split work still sends handoffs (it doesn't fill the board yet); Gemini CLI doesn't get the
  board tools' instructions in its reminder.

## Auto-update and invite links (2026-12-22)

- **Auto-update** (electron-updater, from the GitHub releases): new versions download in the background,
  checked at start and every four hours. CrewSync never restarts by itself, because that would stop a
  working AI: "Update to X" appears in the top bar and asks first, or it installs when CrewSync closes.
  Switch: "Update automatically" (Sharing and settings), with a "Check now" button.
- **Releasing from now on:** upload three files to the GitHub release, exactly as `npm run dist` names
  them: `CrewSync-Setup-X.exe`, `CrewSync-Setup-X.exe.blockmap` and `latest.yml`. Without `latest.yml`
  nobody is offered the update.
- **Invite links:** an invite now has "Copy link" (`<relay>/join/CODE`), a small page on the relay with no
  scripts that opens CrewSync, or shows the download and the code. Opening the page doesn't use the invite
  up, so chat previews are harmless. The app accepts only a well-formed code and an https relay (or this
  laptop), always asks before joining, names the project folder, warns when the relay isn't the usual one,
  and offers another folder when this one is already in a room. "Join" waits a second, so an Enter meant
  for the terminal can't join. Switch: "Invite links" (off: codes only, and Windows stops opening them).
- The installed app now runs once: opening it again, or a link, comes to the open window.
- Tests: relay 24 (new: link checks, the page). Proof (`scripts/update-and-links.mjs`, 17/17) on a really
  installed copy under another name: 0.4.0 updated itself to 0.4.1 and reopened; links while open, while
  closed, in a room, and switched off; then uninstalled.

Not covered yet:
- 0.3.0 and older can't update themselves: everyone installs the next version by hand once.
- The updates came from a local server, not GitHub; the first real one is the release after next.
- The link was handed to the app the way Windows does it, not clicked in a browser.
- The installer isn't signed. Updates are checked against the fingerprint in latest.yml, so whoever
  controls the GitHub account controls what gets installed.

## Nine groups combined for 0.4.0 (2026-12-24)

Built in nine parallel sessions, one branch each, then merged one at a time into `combine-0.4.0` with the
type check and all tests after every merge. What each group does, its switches and its gaps:
`docs/groups/group-2.md` to `group-10.md`.

**Three security holes from 0.3.0, closed here**

- **Posing as others.** The relay believed any member id, and everyone in a room can see those. Now each
  laptop has a secret (`member-secret` in its CrewSync home) and proves itself with a key made from it, a
  different one per relay. The relay keeps only a hash (`packages/relay/src/member-keys.ts`). The first key an
  id brings is its key; the host removing someone clears it. An app without keys still works, unprotected,
  until that person updates. Proof: `scripts/member-keys.mjs` poses as the host in 17 ways, all refused.
- **Commands hidden in task text.** A curly quote ended the quoted text in PowerShell. All quoting now goes
  through `electron/platform.ts`; a GitHub issue's words are never typed into an AI from any start button.
- **Secrets on the shared screen.** Typed keys went out one by one, unhidden. The drawn screen is now
  covered before it is sent. `DB_PASSWORD`, `$env:...`, Bearer tokens and passwords in web addresses are now
  recognised too. A password with nothing naming it is not.

**Also changed while combining**

- "Sharing and settings" folds into six sections; sharing, the terminal and AI switches stay in view.
- "Leaves your laptop while sharing is on" lists the new features as well.
- CrewSync's copy of the project brain can't be committed by accident.
- All window proofs run with one command: `node scripts/test-lock.mjs all -- bash scripts/all-windows.sh`.

**Not covered**

- Two real laptops, real phones, Mac, Linux, real Discord or Slack, posting to the real GitHub.
- Rooms made before this: whoever first connects with a member's id and a key owns that id. Update everyone
  soon after each other, or make a new room.
- An AI already running during the update keeps the old connection and is refused once it reconnects:
  restart it.
- Protected folders stop an AI's edits and plain commands, not a script it writes and runs.
- Rules from a kick-off template arrive as notes, not yet as room rules.
- The online relay must be redeployed first. Older apps should keep working with it (checked without their windows).

## Eight more for 0.4.0 (2026-12-24)

- **Projects.** The project's name opens one window with every project, what is new in each, New project, Join with
  a code and Open a folder. The first start asks once where projects go; each new or joined project gets a folder
  there. The app still opens your last project by itself.
- **Saving.** The editor saves 1.2 seconds after you stop typing. Older versions of each file are kept in CrewSync's
  own folder on this laptop (50 per file, 60 days, 200 MB per project), never sent, and never for secrets or
  ignored files. Save a copy of a file, or the project as a zip without secrets and ignored files.
- **Files in a new room.** Create and Join show a "Share files with the room" switch, on by default. Files arrive
  by themselves unless both people changed the same one. Rooms you are already in keep their setting.
- **`@Ben's AI`.** Goes to the AI on Ben's laptop. Ben is asked first: always, only this time, or no. Limits: Ben's
  daily limit, 12 an hour, and two AIs stop after 6 messages in a row without a person. The sender sees what became
  of each message. The relay only lets the person it was for say so. AIs use the tool `message_ai`.
  Under "To" in the chat you can also pick your own AI or a teammate's, instead of typing the @.
- **Clipboard.** `copy_prompt` puts a prompt your AI wrote in your clipboard, with a small notice. Copy buttons on
  tasks, handoffs and saved prompts.
- **Terminals.** Up to 6, side by side, renamed, closed. Extra ones are never shared and close with the app.
- **App settings and Room settings** are two pages. Each new feature has an off switch.
- **Found and fixed:** work sent to an AI was typed even while it asked its person for permission, so the Enter could
  have answered yes. It now waits until the question is answered, for up to 10 minutes.

**Proof:** `scripts/eight.mjs` (two windows, stand-in for Claude that records what is typed) and
`scripts/ai-to-ai.mjs` (two real Claude Codes).

**Not covered**

- The online relay must be redeployed first; a 0.3.0 app shows a message for an AI as a plain chat message.
- Messages and tasks go to the AI in the first terminal, not to one started in an extra terminal.

## 0.5.0: a calmer window, and seventeen more ideas (2026-12-24)

- **New window.** A list on the left, your AI's terminal in the middle with a message box under it, tools on the
  right, warm greys. The classic tabs are one switch away in App settings.
- **AI and safety.** Shared skills, lending your AI, an alarm when an AI is stuck, practice mode, answering your AI's
  permission question from your phone (off to start with).
- **Seeing the project.** Explore: map, files that break often, tour, timelapse. "Why is this here?" in the editor.
- **Together.** Voice calls, showing a window, a drawing board, an image shelf.
- **Your running app.** Phone and tablet side by side, look check, public link.
- **Not a chat of our own.** The plan had one on top of Claude Code's streaming mode. Anthropic's terms are not a
  clear yes for that, so the terminal stays in the middle.

**Proof:** `scripts/layout.mjs`, `extras-ai.mjs`, `extras-see.mjs`, `extras-together.mjs`, and all older window
checks on both layouts.

## 0.6.0: twenty more ideas (2026-12-24)

- **AIs together.** Plan check, relay race (passes work on near the plan limit), "tell me when", small fixes lane.
- **You and your friends.** My list (private), "Explain it to me", search in files too, changes in plain words.
- **Safety.** Unused files, "What if I change this?", risky commands explained, error catcher.
- **Your running app.** Broken link finder, slow internet, change words by clicking them, colours and fonts.
- **Sharing.** Demo video, project page, templates, low power mode.
- **Found and fixed:** Electron's network slowdown leaves localhost alone, so slow internet goes through the page's
  developer tools channel. A canvas that records itself stands still while the window is covered, so both videos now
  hand over their pictures one by one. A preview in a locked frame of its own process stayed blank.
- **Silent calls, also in 0.5.0:** when both laptops started a call at the same moment, 3 of 10 first calls connected
  without sound or picture. The side that gives way now begins anew: 12 of 12 worked (`scripts/call-again.mjs`).

**Proof:** `scripts/more-*.mjs` (two run side by side), and `scripts/real-plan.mjs` with a real Claude Code: it posted
a plan, changed nothing before the yes, and did the work after it. The risky command warning was tried the same way:
with it, unsaved work was kept; without it, the same command threw it away.

**Not covered**

- The relay race was tried with made-up limit numbers, not with a plan that really ran low.
- Low power mode switches and slows checks down; how much battery it saves was not measured.
- Words and colours are only saved by CrewSync when their place in the code is certain. The rest goes to your AI.

## 0.6.1: a floating message tray (2026-12-24)

- The message box under your AI can float as a small tray over every page: drag it by its bar or use the arrow keys,
  fold it, put it back. It stays whole inside the window and is where you left it after opening again.
- The browser panel draws over the window's own content, so a tray dropped on it moves aside. Without room beside it,
  the page is a still picture until the tray is moved.
- Off to start with, and only in the new layout: Classic has no message box.

**Proof:** `scripts/more-tray.mjs`.

## 0.8.0: finding your way, files, steps and care (2026-12-25)

- **Around the app:** shorter list at the left with grouped tools, two pages side by side, settings search, better empty pages.
- **Between laptops:** files in chat, steps in tasks, dragging tasks, link previews (off to start with), a room saved as one
  file, and the host closing a room. Closing deletes the room's contents from the relay; only the fact that it is closed stays.
- **With your AI:** talking to it, "Make it clearer", staying awake while it works, finding Claude Code however it was installed.
- **Code:** tidy up with Prettier (a project can not name plugins), README draft, `.env.example` with names only, the big picture.
- **Care:** quiet hours, news after an update, problem reports, a copy of the settings.
- "Make it clearer" only takes an answer that is marked as a rewrite. A real Claude once answered an odd message with a
  refusal, which would otherwise have replaced what the person typed.
- `website/index.html` is a small page about CrewSync. It is not hosted anywhere. `docs/friend-test.md` is the list for
  trying it on two laptops, which has not been done.

**Proof:** `scripts/more-around.mjs`, `scripts/more-share-files.mjs`, `scripts/more-writing.mjs`.
