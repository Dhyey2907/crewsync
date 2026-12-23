// node-pty starts every Mac terminal through a small helper program, and its npm package ships that
// helper without permission to run. Without this, terminals in the packaged Mac app would not open.
const {chmodSync, existsSync, readdirSync} = require('node:fs');
const {join} = require('node:path');

exports.default = async ({electronPlatformName, appOutDir, packager}) => {
  if (electronPlatformName !== 'darwin') return;
  const pty = join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents', 'Resources', 'app.asar.unpacked', 'node_modules', 'node-pty');
  const dirs = [join(pty, 'build', 'Release'), ...(existsSync(join(pty, 'prebuilds')) ? readdirSync(join(pty, 'prebuilds')).map(d => join(pty, 'prebuilds', d)) : [])];
  const found = dirs.map(d => join(d, 'spawn-helper')).filter(existsSync);
  if (!found.length) throw new Error('node-pty has no spawn-helper: terminals would not open on a Mac');
  for (const f of found) chmodSync(f, 0o755);
};
