// Runs inside Electron with no window: starts a real PowerShell through node-pty,
// types a command, and checks the output comes back.
const {app} = require('electron');
app.whenReady().then(() => {
  const pty = require('node-pty');
  const term = pty.spawn('powershell.exe', ['-NoLogo', '-NoProfile'], {cols: 100, rows: 30, cwd: process.cwd(), env: process.env});
  let out = '';
  term.onData(d => { out += d; });
  setTimeout(() => term.write('Write-Output ("pty-" + (6*7))\r'), 1500);
  setTimeout(() => {
    term.kill();
    const ok = out.includes('pty-42');
    console.log(`electron ${process.versions.electron}, node-pty pid ${term.pid}, output has pty-42: ${ok}`);
    console.log(ok ? 'PASS' : 'FAIL');
    app.exit(ok ? 0 : 1);
  }, 5000);
});
