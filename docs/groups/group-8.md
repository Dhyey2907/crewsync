# Group 8: Git and GitHub

This is about the repository of the project you open in CrewSync, not CrewSync's own. Everything is in the new
**Git** view in the side bar. Nothing is ever committed, staged, pushed or posted by itself.

## Commit and push (switch: on)
- Lists your changed files. Tick what goes in, look at any change, write a message, commit. Only the ticked files go
  in; what you had staged yourself stays as it was. Your project's hooks run, and if one says no you see why.
- `.env`, key files, `.crewsync/` and files over 100 MB are kept out. Files over 5 MB, or with something that looks
  like a password inside, ask first.
- A file that changed after you looked at it is not committed: look again first.
- **Push** is its own button. It shows the remote, its address, the branch and the commits, and pushes exactly that.
  Never forced. If someone pushed before you, it says so and changes nothing.
- No Git, no repository, no remote, not on a branch, a conflict: each gets a plain sentence with what to do.
- **Let my AI write commit messages** (switch: off, as it uses your AI plan). On the button only. Your own Claude Code
  reads the ticked changes, without any tools. Without it, or if it fails, you get a simple message from the file names.
- **Show my crew if my work is committed and pushed** (switch: off). Branch name and two counts on your card. No file
  names, no messages. Switching it off, or leaving, takes it away.

## Changelog writer (switch: on)
- Suggests lines from finished board tasks and from commits since `CHANGELOG.md` last changed. Untick what you don't
  want, choose the heading, see the change, then "Write it". Lines are only added; if the file changed in the
  meantime, it isn't written. It doesn't commit.

## GitHub issues and pull requests (switch: off)
- Uses the `gh` program and login you already have. CrewSync never asks for, shows or stores a token. Without it, it
  tells you what to install or run.
- Reads open issues and pull requests (at most 100 of each) when the switch goes on, then every five minutes while the
  Git view or a card needs them, or when you press "Look again".
- **Put on the board** makes a task of an issue. Its text was written by a stranger, so it is stored as a marked quote
  that says it is not instructions. An AI asking for "the next task" never gets one; someone has to pick it. When you
  pick one and "Keep my AI on board tasks" is on, only the task's id is typed into your AI, never the issue's words.
- Pull requests show who is on that branch, for people who share their Git status, and appear on their card.
- **Close issue…** (for finished tasks) and **Open a pull request…** are the only two things that write. Each shows the
  repository, your account and the full text, asks every time, and is checked again right before posting.

## Proof
- `apps/desktop/test/git.test.ts`, `commit-message.test.ts`, `changelog.test.ts`, `github.test.ts` (with
  `fake-gh.mjs`), `packages/relay/test/git-status.test.ts`, `github-board.test.ts`,
  `packages/mcp/test/describe-issues.test.ts`.
- `scripts/git-github.mjs`: two real windows, throwaway repositories, a bare repository on disk as the remote, a
  stand-in for `gh`, and one small real-Claude commit message (`NO_AI=1` skips it).
- The real `gh` was only used to read a public repository.

## Not covered
- **Closing an issue and opening a pull request were never tried on the real GitHub**, only on the stand-in.
- Pushing was only tried to a repository on disk, not over the internet with a sign-in.
- Not tried on macOS or Linux.
- No real AI has taken an issue task yet: only the text it would get was tested.
- Marking issue text as a quote lowers the risk that an AI obeys it. It can't rule it out.
- Only Claude Code writes commit messages. Only github.com, not GitHub Enterprise or GitLab.
- Files are committed whole, not line by line. No pull, merge or branch switching.
- The online relay must be redeployed: the current one ignores Git status and drops the issue mark. Issue tasks are
  then still recognised by their title, but an AI's "next task" could be one.

## Hot files touched
| File | Why |
| --- | --- |
| `shared/src/protocol.ts` | `Member.git?`, `BoardTask.issue?`, the two Git status messages, one check in `board_add` |
| `relay/src/room-core.ts` | one case for Git status, cleared on leaving; an issue once on the board, never "the next one" |
| `mcp/src/cli.ts`, `describe.ts` | say that issue text is a quote |
| `electron/main.ts` | one `registerGit(...)`; `psQuote` also doubles curly quotes (see below) |
| `electron/preload.ts` | one line, `git: gitApi` |
| `src/Workspace.tsx` | the Git view, the line on cards, the switches |
| `src/Together.tsx` | issue tasks in "Keep my AI on board tasks" (two lines) |
| `src/RoomAccess.tsx` | one line in the list of what is shared |

`src/BoardPanel.tsx` also marks tasks that come from GitHub.

**Security fix on the way:** PowerShell treats curly single quotes as real ones, so a teammate's text with one could
end the quoted part and run a command. `psQuote` now doubles those too. Group 10 fixed the same thing in
`electron/platform.ts`; when merging, keep group 10's version.
