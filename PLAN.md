# CrewSync: build plan (real version)

Draft, 18 December 2026. Nothing here is started until you say OK.

**Your choices:** an Electron desktop app; no accounts in v1 (each laptop makes its own identity
and people join with an invite code); coordination milestones 1 to 3 before the IDE-style window;
test windows on screen 1.

## What changes from the prototype

- **Look:** an IDE-style workspace like VS Code or Antigravity. It has an activity bar on the far
  left, a side panel (crew, files, notes, claims), tabs in the middle (room, chat, file views), a
  bottom panel with real terminals, and a status bar along the bottom (sharing on or off, who is
  online, usage). Astryx has an "IDE" page template for exactly this layout. The look stays calm
  and restrained, with no gradients or glows.
- **Real, not scripted:** real terminals running real AI tools, a real relay, real claims, real
  file copying.

## Parts (TypeScript throughout)

| Part | What it is |
| --- | --- |
| `apps/desktop` | The CrewSync app (Electron, React and Astryx). It runs each person's AI in a real terminal, watches the project folder, and shows the IDE-style window. |
| `packages/mcp` | The MCP server the AIs connect to. Tools: `room_status`, `set_task`, `claim_files`, `release_files`, `add_note`, `read_notes`, `ask_log`, `hand_off`, `get_skill`. |
| `packages/claude-plugin` | A Claude Code plugin. Its hook stops edits to claimed files, and it reminds Claude to read the room before each task. |
| `packages/relay` | A tiny Cloudflare Worker with one Durable Object per room. It passes messages along and keeps no project files. While we test, it runs on your laptop with no Cloudflare account. |
| `packages/shared` | The message formats shared by all the parts above. |

## Milestones

Each one ends with proof: two real Claude Code sessions in two separate folders, as two test
people on this laptop. I show you the evidence and wait for your OK before committing.

| # | Milestone | Proof |
| --- | --- | --- |
| 0 | Foundation: project layout, local relay, MCP server skeleton, empty IDE-style window | The window opens and the relay answers |
| 1 | Two Claudes see each other's current task | Session B reads A's task and files from the room |
| 2 | Shared notes | B reads A's note before starting a task |
| 3 | Claims | B's Claude is stopped from editing a file A claimed |
| 4 | Live window with real terminals | Both AIs show up live in the app, each in its own terminal |
| 5 | Handoff and "ask across" | A's half-done task moves to B, and B finishes it |
| 6 | Invite code, leave, and "what's shared" | B joins with a code; leaving stops sharing at once |
| 7 | File copying without Git, auto updates, restore points | A change in A's folder reaches B's folder; .env and ignored files never do |
| 8 | Other AIs | Gemini CLI and OpenCode with a local Ollama model join the same room |
| 9 | Chat with @ai, chat backups, online/offline notices, task split, usage meter, preview | Each one shown working end to end |

## Rules kept from the start

- Nothing leaves a laptop unless that person turns sharing on for that project. Secrets, `.env`
  files and anything in `.gitignore` are never sent.
- There is no Claude sign-in in the app. Everyone uses their own AI on their own account.
- Two people first, designed so more can join later.
- No pushing, publishing, accounts or paid services without asking you first.
- After every milestone I tell you plainly what does not work or was not tested.

## Risks known now

- Real terminals inside an app need a native add-on (node-pty). On Windows it can need build
  tools. Milestone 0 checks this first.
- Usage meters only work for AI tools that report how much usage is left.
- Each person's AI must pick up the MCP server. Claude Code, Gemini CLI and OpenCode support MCP;
  Aider does not, so it gets a fallback.
