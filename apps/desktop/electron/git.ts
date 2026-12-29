// The project's own Git repository: what changed, committing exactly the ticked files, and pushing.
//
// - Nothing here runs by itself: commit() and push() are only called from a button.
// - Never skips hooks (--no-verify), never rewrites history (no amend, no force), never touches what the
//   person staged themselves: only the ticked files go in, as they are on disk.
// - Refuses .env and key files, .crewsync/, files with a recognisable key in them and files over 100 MB;
//   asks first about anything that only might be one of those.
import {existsSync, lstatSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {createTwoFilesPatch} from 'diff';
import {looksSecret} from '@crewsync/shared';
import {EXAMPLE_ENV, SECRET_FILE} from './files';
import {findProgram, plainOutput, run, type RunResult} from './programs';

export type ChangedFile = {
  path: string; // from the top of the repository
  kind: 'new' | 'changed' | 'removed' | 'conflict';
  stamp: string; // changes when the file does, so what is committed is what was looked at
  refuse?: string; // never goes in from here
  warn?: string; // goes in only after a separate yes
  partlyStaged?: boolean;
};

export type PushPlan = {
  remote: string;
  url: string; // without any name or password in it
  branch: string; // the branch over there
  head: string; // the commit that would be pushed
  isNew: boolean; // that branch isn't there yet
  commits: string[]; // newest first, at most 20
  secretFiles: string[]; // .env and key files inside those commits
};

export type GitView = {
  state: 'ok' | 'no-git' | 'no-repo' | 'error';
  message?: string;
  root?: string;
  isInside?: boolean; // the project folder is only a part of this repository
  branch: string; // '' when not on a branch
  cantCommit?: string;
  files: ChangedFile[];
  more: number; // changed files left out of the list
  unpushed: number | null;
  behind: number;
  push: PushPlan | null;
  cantPush?: string;
};

const MAX_FILES = 1000;
const WARN_BYTES = 5_000_000;
const REFUSE_BYTES = 100_000_000; // GitHub refuses files over 100 MB
const LONG = 10 * 60_000; // hooks and pushes can take a while
const OFTEN_SECRET = /(^|\/)(\.npmrc|\.netrc|_netrc|\.pgpass|\.htpasswd|credentials(\.json)?|service-account[^/]*\.json|secrets?\.(json|ya?ml|toml))$/i;

/** What a new repository leaves out when the project has no .gitignore of its own. */
const FIRST_IGNORE = '# Secrets stay on your laptop\n.env\n.env.*\n!.env.example\n\n# CrewSync settings for this laptop\n.crewsync/\n\nnode_modules/\n';

const empty = (state: GitView['state'], message: string): GitView => ({state, message, branch: '', files: [], more: 0, unpushed: null, behind: 0, push: null});

/** Hides a name or password written into a remote's address. */
export const cleanUrl = (url: string) => url.trim().replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1');

/** Why a file name alone keeps it out of a commit. */
export function refusedName(path: string): string | null {
  if (path.split('/').includes('.crewsync')) return "CrewSync's own settings for this laptop";
  if (/(^|\/)\.claude\/rules\/crewsync-brain\.md$/.test(path)) return "CrewSync's own copy of the project brain";
  if (SECRET_FILE.test(path) && !EXAMPLE_ENV.test(path)) return 'A secret file (.env or a key)';
  return null;
}

type Status = {oid: string | null; branch: string; files: Array<ChangedFile & {untracked: boolean}>; more: number};

export class Git {
  private exe = findProgram('git');
  private checked = new Map<string, {warn?: string; refuse?: string}>();

  constructor(private project: string) {}

  private git(args: string[], o: {cwd?: string; input?: string; timeoutMs?: number; isWrite?: boolean} = {}): Promise<RunResult> {
    const env: Record<string, string | undefined> = {...process.env};
    // Leftovers from a Git hook or another tool that would point git at a different repository.
    for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|COMMON_DIR|PREFIX|NAMESPACE)$/i.test(k)) delete env[k];
    env.GIT_LITERAL_PATHSPECS = args[0] === 'check-ignore' ? '0' : '1'; // a file called "*" is only that file
    env.GIT_TERMINAL_PROMPT = '0'; // there is no terminal to ask in
    env.LANGUAGE = 'en'; // the reasons below are recognised in English
    // Looking must not get in the way of the person's (or their AI's) own git, or start a file watcher.
    if (!o.isWrite) Object.assign(env, {GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C'});
    const quiet = o.isWrite ? [] : ['-c', 'core.fsmonitor=false'];
    return run([this.exe!], [...quiet, ...args], {cwd: o.cwd ?? this.project, env, input: o.input, timeoutMs: o.timeoutMs});
  }

  private async line(args: string[], cwd: string): Promise<string | null> {
    const r = await this.git(args, {cwd});
    return r.code === 0 ? r.out.trim() : null;
  }

  private async where(): Promise<{root: string; prefix: string; gitDir: string} | GitView> {
    this.exe ??= findProgram('git');
    if (!this.exe) return empty('no-git', "Git isn't installed on this laptop. Install it from git-scm.com, then open CrewSync again.");
    const r = await this.git(['rev-parse', '--show-toplevel', '--absolute-git-dir', '--show-prefix']);
    if (r.code !== 0) {
      if (/dubious ownership/i.test(r.err)) return empty('error', 'Git refuses this folder because it belongs to another user of this laptop. Run "git status" in your terminal: it says how to allow it.');
      if (/not a git repository/i.test(r.err)) return this.noRepo();
      return empty('error', plainOutput(r.err, 400) || 'Git could not read this folder.');
    }
    const [root, gitDir, prefix = ''] = r.out.split(/\r?\n/);
    // A folder that a bigger repository ignores isn't part of it.
    if (prefix && (await this.git(['check-ignore', '-q', '--', prefix.replace(/\/$/, '')], {cwd: root})).code === 0) return this.noRepo();
    return {root: resolve(root), prefix, gitDir};
  }
  private noRepo = () => empty('no-repo', "This project isn't a Git repository yet.");

  /** Makes the project folder a repository. Only from a button, and only where there is none yet. */
  async init(): Promise<{ok: boolean; error?: string}> {
    const w = await this.where();
    if (!('state' in w)) return {ok: false, error: 'This project already is a Git repository.'};
    if (w.state !== 'no-repo') return {ok: false, error: w.message};
    // Written first, so a "git add ." right after can't pick up the .env file.
    const ignore = join(this.project, '.gitignore');
    if (!existsSync(ignore)) writeFileSync(ignore, FIRST_IGNORE);
    const r = await this.git(['-c', 'init.defaultBranch=main', 'init'], {isWrite: true});
    return r.code === 0 ? {ok: true} : {ok: false, error: plainOutput(r.err, 400) || 'Git could not make the repository.'};
  }

  private stamp(root: string, path: string): {stamp: string; size: number; isFile: boolean} {
    try {
      const st = lstatSync(join(root, path));
      return {stamp: `${st.size}-${st.mtimeMs}`, size: st.size, isFile: st.isFile()};
    } catch {
      return {stamp: 'gone', size: 0, isFile: false};
    }
  }

  private async status(root: string, prefix: string): Promise<Status | string> {
    const r = await this.git(['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all', '--no-renames', '--', ...(prefix ? [prefix] : [])], {cwd: root});
    if (r.code !== 0) return plainOutput(r.err, 400) || 'Git could not list the changes.';
    const s: Status = {oid: null, branch: '', files: [], more: 0};
    for (const rec of r.out.split('\0')) {
      if (rec.startsWith('# branch.oid ')) s.oid = rec.slice(13) === '(initial)' ? null : rec.slice(13);
      else if (rec.startsWith('# branch.head ')) s.branch = rec.slice(14) === '(detached)' ? '' : rec.slice(14);
      const kind = rec[0];
      if (!['1', 'u', '?'].includes(kind) || rec[1] !== ' ') continue;
      const path = kind === '?' ? rec.slice(2) : rec.split(' ').slice(kind === '1' ? 8 : 10).join(' ');
      const [x, y] = kind === '?' ? ['?', '?'] : [rec[2], rec[3]];
      if (s.files.length >= MAX_FILES) {
        s.more++;
        continue;
      }
      const {stamp} = this.stamp(root, path);
      if (stamp === 'gone' && x === 'A') continue; // added and deleted again: nothing to commit
      const f: Status['files'][number] = {path, stamp, untracked: kind === '?', kind: kind === 'u' ? 'conflict' : stamp === 'gone' ? 'removed' : kind === '?' || x === 'A' ? 'new' : 'changed'};
      if (kind === 'u') f.refuse = 'Has a merge conflict to sort out first';
      else if (path.endsWith('/')) f.refuse = 'A separate Git repository inside this one';
      else if (kind === '1' && rec[5] === 'S') f.refuse = 'A submodule: commit it from your terminal';
      else {
        const name = refusedName(path);
        // Taking a secret file out of the repository is a good thing.
        if (name && f.kind !== 'removed') f.refuse = name;
      }
      if (kind === '1' && x !== '.' && y !== '.') f.partlyStaged = true;
      s.files.push(f);
    }
    return s;
  }

  /** Looks inside the files for keys and passwords, and at their size. Remembered until a file changes. */
  private async inspect(root: string, s: Status) {
    for (const f of s.files) {
      if (f.refuse || f.kind === 'removed') continue;
      const key = `${s.oid}|${f.path}|${f.stamp}`;
      let found = this.checked.get(key);
      if (!found) {
        found = await this.look(root, s.oid, f);
        if (this.checked.size > 5000) this.checked.clear();
        this.checked.set(key, found);
      }
      Object.assign(f, found);
    }
  }
  private async look(root: string, oid: string | null, f: ChangedFile): Promise<{warn?: string; refuse?: string}> {
    const {size, isFile} = this.stamp(root, f.path);
    if (!isFile) return {};
    if (size >= REFUSE_BYTES) return {refuse: 'Over 100 MB: too big for Git'};
    if (size >= WARN_BYTES) return {warn: `Very big (${Math.round(size / 1e6)} MB): it stays in the history for good`};
    let data: Buffer;
    try {
      data = readFileSync(join(root, f.path));
    } catch {
      return {warn: "Couldn't be read to check for keys"};
    }
    if (!data.subarray(0, 8000).includes(0) && looksSecret(data.toString('utf8'))) {
      // For a file that was already there, only what this commit adds counts.
      const added = f.kind === 'new' || !oid ? data.toString('utf8') : (await this.patch(root, oid, f)).split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).map(l => l.slice(1)).join('\n');
      const what = looksSecret(added);
      if (what && what !== 'a password or key') return {refuse: `Contains what looks like ${what}`};
      if (what) return {warn: 'May contain a password or key'};
    }
    if (OFTEN_SECRET.test(f.path)) return {warn: 'This kind of file often holds a password or key'};
    return {};
  }

  private async patch(root: string, oid: string | null, f: ChangedFile): Promise<string> {
    if (f.kind === 'new' || !oid) {
      const data = f.stamp === 'gone' ? Buffer.alloc(0) : readFileSync(join(root, f.path));
      if (data.subarray(0, 8000).includes(0)) return '';
      return createTwoFilesPatch(f.path, f.path, '', data.toString('utf8'), 'new file', '');
    }
    const r = await this.git(['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', 'HEAD', '--', f.path], {cwd: root});
    return /^Binary files /m.test(r.out) && !r.out.includes('\n@@') ? '' : r.out;
  }

  private blocked(gitDir: string): string | undefined {
    const has = (n: string) => existsSync(join(gitDir, n));
    const what = has('MERGE_HEAD') ? 'merge' : has('rebase-merge') || has('rebase-apply') ? 'rebase' : has('CHERRY_PICK_HEAD') ? 'cherry-pick' : has('REVERT_HEAD') ? 'revert' : null;
    return what ? `A ${what} is in progress. Finish it (or stop it) in your terminal first, then commit here.` : undefined;
  }

  /** What there is to commit and push. `quick` leaves out looking inside files (for the counts in the room). */
  async view(quick = false): Promise<GitView> {
    const w = await this.where();
    if ('state' in w) return w;
    const s = await this.status(w.root, w.prefix);
    if (typeof s === 'string') return empty('error', s);
    if (!quick) await this.inspect(w.root, s);
    const cantCommit =
      this.blocked(w.gitDir) ??
      (s.files.some(f => f.kind === 'conflict') ? 'Some files have merge conflicts. Sort them out first, then commit.' : undefined) ??
      (s.branch ? undefined : "You're not on a branch, so a commit here would be easy to lose. Run \"git switch -c my-branch\" in your terminal first.");
    const push = await this.plan(w.root, s, quick);
    return {
      state: 'ok',
      root: w.root,
      isInside: !!w.prefix,
      branch: s.branch,
      ...(cantCommit ? {cantCommit} : {}),
      files: s.files.map(({untracked: _, ...f}) => f),
      more: s.more,
      ...push,
    };
  }

  private async plan(root: string, s: Status, quick = false): Promise<Pick<GitView, 'push' | 'unpushed' | 'behind' | 'cantPush'>> {
    const no = (cantPush: string) => ({push: null, unpushed: null, behind: 0, cantPush});
    const remotes = ((await this.line(['remote'], root)) ?? '').split(/\r?\n/).filter(Boolean);
    if (!remotes.length) return no('There is nowhere to push to: this repository has no remote yet.');
    if (!s.branch) return no("You're not on a branch, so there is nothing to push.");
    if (!s.oid) return no('Nothing to push yet: commit something first.');
    const cfg = (k: string) => this.line(['config', '--get', k], root);
    const [own, pushRemote, pushDefault] = await Promise.all([cfg(`branch.${s.branch}.remote`), cfg(`branch.${s.branch}.pushRemote`), cfg('remote.pushDefault')]);
    const remote = [pushRemote, pushDefault, own, 'origin'].find(r => r && remotes.includes(r)) ?? remotes[0];
    // Always the branch of the same name: one made from origin/main must not go straight onto main.
    const branch = s.branch;
    const there = `refs/remotes/${remote}/${branch}`;
    const isNew = (await this.line(['rev-parse', '--verify', '--quiet', there], root)) === null;
    const range = isNew ? ['HEAD', '--not', `--remotes=${remote}`] : [`${there}..HEAD`];
    const unpushed = Number((await this.line(['rev-list', '--count', ...range], root)) ?? 0);
    const behind = isNew ? 0 : Number((await this.line(['rev-list', '--count', `HEAD..${there}`], root)) ?? 0);
    const url = cleanUrl((await this.line(['remote', 'get-url', '--push', '--all', remote], root)) ?? '').split(/\r?\n/).map(cleanUrl).join(', ');
    let commits: string[] = [];
    let secretFiles: string[] = [];
    if (!quick && unpushed) {
      commits = ((await this.line(['log', '--format=%s', '-n', '20', ...range], root)) ?? '').split(/\r?\n/).filter(Boolean);
      const names = await this.git(['log', '--format=', '--name-only', '-z', '--diff-filter=AMR', ...range], {cwd: root});
      secretFiles = [...new Set(names.out.split('\0').map(n => n.trim()).filter(n => n && refusedName(n)))];
    }
    return {unpushed, behind, push: {remote, url, branch, head: s.oid, isNew, commits, secretFiles}};
  }

  /** One file's change, line by line. */
  async diff(path: string): Promise<{patch: string; isText: boolean} | null> {
    const w = await this.where();
    if ('state' in w) return null;
    const s = await this.status(w.root, w.prefix);
    const f = typeof s === 'string' ? null : s.files.find(x => x.path === path);
    if (!f || typeof s === 'string' || path.endsWith('/')) return null;
    if (this.stamp(w.root, path).size > WARN_BYTES) return {patch: '', isText: false};
    const patch = await this.patch(w.root, s.oid, f).catch(() => '');
    return {patch: patch.length > 200_000 ? `${patch.slice(0, 200_000)}\n… (cut here: the change is very long)` : patch, isText: !!patch};
  }

  /** What the AI gets to see to write a message: the ticked files' changes and how messages look here. */
  async forMessage(paths: string[]): Promise<{files: ChangedFile[]; diff: string; recent: string[]}> {
    const w = await this.where();
    if ('state' in w) return {files: [], diff: '', recent: []};
    const s = await this.status(w.root, w.prefix);
    if (typeof s === 'string') return {files: [], diff: '', recent: []};
    await this.inspect(w.root, s);
    const files = s.files.filter(f => paths.includes(f.path) && !f.refuse);
    let diff = '';
    for (const f of files) {
      if (diff.length > 24_000) {
        diff += `\n(${f.path}: ${f.kind})`;
        continue;
      }
      // Files that may hold a password are named, not shown.
      const p = f.warn ? '' : await this.patch(w.root, s.oid, f).catch(() => '');
      diff += `\n### ${f.path} (${f.kind})\n${p.length > 6000 ? `${p.slice(0, 6000)}\n… (cut)` : p}`;
    }
    const recent = s.oid ? ((await this.line(['log', '--format=%s', '-n', '8', '--no-merges'], w.root)) ?? '').split(/\r?\n/).filter(Boolean) : [];
    return {files, diff, recent};
  }

  /** Commit exactly these files as they are on disk. `sure`: files with a warning the person said yes to. */
  async commit(picked: Array<{path: string; stamp: string}>, message: string, sure: string[]): Promise<{ok: boolean; error?: string; commit?: string}> {
    const no = (error: string) => ({ok: false, error});
    const text = message.replace(/\r\n?/g, '\n').trim();
    if (!text) return no('Write a message first.');
    if (text.length > 10_000) return no('That message is too long.');
    const inMessage = looksSecret(text);
    if (inMessage && inMessage !== 'a password or key') return no(`The message looks like it contains ${inMessage}. Take it out first.`);
    if (!picked.length) return no('Tick at least one file.');
    const w = await this.where();
    if ('state' in w) return no(w.message!);
    const s = await this.status(w.root, w.prefix);
    if (typeof s === 'string') return no(s);
    await this.inspect(w.root, s);
    const stop = this.blocked(w.gitDir) ?? (s.branch ? null : "You're not on a branch. Make one first.");
    if (stop) return no(stop);
    const files: Status['files'] = [];
    for (const p of picked) {
      const f = s.files.find(x => x.path === p.path);
      if (!f) return no(`${p.path} has no changes any more. Look at the list again.`);
      if (f.refuse) return no(`${f.path} can't go in: ${f.refuse}.`);
      if (f.stamp !== p.stamp) return no(`${f.path} changed since you looked at it. Look at it again, then commit.`);
      if (f.warn && !sure.includes(f.path)) return no(`${f.path} needs your OK first: ${f.warn}.`);
      files.push(f);
    }
    if ((await this.git(['var', 'GIT_AUTHOR_IDENT'], {cwd: w.root})).code !== 0) {
      return no('Git doesn\'t know your name yet. In your terminal, run: git config --global user.name "Your name" and git config --global user.email "you@example.com"');
    }
    const list = (fs: Status['files']) => fs.map(f => f.path).join('\0');
    const from = ['--pathspec-from-file=-', '--pathspec-file-nul'];
    // Git only commits files it knows: new ones are announced (without their contents) and, if the commit
    // doesn't happen, forgotten again.
    const fresh = files.filter(f => f.untracked);
    if (fresh.length) {
      const add = await this.git(['add', '--intent-to-add', ...from], {cwd: w.root, input: list(fresh), isWrite: true});
      if (add.code !== 0) return no(plainOutput(add.err) || 'Git could not add the new files.');
    }
    const r = await this.git(['commit', '--only', '-m', text, ...from], {cwd: w.root, input: list(files), isWrite: true, timeoutMs: LONG});
    if (r.code !== 0) {
      if (fresh.length) await this.git(['rm', '--cached', '--quiet', '--force', ...from], {cwd: w.root, input: list(fresh), isWrite: true});
      if (r.timedOut) return no('The commit took longer than 10 minutes, so it was stopped. A hook in this project may be waiting for something.');
      return no(`Git didn't make the commit. ${plainOutput(`${r.out}\n${r.err}`) || 'It gave no reason.'}`);
    }
    return {ok: true, commit: (await this.line(['rev-parse', '--short', 'HEAD'], w.root)) ?? ''};
  }

  /** Push what the person was shown, to where they were told. Never forced. */
  async push(shown: Pick<PushPlan, 'remote' | 'url' | 'branch' | 'head'>): Promise<{ok: boolean; error?: string}> {
    const no = (error: string) => ({ok: false, error});
    const w = await this.where();
    if ('state' in w) return no(w.message!);
    const s = await this.status(w.root, w.prefix);
    if (typeof s === 'string') return no(s);
    const {push, cantPush} = await this.plan(w.root, s);
    if (!push) return no(cantPush!);
    if (push.remote !== shown.remote || push.url !== shown.url || push.branch !== shown.branch || push.head !== shown.head) return no('Something changed since you looked. Check again, then push.');
    const follows = await this.line(['config', '--get', `branch.${s.branch}.merge`], w.root);
    // The exact commit that was shown, not whatever the branch has become by now.
    const r = await this.git(['push', '--', push.remote, `${push.head}:refs/heads/${push.branch}`], {cwd: w.root, isWrite: true, timeoutMs: LONG});
    if (r.code !== 0) {
      const err = plainOutput(r.err);
      if (r.timedOut) return no('The push took longer than 10 minutes, so it was stopped.');
      if (/non-fast-forward|fetch first|\[rejected\]/.test(err)) return no('Someone pushed to this branch before you. Run "git pull" in your terminal, sort out any conflicts, then push again. Nothing was overwritten.');
      if (/authentication|could not read (Username|Password)|Permission denied|403|terminal prompts disabled/i.test(err)) return no(`${push.remote} didn't accept your sign-in. Run "git push" once in your terminal to sign in, then try again.`);
      return no(`The push didn't work. ${err}`);
    }
    // A branch that already follows another one keeps doing so.
    if (!follows) await this.git(['branch', `--set-upstream-to=${push.remote}/${push.branch}`, '--', s.branch], {cwd: w.root, isWrite: true});
    return {ok: true};
  }

  /** Commits since the changelog last changed (or since the last tag), oldest first, for the changelog writer. */
  async commitsSince(file: string): Promise<string[]> {
    const w = await this.where();
    if ('state' in w) return [];
    const last = (await this.line(['log', '-n', '1', '--format=%H', '--', `${w.prefix}${file}`], w.root)) || (await this.line(['describe', '--tags', '--abbrev=0'], w.root));
    const r = await this.line(['log', '--no-merges', '--reverse', '--format=%s', ...(last ? [`${last}..HEAD`] : ['-n', '50'])], w.root);
    return (r ?? '').split(/\r?\n/).filter(Boolean);
  }

  /** Commits on this branch that another one doesn't have, oldest first, for a pull request's text. */
  async commitsNotIn(other: string): Promise<string[]> {
    const w = await this.where();
    if ('state' in w) return [];
    const ref = `refs/remotes/${other}`;
    if ((await this.line(['rev-parse', '--verify', '--quiet', ref], w.root)) === null) return [];
    const r = await this.line(['log', '--no-merges', '--reverse', '--format=%s', '-n', '50', `${ref}..HEAD`], w.root);
    return (r ?? '').split(/\r?\n/).filter(Boolean);
  }

  /** The names and addresses of the remotes, for finding the project on GitHub. */
  async remotes(): Promise<Array<{name: string; url: string}>> {
    const w = await this.where();
    if ('state' in w) return [];
    const names = ((await this.line(['remote'], w.root)) ?? '').split(/\r?\n/).filter(Boolean);
    return Promise.all(names.map(async name => ({name, url: cleanUrl((await this.line(['remote', 'get-url', name], w.root)) ?? '')})));
  }
}
