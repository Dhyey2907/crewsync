# Group 9: status (all six features proven in windows)

| Feature | Switch (default) | State |
|---|---|---|
| 1. Light mode, accent colours | Look settings (dark) | Done. Window proof 6/6. |
| 2. Tray and mini window | what closing does (asks), mini window (on) | Done. Window proof 16/16. |
| 3. Terminal replay | recording (off), let others keep mine (ask) | Done. Window proof 15/15. |
| 4. Several projects | several projects (on) | Done. Window proof 13/13. |
| 5. Code editor, live cursors | editor (on), show my cursor (off) | Done. Window proof 30/30 (`scripts/editor.mjs`). |
| 6. Pair mode | teammates can ask to type (off) | Done. Window proof 22/22 (`scripts/pair.mjs`). |

## Fixed: typed passwords reached teammates
This was in live terminal sharing (the code on `main` has it too) and in replays. The filter looked at 120 ms scraps
of raw shell output. A typed line comes key by key and is redrawn in pieces, so the filter never saw `password=...` whole.

Now `src/sharedScreen.ts` reads the finished lines back from the terminal, covers secrets with `*` from the first letter on,
and sends only those lines. No raw output is sent. Watching terminals take the sender's size (`src/theirSize.ts`), which also
ended the garbled lines. Proof: `test/shared-screen.test.ts` (key by key, wrapped lines, private keys, random output) and
`scripts/replay.mjs`, which types a password slowly and checks everything that arrived.

Limits: it knows how secrets usually look, no more. A password with nothing in front that names it is not recognised.
How long the secret is can be seen. Key formats without a name in front (`AKIA...`, `eyJ...`) can show their first few letters while typed.
People on an older version still send the old way. In that case the watcher's laptop filters replays as before, with the old weakness.
The old `redactSecrets` in `protocol.ts` is unchanged; anything else that uses it on output in pieces has the same weakness.

## Finding about the relay
It accepts any member id in `hello` and `/send`, and everyone in the room can see the ids, so a member could pose as
another. Pair mode doesn't rely on it: a number read out loud, then a signature on every message, checked on the owner's laptop.

## Choices
- Several projects: one CrewSync process per project, so one can't take down another's terminals or AIs. The oldest owns the tray and updates.
- Replay, cursors and pair mode use the relay's existing unstored `peer` messages. The relay code is unchanged.

## Not covered
- Installed (packaged) app: profiles per project, updates with several projects open.
- A yes to recording can't stop someone keeping what they can already see. Recordings stay on the watcher's laptop after "stop".
- Editor and pair mode: tested with two windows on one laptop and PowerShell in the terminal, not with a real AI typing or two laptops.
- Live cursors only show while file sharing is on.
- Cursor places are approximate when two people have different versions of a file.
- Older window scripts (such as `host-team`) not run on this state.
- xterm 6.0.0 crashes on "erase above" in the bottom row (`ESC[1J`). Its own bug, not fixed here.

## Seen, not fixed
The Project files panel says "You's AI edited ..." about your own AI.

Hot files touched, for wiring only: `protocol.ts` (three `PeerPayload` lines), `main.ts`, `Workspace.tsx`. Also `files.ts` (`skipReason` is public), `ProjectPanel.tsx` (`onOpen`), `AppExtras.tsx`.
