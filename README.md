# CrewSync

Work on one project with your friends, each with your own AI (Claude Code, Gemini CLI), without
two AIs redoing or overwriting each other's work. Everything runs on your own laptop; a small relay
only passes messages between you.

## Try it

1. Download **CrewSync Setup** (Windows) or the DMG for your Mac from the
   [latest release](https://github.com/Dhyey2907/crewsync/releases/latest).
2. The app isn't signed yet, so your computer warns about an unknown publisher. On Windows click **More info**, then
   **Run anyway**. On a Mac the release page says what to press.
3. You also need [Claude Code](https://claude.com/claude-code), signed in to **your own** account,
   and [Node.js](https://nodejs.org). CrewSync never uses anyone else's account.
4. Open CrewSync. It makes a folder called **CrewSync** in your home folder, and every project you make or join
   gets its own folder in there, with only that project's files. You can pick another place in the app settings.
   A folder you already have works too: click the project's name, then **Open a folder**. CrewSync's own files
   are kept apart, in `.crewsync` in your home folder.
5. One person clicks **Create a room**, then **Invite**, and sends the code to a friend. Each code
   works once and expires after 24 hours. The friend clicks their project's name, then **Join with a code**.

## What you can do

- See who is working on what, and which files each person's AI has claimed, so no two AIs edit
  the same file.
- Shared notes and decisions that every AI reads before it starts.
- Hand off a task, or let your AI split new work between everyone.
- Watch each other's terminals live. On when you join, with a switch to turn it off. With both people's
  yes, scroll back through what a terminal showed, or type in it together.
- Room chat that waits for people who are away; start a message with `@ai` to have your own AI answer.
- Write to a teammate's AI with `@Ben's AI`, and the two AIs can write to each other. Ben is asked the first
  time: always, only this time, or no. Each message uses Ben's plan, so there are limits per day and per hour.
- When your AI writes a prompt for you, it lands in your clipboard, ready to paste.
- Several terminals at once, side by side if you like. Extra ones are only for you.
- Share files between laptops without Git, with restore points. Files deleted while sharing is on are deleted for
  the others too, and a restore point keeps a copy. Your editor saves by itself, older versions of
  each file are kept on your laptop, and you can save a copy of a file or the whole project as a zip.
- A task board with roles, a kick-off plan for new projects, goals, milestones and progress charts.
- Room rules and a project brain that every AI reads, protected folders, undo for what your AI did, and
  looking back at the project as it was.
- Commit, push, changelogs, GitHub issues and pull requests (through GitHub's own `gh`).
- Check that the project works on everyone's laptop, warnings when two of you add different versions of a
  package, reviews by each other's AIs, and help with merges.
- A browser tab where you point at what to change, sharing your running app, and pictures in chat.
- Reactions, threads, votes, mentions, photos and search in chat.
- Pipelines between AIs, questions to a teammate's AI, and a choice of model for each task.
- A code editor with live cursors, light mode, a small window in the tray, and all your projects on one page.
- The room on your phone, and room news in Discord or Slack.
- Your AI's terminal in the middle with a message box under it (or floating over every page), everything else in a list on the left. The classic
  layout with tabs is one switch away in **App settings**.
- Teach every AI in the room how you do something with shared skills, lend your AI to a friend for a while, and get
  told when an AI keeps failing at the same command.
- Practice mode: your AI works on a copy of the project, and you decide what comes back.
- Explore: a map of which files use each other and who is in them, files that break often, a short tour for a new
  friend, and a timelapse of the project you can save as a video. In the editor, ask why a line is there.
- Voice calls and showing a window, straight between your laptops. A drawing board and an image shelf your AIs can see.
- Your running app on a phone and a tablet side by side, a look check by your AI, and a public link for someone
  without CrewSync, only while you keep it on.
- Have a teammate check your AI's plan before it changes anything, hand its work to a friend when your plan limit is
  near, wait for a task, a file or a person, and keep a quick lane for tiny fixes.
- Read every change in plain words and have your AI explain it at your level. One search box for chat, notes, tasks,
  decisions, your own private to-do list and the project's files.
- A warning in plain words before your AI runs a command that can delete work, files nothing uses any more, and what
  a change to a file can reach.
- For your running app: collect its errors, find broken links and pictures, try slow internet, click words to change
  them, and try other colours and fonts before you keep them.
- Record a demo video of your app, make a one-file page about the project, start new projects from finished ones, and
  a low power mode for when you run on battery.
- Start your dev servers from one list, several with one press. If a port is taken, it says by what and uses a free one.
- Drag over a page to compare how it looked before and after your AI's change.
- Notes of a call, written down on your own laptops, only while everyone in the call agrees. Your AI finds the decisions
  and tasks, and you pick what goes to the room.
- Your AI starts knowing the room and shows proof, a test result or a picture, before it closes a task. Quote lines from
  a teammate's terminal in the chat.
- A check of what is missing on your laptop, and one that says whether a problem is your internet, the relay or a friend.
- Describe a big job and your AI splits it into parts and says who could take each one. A scorecard shows how each AI
  did, dead ends that didn't work are remembered so no AI tries them again, and one button starts your AI afresh with a
  short summary when its chat gets long.
- Early warnings, before anything is sent to Git: two of you changed the same lines, or a friend changed a function
  your code uses. Also when installed packages differ or your friend has a setting you miss (the name, never the value).
- Ask a friend's laptop to build and test your version. They see the commands and say yes or no every time.
- Swap tasks with a friend, with notes and the unfinished files.
- Let your AI try your app as a new visitor, or send up to 100 visitors at once to an app on your own laptop.
- Press Ctrl + Alt + C anywhere in Windows to drop a thought or a picture of your screen in the room.
- Four calm colour sets, each light and dark, and a text size from 90 to 140%.
- See when a teammate goes offline, and read the last turns of their AI chat if they turned backups on.

Five of these reach outside services, and only when you press the button. A call asks a public helper
(`stun.cloudflare.com`) for your own internet address so the laptops can find each other; sound and pictures do not
pass through it. The first call makes Windows ask whether CrewSync may use the network. A public link goes through `localhost.run`, which carries everything the visitor loads. The broken link finder asks the sites your app links to whether each address still exists. Call
notes fetch a free speech engine (Whisper, 80 MB) from Hugging Face once; what you say is turned into words on your laptop
and the sound is not sent there. The connection check asks a small page of Google and Cloudflare to see if your internet works.

Nothing leaves your laptop until you create or join a room, and you choose there whether files are shared. Environment
files and anything in `.gitignore` are never sent. Text that looks like a key or password is hidden, but
CrewSync can't recognise every one, so don't show secrets in a terminal others can watch. **Room settings** lists
exactly what is shared, and **App settings** has the switches for your own laptop.

New in 0.8.2: a logo of our own, and a Windows installer where two heads come up from behind the taskbar and ask first.

New in 0.8.1:

- One CrewSync folder in your home folder for all your projects, with none of the app's own files in it.
- When someone deletes a file, it goes for everyone. A restore point brings it back.
- You see straight away when a file is not shared, with the reason, and ordinary code is no longer mistaken for a key.
- Your AI is not told to go on with work that is already done.
- Turn a project into a Git repository with one button, and start your AI when you take a task.

You can try the app without installing it, on a pretend project: https://dhyey2907.github.io/crewsync/

## Not tested yet

0.8.2 was built for Mac but nobody has used it on one by hand. Also not tested: Linux, real phones, real Discord and Slack channels, more than three people at once, and laptops
on different networks. Call notes were tested with computer voices in English only. The pretend visitor was tested with a
stand-in AI, not with a real Claude visit.

## For developers

- `packages/shared`: message formats shared by every part
- `packages/relay`: the relay (Cloudflare Worker + Durable Objects); `npm run relay` runs it locally
- `packages/mcp`: the MCP server each AI connects to
- `packages/claude-plugin`: Claude Code plugin (hooks)
- `apps/desktop`: the Electron app; `npm run dist` in it builds the Windows installer

`npm test` runs the unit tests. `docs/milestones.md` describes what was built and how it was tested.

## Licence

MIT: anyone may use, copy, change and share CrewSync, as long as the licence notice stays with it. See [LICENSE](LICENSE).
