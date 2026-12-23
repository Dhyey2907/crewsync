# Group 10: outside the laptop

Phone view, QR codes, the crew's Discord or Slack channel, and getting ready for Mac and Linux.

## Read this first: a security fix that also concerns the released app

CrewSync types a teammate's task into your terminal to start your AI. PowerShell treats curly quotes
(`‘ ’ ‚ ‛`) as quote marks, and CrewSync only guarded the straight one. A task such as
`fix the map’; <any command>; ‘` therefore ran that command on your laptop. Confirmed with the old
quoting in a real PowerShell. It needs a person in your room and "teammates' AIs may give my AI work" (off
by default) or another path that types their text. Hidden control keys (Ctrl+C and so on) in a task
were typed as well.

Fixed here in `apps/desktop/electron/platform.ts`. **Version 0.3.0 still has it**, so this belongs in the
next release.

## What each part does

### Phone view
- **Switch:** Sharing and settings, "Use my phone with this room". Off by default. Turning it off
  disconnects every phone of yours at once.
- "Connect a phone" shows a QR code and a code that works once, for 10 minutes. The phone then sees who is
  online, tasks, what each AI is doing, chat, and handoffs, and can write chat and answer handoffs as you.
- It can't open terminals or files, do host actions, leave the room or start an AI. The relay accepts
  only those few messages from a phone, whatever its page is made to send.
- The phone holds a random token in a cookie that scripts can't read. The relay keeps only its hash, apart
  from the room. The one-time code sits after `#`, which browsers don't send to servers, and is taken out
  of the address straight away. The page has strict headers, no outside scripts, and shows everything as text.
- At most 5 phones per person; one not used for 30 days is disconnected.

### QR codes
- Your phone's code and the invite link, drawn on the laptop by `apps/desktop/src/qr.ts`. No online service.
  The invite QR has no switch of its own: it follows "Invite links".

### The crew's channel (Discord or Slack)
- **Switch:** Sharing and settings, "Send room events to Discord or Slack", host only, off by default.
  The host picks what goes out; chat and notes start unticked.
- Sent by the host's app, so only while it is open. A burst becomes one message; no catching up after a
  restart.
- The webhook address is encrypted by Windows for this user, in the CrewSync folder. It is never in the
  room, the project, the window after saving, or an error. Only real Discord and Slack addresses are taken,
  and redirects are not followed.
- Never sent: private messages, terminals, AI activity, file names, backups. Text that looks like a
  password, key, sign-in address or invite code is replaced by a note.
- `@everyone`, links and markup are made harmless in the text and switched off in the service's own way.
- **Everyone sees it:** a line near the chat (and on the phone) while public chat goes out. The app sends
  nothing until the room shows that notice.
- A dead address switches it off and says so; "slow down" answers are respected.

### Mac and Linux
- `apps/desktop/electron/platform.ts`: which shell, quoting for PowerShell, bash/zsh and fish, telling a
  waiting shell from a running AI, `npm`/`gemini` commands, the PATH when opened from the Dock, whether
  the app can update itself. Mac invite links (`open-url`) in `main.ts`.
- `npm run dist:mac` and `npm run dist:linux` (AppImage), and `.github/workflows/mac-linux.yml`, which only
  runs when someone presses the button on GitHub and publishes nothing.

## Proof

| What | How | Result |
|---|---|---|
| Phone and QR | `scripts/phone-view.mjs`: two windows and a phone-sized browser; QR codes read back from screenshots by a separate decoder | 20/20 |
| Channel | `scripts/bridge-view.mjs`: two windows and a pretend webhook server | 17/17 |
| Safe typing | `scripts/typing-view.mjs`: a window, a real PowerShell, a pretend `claude` | 3/3 |
| Rules | `phones`, `bridge`, `qr` and `platform` tests; quoting run through a real PowerShell and Git's bash | Whole repo: type-check clean, 76 tests pass (relay 40, desktop 26, Claude plugin 10). The plugin tests need a running relay: `npm run relay`, or set `CREWSYNC_RELAY` |

Pictures are in `test-folders/evidence/` (`phone-*`, `bridge-*`), not in git.

## Not covered

- **Nothing was run on a Mac or on Linux.** The parts that differ are tested on Windows by telling them
  which system to act as, and the packaging settings pass electron-builder's own check. No Mac or Linux
  package was built, and the workflow has never run.
- **Real Discord and Slack were never contacted.** Message formats follow their documented rules.
- **No real phone was used**, only a phone-sized browser. A phone can't reach a relay on the laptop, and the
  online relay needs to be deployed with this code before phones or the channel notice work.
- Phone: one room at a time per browser. No notifications. It can still chat while the laptop has sharing
  paused. The page is plain HTML like the join page, not Astryx.
- The first laptop to switch phones on for a person owns that setting; a second laptop with the same
  identity can't manage them. Leaving and rejoining the room resets it.
- Older gap, not from this group: the relay's `/state` and `/send` addresses trust a member id. Someone in
  the room who learns another's id can read and write as them there. Phones don't make this worse, but
  they don't close it either.
- Secret spotting is guesswork: it can miss an unusual key and hold back a harmless long word.
- Linux: an AppImage doesn't register invite links by itself unless the system integrates it; the invite
  code always works. Without a system keyring the webhook address lasts until CrewSync closes.
- Mac/Linux: a shell script of the same name as your shell running in the terminal looks like a waiting
  shell.

## What would be needed

- **A signed Mac app:** an Apple Developer account (paid, yearly), a "Developer ID Application"
  certificate, and Apple's notarization in the build. Without it people see a warning, must allow the app
  by hand, and it can't update itself; the app says so.
- **Replies from Discord or Slack:** a webhook only sends. Reading needs a bot with its own account and
  secret token in the crew's server, permission to read that channel, and something always on to listen.
  Channel members would also need matching to people in the room, and their text treated as untrusted.
  Nothing of this was created.

## Hot files touched

| File | Why |
|---|---|
| `packages/shared/src/protocol.ts` | `bridge?` in the room, one message type, one parse case |
| `packages/relay/src/room-core.ts` | one case that calls `bridge.ts` |
| `packages/relay/src/worker.ts` | phone routes, and phone checks where messages come in and go out |
| `apps/desktop/electron/main.ts` | registers phones and the channel; uses `platform.ts` instead of Windows-only lines |
| `apps/desktop/electron/preload.ts` | one line: `...outsideApi` |
| `apps/desktop/src/Workspace.tsx` | the two settings panels and one hook |
| `apps/desktop/src/Together.tsx` | the line near the chat |
| `apps/desktop/src/RoomAccess.tsx` | QR code in the invite dialog |

Also `electron/updates.ts` and `src/AppExtras.tsx` (saying why a copy can't update itself) and
`apps/desktop/package.json` (Mac and Linux packaging).
