// The project page: one HTML file that shows what was built and by whom. No scripts, nothing loaded from outside, so
// it opens anywhere and can be put on any website.
export type PageData = {title: string; about: string; people: string[]; built: Array<{text: string; by?: string}>; picture: string | null; link: string; made: string};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Only ordinary web addresses: a link can't run anything. */
export const safeLink = (raw: string) => {
  const s = raw.trim();
  const full = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  return s && URL.canParse(full) && /^https?:$/.test(new URL(full).protocol) && new URL(full).hostname.includes('.') ? new URL(full).href : '';
};

export function pageHtml(d: PageData): string {
  const link = safeLink(d.link);
  const picture = d.picture && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d.picture) ? d.picture : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(d.title)}</title>
<style>
:root{color-scheme:light dark;--ground:#faf9f6;--ink:#262523;--soft:#6b675f;--line:#dedad2}
@media (prefers-color-scheme:dark){:root{--ground:#22211f;--ink:#f0ede7;--soft:#aaa59b;--line:#3d3b37}}
*{box-sizing:border-box}
body{margin:0;background:var(--ground);color:var(--ink);font:17px/1.6 system-ui,"Segoe UI",sans-serif}
main{max-width:760px;margin:0 auto;padding:72px 24px 96px}
h1{font-size:clamp(34px,7vw,52px);line-height:1.1;margin:0 0 16px;letter-spacing:-.02em;overflow-wrap:anywhere}
h2{font-size:20px;margin:56px 0 12px}
p{margin:0;overflow-wrap:anywhere}
.about{font-size:20px;white-space:pre-line}
img{display:block;max-width:100%;height:auto;margin-top:40px;border:1px solid var(--line);border-radius:10px}
ul{list-style:none;margin:0;padding:0}
li{padding:12px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
small,footer{color:var(--soft);font-size:15px}
small{display:block}
a{color:inherit}
.open{margin-top:24px}
footer{margin-top:72px}
</style>
</head>
<body>
<main>
<h1>${esc(d.title)}</h1>
${d.about.trim() ? `<p class="about">${esc(d.about.trim())}</p>\n` : ''}${link ? `<p class="open"><a href="${esc(link)}">${esc(link.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></p>\n` : ''}${picture ? `<img src="${picture}" alt="${esc(d.title)} running">\n` : ''}${
    d.built.length ? `<h2>What we built</h2>\n<ul>\n${d.built.map(b => `<li>${esc(b.text)}${b.by ? `<small>${esc(b.by)}</small>` : ''}</li>`).join('\n')}\n</ul>\n` : ''
  }${d.people.length ? `<h2>Who made it</h2>\n<p>${esc(d.people.join(', '))}</p>\n` : ''}<footer>${esc(d.made)}</footer>
</main>
</body>
</html>
`;
}
