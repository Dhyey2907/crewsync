# Group 6: teamwork between people and their AIs

A new **Teamwork** tab (Pipelines, Ask the expert, Prompts), cards on the Room tab (catching up, unfinished work), and a
"Start your AI on this" dialog (model and cost guess). All switches are under Sharing, "Working together".

## What each part does

**AI pipelines** (switch "Pipelines", on). Two to eight steps over people in the room. A step is a normal handoff; taking it
makes it a board task; finishing that with a result starts the next step, which gets the result as text. It starts by
itself only for people who switched on "Let teammates' AIs give my AI work" (off by default), inside the same 5 an hour and daily
limit. For others it waits. A step that is turned down or given back is "stuck": whoever started the pipeline hands
it over again or to someone else. They or the host can stop it. Someone already working on a step is not interrupted, but nothing
starts after it. If whoever started it leaves, it stops.

**Ask the expert** (page switch "Ask the expert", on; answering, "Let teammates ask my AI questions", **off**). The room log says who
edited, claimed or worked on that part, and the reason is shown. That person's Claude Code answers in a throwaway folder with copies of
only the files that could be shared anyway. It gets three tools, Read, Grep and Glob, and `--restricted`
keeps them inside that folder: no edits, commands, web, room tools, personal instructions (`CLAUDE.md`), settings or MCP servers. Answers count in the same 5 an hour and daily limit, with at most $0.50 for one answer. Everyone in the room sees
questions and answers.

**Catch-up** (switch "Catch me up when I come back", on). After more than ten minutes away: what was handed to you, finished,
decided, changed. From the room's log, without AI.

**Unfinished work** (switch "Show what people left unfinished", on). When someone leaves, or is offline for a minute, in the middle of a
task: what the room saw them do, what was left, the files, and "Take this over". The room writes this down itself, so it works when a laptop dies.
If they had chat backups on, the card points to it.

**Model per task**. A handoff, board task or pipeline step can suggest Haiku, Sonnet, Opus or Fable. Only models ticked under "Models
teammates may suggest" (**none** by default) are used without asking; otherwise it runs on the person's usual model. In the start dialog the person
picks. Claude Code's `/model` also changes the default for new sessions, so CrewSync doesn't use it: it starts Claude with
`--model`, and if Claude is already running and free, closes it and starts it again on the same chat (`--resume`).

**Cost guess** (switch "Guess what a task will use", on). A range from similar tasks on this laptop, always called rough. With nothing similar it
says so, and with fewer than three tasks it gives no guess. Kept in `teamwork.json` in the CrewSync home folder, never sent.

**Shared prompts** (switch "Shared prompts", on). Up to 60 per room. "Use" shows the whole text, then puts it in the AI's input box without
pressing Enter.

## A hole closed on the way

Text from teammates is typed into a terminal. PowerShell also ends a quoted text at curly quotes, and control characters went through as key
presses, so a crafted handoff could have run a command. Both are now blocked for every handoff, not only pipelines (`electron/ai-text.ts`, with a test).

## Hot files touched, and why

- `shared/protocol.ts`: optional `model`, `result`, `pipe` fields, `teamwork` in the room state, and the new messages passed on to `parseTeamwork`.
- `relay/room-core.ts`: one combined `case`, moving pipelines on before each snapshot, noting unfinished work when someone goes.
- `mcp/cli.ts`: `finish_task` takes a result; `hand_off` and `add_to_board` take a suggested model.
- `electron/main.ts`, `preload.ts`: `ai-feed` moved to `electron/teamwork.ts`; start options for model and resume.
- `Workspace.tsx`: the tab, cards, dialog and hooks. `Together.tsx`: pipeline prompt and the allowed model. `RoomAccess.tsx`: one line in the list of what is shared.
- Also `Handoffs.tsx`, `BoardPanel.tsx` (suggest a model, start my AI) and two `export`s in `electron/files.ts`.

## Proof

Run each through `node scripts/test-lock.mjs group-6 --`. Pictures land in `test-folders/evidence/g6-*.png`.

- `bash scripts/g6-run.sh g6-teamwork`: two windows, no AI used, 15 checks, **pass**. A pipeline by hand and stopping it, who the expert is with
  the switch off and on, a prompt put in Claude's input box and not sent, catching up, the model choice and cost guess, a laptop dying in the middle
  of a task and someone taking over, and the pages switched off.
- `bash scripts/g6-run.sh g6-ai`: three windows, real Claude, run **once**. The pipeline passed: Ana (Opus), Ben (Haiku, by itself), Cat (waited, Cat picked
  Haiku), Ana again (closed and started again on Haiku, still knew the word from step 1). The question reached Ben's AI and the answer came back, without
  the secret and without making a file, but the AI **could not read the project files**, so that check failed and the run as a whole says FAIL.
- That bug is fixed (Windows gave the temp folder a short name that Claude Code refuses to read through; personal instructions also got in). Checked
  with one more small Haiku question outside the window, `scripts/g6-readonly.ts`, on the same code the app calls: it read `src/packing.ts` and answered
  correctly, was refused the file outside the folder, had no way to write or run anything, and got no personal instructions. **Pass.**
- `G6_ONLY=ask bash scripts/g6-run.sh g6-ai` (with `G6_ONLY` set before the lock command): only the question, in the window, on Haiku, after the fix. The
  answer was right and named the file, no file was made and the secret was not told. **Pass.**
- `packages/relay/test/teamwork.test.ts` and `apps/desktop/test/teamwork.test.ts` cover the room's rules, limits, untrusted text and what is copied.

## Not covered, not tested

- The pipeline part of `g6-ai` was not repeated after the fix, to save usage; the fix only touches how questions are answered.
- Answers show as plain text in one block: line breaks are lost and Markdown marks such as backticks stay visible.
- One laptop and one Claude account played all the people. Not tried on macOS, Linux, or the online relay.
- The 5 an hour and daily limits were not run into with real AI. The restart was only tried with Claude free, not busy.
- Pipelines pass on text, not files. If the next step needs the files, people share them the usual way.
- Answers need the person's app open and Claude Code: Gemini can't answer questions or have its model chosen here. `--restricted` and `--safe-mode` were
  checked with Claude Code 2.1.357; a version without them gives "no answer".
- The cost guess is only in the start dialog, not for tasks typed straight into the terminal or started by themselves.
- Prompts are saved by typing or pasting them in, not from the AI chat. Line breaks become spaces when a prompt is put in the input box, and text
  half typed there gets mixed with it. It needs a Claude that CrewSync started.
- Unfinished work was tried by ending the whole app at once. If only the window crashes and Claude lives on, that person would still count as online
  and no card would appear; not tried.
- All the desktop parts are in one commit, not one per feature, because they share the same hooks in `Workspace.tsx`.
