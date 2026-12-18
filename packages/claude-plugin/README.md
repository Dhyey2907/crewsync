# CrewSync Claude Code plugin

- **PreToolUse guard** (Edit, Write, MultiEdit, NotebookEdit): if another person claimed the file, the edit is
  stopped and Claude is told who holds it. Otherwise the file is claimed for you for 20 minutes. If the project is
  not in a room, sharing is off or the relay can't be reached, nothing is blocked.
- **UserPromptSubmit reminder**: tells Claude it is in a shared room and how to use the CrewSync tools.

The room comes from `.crewsync/room.json` in the project (searched upward from Claude's folder) and the person
from `identity.json` in `CREWSYNC_HOME` (default `~/.crewsync`).

Try it for one session: `claude --plugin-dir path/to/packages/claude-plugin`.
