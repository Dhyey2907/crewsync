// Builds the installer's two heads (Peek.cs) with the C# compiler that is part of Windows. Nothing is downloaded.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

if (process.platform !== 'win32') { console.log('The Windows installer can only be built on Windows; skipped.'); process.exit(0); }
const here = dirname(fileURLToPath(import.meta.url)), out = join(here, '..', 'dist-electron');
const net = join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
if (!existsSync(join(net, 'csc.exe'))) throw new Error(`No C# compiler at ${net}. It comes with .NET Framework 4, which Windows 10 and 11 include.`);
mkdirSync(out, {recursive: true});
execFileSync(join(net, 'csc.exe'), ['/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', '/warnaserror+', '/codepage:65001',
  `/out:${join(out, 'peek.exe')}`, `/win32icon:${join(here, 'peek.ico')}`, `/win32manifest:${join(here, 'app.manifest')}`, `/resource:${join(here, 'peek.ico')},icon`,
  `/lib:${net},${join(net, 'WPF')}`, ...['WindowsBase', 'PresentationCore', 'PresentationFramework', 'System.Xaml'].map(r => `/r:${r}.dll`),
  join(here, 'Peek.cs')], {stdio: 'inherit'});
