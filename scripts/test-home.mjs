// Unit tests get a CrewSync folder of their own, never the one of whoever runs them.
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'crewsync-home-'));
process.env.CREWSYNC_HOME = home;
process.on('exit', () => rmSync(home, {recursive: true, force: true}));
