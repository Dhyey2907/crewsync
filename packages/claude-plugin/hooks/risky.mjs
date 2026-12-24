// PreToolUse hook for Bash and PowerShell: a command that can do real damage is explained in plain words and always
// asked about, also when commands like it were allowed before. Works without a room. It is a help against accidents,
// not a wall: it can't see what a script does by itself.
import {fileURLToPath} from 'node:url';
import {forGemini, laptopSwitch, readStdin} from './room.mjs';
import {cutHeredocs, parseCommand} from './shell-writes.mjs';

const bare = w => w.replace(/\\/g, '/').split('/').pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '');
const PREFIX = new Set(['sudo', 'command', 'time', 'nohup', 'exec', 'env', 'npx', 'bunx', 'then', 'do', 'else', 'if', '!', '&', '.', 'nice', 'xargs']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'powershell', 'pwsh', 'cmd', 'iex', 'invoke-expression']);
const FETCH = new Set(['curl', 'wget', 'iwr', 'irm', 'invoke-webrequest', 'invoke-restmethod']);
/** Folders a build or an install makes again. */
const REMADE = /(^|\/)(node_modules|dist|build|out|coverage|\.next|\.nuxt|\.cache|\.turbo|\.vite|\.parcel-cache|\.svelte-kit|__pycache__|\.pytest_cache|target|tmp|temp)(\/[^/]*)?\/?$/i;
const SECRET = /(^|[\\/@=])(\.env(\.[\w.-]+)?|id_rsa|id_ed25519|[^\\/]+\.(pem|p12|pfx|key))$/i;
const short = s => (s.length > 60 ? `${s.slice(0, 57)}...` : s);

/** What a command could break, in plain words, or null. */
export function explainRisk(command, isPowerShell = false, depth = 0) {
  const {rest, fed} = cutHeredocs(command);
  for (const f of fed) {
    const why = depth < 3 && SHELLS.has(f.name) && explainRisk(f.body, isPowerShell, depth + 1);
    if (why) return why;
  }
  const cmds = parseCommand(rest, isPowerShell);
  let fetched = false;
  let sentSecret = false;
  for (const c of cmds) {
    let w = [...c.words];
    while (w.length && (PREFIX.has(w[0].toLowerCase()) || /^\w+=/.test(w[0]))) w.shift();
    if (!w.length) continue;
    const name = bare(w[0]);
    const args = w.slice(1);
    const low = args.map(a => a.toLowerCase());
    const has = (...x) => x.some(k => low.includes(k));
    const flag = l => args.some(a => /^-[a-zA-Z]+$/.test(a) && a.slice(1).includes(l));
    const plainArgs = args.filter(a => !/^-/.test(a));
    const line = low.join(' ');
    if (SHELLS.has(name)) {
      if (fetched) return 'It downloads a program from the internet and runs it straight away, without anyone looking at it first.';
      const inner = args[low.findIndex(a => /^(-c|-command|\/c|-\w*c)$/.test(a)) + 1];
      const why = depth < 3 && inner && low.some(a => /^(-c|-command|\/c|-\w*c)$/.test(a)) && explainRisk(args.slice(args.indexOf(inner)).join(' '), ['powershell', 'pwsh'].includes(name), depth + 1);
      if (why) return why;
    }
    const isFetch = FETCH.has(name);
    if (isFetch && (sentSecret || args.some(a => SECRET.test(a)))) return 'It sends a file with secrets (keys or passwords) out of this laptop.';
    fetched = c.piped ? isFetch || (fetched && !SHELLS.has(name)) : false;
    sentSecret = c.piped && (args.some(a => SECRET.test(a)) || sentSecret);

    if (['rm', 'rmdir', 'rd', 'del', 'erase', 'ri', 'remove-item'].includes(name)) {
      const all = flag('r') || flag('R') || has('--recursive', '/s') || low.some(a => /^-rec/.test(a));
      const names = plainArgs.filter(a => !/^\/[sqf]$/i.test(a) && !/^(silentlycontinue|stop|ignore)$/i.test(a));
      const wild = names.find(n => /^(\.|\.\.|\*|\.[\\/]\*?|~[\\/]?\*?|[\\/]\*?|[a-z]:[\\/]?\*?|\$home[\\/]?\*?|\$env:userprofile[\\/]?\*?)$/i.test(n));
      if (wild && (all || /\*/.test(wild))) return `It deletes everything in ${/^\.?[\\/]?\*?$/.test(wild) && !/^[\\/]/.test(wild) ? 'this folder' : wild}, for good. It does not go to the Recycle Bin.`;
      const real = names.filter(n => !REMADE.test(n.replace(/\\/g, '/')));
      if (all && real.length) return `It deletes ${short(real.join(', '))} and everything inside, for good. It does not go to the Recycle Bin.`;
    }
    if (name === 'find' && has('-delete')) return 'It deletes every file it finds, for good.';
    if (name === 'git') {
      const at = args.findIndex((a, i) => !a.startsWith('-') && !['-C', '-c'].includes(args[i - 1]));
      const sub = low[at];
      const after = low.slice(at + 1);
      const on = (...x) => x.some(k => after.includes(k));
      const f = l => args.slice(at + 1).some(a => /^-[a-zA-Z]+$/.test(a) && a.includes(l));
      if (sub === 'push' && (f('f') || after.some(a => a.startsWith('--force') || /^\+./.test(a)))) return 'It replaces the online copy of the project with yours. Work your friends pushed can be lost.';
      if (sub === 'push' && (on('--delete', '--mirror') || f('d') || after.some(a => /^:./.test(a)))) return 'It deletes a branch from the online copy, for everyone.';
      if (sub === 'reset' && on('--hard')) return 'It throws away every change that is not saved in Git yet. They cannot be brought back with Git.';
      if (sub === 'clean' && (f('f') || on('--force')) && !f('n') && !on('--dry-run')) return 'It deletes every new file that is not saved in Git yet.';
      if (((sub === 'checkout' || sub === 'restore') && after.some(a => ['.', './', '*', ':/'].includes(a)) && !(on('--staged') && !on('--worktree'))) || (sub === 'checkout' && (f('f') || on('--force')))) return 'It throws away your changes in all files that are not saved in Git yet.';
      if (sub === 'branch' && (/(^| )-D( |$)/.test(args.join(' ')) || (on('--delete') && on('--force')))) return 'It deletes a branch even if its work is not saved anywhere else.';
      if (sub === 'stash' && on('drop', 'clear')) return 'It deletes work you put aside in Git.';
      if (sub === 'filter-branch' || sub === 'filter-repo') return 'It rewrites the whole history of the project.';
    }
    if (['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd', 'supabase', 'wrangler', 'turso'].includes(name) || SQL_IN.test(line)) {
      if (/\bdrop\s+(table|database|schema)\b|\btruncate\s+(table\s+)?\w/.test(line)) return 'It deletes a whole table or database, with everything in it.';
      if (/\bdelete\s+from\s+[\w."`]+\s*(;|$|["'])/.test(line)) return 'It deletes every row of a table, because it does not say which ones.';
    }
    if ((name === 'prisma' && /migrate reset|--force-reset|--accept-data-loss/.test(line)) || (name === 'supabase' && /db reset/.test(line)) || /\bdb:(drop|reset)\b/.test(line) || (name === 'dropdb') || (name === 'redis-cli' && /flush(all|db)/.test(line)))
      return 'It empties the database. Everything in it is gone.';
    if (name === 'docker' && (/system prune|volume (rm|prune)/.test(line) || (/\bdown\b/.test(line) && has('-v', '--volumes')))) return 'It deletes Docker volumes, where databases often keep their data.';
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(name) && plainArgs[0] === 'publish') return 'It publishes the package for everyone. A published version can hardly be taken back.';
    if ((name === 'vercel' && has('--prod')) || (name === 'netlify' && /deploy/.test(line) && has('--prod', '-p')) || (name === 'wrangler' && plainArgs[0] === 'deploy' && !has('--dry-run')) || (name === 'firebase' && plainArgs[0] === 'deploy')) return 'It puts this version on the internet, where visitors see it right away.';
    if (name === 'gh' && plainArgs[0] === 'repo' && plainArgs[1] === 'delete') return 'It deletes the whole project from GitHub.';
    if (name === 'gh' && plainArgs[0] === 'repo' && /--visibility[ =]public/.test(line)) return 'It makes the project on GitHub visible to everyone.';
    if (['mkfs', 'diskpart', 'format', 'format-volume', 'clear-disk'].includes(name) || name.startsWith('mkfs.') || (name === 'dd' && /of=\/dev\//.test(line))) return 'It erases a whole disk.';
    if (['shutdown', 'restart-computer', 'stop-computer', 'reboot'].includes(name)) return 'It turns this laptop off or restarts it. Work that is not saved is lost.';
    if ((name === 'reg' && plainArgs[0]?.toLowerCase() === 'delete') || (name === 'bcdedit' && args.length)) return 'It changes deep Windows settings. A mistake here can stop programs or Windows from working.';
    if (name === 'taskkill' && has('/im', '//im')) return `It stops every program called ${args[low.findIndex(a => /^\/\/?im$/.test(a)) + 1] ?? 'that'}, also ones that belong to other projects.`;
    if ((name === 'stop-process' && low.some(a => /^-(n|name|processname)$/.test(a))) || name === 'killall' || name === 'pkill') return `It stops every program called ${plainArgs[0] ?? 'that'}, also ones that belong to other projects.`;
    if (name === 'chmod' && /(^| )0?777( |$)/.test(line) && (flag('R') || has('--recursive'))) return 'It lets every program and user on this computer change these files.';
    if (name === 'set-executionpolicy' || (name === 'set-mppreference' && /disable|exclusion/.test(line)) || (name === 'netsh' && /firewall.* off/.test(line))) return 'It turns off a protection of this laptop.';
  }
  return null;
}
const SQL_IN = /\b(psql|mysql|sqlite3)\b/;

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].replace(/\//g, process.platform === 'win32' ? '\\' : '/').toLowerCase()) {
  const input = await readStdin();
  const command = input.tool_input?.command;
  if (typeof command === 'string' && !forGemini && laptopSwitch('riskyWarning')) {
    const why = explainRisk(command, input.tool_name === 'PowerShell');
    if (why) process.stdout.write(JSON.stringify({hookSpecificOutput: {hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `CrewSync, careful: ${why}`}}));
  }
}
