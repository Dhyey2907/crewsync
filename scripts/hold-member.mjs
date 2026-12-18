// Keeps one test member online in a room for a while. Usage: node scripts/hold-member.mjs <room> <id> <name> <seconds> [task]
const [room, id, name, secs, task] = process.argv.slice(2);
const ws = new WebSocket(`ws://127.0.0.1:8787/rooms/${room}/ws`);
ws.onopen = () => {
  ws.send(JSON.stringify({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}));
  if (task) ws.send(JSON.stringify({type: 'set_task', task, files: ['server/routes/trips.ts']}));
};
setTimeout(() => { ws.close(); process.exit(0); }, Number(secs) * 1000);
