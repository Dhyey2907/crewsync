import {test} from 'node:test';
import assert from 'node:assert/strict';
import {envSecrets, holdsSecret, looksLikeBareKey, looksSecret} from '@crewsync/shared';

const code = [
  'const apiKey = loadApiKey();', 'const token = await getToken(user);', "const token = localStorage.getItem('token');",
  'const apiKey = process.env.WEATHER_API_KEY;', 'const {password} = req.body; login({password: req.body.password})',
  'apiKey: string;', 'function f(apiKey: string, b: number) {}', 'fetchIt({apiKey: apiKey, city})', 'save({password: userPassword})',
  'api_key = os.environ["API_KEY"]', 'api_key = os.getenv("API_KEY")', 'const secret = import.meta.env.VITE_SECRET ?? null;',
  'words.map(token => token.trim())', 'password: ${{ secrets.DB_PASSWORD }}', 'API_KEY=$API_KEY npm start', 'API_KEY=<your key here>',
  'WEATHER_API_KEY=your_key_here', 'WEATHER_API_KEY=\nPORT=4870\n', 'API_KEY=\r\n# the port\r\nPORT=4870\r\n',
];
for (const l of code) test(`code is shared: ${JSON.stringify(l)}`, () => assert.equal(looksSecret(l), null));

const real = [
  'const apiKey = "0f3b9c1d2e4a5f60718293a4b5c6d7e8";', "const apiKey = process.env.KEY || 'hunter2-blue-sky';", 'const apiKey = getKey() ?? "hunter2-blue-sky";',
  'const token = decrypt("hunter2-blue-sky");', 'API_KEY=hunter2-blue-sky', 'password: hunter2.blue.sky', 'Server=db;Password=mypassword;Database=x',
  'Server=db;Password=hunter2;', 'password:\nhunter2-blue-sky', 'const password =\n  "hunter2-blue-sky";', 'PASSWORD=$ecret123', 'password: "loadApiKey()"',
  'const a = loadApiKey(); const apiKey = "hunter2-blue-sky";', 'const apiKey = loadApiKey();\nconst password = "hunter2-blue-sky";', 'PASSWORD=changeme123',
  'const apiKey = `hunter2-blue-sky`;', "const token = f('hunter2-blue-sky", 'API_KEY=your-hunter2-key', 'password: this-is-my-pass',
];
for (const l of real) test(`still held back: ${JSON.stringify(l)}`, () => assert.ok(looksSecret(l)));

const env = '# mine\nWEATHER_API_KEY=0f3b9c1d2e4a5f60718293a4b5c6d7e8\nPORT=4870\nNODE_ENV=development\nAPP_URL=https://weather.example/app\nexport DB_PASSWORD="blue sky \\ 42" \nSESSION=abcDEF123456ghiJKL7890 # signed\nOTHER_KEY=your_key_here\nTOKEN_URL=https://id.example/token\nEMPTY_KEY=\nDB=postgres://ana:hunter2@db/x\n';
test('only the secret values of a .env file count', () =>
  assert.deepEqual(envSecrets(env), ['0f3b9c1d2e4a5f60718293a4b5c6d7e8', 'blue sky \\ 42', 'abcDEF123456ghiJKL7890', 'postgres://ana:hunter2@db/x']));
test('found in plain text and inside JSON', () => {
  const all = envSecrets(env);
  assert.ok(holdsSecret('use 0f3b9c1d2e4a5f60718293a4b5c6d7e8 please', all));
  assert.ok(holdsSecret(JSON.stringify({text: 'it is blue sky \\ 42'}), all));
  assert.ok(!holdsSecret('the port is 4870 in development', all));
});
test('a key on its own in a message', () => {
  for (const t of ['0f3b9c1d2e4a5f60718293a4b5c6d7e8', 'here: 0f3b9c1d2e4a5f60718293a4b5c6d7e8.', '"aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v"', 'try aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v, ok?']) assert.ok(looksLikeBareKey(t), t);
  for (const t of [
    '087a2b1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b', 'a'.repeat(32), '9f93e2fd-1f3a-4ecd-83f0-9e0bdf80e0ee', 'https://x.example/d/1aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v/edit',
    'see src/components/WeatherDashboardForecastPanel2.tsx', 'BackgroundRefreshWithRetryAndJitter', 'feature-Add-3-new-games-2-and-a-Menu', 'crewsync-relay.sattvic.workers.dev',
  ]) assert.ok(!looksLikeBareKey(t), t);
});
