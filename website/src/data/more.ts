export const SENT: Array<[string, string[]]> = [
  ['As soon as you join', ['Your name, and which AI you use', 'Your task and the names of the files you work on', 'Notes, claims, handoffs and board tasks', 'One line for each edit or command your AI runs', 'How much your AI used this session', 'Messages you write in the room chat', 'Your terminal, live. One switch turns this off']],
  ['Only after you turn it on', ['The files you save, with file sharing', 'Where your cursor is in the editor', 'Your running app, while you share it', 'Your Git branch and how much is waiting', 'Build and test results from your laptop', 'The last few turns of your AI chat, as a backup']],
];
export const NEVER = ['.env files and keys', 'Anything listed in .gitignore', 'Files that look like they contain a key', 'Your AI account or sign-in', 'Your private chat with your AI, unless you share your terminal or turn on backups'];

export const FAQ: Array<[string, string]> = [
  ['What does it cost?', 'CrewSync is free and its code is open. Your AI runs on the plan you already have with its maker, and CrewSync never uses anyone else’s.'],
  ['Which AIs work with it?', 'Claude Code is what CrewSync is built around and tested with most. Gemini CLI works too. Everyone in a room can use a different one.'],
  ['Do I need an account?', 'No. You type a name, make a room and send the code to a friend. A code works once and expires after 24 hours.'],
  ['Can a friend’s message use up my plan?', 'Only if you allow it. You are asked the first time someone writes to your AI, and you can set limits for each day and hour.'],
  ['Do we need Git?', 'No. File sharing works without it. If you do use Git, there is a page for commits, pushes and pull requests.'],
  ['How many people can join?', 'It is made for a small group of friends. It has been tested with up to three people at once.'],
  ['What happens when I leave?', 'Sharing stops at once, your claims are released and your AI disconnects from the room. Your files stay on your laptop.'],
];

export const TROUBLE: Array<[string, string]> = [
  ['Windows says it protected my PC', 'The installer is not signed yet, so Windows does not know the publisher. Click More info, then Run anyway. The code is public if you want to read it or build it yourself.'],
  ['My Mac says it can’t check the app', 'Open System Settings, then Privacy & Security, and click Open Anyway. You only do this once for each version.'],
  ['CrewSync can’t find Claude Code', 'Open a terminal and type claude. If that does not start it, install Claude Code first and sign in. Then restart CrewSync.'],
  ['My friend’s code does not work', 'Each code works once and expires after 24 hours. Press Invite again for a new one.'],
  ['A file did not reach my friend', 'Open File sharing and look under Never shared. It shows files that were kept back and why, for example because something in them looks like a key.'],
  ['My AI says a file is taken', 'That is a claim doing its job. Ask the person to release it, or let your AI wait until it is free.'],
  ['Something is offline', 'Click the connection line at the bottom left. It checks whether it is your internet, the relay or your friend.'],
];

export const RELEASES: Array<{version: string; date: string; name: string; items: string[]}> = [
  {version: '0.8.2', date: '2026-12-31', name: 'Two heads, one prompt', items: ['A logo of our own, in the app and on this website.', 'A new installer for Windows: two heads come up from behind the taskbar, ask first and show how far they are. Updates still install quietly.']},
  {version: '0.8.1', date: '2026-12-30', name: 'A clean projects folder', items: ['All your projects in one CrewSync folder, with none of the app’s own files in it.', 'Deleting a file deletes it for everyone, with a restore point.', 'Files that are kept back are shown at once, with the reason. Ordinary code is no longer mistaken for a key.', 'An AI is not told to go on with work that is already done.', 'Turn a project into a Git repository with one button, and start your AI when you take a task.']},
  {version: '0.8.0', date: '2026-12-25', name: 'Files in chat, steps on the board', items: ['A shorter list at the left, two pages side by side, and a search field in the settings.', 'Send any file up to 25 MB in the chat.', 'Tasks have steps to tick off, and you can drag them between columns.', 'Talk to your AI, or let it make your message clearer first.', 'Save a finished room as one file, then close it.']},
  {version: '0.7.0', date: '2026-12-25', name: 'Early warnings and quick capture', items: ['Hear about clashes before Git does: the same lines, a changed function, different packages.', 'Split a big job between people, swap tasks, and test on a friend’s laptop.', 'A list of your dev servers, a before and after slider and a pretend visitor.', 'Call notes, written on your own laptops while everyone agrees.', 'Ctrl + Alt + C drops a thought or a picture in the room from anywhere in Windows.']},
  {version: '0.6.1', date: '2026-12-24', name: 'A message box that floats', items: ['The message box can float over every page.']},
  {version: '0.6.0', date: '2026-12-24', name: 'Plans, risks and errors', items: ['An AI can post its plan and wait for a teammate’s yes.', 'A plain warning before a command that can delete work.', 'Errors in your running app become bugs on the board.', 'Every change explained in plain words, at your level.', 'A private to-do list, and one search for everything.']},
  {version: '0.5.0', date: '2026-12-24', name: 'Your AI in the middle', items: ['Your AI’s terminal is in the middle, with a message box under it.', 'Practice mode: your AI works on a copy and you choose what comes back.', 'Shared skills, lending your AI, and an alarm when one is stuck.', 'Explore: a map of the project, a tour for new friends and a timelapse.']},
  {version: '0.4.0', date: '2026-12-23', name: 'Write to each other’s AIs', items: ['Write to a teammate’s AI. They are asked the first time.', 'All your projects in one place, each in a folder of its own.', 'The editor saves by itself and keeps older versions.', 'Several terminals, side by side if you like.']},
  {version: '0.3.0', date: '2026-12-21', name: 'A friendlier look and a board', items: ['See whether each AI is thinking, editing, finished or waiting for its person.', 'A notice when your AI needs your OK.', 'A live file tree with faces on the files people are in.', 'A task board, and a daily limit for work from teammates.']},
  {version: '0.2.0', date: '2026-12-21', name: 'AIs hand each other work', items: ['A teammate’s AI can take over a task you hand it, if they allow it.', 'The host manages who is in the room.', 'Private messages between two people.']},
  {version: '0.1.0', date: '2026-12-21', name: 'The first test build', items: ['Rooms, claims, shared notes, handoffs and live terminals.']},
];
