import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isPublicAddress, linkPreview, LinkPreviews, previewUrl, publicOnly, readHead} from '../electron/link-preview';

test('a preview never visits the home or office network', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', '2001::1', 'nonsense']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['1.1.1.1', '172.32.0.1', '192.167.1.1', '2606:4700:4700::1111', '2001:4860:4860::8888']) assert.equal(isPublicAddress(ip), true, ip);
  for (const bad of ['http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://router/', 'http://nas.local/', 'https://example.com:8443/', 'https://me:pw@example.com/', 'file:///etc/passwd', 'javascript:alert(1)', 5]) assert.equal(previewUrl(bad), null, String(bad));
  assert.equal(previewUrl('https://example.com/a?b#c')?.hostname, 'example.com');
  // A public name that points at this laptop is refused where the connection is made.
  const err = await new Promise(resolve => publicOnly('localhost', {}, e => resolve(e)));
  assert.ok(err);
  assert.equal(await linkPreview('http://127.0.0.1/'), null);
});

test('the words of a page come out plain', () => {
  assert.deepEqual(readHead(`<title>Old</title><meta property="og:title" content="Tom &amp; &#74;erry &lt;b&gt;"><meta name='description' content='A  long\nline'>`, 'www.example.com'), {title: 'Tom & Jerry <b>', about: 'A long line', site: 'example.com'});
  assert.equal(readHead('<title>\u202eevil</title>', 'x.com')?.title, 'evil');
  assert.equal(readHead('<p>nothing</p>', 'x.com'), null);
  assert.ok(readHead(`<title>${'x'.repeat(500)}</title>`, 'x.com')!.title.length <= 140);
});

test('each page is visited once', async () => {
  let visits = 0;
  const p = new LinkPreviews(async () => (visits++, {title: 'T', about: '', site: 'example.com'}));
  await p.of('https://example.com/a#one');
  await p.of('https://example.com/a#two');
  assert.equal(await p.of('http://localhost/'), null);
  assert.equal(visits, 1);
});
