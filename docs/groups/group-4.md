# Group 4: quality

Everything is in a new tab, **Project health**, next to Room, Board and Terminals. The Room tab shows one line when
two people have different versions of a package or a bug snapshot arrived. Settings belong to one room: joining
another room starts from the defaults again (`.crewsync/quality.json`).

## What each feature does

### 1. Check everyone
One press runs the project's own `build` and `test` scripts on each person's laptop. The room sees green or red per
person, with the part of the output that says what went wrong.
- **Switch:** "Let my crew run this project's checks on my laptop". **Off by default**, each person for themselves. People who haven't allowed it are shown as such.
- A request carries no command. The laptop runs only what its own `package.json` says.
- The commands are remembered when you allow them (also `pre`/`post` scripts and `.npmrc`). If they change, nothing runs until you have seen the new ones and pressed "Allow these".
- One run at a time, 5 minutes per script (then it and everything it started is stopped), a 10-second pause between checks started by others, output cut to 6,000 characters. Values from `.env`, things that look like keys, and your user folder are blanked out.

### 2. Dependency guard
Warns when two people added, changed or removed the same package in `package.json`. Different versions: a warning, a
desktop notice and a line on the Room tab. The same version: only mentioned. "It's sorted" takes a package off your list.
- **Switch:** "Warn about package clashes". **Off by default**, because it shares more. Works between people who have it on.
- Only names and versions are shared. A version that is an address or a folder is sent as "a custom source".

### 3. Merge helper
"Merge both" on a conflict under File sharing. Changes in different places are put together without an AI. For lines
both changed, your own AI writes only those lines; everything around them stays as the two people wrote it.
- **Switches:** "Help me merge files two of us changed" (on: stays on your laptop, runs only when pressed) and "Let my AI merge lines we both changed" (**off by default**).
- You see a diff first. Saving makes a restore point, and is refused if either version changed in the meantime. The merged file reaches the others as an ordinary update, not as a new conflict.

### 4. AIs review each other
When a teammate finishes a task, your AI reads what changed and posts its comments in the chat, marked as AI.
- **Switch:** "Have my AI review what teammates finish". **Off by default.** At most 5 an hour, one at a time, and none once your daily limit is used up. What a review costs counts towards that limit; so does a merge.
- The AI gets no tools at all: it can't read files, edit, run commands or reach the room. It runs outside the project, without your own settings, hooks or MCP servers.

### 5. Bug snapshot
"Send a bug snapshot": the error, steps, chosen files and recent terminal output, to one person who is online.
- **Switch:** "Send and receive bug snapshots". On by default: nothing is sent until you press Send, after seeing exactly what goes out.
- The same rules as file sharing decide which files may go. Files with a value from your `.env` stay out too, and you are told which were left out and why.
- The receiver's copy goes to `snapshots/` in their CrewSync folder, never into their project. The receiving side checks everything again.

## Proof
- Tests: `apps/desktop/test/quality-*.test.ts` (27 tests: real npm scripts, real files, two file-sharing engines).
- `scripts/quality-room.mjs`: 1, 2 and 5 in two real windows, no AI. `docs/evidence/g4-room-run.txt`.
- `scripts/quality-ai.mjs`: 3 and 4 in two real windows with real Claude Code. `docs/evidence/g4-ai-run.txt`.
- Pictures: `docs/evidence/g4-*.png`.
- All tests on 2026-12-23: 10 plugin, 24 relay, 34 desktop. The plugin tests need a local relay running.

The two-window run found a real bug, now fixed: a request made before someone allowed checks made their laptop ignore
the next one for 10 seconds.

## What isn't covered
- **Allowing checks means trusting the project's code.** The commands are pinned, but the files they run are not: a changed `test.js` that you brought in from a teammate runs at the next check.
- Results are not kept by the room. Someone who is offline or joins later sees them only once the others' laptops tell them again.
- The guard starts counting when you switch it on; packages changed before that are not reported. It doesn't know about git: after a pull, a package someone else already merged can be listed until you press "It's sorted". It looks at `package.json` up to two folders deep, not at lock files, and not at other languages.
- The warning is for people. Their AIs are not told about a clash.
- Reviews need file sharing on for both, and see only text files that arrived that way. They start at any finished task, also one a person finished without an AI.
- Merging without an AI looks at lines, not meaning: two changes that fit together can still be wrong together. Files that conflicted before this version have no common version kept, so every difference counts as a clash. No merging for files that aren't text.
- A snapshot needs the other person to be online, and both on a version that has it.
- Not tested: macOS and Linux, more than two people, the packaged app, the online relay, the full 5-minute limit (tested with 3 seconds), the limit of 5 reviews an hour, Gemini or other AIs (merging and reviews use Claude Code only).
- Test windows keep their window storage in the same folder as the installed app (`%APPDATA%\CrewSync`), so "used today" carries over between them. This was already so; `quality-ai.mjs` puts back what it changes.

## Hot files touched
| File | Why |
|---|---|
| `packages/shared/src/protocol.ts` | `QualityPayload` added to what `peer` messages may carry |
| `apps/desktop/electron/main.ts` | one call: `startQuality(...)` |
| `apps/desktop/electron/preload.ts` | `quality` added to `window.crewsync` |
| `apps/desktop/src/Workspace.tsx` | the tab, the line on the Room tab, one hook |
| `apps/desktop/src/Together.tsx` | `useSpendToday` also hears what reviews and merges cost |

Also touched: `electron/files.ts` (keeps the last common version, saves a merge), `src/FilesPanel.tsx` (the "Merge
both" button), `src/Terminal.tsx` (gives the last lines to a snapshot), `packages/shared/src/index.ts`. The relay is
unchanged: everything travels as `peer` messages, and each receiver checks them with `parseQuality`.
