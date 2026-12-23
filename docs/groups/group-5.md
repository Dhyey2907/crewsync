# Group 5: chat and people

All switches are under Sharing and settings, "Chat and people, for you on this laptop". They are per person and per laptop, and on by default: nothing here spends AI usage, lets an AI act, or shares anything you didn't type or choose yourself.

## What was added

| Feature | What it does | Switch |
|---|---|---|
| Reactions and threads | Six reactions (icons, no emojis) and replies in a thread, from a message's menu. Whatever hangs on a private message is seen only by the same two people. | "Reactions and threads". Off: reactions hidden, replies show in the main chat. |
| Pinned messages and votes | Up to 10 pins; votes with 2 to 6 choices. Whoever started a vote or the host ends it, and one click makes the result a Decision note. Private messages can't be pinned. | "Pinned messages and votes" |
| Mentions | `@Ben` in chat or a note gives Ben a desktop notice, also when his window is minimized. Clicking it brings CrewSync back. `@ai` is unchanged. | "Tell me when someone mentions me" |
| Photo and status | "Edit" on your own card. The laptop crops the picture to 128 x 128 and redraws it, so location, time and camera are gone. Nothing is shared until you save. | "Show my crew's photos and statuses" (what you see). To stop sharing your own: Edit, then Remove photo or clear the status. |
| Search | "Search" in the top bar: chat, votes, notes, board, handoffs and what happened. Runs on the laptop only. A result takes you there; a handoff opens in full. | "Search the room" |

## How it stays small and private

- Reactions and thread ids are kept on the message itself, so `stateFor` filters them together with a private message. The relay decides who sees a reply from the thread's first message, not from what the sender says. Someone who can't see a private message gets the same answer as for one that doesn't exist.
- Photos are not in the room state, only a short version id is. Each laptop asks for a photo once. The relay accepts only a plain JPEG: at most 128 px and 24,000 characters, with no hidden data and nothing after the picture. The receiving laptop checks it again.
- Caps: 10 pins, 20 votes, 60 photos, status 60 characters. Statuses and votes that look like they contain a key are refused.

## Proof

- Tests: `packages/relay/test/chat.test.ts`, `polls.test.ts`, `mentions.test.ts`, `profile.test.ts`, `apps/desktop/test/search.test.ts`.
- Windows: `scripts/chat-people.mjs`, three windows (Ana, Ben, Cat), 35 of 35 passed on 2026-12-23. Run it like the other window scripts, with `CREWSYNC_ROOT` and `CREWSYNC_RELAY` set. It covers every feature, the private cases seen from Cat, and the switches.
- The plugin's tests need a running relay: set `CREWSYNC_RELAY` for `npm test` as well.

## Not covered

- Mention notices work while CrewSync is running, minimized or behind other windows. When it is closed there are none. Windows' own Do Not Disturb can hide them. Checked: Windows accepted and showed the notice (the "show" event); nobody looked at the banner on a real screen.
- The photo test used a made-up JPEG with a location block, not a real phone photo. HEIC files (iPhone) aren't offered.
- A photo and status belong to one room; a status stays until you clear it.
- Search finds what the room still keeps: the last 300 chat messages (plus pinned ones), and the log and notes as far as the room keeps them.
- An AI reading the chat through its tools sees replies as ordinary messages, without the thread or reactions, and doesn't see votes.
- Not tried: the real online relay, Mac, or an older app version in the same room.

## Hot files touched

| File | Why |
|---|---|
| `protocol.ts` | Optional fields (`thread`, `reactions`, `pins`, `polls`, `status`, `photo`) and the new messages in the parser |
| `room-core.ts` | One case per new message, calling `chat.ts`, `polls.ts` and `profile.ts`; leaving a room clears photo and status |
| `worker.ts` | Photos are stored under their own keys |
| `main.ts`, `preload.ts` | One call that brings the window to the front after a click on a notice |
| `Workspace.tsx` | Search button, settings, notices, photos, going to a result, "Show earlier" under What's happening |
| `Together.tsx` | `ChatPanel` moved to `ChatPanel.tsx`; it is still exported from here |
| `RoomAccess.tsx` | Two lines in "Leaves your laptop" |

For group 2: the screenshot hook goes in `apps/desktop/src/ChatPanel.tsx`.
