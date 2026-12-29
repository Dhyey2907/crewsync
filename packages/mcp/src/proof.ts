// Proof that a finished task works: what the AI ran, or a screenshot from the project folder.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync} from 'node:fs';
import {join, relative, resolve, isAbsolute} from 'node:path';
import {looksSecret, PICTURE_LIMIT, pictureType, type Proof} from '@crewsync/shared';
import {privateDir} from '../../claude-plugin/hooks/private-dir.mjs';

export type ProofResult = {ok: true; proof?: Proof} | {ok: false; error: string};

export function makeProof(project: string, isNeeded: boolean, text?: string, screenshot?: string): ProofResult {
  const said = text?.trim();
  if (!said && !screenshot) {
    return isNeeded
      ? {ok: false, error: 'Not finished yet: your person wants proof that it works. Run the tests or try it out, then call finish_task again with proof (what you ran and what came out) or screenshot (a PNG or JPEG in the project folder). If nothing could be tested, say so honestly in proof, and why.'}
      : {ok: true};
  }
  const secret = said && looksSecret(said);
  if (secret) return {ok: false, error: `Not finished yet: the proof looks like it contains ${secret}. Leave that out.`};
  if (!screenshot) return {ok: true, proof: {text: said}};
  const file = resolve(project, screenshot);
  if (!existsSync(file) || !statSync(file).isFile()) return {ok: false, error: `Not finished yet: there is no file ${screenshot}.`};
  // The project, or the pictures CrewSync took of it.
  const isIn = (dir: string) => {
    const rel = existsSync(dir) ? relative(realpathSync(dir), realpathSync(file)) : '..';
    return !rel.startsWith('..') && !isAbsolute(rel);
  };
  if (![project, ...['look', 'marks', 'pictures', 'shelf'].map(f => join(privateDir(project), f))].some(isIn)) return {ok: false, error: 'Not finished yet: the screenshot has to be in the project folder.'};
  if (statSync(file).size > PICTURE_LIMIT) return {ok: false, error: 'Not finished yet: that screenshot is over 2 MB. Make it smaller.'};
  const data = readFileSync(file);
  const type = pictureType(data);
  if (!type) return {ok: false, error: 'Not finished yet: the screenshot has to be a PNG or JPEG.'};
  // Kept like the pictures in chat: teammates get it straight from this laptop.
  const id = createHash('sha256').update(data).digest('hex').slice(0, 32);
  const dir = join(privateDir(project), 'pictures');
  mkdirSync(dir, {recursive: true});
  if (!existsSync(join(dir, '.gitignore'))) writeFileSync(join(dir, '.gitignore'), '*\n');
  writeFileSync(join(dir, `${id}.${type}`), data);
  return {ok: true, proof: {...(said ? {text: said} : {}), picture: id}};
}
