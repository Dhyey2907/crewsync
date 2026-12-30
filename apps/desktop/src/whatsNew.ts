// What is new, newest first. The first one is shown once after an update to that version.
export const NEWS: Array<{version: string; items: Array<[string, string]>}> = [
  {
    version: '0.8.2',
    items: [
      ['A new logo', 'Two heads that share one prompt: yours and your friend’s. You see it on the taskbar, next to the clock and on the website.'],
      ['A new way to install', 'On Windows, two heads come up from behind the taskbar and ask before they install. Updates stay as quiet as before.'],
    ],
  },
  {
    version: '0.8.1',
    items: [
      ['One folder for your projects', 'A CrewSync folder in your home folder holds your projects and nothing else. The files CrewSync needs for itself are kept somewhere else.'],
      ['Deleted files are shared too', 'When someone deletes a file, it goes for everyone. A restore point brings it back.'],
      ['Files that were kept back', 'You now see it straight away when a file is not shared, with the reason. Ordinary code is no longer mistaken for a key.'],
      ['No more old reminders', 'Your AI is not told to go on with work that is already done.'],
      ['Git and the board', 'Turn a project into a Git repository with one button, and start your AI when you take a task.'],
      ['Practice', 'You can start practising again after you stopped.'],
    ],
  },
  {
    version: '0.8.0',
    items: [
      ['A shorter list at the left', 'Less used pages are under More, and tools that belong together share one row. App settings (Look and window) brings the long list back.'],
      ['Two pages side by side', 'The button next to the page name puts another page at the right, such as the chat next to the board.'],
      ['Search in the settings', 'Type a word at the top of App settings or Room settings.'],
      ['Send any file in the chat', 'Up to 25 MB, straight from laptop to laptop. Drop it on the window or press Send a file.'],
      ['Checklists and dragging on the board', 'Give a task small steps to tick off, and drag it to another column.'],
      ['Talk to your AI', 'Press Talk in the message box. The words are worked out on your laptop.'],
      ['Make it clearer', 'Your AI rewrites what you typed before you send it. You can always put yours back.'],
      ['Stays awake', 'Your laptop does not go to sleep while your AI works.'],
      ['Tidy up, README and .env.example', 'Line up code in the editor, let your AI draft a README, and list the names your app needs without the values.'],
      ['The big picture', 'Explore, Map draws how the parts of your project fit together.'],
      ['Save or close a room', 'Room settings puts the chat, notes and decisions in one file. The host can then close the room.'],
      ['Quiet hours, link previews and problem reports', 'All in App settings. Link previews are off until you switch them on.'],
      ['Finds Claude Code by itself', 'However it was installed, so your AI starts in more cases.'],
    ],
  },
];
