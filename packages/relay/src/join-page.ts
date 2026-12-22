// The page behind an invite link: opens CrewSync, or shows how to get it. No scripts, nothing stored.
const DOWNLOAD = 'https://github.com/Dhyey2907/crewsync/releases/latest';

/** `code` has already been checked to be a well-formed invite code (letters, digits and dashes only). */
export function joinPage(origin: string, code: string | null): Response {
  const open = code ? `crewsync://join?code=${code}&amp;relay=${encodeURIComponent(origin)}` : '';
  const body = code
    ? `<h1>Join a CrewSync room</h1>
<p>Someone invited you to work on a project together, each with your own AI.</p>
<p><a class="button" href="${open}">Open CrewSync</a></p>
<p class="note">CrewSync asks you before it joins or shares anything.</p>
<hr>
<h2>Don't have CrewSync yet?</h2>
<p><a href="${DOWNLOAD}">Download it for Windows</a>, open it once, then come back and press the button again.</p>
<p>Or type this code in CrewSync: <strong>${code}</strong></p>
<p class="note">An invite works once and lasts a day.</p>`
    : `<h1>This invite link isn't complete</h1><p>Ask the person who sent it for a new one.</p>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Join a CrewSync room</title><style>
:root{color-scheme:light dark}
body{font:16px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:light-dark(#f6f6f8,#121212);color:light-dark(#1b1b1f,#f2f2f2)}
main{max-width:420px;padding:32px;margin:16px;border-radius:20px;background:light-dark(#fff,#1c1c1e);border:1px solid light-dark(#e2e2e8,#2c2c2f)}
h1{font-size:24px;margin:0 0 8px}h2{font-size:16px;margin:0 0 4px}p{margin:0 0 12px}
hr{border:0;border-top:1px solid light-dark(#e2e2e8,#2c2c2f);margin:20px 0}
a{color:light-dark(#4b4bc4,#a5a3fa)}
.button{display:inline-block;padding:10px 20px;border-radius:999px;background:light-dark(#5b5bd6,#8e8cf7);color:light-dark(#fff,#0f0f1a);text-decoration:none;font-weight:600}
.note{font-size:14px;color:light-dark(#62626b,#a0a0a8)}
</style></head><body><main>${body}</main></body></html>`;
  return new Response(html, {
    status: code ? 200 : 404,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
    },
  });
}
