// A finished room as one web page that opens anywhere: chat, notes and decisions, and the board. Private messages stay out.
import {readChatFileText, readPictureText, type Member, type RoomState} from '@crewsync/shared';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const KINDS: Record<string, string> = {decision: 'Decision', discovery: 'Discovery', 'dont-redo': "Don't redo"};

const plain = (text: string) => {
  const p = readPictureText(text);
  if (p) return `${p.caption} (a picture)`.trim();
  const f = readChatFileText(text);
  return f ? `${f.caption} (file: ${f.name})`.trim() : text;
};

export function roomFileHtml(state: RoomState, projectName: string, now: number, when: (at: number) => string = at => new Date(at).toLocaleString()): string {
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'Someone';
  const people = state.members.map((m: Member) => m.name);
  const chat = (state.chat ?? []).filter(c => !c.to);
  const part = (title: string, items: string[]) => (items.length ? `<section><h2>${esc(title)}</h2>${items.join('\n')}</section>` : '');
  const item = (text: string, about: string, isReply = false) => `<article${isReply ? ' class="reply"' : ''}><p>${esc(text)}</p><small>${esc(about)}</small></article>`;
  const notes = (kind: boolean) => state.notes.filter(n => (n.kind === 'decision') === kind).map(n => item(n.text, `${kind ? '' : `${KINDS[n.kind] ?? 'Note'} · `}${name(n.by)} · ${when(n.at)}`));
  const board = (status: string) =>
    (state.board ?? [])
      .filter(t => t.status === status)
      .map(t => item([t.title, t.detail, ...(t.checks ?? []).map(c => `${c.done ? '[x]' : '[ ]'} ${c.text}`), t.result ? `Result: ${t.result}` : ''].filter(Boolean).join('\n'), [t.kind === 'bug' ? 'Bug' : 'Task', t.owner ? name(t.owner) : '', t.doneAt ? when(t.doneAt) : ''].filter(Boolean).join(' · ')));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(projectName)}: the room</title>
<style>
:root{color-scheme:light dark;--text:#1d1d1f;--soft:#6a6a70;--line:#deded9;--page:#fbfaf7}
@media(prefers-color-scheme:dark){:root{--text:#ececea;--soft:#a2a2a0;--line:#3a3a38;--page:#1f1f1d}}
body{margin:0;background:var(--page);color:var(--text);font:16px/1.55 system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:48px 20px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:19px;margin:40px 0 8px}
article{border-top:1px solid var(--line);padding:10px 0}
article.reply{margin-inline-start:28px}
p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}small{color:var(--soft)}
</style>
</head>
<body>
<main>
<h1>${esc(projectName)}</h1>
<small>${esc(`${people.join(', ')} · saved ${when(now)}`)}</small>
${state.goal ? `<section><h2>Goal</h2>${item(state.goal.text, name(state.goal.by))}</section>` : ''}
${part('Decisions', notes(true))}
${part('Notes', notes(false))}
${part('Done', board('done'))}
${part('Not finished', [...board('doing'), ...board('todo')])}
${part('Chat', chat.map(c => item(plain(c.text), `${name(c.by)}${c.ai ? "'s AI" : ''} · ${when(c.at)}`, !!c.thread)))}
</main>
</body>
</html>
`;
}
