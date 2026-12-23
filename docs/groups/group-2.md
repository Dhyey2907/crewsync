# Group 2: the Browser tab, sharing your running app, pictures in chat

Relay port 8802, test apps on 5422 to 5424. The relay itself was not changed.

## 1. Point and change

The new **Browser** tab shows the project's running app inside CrewSync. Start it there or type a localhost address, switch **Pick** on, click the parts you want changed and write what to change at each. Choose which marks to send, then **Send to my AI**, **Hand to…** a teammate, or **Put on the board**.

- Your AI gets one message with, per mark: your words, the page, selector, tag, size, and the path of a cropped screenshot and a details file (text and nearby markup) in `.crewsync/marks/`. It is told that text from the page is information, not instructions.
- The page runs in its own sandboxed view: no Node, no CrewSync bridge, its own session that is forgotten on close. Only addresses on this laptop open; links that leave the app are not followed.
- Your marks stay while CrewSync is open, not after a restart.
- **Switch:** Sharing and settings, "Browser tab". On by default, because nothing is shared or sent until you press a button. Off removes the tab, closes the page and stops sharing.
- **Proof:** `scripts/g2-point.mjs` (`AI=1` adds the real Claude step).

## 2. Share your running app

**Share with my crew** in the Browser tab, after a question that says what it means. Teammates get **Teammates' apps** in their Browser tab and can click through the app, fill in forms and sign in; it runs on your laptop. The top bar says "Your app is being shared" on every tab, with who has it open and **Stop sharing**.

- How: page requests travel as the peer messages CrewSync already has, to the one address that was open when you pressed Share. At the teammate's laptop a small local server answers only CrewSync's own browser view (it needs a secret that changes each time).
- Held back: env files, key files, the git folder, paths outside the project, the dev server's "open in editor". Text that looks like a key is blanked in pages.
- It ends with Stop sharing, leaving or pausing the room, switching the Browser tab off, or closing CrewSync.
- **Switch:** off until you press Share, every time; it is never remembered.
- **Doesn't work:** live connections (websockets, hot reload, event streams), so a teammate reloads to see a change; answers over 8 MB; uploads over about 250 KB; apps that call a second local port; apps that insist on their own address in the browser. Big apps in dev mode load many files and will feel slow through the relay.
- Know this: a teammate using your app can do whatever the app lets a visitor do on your laptop, including changing its data. The question before sharing says so.
- **Proof:** `scripts/g2-share.mjs`.

## 3. Pictures in chat

**Add a picture** by the message box: from the clipboard, a screenshot of the screen (CrewSync steps aside), a screenshot of the Browser tab, or a file. Pasting a picture in the window works too. Draw arrows, boxes, freehand lines and words, crop, undo, then send to the room, send privately (whoever "To" says), or **Show my AI**. A picture in the chat can be opened large or shown to your own AI.

- The room only keeps the words and the picture's name (`[picture …]`, the start of its sha256). The picture is asked for from the sender's laptop, or from someone else who has it, and is kept in `.crewsync/pictures/` (the newest 200). A picture that doesn't match its name is thrown away. A private picture is only asked of its two people.
- At most 1920 pixels on the long side and 2 MB; PNG and JPEG only, checked by content.
- CrewSync can't read pictures for passwords or keys; the editor says so.
- If nobody who has the picture is online, the chat says so and tries again when someone comes online.
- **Switch:** Sharing and settings, "Pictures in chat". On by default: nothing is sent without pressing Send. Off hides the button and doesn't fetch pictures.
- **Proof:** `scripts/g2-pictures.mjs`.

## Running the proofs

`node scripts/test-lock.mjs group-2 -- bash scripts/g2-run.sh point share pictures` builds, starts its own relay on 8802 and stops it again. Unit tests: `apps/desktop/test/{browser,app-share,pictures}.test.ts`.

Results on 2026-12-23: type-check passes; all 52 tests pass (the plugin tests need a relay: `node scripts/with-relay.mjs 8802 -- npm test`). Window proofs: point 12/12, and 14/14 in the one run with real Claude, which found the heading and changed the file in 23 seconds; share 15/15; pictures 11/11 with three windows. Screenshots in `test-folders/evidence/g2-*.png` were looked at.

**Not tested:** pasting from the real clipboard with the menu item (the proof sends a paste event instead, to leave the clipboard alone), the screenshot of the whole screen, choosing a file, crop, and "Show my AI" for pictures; sharing between two real laptops or over the deployed relay; sharing a big app such as Vite or Next in dev mode; https apps; the packaged app.

**Settings in tests:** on/off switches live in the CrewSync profile of the Windows user, which test windows share with the installed app. An early run here left the Browser tab and pictures switched off there; both were put back, and `g2-common.mjs` now gives every test window its own profile (`--user-data-dir`). Other groups' proofs that change switches need the same.

## Shared files touched

- `apps/desktop/electron/main.ts`: creates the browser view, sharing and pictures (a few lines). `ai-feed` strips control characters, because in a terminal they act as key presses, and `psQuote` also doubles curly single quotes, which PowerShell treats as the end of a string. Page text can now reach that line, so both matter. Preview doesn't also open the normal browser while the Browser tab is on screen.
- `apps/desktop/electron/preload.ts`: three bridge entries (`browser`, `appShare`, `pictures`) from `preload-browser.ts`.
- `apps/desktop/src/Workspace.tsx`: the tab, the sharing sign in the top bar, two settings blocks; starting the preview became a function so the tab can use it.
- `apps/desktop/src/Together.tsx` (`ChatPanel`): one import, `<PictureOr>` around the message text (twice) and `<PictureButton>` above the "To" choice.
- `packages/shared/src/index.ts`: three exports.

## When merging with group 5

Group 5 moved `ChatPanel` to its own files. Drop this group's `Together.tsx` changes and add: `<PictureButton state={props.state} myId={props.myId} canSend={props.canSend} send={props.send} to={props.to} />` in its `ChatPanel.tsx`, and `<PictureOr message={…} state={…} myId={…}>` around the message text in its `ChatMessageRow.tsx`. A picture sent from inside a thread goes to the main chat until a `thread` is passed along too.
