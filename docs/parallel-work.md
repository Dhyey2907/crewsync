# Working on CrewSync in parallel

Nine sessions each build one group of features, each in its own git worktree and branch. The session that
started them merges the branches later. This file is the agreement that keeps that possible.

## The user's rules
- Plain language in the app and to the user. TypeScript. UI only from Astryx (`apps/desktop/AGENTS.md`; load the
  `astryx` skill): calm and friendly, no gradients, no glows, no emojis; badges are for counts only.
- **Everything can be turned off:** every feature gets a switch. Anything that shares more, spends AI usage, or
  lets an AI act by itself is off by default.
- Never use anyone else's Claude account, never build a Claude login. Never send secrets, env files or
  anything in `.gitignore` (`looksSecret`, `redactSecrets`, `isSafeSharedPath` in `packages/shared`).
- The relay stays tiny: it checks every message it gets (`parseClientMessage`) and never trusts the sender.
  What others send is untrusted text: show it as text, never run it.
- Say plainly what doesn't work or wasn't tested.

## Not allowed in a group session
No `git push`, pull requests, releases, `wrangler deploy`, new accounts, paid services, or messages to outside
services. No version bumps. Don't touch `C:/dev/crewsync` itself or another group's worktree. Never stop
processes you didn't start (`taskkill /IM`, `Stop-Process -Name` hit the other sessions): stop by process id.

## Set up your worktree first
1. `npm ci` in the worktree root (through the lock, below). Do this before anything else: without its own
   `node_modules`, Node finds the main checkout's one further up and quietly tests the wrong
   `@crewsync/shared`. Check with `node -p "require('fs').realpathSync('node_modules/@crewsync/shared')"`.
2. If `node_modules/electron/dist/electron.exe` is missing (install scripts are blocked), copy the folder
   `C:/dev/crewsync/node_modules/electron/dist` into place.

## Take turns: this laptop has 15 GB of memory
Run every heavy step through the lock, one short job at a time, never holding it while you think:

    node scripts/test-lock.mjs group-4 -- bash -c "npm run typecheck && npm test"

Heavy: `npm ci`, builds, full type-check or test runs, app windows (Playwright), anything with real Claude.
It waits for its turn, so run it in the background. Build and test in the same locked command.

## Your own relay and test folders
- Relay port **8800 + your group number**, started from your worktree when you need it and stopped after:
  `cd packages/relay && npx wrangler dev --local --port 8804 --ip 127.0.0.1`
- `CREWSYNC_RELAY=http://127.0.0.1:8804` makes the app and the plugin tests use it; the smoke scripts take it
  as an argument.
- `CREWSYNC_ROOT=<your worktree, forward slashes>` makes the window scripts use your build and your
  `test-folders/`. Write new scripts the same way (copy `scripts/board-roles.mjs`).
- Playwright is installed only in `C:/dev/shared-room/video`: copy your script there as `_g4-<name>.mjs` and run
  it from there. Tabs in the app show up as buttons, not tabs. Windows go on screen 1 (the app does this).
- Don't change the user's clipboard, or put it back.

## Real Claude costs the user usage
Use it only where a feature is about an AI doing something: one proof script per group, small prompts,
`CREWSYNC_AI_ARGS='--permission-mode acceptEdits --model claude-opus-5-5'` as in the existing scripts. Test the
rest without it.

## Write code that merges
- Put new logic in **new files** and hook it in with as few lines as possible. Hot files everyone touches:
  `packages/shared/src/protocol.ts`, `packages/relay/src/room-core.ts`, `packages/relay/src/worker.ts`,
  `packages/mcp/src/cli.ts`, `apps/desktop/electron/main.ts`, `electron/preload.ts`, `src/Workspace.tsx`,
  `src/Together.tsx`, `src/RoomAccess.tsx`. No reformatting, renaming, moving or tidying in them.
- New shared types: `packages/shared/src/<feature>.ts`, exported from the index. New relay rules:
  `packages/relay/src/<feature>.ts`, called from one `case`. New tests in new files, not in the existing ones.
- New room state is optional (`foo?:`), so rooms and apps from before keep working.
- Need something another group owns? Build your side so it works without it and write the gap down.
- Don't edit `docs/milestones.md` or `README.md`. Write `docs/groups/group-N.md`: what each feature does, its
  switch, its proof, what isn't covered, and which hot files you touched and why.

## Done means
Type-check and all tests pass, a window proof passes for the group, screenshots looked at (not only taken),
`docs/groups/group-N.md` written, everything committed on your branch. **Commit after each feature**, so nothing
is lost if the laptop runs out of memory. End with a short report: what works, what doesn't, what wasn't tested.
If you are blocked on something only the user can decide, finish the rest and put the question in the report.
