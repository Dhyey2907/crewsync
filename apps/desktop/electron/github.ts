// GitHub through the person's own "gh" program and its login. CrewSync never sees, asks for or keeps a token.
// Reading is all it does by itself; closeIssue and openPull post exactly the text the person was shown.
import {tmpdir} from 'node:os';
import {isIssueNumber, isRepoName, looksSecret, plainIssueText, repoFromUrl} from '@crewsync/shared';
import type {Git} from './git';
import {findProgram, plainOutput, run, type RunResult} from './programs';

export type Issue = {number: number; title: string; body: string; author: string; labels: string[]};
export type Pull = {number: number; title: string; author: string; branch: string; isFork: boolean; isDraft: boolean};
export type GitHubView = {
  state: 'ok' | 'no-gh' | 'no-login' | 'no-repo' | 'error';
  message?: string;
  account: string;
  repos: string[]; // this project's remotes on GitHub
  repo: string;
  issues: Issue[];
  pulls: Pull[];
  notes: string[]; // a part that couldn't be read
};
export type PullDraft = {repo: string; account: string; head: string; base: string; title: string; body: string; notPushed: number};
export type ClosePost = {repo: string; number: number; account: string; comment: string};
export type PullPost = {repo: string; account: string; head: string; base: string; title: string; body: string; isDraft: boolean};
type Done = {ok: boolean; error?: string; number?: number};

const LIMIT = 100;
const empty = (state: GitHubView['state'], message: string, more: Partial<GitHubView> = {}): GitHubView => ({state, message, account: '', repos: [], repo: '', issues: [], pulls: [], notes: [], ...more});
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const line = (v: unknown, max: number) => plainIssueText(str(v), max).replace(/\s+/g, ' ');

/** In plain words, why gh couldn't do it. */
export function explain(r: Pick<RunResult, 'code' | 'out' | 'err' | 'timedOut'>, repo = ''): string {
  const t = `${r.err}\n${r.out}`;
  if (r.timedOut) return "GitHub didn't answer in time. Try again.";
  if (/gh auth login|HTTP 401|Bad credentials/i.test(t)) return 'The GitHub program isn\'t signed in. Run "gh auth login" in your terminal, then try again.';
  if (/rate limit/i.test(t)) return 'GitHub says you asked too often. Wait a while and try again.';
  if (/disabled issues/i.test(t)) return `Issues are switched off in ${repo || 'this repository'}.`;
  if (/SAML|SSO/i.test(t)) return 'This organisation wants you to sign in again. Run "gh auth refresh" in your terminal.';
  if (/HTTP 410|was deleted/i.test(t)) return 'That was deleted on GitHub.';
  if (/HTTP 403|not accessible|must have/i.test(t)) return `Your GitHub account isn't allowed to do that${repo ? ` in ${repo}` : ''}.`;
  if (/HTTP 404|Could not resolve to a/i.test(t)) return `GitHub can't find ${repo || 'that'}, or your account can't see it.`;
  if (/error connecting|dial tcp|no such host|timeout|network/i.test(t)) return "Couldn't reach GitHub. Are you online?";
  return `GitHub said no. ${plainOutput(r.err || r.out, 300)}`;
}

export class GitHub {
  constructor(
    private git: Pick<Git, 'remotes' | 'view' | 'commitsNotIn'>,
    private override = process.env.CREWSYNC_GH, // a stand-in script, for tests
  ) {}

  private program(): string[] | null {
    if (this.override) return [process.execPath, this.override];
    const exe = findProgram('gh');
    return exe ? [exe] : null;
  }

  /** Outside the project folder, so nothing in it (or in its Git settings) can change what gh does. */
  private gh(args: string[], input?: string): Promise<RunResult> {
    const p = this.program();
    if (!p) return Promise.resolve({code: -1, out: '', err: 'no gh', timedOut: false});
    const env = {...process.env, GH_HOST: 'github.com', GH_REPO: undefined, GH_DEBUG: undefined, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_PAGER: '', NO_COLOR: '1', CLICOLOR_FORCE: undefined, GH_FORCE_TTY: undefined, ...(this.override ? {ELECTRON_RUN_AS_NODE: '1'} : {})};
    return run(p, args, {cwd: tmpdir(), env, input, timeoutMs: 45_000});
  }

  private async json(args: string[]): Promise<{data?: unknown; error?: RunResult}> {
    const r = await this.gh(args);
    if (r.code !== 0) return {error: r};
    try {
      return {data: JSON.parse(r.out)};
    } catch {
      return {error: {...r, err: 'It gave an answer CrewSync does not understand.', out: ''}};
    }
  }

  /** This project's repositories on GitHub: the one it was forked from first, as that is where issues live. */
  async repos(): Promise<string[]> {
    const rank = (n: string) => (n === 'upstream' ? 0 : n === 'origin' ? 1 : 2);
    const all = (await this.git.remotes()).sort((a, b) => rank(a.name) - rank(b.name)).map(r => repoFromUrl(r.url));
    return all.filter((r, i): r is string => !!r && all.findIndex(x => x?.toLowerCase() === r.toLowerCase()) === i);
  }

  private async account(): Promise<{login: string; error?: string}> {
    const r = await this.gh(['api', 'user', '--jq', '.login']);
    const login = r.out.trim();
    return r.code === 0 && /^[A-Za-z0-9_[\]-]{1,60}$/.test(login) ? {login} : {login: '', error: explain(r)};
  }

  async view(wanted: string): Promise<GitHubView> {
    const repos = await this.repos();
    if (!repos.length) return empty('no-repo', "This project isn't connected to a repository on GitHub.");
    const repo = repos.includes(wanted) ? wanted : repos[0];
    if (!this.program()) return empty('no-gh', 'This needs GitHub\'s own program, "gh". Get it from cli.github.com, then run "gh auth login" in your terminal.', {repos, repo});
    const [who, issues, pulls] = await Promise.all([
      this.account(),
      this.json(['issue', 'list', '--repo', repo, '--state', 'open', '--limit', String(LIMIT), '--json', 'number,title,body,author,labels']),
      this.json(['pr', 'list', '--repo', repo, '--state', 'open', '--limit', String(LIMIT), '--json', 'number,title,author,headRefName,isCrossRepository,isDraft']),
    ]);
    if (who.error) return empty(/gh auth login/.test(who.error) ? 'no-login' : 'error', who.error, {repos, repo});
    if (issues.error && pulls.error) return empty('error', explain(issues.error, repo), {repos, repo, account: who.login});
    const list = (v: unknown) => (Array.isArray(v) ? (v as Array<Record<string, unknown>>).filter(x => x && isIssueNumber(x.number)) : []);
    const author = (v: unknown) => line((v as {login?: unknown} | null)?.login, 60) || 'someone';
    return {
      state: 'ok',
      account: who.login,
      repos,
      repo,
      issues: list(issues.data).map(i => ({
        number: i.number as number,
        title: line(i.title, 200),
        body: plainIssueText(str(i.body), 4000),
        author: author(i.author),
        labels: (Array.isArray(i.labels) ? i.labels : []).map(l => line((l as {name?: unknown})?.name, 50)).filter(Boolean).slice(0, 10),
      })),
      pulls: list(pulls.data).map(p => ({
        number: p.number as number,
        title: line(p.title, 200),
        author: author(p.author),
        branch: line(p.headRefName, 200),
        isFork: p.isCrossRepository === true,
        isDraft: p.isDraft === true,
      })),
      notes: [issues.error && explain(issues.error, repo), pulls.error && explain(pulls.error, repo), list(issues.data).length >= LIMIT && `Only the newest ${LIMIT} open issues are shown.`].filter((n): n is string => !!n),
    };
  }

  /** Which of these issues are still open. */
  async stillOpen(repo: string, numbers: number[]): Promise<number[]> {
    if (!(await this.repos()).includes(repo)) return [];
    const asked = [...new Set(numbers.filter(isIssueNumber))].slice(-10);
    const got = await Promise.all(asked.map(n => this.json(['issue', 'view', String(n), '--repo', repo, '--json', 'state'])));
    return asked.filter((_, i) => (got[i].data as {state?: unknown} | undefined)?.state === 'OPEN');
  }

  /** The same repository and account the person was shown, checked again right before anything is posted. */
  private async refuse(shown: {repo: string; account: string}, text: string): Promise<string | null> {
    if (!isRepoName(shown.repo) || !(await this.repos()).includes(shown.repo)) return "That repository isn't one of this project's any more. Look again first.";
    const secret = looksSecret(text);
    if (secret) return `Nothing was posted: the text looks like it contains ${secret}.`;
    const who = await this.account();
    if (who.error) return who.error;
    return who.login === shown.account ? null : `You are signed in as ${who.login} now, not ${shown.account}. Look again first.`;
  }

  private send = (method: 'POST' | 'PATCH', path: string, body: object) => this.gh(['api', '--method', method, path, '--input', '-'], JSON.stringify(body));

  async closeIssue(p: ClosePost): Promise<Done> {
    if (!isIssueNumber(p.number)) return {ok: false, error: "That isn't an issue."};
    const comment = str(p.comment).trim();
    const no = await this.refuse(p, comment);
    if (no) return {ok: false, error: no};
    if (comment) {
      const r = await this.send('POST', `repos/${p.repo}/issues/${p.number}/comments`, {body: comment});
      if (r.code !== 0) return {ok: false, error: `The issue is still open and nothing was posted. ${explain(r, p.repo)}`};
    }
    const r = await this.send('PATCH', `repos/${p.repo}/issues/${p.number}`, {state: 'closed', state_reason: 'completed'});
    if (r.code !== 0) return {ok: false, error: `${comment ? 'The comment was posted, but the issue is still open.' : 'The issue is still open.'} ${explain(r, p.repo)}`};
    return {ok: true, number: p.number};
  }

  /** What a pull request for the branch you're on would say. Nothing is posted. */
  async draftPull(repo: string): Promise<{ok: boolean; error?: string; draft?: PullDraft}> {
    const no = (error: string) => ({ok: false, error});
    if (!(await this.repos()).includes(repo)) return no("That repository isn't one of this project's any more.");
    const v = await this.git.view(true);
    if (v.state !== 'ok') return no(v.message ?? "Git isn't ready.");
    if (!v.push) return no(v.cantPush ?? 'There is no branch to open a pull request from.');
    const from = repoFromUrl(v.push.url);
    if (!from) return no(`Your branch goes to ${v.push.url}, which isn't on GitHub.`);
    if (v.push.isNew) return no(`Push ${v.push.branch} first: GitHub doesn't have this branch yet.`);
    const [who, info] = await Promise.all([this.account(), this.gh(['api', `repos/${repo}`, '--jq', '.default_branch'])]);
    if (who.error) return no(who.error);
    if (info.code !== 0) return no(explain(info, repo));
    const base = info.out.trim();
    const isSame = from.toLowerCase() === repo.toLowerCase();
    if (isSame && base === v.push.branch) return no(`You're on ${base}, the main branch. A pull request needs its own branch.`);
    const remote = (await this.git.remotes()).find(r => repoFromUrl(r.url)?.toLowerCase() === repo.toLowerCase())?.name;
    const commits = remote ? await this.git.commitsNotIn(`${remote}/${base}`) : [];
    return {
      ok: true,
      draft: {
        repo,
        account: who.login,
        head: isSame ? v.push.branch : `${from.split('/')[0]}:${v.push.branch}`,
        base,
        title: (commits.length === 1 ? commits[0] : v.push.branch.replace(/^.*\//, '').replace(/[-_]+/g, ' ')).slice(0, 200),
        body: commits.length > 1 ? commits.map(c => `- ${c}`).join('\n') : '',
        notPushed: v.unpushed ?? 0,
      },
    };
  }

  async openPull(p: PullPost): Promise<Done> {
    const title = str(p.title).trim();
    if (!title) return {ok: false, error: 'Give it a title first.'};
    if (title.length > 256) return {ok: false, error: 'That title is too long for GitHub.'};
    // The branch must still be the one that was shown.
    const now = await this.draftPull(p.repo);
    if (!now.ok) return {ok: false, error: now.error};
    if (now.draft!.head !== p.head || now.draft!.base !== p.base) return {ok: false, error: 'Something changed since you looked. Look again first.'};
    const no = await this.refuse(p, `${title}\n${str(p.body)}`);
    if (no) return {ok: false, error: no};
    const r = await this.send('POST', `repos/${p.repo}/pulls`, {title, head: p.head, base: p.base, body: str(p.body), draft: p.isDraft === true});
    if (r.code !== 0) {
      const t = `${r.out}\n${r.err}`;
      if (/already exists/i.test(t)) return {ok: false, error: 'There is already a pull request for this branch.'};
      if (/No commits between/i.test(t)) return {ok: false, error: `There is nothing in ${p.head} that isn't in ${p.base} yet.`};
      return {ok: false, error: `No pull request was opened. ${explain(r, p.repo)}`};
    }
    try {
      const number = (JSON.parse(r.out) as {number?: unknown}).number;
      return {ok: true, ...(isIssueNumber(number) ? {number} : {})};
    } catch {
      return {ok: true};
    }
  }
}
