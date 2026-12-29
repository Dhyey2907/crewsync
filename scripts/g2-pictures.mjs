// Proof for pictures in chat: two real windows and a third, no AI. The clipboard of this laptop is never touched.
import {existsSync, readdirSync, rmSync} from 'node:fs';
import {btn, check, createRoom, finish, inPage, invite, join, makeApp, open, P, roomOf, shoot, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
makeApp('g2-ana', 5422);
makeApp('g2-ben', 5423);
makeApp('g2-cat', 5424);
const ana = await open('g2-ana');
await createRoom(ana, 'Ana (test)');
const ben = await open('g2-ben');
await join(ben, 'Ben (test)', await invite(ana));
const cat = await open('g2-cat');
await join(cat, 'Cat (test)', await invite(ana));
const pics = who => (existsSync(`${priv(P(who))}/pictures`) ? readdirSync(`${priv(P(who))}/pictures`).filter(f => f !== '.gitignore') : []);
const sees = (w, alt) => until(() => w.win.locator(`img[alt="${alt}"]`).first().evaluate(i => i.naturalWidth > 0));

await btn(ana, 'Browser').click();
await btn(ana, 'Start project').click();
await until(async () => (await inPage(ana, 'document.title')) === 'Trip planner', 30000);
await wait(1000);
if (!(await ana.win.getByRole('textbox', {name: 'Message the room'}).isVisible())) for (const w of [ana, ben, cat]) await btn(w, 'Chat').click(); // the new layout has chat on its own page
await btn(ana, 'Add a picture').click();
await ana.win.getByRole('menuitem', {name: 'Screenshot of the Browser tab'}).click();
const canvas = ana.win.getByLabel('Your picture');
await canvas.waitFor({timeout: 10000});
await until(() => canvas.evaluate(c => c.width > 400));
check('a screenshot of the shown app opens in the editor', true);
const hash = () => canvas.evaluate(c => c.toDataURL().length + c.toDataURL().slice(-400));
const drag = async (x1, y1, x2, y2) => {
  const b = await canvas.boundingBox();
  const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
  await ana.win.mouse.move(...at(x1, y1));
  await ana.win.mouse.down();
  await ana.win.mouse.move(...at((x1 + x2) / 2, (y1 + y2) / 2 + 0.03), {steps: 4});
  await ana.win.mouse.move(...at(x2, y2), {steps: 4});
  await ana.win.mouse.up();
};
const steps = [];
steps.push(await hash());
await drag(0.75, 0.6, 0.5, 0.2);
steps.push(await hash());
await btn(ana, 'Box').click();
await drag(0.15, 0.08, 0.5, 0.3);
steps.push(await hash());
await btn(ana, 'Draw').click();
await drag(0.2, 0.75, 0.45, 0.75);
steps.push(await hash());
await btn(ana, 'Text').click();
await ana.win.getByRole('textbox', {name: 'Words to place'}).fill('Fix this');
const b = await canvas.boundingBox();
await ana.win.mouse.click(b.x + b.width * 0.7, b.y + b.height * 0.68);
await wait(200);
steps.push(await hash());
check('arrow, box, freehand and text each change the picture', new Set(steps).size === 5);
await shoot(ana, 'g2-picture-editor');
await btn(ana, 'Undo').click();
await wait(200);
check('undo takes back the last one', (await hash()) === steps[3]);
await ana.win.getByRole('textbox', {name: 'Message with the picture'}).fill('Look at the heading');
await btn(ana, 'Send to the room').click();
check('Ana sees it in the chat', await sees(ana, 'Look at the heading'));
check('Ben gets it', await sees(ben, 'Look at the heading'));
check('Cat gets it', await sees(cat, 'Look at the heading'));
const state = JSON.stringify(await roomOf('g2-ana').state());
check('the room keeps only its name', /\[picture [0-9a-f]{32}\]/.test(state) && !/base64|iVBOR/.test(state) && state.length < 20000, `${state.length} characters`);
await wait(500);
await shoot(ben, 'g2-picture-chat');

// Private, by pasting: a paste event with a picture in it, as the browser would send it.
await ana.win.getByRole('combobox', {name: 'To'}).click();
await ana.win.getByRole('option', {name: 'Ben (test) (private)'}).click();
await ana.win.evaluate(async () => {
  const c = Object.assign(document.createElement('canvas'), {width: 3000, height: 1500});
  const g = c.getContext('2d');
  g.fillStyle = 'teal';
  g.fillRect(0, 0, 3000, 1500);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const data = new DataTransfer();
  data.items.add(new File([blob], 'x.png', {type: 'image/png'}));
  document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
});
await ana.win.getByRole('textbox', {name: 'Message with the picture'}).fill('Only for you');
await until(() => canvas.evaluate(c => c.width === 3000));
await btn(ana, 'Send privately to Ben (test)').click();
check('a pasted picture reaches Ben privately, made smaller', await until(() => ben.win.locator('img[alt="Only for you"]').first().evaluate(i => i.naturalWidth === 1920)));
await wait(1500);
check('Cat neither sees nor has it', !(await cat.win.getByText('Only for you').count()) && pics('g2-cat').length === 1 && pics('g2-ben').length === 2);

// Away: Cat loses the picture and Ana is gone; Ben still has it.
await cat.app.close();
rmSync(`${priv(P('g2-cat'))}/pictures`, {recursive: true});
await ana.app.close();
await wait(1500);
const cat2 = await open('g2-cat');
const toChat = async () => { await btn(cat2, 'Chat').click({timeout: 8000}).catch(() => {}); }; // its own page in the new layout
await toChat();
check('someone who was away gets it from whoever has it', await until(() => cat2.win.locator('img[alt="Look at the heading"]').first().evaluate(i => i.naturalWidth > 0), 40000));

await cat2.win.evaluate(() => localStorage.setItem('crewsync.pictures', 'off'));
await cat2.win.reload();
await toChat();
await cat2.win.getByText('Look at the heading').first().waitFor({timeout: 20000});
check('switched off: no button, no picture, the words stay', !(await btn(cat2, 'Add a picture').count()) && !(await cat2.win.locator('img[alt="Look at the heading"]').count()));
await finish(ben, cat2);
