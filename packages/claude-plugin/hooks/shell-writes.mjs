// Reads a Bash or PowerShell command and says which files it plainly writes, moves or deletes.
//
// This is a guard against accidents and shortcuts, not a wall. It recognises redirects, the usual file
// commands, git commands that overwrite files, and one-line scripts that name a path and write. It can't
// see what a program does by itself (npm run migrate, a script file, a path built from variables).

const DELETE = new Set(['rm', 'rmdir', 'unlink', 'shred', 'del', 'erase', 'rd', 'ri', 'remove-item', 'clear-content', 'clc']);
const MOVE = new Set(['mv', 'move', 'mi', 'move-item', 'ren', 'rni', 'rename-item', 'rename']);
const COPY = new Set(['cp', 'copy', 'cpi', 'copy-item', 'install', 'ln', 'rsync', 'scp', 'robocopy', 'xcopy']);
const WRITE = new Set(['touch', 'mkdir', 'md', 'tee', 'tee-object', 'truncate', 'chmod', 'chown', 'patch', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'new-item', 'ni', 'export-csv']);
/** PowerShell writers whose first plain word is the file and the rest is content. */
const FIRST_ONLY = new Set(['set-content', 'sc', 'add-content', 'ac', 'out-file', 'export-csv', 'tee-object']);
const PREFIX = new Set(['sudo', 'command', 'time', 'nohup', 'exec', 'env', 'then', 'do', 'else', 'if', '!', '&', '.', 'nice']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'powershell', 'pwsh', 'cmd']);
const SCRIPTS = new Set(['node', 'python', 'python3', 'py', 'perl', 'ruby', 'deno', 'bun', 'php', 'tsx']);
const WRITES_IN_CODE = /write|append|unlink|rename|remove|truncate|copy|move|mkdir|rmtree|rmsync|\brm\b|delete|symlink|create|open\s*\([^)]*,\s*(?:mode\s*=\s*)?['"][rb]*[wax+]/i;
const DOTNET_WRITES = /::(write|append|delete|move|copy|create|replace|open)/i;

/** Splits a command into simple commands (each a list of words), with the files each one redirects into. */
export function parseCommand(command, isPowerShell) {
  const cmds = [];
  let cur = {words: [], into: [], piped: false};
  let word = null;
  let redirect = false;
  const endWord = () => {
    if (word === null) return;
    if (redirect) cur.into.push(word);
    else cur.words.push(word);
    redirect = false;
    word = null;
  };
  const inQuotes = []; // "$(...)" runs too, though it sits inside one word
  const endCmd = piped => {
    endWord();
    redirect = false;
    if (cur.words.length || cur.into.length) cmds.push({...cur, piped});
    cur = {words: [], into: [], piped: false};
  };
  const escape = isPowerShell ? '`' : '\\';
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    const next = command[i + 1];
    if (c === escape) {
      i++;
      if (next === '\r') i++;
      else if (next !== '\n' && next !== undefined) word = (word ?? '') + next;
      continue;
    }
    if (isPowerShell && c === '@' && /^@['"]\r?\n/.test(command.slice(i, i + 4))) {
      const end = command.indexOf(`\n${next}@`, i);
      word = (word ?? '') + command.slice(i + 2, end < 0 ? undefined : end);
      i = end < 0 ? command.length : end + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      word ??= '';
      for (i++; i < command.length && command[i] !== c; i++) {
        if (c === '"' && command[i] === escape && (isPowerShell || '"\\$`\n'.includes(command[i + 1]))) i++;
        else if (c === '"' && command.startsWith('$(', i)) {
          const inner = command.slice(i).match(/^\$\(([^()]*)\)/);
          if (inner && !/^\s*(pwd|Get-Location)\s*$/i.test(inner[1])) inQuotes.push(inner[1]);
        }
        word += command[i] ?? '';
      }
      continue;
    }
    if (c === '#' && word === null) {
      while (i + 1 < command.length && command[i + 1] !== '\n') i++;
      continue;
    }
    if (c === '$' && next === '{') {
      const end = command.indexOf('}', i);
      word = (word ?? '') + command.slice(i, end < 0 ? undefined : end + 1);
      i = end < 0 ? command.length : end;
      continue;
    }
    if (c === '$' && next === '(') {
      // $(pwd)/x is just x. Anything else inside runs as its own command.
      const pwd = command.slice(i).match(/^\$\(\s*(?:pwd|Get-Location)\s*\)/i);
      if (pwd) {
        word = (word ?? '') + '.';
        i += pwd[0].length - 1;
      } else {
        word = `${word ?? ''}$?`;
        endCmd(false);
        i++;
      }
      continue;
    }
    if (c === '>') {
      if (word !== null && /^[\d&*]$/.test(word)) word = null; // 2> and &>
      endWord();
      while (command[i + 1] === '>' || command[i + 1] === '|') i++;
      if (command[i + 1] === '&') {
        i++; // 2>&1 goes nowhere on disk
        while (/[\d-]/.test(command[i + 1] ?? '')) i++;
      } else redirect = true;
      continue;
    }
    if (c === '&' && next === '>') {
      endWord();
      word = '&';
      continue;
    }
    if (c === '|' && next !== '|') {
      if (next === '&') i++;
      endCmd(true);
      continue;
    }
    if (';\n&|)'.includes(c) || ('({}'.includes(c) && word === null)) {
      if (c === next && '&|;'.includes(c)) i++;
      endCmd(false);
      continue;
    }
    if (/\s/.test(c)) endWord();
    else word = (word ?? '') + c;
  }
  endCmd(false);
  for (const text of inQuotes) cmds.push(...parseCommand(text, isPowerShell));
  return cmds;
}

const baseName = w => w.replace(/\\/g, '/').split('/').pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '');

/** Takes here-documents out (their text isn't commands) and returns the ones fed to a script or a shell. */
export function cutHeredocs(command) {
  const fed = [];
  const rest = command.replace(/^(.*?)<<-?[ \t]*(['"]?)(\w+)\2(.*)\n([\s\S]*?)(?:^[ \t]*\3[ \t]*$|$(?![\s\S]))/gm, (_all, before, _q, _tag, after, body) => {
    const name = baseName(before.split(/[;&|]/).pop().trim().split(/\s+/)[0] ?? '');
    if (SCRIPTS.has(name) || SHELLS.has(name)) fed.push({name, body});
    return `${before} ${after}\n`;
  });
  return {rest, fed};
}

/** A word as a path: everything before the first wildcard. Null when it depends on something unknown. */
function asPath(word) {
  let p = word.replace(/^\$\(\s*(?:pwd|Get-Location)\s*\)(?=[\\/]|$)/i, '.').replace(/^\$(?:PWD|\{PWD\}|env:PWD)(?=[\\/]|$)/i, '.').replace(/^\$(?:HOME|\{HOME\}|env:USERPROFILE)(?=[\\/]|$)/i, '~');
  if (/[$%]/.test(p)) return null;
  const wild = p.search(/[*?[{]/);
  if (wild >= 0) p = p.slice(0, wild).replace(/[^\\/]*$/, '') || '.';
  p = p.replace(/\\/g, '/');
  const drive = p.match(/^\/(?:mnt\/)?([a-zA-Z])(\/|$)/); // Git Bash and WSL write C:/ as /c/ and /mnt/c/
  if (drive) p = `${drive[1]}:/${p.slice(drive[0].length)}`;
  return p ? {path: p, isWild: wild >= 0} : null;
}

/**
 * @returns {{targets: Array<{path: string, dir: string, tree: boolean}>, code: string[]}}
 * targets: paths written, seen from `dir` (after any cd). tree: whatever is under it goes too.
 * code: one-line scripts that write something; the caller looks for paths in them.
 */
export function shellWrites(command, isPowerShell = false, dir = '.', depth = 0) {
  const targets = [];
  const code = [];
  if (depth > 3) return {targets, code};
  const nested = (text, ps) => {
    const r = shellWrites(text, ps, dir, depth + 1);
    targets.push(...r.targets);
    code.push(...r.code);
  };
  const add = (word, tree = false) => {
    const p = word === undefined ? null : asPath(word);
    if (p && !/^(\/dev\/|nul$)/i.test(p.path)) targets.push({path: p.path, dir, tree: tree || p.isWild});
  };
  // PowerShell takes lists: a, b
  const addList = (word, tree) => word?.split(',').filter(Boolean).forEach(w => add(w, tree));

  const {rest: text, fed} = isPowerShell ? {rest: command, fed: []} : cutHeredocs(command);
  for (const h of fed) {
    if (SHELLS.has(h.name)) nested(h.body, false);
    else if (WRITES_IN_CODE.test(h.body)) code.push(h.body);
  }

  const cmds = parseCommand(text, isPowerShell);
  cmds.forEach((c, i) => {
    for (const w of c.into) add(w);
    const words = [...c.words];
    while (words.length && (PREFIX.has(words[0].toLowerCase()) || /^\w+=/.test(words[0]))) words.shift();
    if (!words.length) return;
    const name = baseName(words[0]);
    const rest = words.slice(1);

    if (['cd', 'pushd', 'set-location', 'sl', 'chdir'].includes(name)) {
      const p = asPath(rest.find(w => !w.startsWith('-') && w !== '/d') ?? '.');
      if (p) dir = /^([A-Za-z]:|\/|~)/.test(p.path) ? p.path : `${dir}/${p.path}`;
      return;
    }
    // These get their files from the command before the pipe: look at every word of that one.
    if (['xargs', 'foreach-object', '%'].includes(name)) {
      const writes = rest.some(w => DELETE.has(baseName(w)) || MOVE.has(baseName(w)) || WRITE.has(baseName(w)) || baseName(w) === 'sed');
      if (writes && cmds[i - 1]?.piped) for (const w of cmds[i - 1].words.slice(1)) if (!w.startsWith('-')) add(w, true);
      return;
    }
    if (DOTNET_WRITES.test(words.join(' ')) && /^\[/.test(words[0])) {
      // [IO.File]::WriteAllText('db/x', ...): the brackets were split off, so look at the whole command.
      code.push(text);
      return;
    }

    // Named PowerShell options with their value, and the words that aren't options.
    const named = {};
    const plain = [];
    for (let j = 0; j < rest.length; j++) {
      const m = isPowerShell && rest[j].match(/^-(path|literalpath|filepath|destination|newname|value|encoding|itemtype|type|filter|include|exclude|inputobject|name)$/i);
      if (m && rest[j + 1] !== undefined) named[m[1].toLowerCase()] = rest[++j];
      else if (!/^-./.test(rest[j])) plain.push(rest[j]);
    }
    const from = named.path ?? named.literalpath ?? named.filepath;
    // Get-ChildItem db | Remove-Item: the files come through the pipe.
    if (isPowerShell && !from && !plain.length && (DELETE.has(name) || MOVE.has(name)) && cmds[i - 1]?.piped) {
      for (const w of cmds[i - 1].words.slice(1)) if (!w.startsWith('-')) add(w, true);
    }

    if (name === 'find') {
      const acts = rest.includes('-delete') || rest.some((w, j) => /^-(exec|execdir|ok)$/.test(w) && [DELETE, MOVE].some(s => s.has(baseName(rest[j + 1] ?? ''))) || (/^-exec/.test(w) && baseName(rest[j + 1] ?? '') === 'sed'));
      if (!acts) return;
      const end = rest.findIndex(w => w.startsWith('-'));
      const starts = rest.slice(0, end < 0 ? undefined : end);
      for (const w of starts.length ? starts : ['.']) add(w, true);
    } else if (DELETE.has(name)) {
      addList(from, true);
      for (const w of plain) if (!/^\/[sqf]$/i.test(w)) addList(w, true);
    } else if (MOVE.has(name)) {
      addList(from, true);
      add(named.destination);
      plain.forEach((w, j) => addList(w, j < plain.length - 1 || !!named.destination));
    } else if (COPY.has(name)) {
      const t = rest.findIndex(w => w === '-t' || w === '--target-directory');
      const last = plain.length > 1 || from ? plain[plain.length - 1] : undefined;
      add(named.destination ?? (t >= 0 ? rest[t + 1] : name === 'robocopy' ? plain[1] : last));
    } else if (name === 'patch') {
      add(plain[0]);
    } else if (FIRST_ONLY.has(name)) {
      addList(from ?? plain[0], false);
    } else if (name === 'new-item' || name === 'ni') {
      add(named.name ? `${from ?? plain[0] ?? '.'}/${named.name}` : (from ?? plain[0]));
    } else if (WRITE.has(name)) {
      for (const w of plain) add(w, name === 'chmod' || name === 'chown');
    } else if (name === 'dd') {
      for (const w of rest) if (w.startsWith('of=')) add(w.slice(3));
    } else if ((name === 'sed' || name === 'perl') && rest.some(w => /^-[a-z]*i/.test(w) || w.startsWith('--in-place'))) {
      for (const w of plain) add(w); // the script itself is among them, and never looks like a protected path
    } else if (name === 'git') {
      gitWrites(rest, add);
    } else if (SHELLS.has(name)) {
      const j = rest.findIndex(w => /^(-[a-z]*c|-command|\/c|\/k)$/i.test(w));
      if (j >= 0) nested(rest.slice(j + 1).join(' '), name === 'powershell' || name === 'pwsh');
    } else if (SCRIPTS.has(name)) {
      const j = rest.findIndex(w => /^(-e|-c|-p|-pe|-ne|-r|--eval|--print|eval)$/.test(w));
      if (j >= 0 && WRITES_IN_CODE.test(rest.slice(j + 1).join(' '))) code.push(rest.slice(j + 1).join(' '));
    }
  });
  return {targets, code};
}

function gitWrites(rest, add) {
  const at = rest.findIndex((w, i) => !w.startsWith('-') && rest[i - 1] !== '-C' && rest[i - 1] !== '-c');
  if (at < 0) return;
  const sub = rest[at];
  const after = rest.slice(at + 1);
  const cut = after.indexOf('--');
  const paths = cut >= 0 ? after.slice(cut + 1) : after.filter(w => !w.startsWith('-'));
  if (['rm', 'mv', 'restore'].includes(sub)) {
    if (sub === 'restore' && after.includes('--staged') && !after.includes('--worktree')) return;
    for (const p of paths) add(p, true);
  } else if (sub === 'checkout') {
    // Without paths this switches branch, which is left alone.
    for (const p of paths) add(p, cut >= 0 || p === '.');
  } else if (sub === 'clean') {
    if (after.some(w => /^-[a-z]*n/.test(w) || w === '--dry-run')) return;
    for (const p of paths.length ? paths : ['.']) add(p, true);
  } else if (sub === 'reset' && after.includes('--hard')) {
    add('.', true);
  }
}
