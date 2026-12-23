# Group 9: status (not finished, do not merge as done)

Work stopped at a usage limit. Only feature 1 is finished and proved.

| Feature | Switch (default) | State |
|---|---|---|
| 1. Light mode, accent colours | Look settings (dark) | Done. Window proof 6/6, screenshots looked at. Not rerun after the later features. |
| 2. Tray and mini window | what closing does (asks), mini window (on) | Window proof 14/16. Failed: "goes to the tray and the small window comes up on top", "counts new chat messages". A change for the unread count is in, not rerun. |
| 3. Terminal replay | recording (off), let others keep mine (ask) | Window proof 11/13. **Leaks, see below.** |
| 4. Several projects | several projects (on) | Unit tests pass. `scripts/projects.mjs` never run. |
| 5. Code editor, live cursors | editor (on), show my cursor (off) | Screen written and wired in. Unit tests for files and merging. Never opened in a window, no proof script. |
| 6. Pair mode | teammates can ask to type (off) | Written and wired in. 10 unit tests of the rules. Never run in a window, no proof script. |

## Must be fixed first
**A typed password can reach teammates.** In the replay proof, `test-folders/evidence/replay-look-back.png` shows
`hunter2` from the test password. The terminal redraws a line while it is typed, in pieces, so the likely cause is
that `redactSecrets` sees only parts of it; that is not confirmed. The replay keeps the same redacted stream teammates
watch live, so live terminal sharing probably has the same hole. Until fixed, recording must not ship.

The other replay failure, "Scrolling up shows earlier output", is not looked into.

## Finding about the relay
It accepts any member id in `hello` and `/send`, and everyone in the room can see the ids, so a member could pose as
another. Pair mode doesn't rely on it: a number read out loud, then a signature on every message, checked on the owner's laptop.

## Choices
- Several projects: one CrewSync process per project, so one can't take down another's terminals or AIs. The oldest owns the tray and updates.
- Replay, cursors and pair mode use the relay's existing unstored `peer` messages. The relay code is unchanged.

## Not covered
- Installed (packaged) app: profiles per project, updates with several projects open.
- A yes to recording can't stop someone keeping what they can already see. Recordings stay on the watcher's laptop after "stop".
- Cursor places are approximate when two people have different versions of a file.
- Full `npm run typecheck && npm test` through the lock, and older window scripts, not run on this state.

## Left to do
1. Fix the leak, with a test that types a password key by key. Then the other failed checks.
2. Run: `node scripts/test-lock.mjs group-9 -- bash scripts/g9-run.sh mini replay projects look`
3. Write and run window proofs for the editor and pair mode; look at the screenshots.
4. Full checks, then finish this page.

Hot files touched, for wiring only: `protocol.ts` (three `PeerPayload` lines), `main.ts`, `Workspace.tsx`. Also `files.ts` (`skipReason` is public), `ProjectPanel.tsx` (`onOpen`), `AppExtras.tsx`.
