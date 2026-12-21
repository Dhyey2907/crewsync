# CrewSync

Work on one project with your friends, each with your own AI (Claude Code, Gemini CLI), without
two AIs redoing or overwriting each other's work. Everything runs on your own laptop; a small relay
only passes messages between you.

## Try it

1. Download **CrewSync Setup** from the [latest release](https://github.com/Dhyey2907/crewsync/releases/latest)
   (Windows only for now).
2. Windows will say the app is from an unknown publisher, because the installer isn't signed yet.
   Click **More info**, then **Run anyway**.
3. You also need [Claude Code](https://claude.com/claude-code), signed in to **your own** account,
   and [Node.js](https://nodejs.org). CrewSync never uses anyone else's account.
4. Open CrewSync and pick your copy of the project folder. Everyone works in their own copy of the
   same project (for example, cloned from one Git repo).
5. One person clicks **Create a room**, then **Invite**, and sends the code to a friend. Each code
   works once and expires after 24 hours.

## What you can do

- See who is working on what, and which files each person's AI has claimed, so no two AIs edit
  the same file.
- Shared notes and decisions that every AI reads before it starts.
- Hand off a task, or let your AI split new work between everyone.
- Watch each other's terminals live, if they turn that on.
- Room chat that waits for people who are away; start a message with `@ai` to have your own AI answer.
- Share files between laptops without Git, with restore points.
- See when a teammate goes offline, and read the last turns of their AI chat if they turned backups on.

Nothing leaves your laptop unless you turn sharing on for that project. Secret-looking text,
environment files and anything in `.gitignore` are never sent. The **Sharing** panel lists exactly
what is shared.

## Not tested yet

Macs, more than two people at once, and laptops on different networks.

## For developers

- `packages/shared`: message formats shared by every part
- `packages/relay`: the relay (Cloudflare Worker + Durable Objects); `npm run relay` runs it locally
- `packages/mcp`: the MCP server each AI connects to
- `packages/claude-plugin`: Claude Code plugin (hooks)
- `apps/desktop`: the Electron app; `npm run dist` in it builds the Windows installer

`npm test` runs the unit tests. `docs/milestones.md` describes what was built and how it was tested.

## Licence

MIT: anyone may use, copy, change and share CrewSync, as long as the licence notice stays with it. See [LICENSE](LICENSE).
