// The room's rule for Git status: a branch name and counts on the sender's own card, or nothing.
import {looksSecret, type GitStatusMessage, type Member} from '@crewsync/shared';

export function setGitStatus(me: Member, msg: GitStatusMessage, now: number) {
  if (msg.type === 'git_status_off') delete me.git;
  else me.git = {branch: looksSecret(msg.branch) ? 'hidden' : msg.branch, changed: msg.changed, unpushed: msg.unpushed, at: now};
}
