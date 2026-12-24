// The phone page: one small page, one style sheet and one script, all from this relay and nothing from
// anywhere else. Everything other people wrote is put on the page with textContent, never as HTML.

const CSS = `
:root{color-scheme:light dark;--bg:light-dark(#f6f6f8,#121212);--card:light-dark(#fff,#1c1c1e);--line:light-dark(#e2e2e8,#2c2c2f);--text:light-dark(#1b1b1f,#f2f2f2);--quiet:light-dark(#5c5c66,#a8a8b0);--accent:light-dark(#5b5bd6,#8e8cf7);--on-accent:light-dark(#fff,#0f0f1a);--good:light-dark(#1f7a45,#5fd08c);--wait:light-dark(#8a5a00,#f0b84a)}
*{box-sizing:border-box}
[hidden]{display:none!important}
html,body{height:100%}
body{font:16px/1.45 system-ui,sans-serif;margin:0;background:var(--bg);color:var(--text);overflow-wrap:anywhere}
h1{font-size:22px;margin:0 0 8px}h2{font-size:17px;margin:0}p{margin:0 0 12px}
button,input,textarea,select{font:inherit;color:inherit}
button{min-height:44px;padding:8px 18px;border-radius:999px;border:1px solid var(--line);background:var(--card);font-weight:600;cursor:pointer}
button.main{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
button:disabled{opacity:.5}
button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
input,textarea,select{width:100%;padding:10px 14px;border-radius:14px;border:1px solid var(--line);background:var(--card);min-height:44px}
label{display:block;font-size:14px;color:var(--quiet);margin:0 0 4px}
.quiet{color:var(--quiet);font-size:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;margin:0 0 12px}
.name{font-weight:600}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.row .name{flex:1;min-width:0}
.good{color:var(--good)}.wait{color:var(--wait)}
.pre{white-space:pre-wrap}
#connect{max-width:420px;margin:0 auto;padding:32px 20px}
#connect form>*{margin-bottom:14px}
#code{text-transform:uppercase;letter-spacing:.08em;font-size:20px}
#room{height:100dvh;display:flex;flex-direction:column;max-width:680px;margin:0 auto}
header{display:flex;align-items:center;gap:12px;padding:12px 16px}
header h1{flex:1;margin:0;font-size:18px}
nav{display:flex;gap:4px;padding:0 12px 8px;border-bottom:1px solid var(--line)}
nav button{flex:1;padding:8px;border-color:transparent;background:transparent;color:var(--quiet)}
nav button[aria-current=true]{background:var(--card);border-color:var(--line);color:var(--text)}
#room section{flex:1;min-height:0;overflow:auto;padding:16px}
#chat{display:flex;flex-direction:column;overflow:hidden!important}
#messages{flex:1;min-height:0;overflow:auto}
.msg{margin:0 0 14px}
#say{display:grid;gap:8px;padding-top:8px}
#say .row>*{flex:1}
#say .row button{flex:0 0 auto}
#note{padding:8px 16px;border-bottom:1px solid var(--line);font-size:14px}
`;

// Plain browser JavaScript. No backticks and no dollar-brace in here: it sits in a template string.
const JS = String.raw`
'use strict';
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var ws = null, view = null, retry = null, tab = 'crew', stopped = false, lastChat = '', sent = null;

  // Text only: whatever others wrote can never become part of the page's code.
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function put(parent, kids) { parent.replaceChildren.apply(parent, kids); }
  function note(text) { $('note').hidden = !text; $('note').textContent = text || ''; }
  function ago(at) {
    var m = Math.round((Date.now() - at) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    if (m < 1440) return Math.round(m / 60) + ' h ago';
    return new Date(at).toLocaleDateString();
  }
  function post(path, body) {
    return fetch(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body || {})})
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return {ok: r.ok, error: d.error}; }); })
      .catch(function () { return {ok: false, error: 'No connection. Try again.'}; });
  }
  function send(msg) {
    if (!ws || ws.readyState !== 1) { note('Not connected right now. Trying again…'); return false; }
    ws.send(JSON.stringify(msg));
    return true;
  }

  function showConnect(message) {
    stopped = true;
    clearTimeout(retry);
    if (ws) ws.close();
    view = null;
    // Nothing from the room stays on the page.
    put($('people'), []); put($('messages'), []); put($('handoffs'), []); put($('to'), []);
    $('text').value = '';
    $('room').hidden = true;
    $('connect').hidden = false;
    $('why').textContent = message || '';
  }

  function aiText(p) {
    if (!p.ai || !p.online) return null;
    var d = p.ai.detail ? ': ' + p.ai.detail : '';
    if (p.ai.state === 'waiting') return ['wait', 'AI is waiting for an OK' + d];
    if (p.ai.state === 'thinking') return ['good', 'AI is thinking'];
    if (p.ai.state === 'working') return ['good', 'AI is working' + d];
    return ['quiet', 'AI is finished'];
  }

  function drawPeople() {
    put($('people'), view.people.map(function (p) {
      var c = el('div', 'card');
      var top = el('div', 'row');
      top.append(el('span', 'name', p.name + (p.id === view.me ? ' (you)' : '')));
      top.append(el('span', p.online ? 'good' : 'quiet', p.online ? 'Online' : 'Away, ' + ago(p.lastSeen)));
      c.append(top);
      var sub = [p.host ? 'Host' : '', p.role || ''].filter(Boolean).join(' · ');
      if (sub) c.append(el('div', 'quiet', sub));
      c.append(el('div', p.task ? '' : 'quiet', p.task ? 'Working on: ' + p.task : 'No task right now'));
      var a = aiText(p);
      if (a) c.append(el('div', a[0], a[1]));
      return c;
    }));
  }

  function drawChat() {
    var box = $('messages');
    var last = view.chat.length ? view.chat[view.chat.length - 1].id : '';
    var atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    put(box, view.chat.length ? view.chat.map(function (m) {
      var e = el('div', 'msg');
      var top = el('div', 'row');
      var who = m.by === view.me ? (m.ai ? 'Your AI' : 'You') : m.name + (m.ai ? "'s AI" : '');
      top.append(el('span', 'name', who));
      top.append(el('span', 'quiet', ago(m.at)));
      e.append(top);
      if (m.to) e.append(el('div', 'quiet', m.to === view.me ? 'Private to you' : 'Private to ' + m.toName));
      e.append(el('div', 'pre', m.text));
      return e;
    }) : [el('p', 'quiet', 'No messages yet.')]);
    if (atEnd || last !== lastChat) box.scrollTop = box.scrollHeight;
    lastChat = last;
    var to = $('to'), chosen = to.value;
    var opts = [new Option(view.chatGoesTo ? 'Everyone, and the ' + view.chatGoesTo + ' channel' : 'Everyone in the room', '')];
    view.people.forEach(function (p) { if (p.id !== view.me) opts.push(new Option(p.name + ' (private)', p.id)); });
    put(to, opts);
    to.value = chosen;
    if (to.selectedIndex < 0) {
      // The person this private message was for has left: don't let it go to everyone by surprise.
      to.value = '';
      if ($('text').value) { $('text').value = ''; note('The person you were writing to left the room, so the message was cleared.'); }
    }
  }

  function drawHandoffs() {
    var open = view.handoffs.filter(function (h) { return h.status === 'open'; });
    $('tab-handoffs').textContent = open.length ? 'Handoffs (' + open.length + ')' : 'Handoffs';
    put($('handoffs'), view.handoffs.length ? view.handoffs.map(function (h) {
      var c = el('div', 'card');
      c.append(el('div', 'name', h.task));
      c.append(el('p', 'quiet', 'From ' + h.from + ', ' + ago(h.at)));
      if (h.done) { c.append(el('div', 'quiet', 'Done so far')); c.append(el('p', 'pre', h.done)); }
      if (h.next) { c.append(el('div', 'quiet', 'What is left')); c.append(el('p', 'pre', h.next)); }
      if (h.status !== 'open') { c.append(el('div', 'quiet', h.status === 'accepted' ? 'You took this over' : 'Turned down')); return c; }
      var r = el('div', 'row');
      [['Take it over', true], ['Turn down', false]].forEach(function (b) {
        var x = el('button', b[1] ? 'main' : '', b[0]);
        x.addEventListener('click', function () { if (send({type: 'handoff_answer', id: h.id, accept: b[1]})) x.disabled = true; });
        r.append(x);
      });
      c.append(r);
      c.append(el('p', 'quiet', 'Taking it over puts it on your name. It does not start your AI.'));
      return c;
    }) : [el('p', 'quiet', 'Nobody has handed you anything.')]);
  }

  function drawAsks() {
    put($('asks'), (view.asks || []).map(function (a) {
      var c = el('div', 'card');
      c.append(el('div', 'name', 'Your AI asks: ' + a.title));
      c.append(el('p', 'pre', a.detail));
      var r = el('div', 'row');
      [['Allow once', true], ['No', false]].forEach(function (b) {
        var x = el('button', b[1] ? 'main' : '', b[0]);
        x.addEventListener('click', function () { if (send({type: 'ask_answer', id: a.id, allow: b[1]})) x.disabled = true; });
        r.append(x);
      });
      c.append(r);
      return c;
    }));
  }

  function draw() {
    if (!view) return;
    $('connect').hidden = true;
    $('room').hidden = false;
    ['crew', 'chat', 'handoffs'].forEach(function (t) {
      $('tab-' + t).setAttribute('aria-current', String(t === tab));
      $(t === 'crew' ? 'people' : t).hidden = t !== tab;
    });
    drawAsks(); drawPeople(); drawHandoffs(); drawChat();
  }

  function open(first) {
    stopped = false;
    clearTimeout(retry);
    var got = false;
    var sock = new WebSocket(location.origin.replace(/^http/, 'ws') + '/phone/ws');
    ws = sock;
    sock.onmessage = function (e) {
      if (sock !== ws) return;
      var m = JSON.parse(e.data);
      if (m.type === 'view') { if (!got) note(''); got = true; view = m.view; draw(); }
      if (m.type === 'error') {
        note(m.message);
        // Refused: give the words back so they can be changed.
        if (sent && !$('text').value) { $('text').value = sent.text; $('to').value = sent.to; }
      }
      sent = null;
    };
    sock.onclose = function (e) {
      if (stopped || sock !== ws) return;
      if (e.code === 4003) return showConnect('This phone was disconnected. To connect again, make a new code in CrewSync.');
      // Never connected, and nothing on screen: most likely this phone has no connection yet.
      if (first && !got) return showConnect('');
      note('Connection lost. Trying again…');
      retry = setTimeout(function () { open(false); }, 3000);
    };
  }

  $('pair').addEventListener('submit', function (e) {
    e.preventDefault();
    $('go').disabled = true;
    $('why').textContent = '';
    var ua = navigator.userAgent;
    var kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : 'Browser';
    post('/phone/pair', {code: $('code').value, name: kind}).then(function (r) {
      $('go').disabled = false;
      if (!r.ok) { $('why').textContent = r.error || 'Could not connect'; return; }
      $('code').value = '';
      open(true);
    });
  });
  $('say').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = $('text').value.trim();
    if (!text) return;
    note('');
    var to = $('to').value;
    if (send({type: 'chat', text: text, to: to || undefined})) { sent = {text: text, to: to}; $('text').value = ''; }
  });
  ['crew', 'chat', 'handoffs'].forEach(function (t) {
    $('tab-' + t).addEventListener('click', function () { tab = t; note(''); draw(); if (t === 'chat') $('messages').scrollTop = $('messages').scrollHeight; });
  });
  $('bye').addEventListener('click', function () {
    if (!confirm('Disconnect this phone from the room?')) return;
    post('/phone/forget').then(function (r) {
      if (r.ok) showConnect('This phone is disconnected.'); else note(r.error || 'Could not disconnect. Try again.');
    });
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !stopped && ws && ws.readyState > 1) open(false);
  });
  setInterval(draw, 60000);

  // The code from the QR sits after the # sign: browsers don't send that part to anyone. It is taken out of
  // the address at once so it doesn't stay in the history, and nothing connects until the person says so.
  function takeCode() {
    var code = location.hash.slice(1);
    if (!code) return false;
    history.replaceState(null, '', '/phone');
    showConnect('');
    if (/^[A-Za-z0-9-]{10,14}$/.test(code)) $('code').value = code;
    return true;
  }
  window.addEventListener('hashchange', takeCode);
  if (!takeCode()) open(true);
})();
`;

const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>CrewSync on your phone</title><link rel="stylesheet" href="/phone/style.css"></head><body>
<main id="connect" hidden>
<h1>Connect this phone</h1>
<p>See who is online and what each AI is doing, chat, and answer handoffs.</p>
<form id="pair">
<div><label for="code">Phone code</label><input id="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="ABCD-EFG-HJK" required></div>
<button id="go" class="main">Connect</button>
<p id="why" role="status"></p>
</form>
<p class="quiet">Only use a code from your own CrewSync: Room settings, Your phone. If someone else sent it to you, close this page.</p>
<p class="quiet">Connecting keeps one cookie on this phone, so it stays connected. Don't connect a phone that isn't yours.</p>
</main>
<div id="room" hidden>
<header><h1>CrewSync</h1><button id="bye">Disconnect</button></header>
<nav aria-label="Views"><button id="tab-crew">Crew</button><button id="tab-chat">Chat</button><button id="tab-handoffs">Handoffs</button></nav>
<div id="note" role="status" hidden></div>
<div id="asks" aria-live="polite"></div>
<section id="people" aria-label="Crew"></section>
<section id="chat" aria-label="Chat" hidden><div id="messages"></div>
<form id="say"><div><label for="to">To</label><select id="to"></select></div>
<div class="row"><textarea id="text" rows="1" maxlength="2000" aria-label="Message" placeholder="Message"></textarea><button class="main">Send</button></div></form></section>
<section id="handoffs" aria-label="Handoffs" hidden></section>
</div>
<noscript><p>This page needs JavaScript, which comes only from this relay.</p></noscript>
<script src="/phone/app.js"></script></body></html>`;

const FILES: Record<string, [type: string, body: string]> = {
  '/phone': ['text/html; charset=utf-8', HTML],
  '/phone/style.css': ['text/css; charset=utf-8', CSS],
  '/phone/app.js': ['text/javascript; charset=utf-8', JS],
};

export function phoneAsset(url: URL): Response | null {
  const file = Object.hasOwn(FILES, url.pathname) ? FILES[url.pathname] : null;
  if (!file) return null;
  const ws = `${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}`;
  return new Response(file[1], {
    headers: {
      'content-type': file[0],
      'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' ${ws}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-resource-policy': 'same-origin',
      'cache-control': 'no-store',
      ...(url.protocol === 'https:' ? {'strict-transport-security': 'max-age=31536000'} : {}),
    },
  });
}
