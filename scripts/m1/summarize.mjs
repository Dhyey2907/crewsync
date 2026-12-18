// Prints the tool calls, tool results and final answer from a Claude stream-json log.
import {readFileSync} from 'node:fs';
const lines = readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
for (const ev of lines) {
  if (ev.type === 'system' && ev.subtype === 'init') {
    const s = (ev.mcp_servers ?? []).map(m => `${m.name}:${m.status}`).join(', ');
    console.log(`[init] mcp servers: ${s}`);
  }
  if (ev.type === 'assistant') for (const c of ev.message.content) {
    if (c.type === 'tool_use') console.log(`[tool call] ${c.name} ${JSON.stringify(c.input)}`);
  }
  if (ev.type === 'user') for (const c of ev.message.content ?? []) {
    if (c.type === 'tool_result') {
      const t = Array.isArray(c.content) ? c.content.map(x => x.text ?? '').join('') : String(c.content);
      console.log(`[tool result]\n${t.split('\n').map(l => '  ' + l).join('\n')}`);
    }
  }
  if (ev.type === 'result') console.log(`[final answer]\n${ev.result}\n[cost $${ev.total_cost_usd?.toFixed?.(3)} · ${ev.num_turns} turns]`);
}
