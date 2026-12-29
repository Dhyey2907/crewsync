// Writes every page as finished HTML, so it can be read before any script runs and by search engines.
import {readFileSync, rmSync, writeFileSync} from 'node:fs';
const {PAGES, render} = await import('./dist-server/server.js');
const base = readFileSync('dist/index.html', 'utf8');
const esc = s => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
/** Set SITE_URL=https://… when the site has an address: link previews and the sitemap need full addresses. */
const site = process.env.SITE_URL?.replace(/\/?$/, '/');
for (const [id, p] of Object.entries(PAGES)) {
  const full = site && id !== 'missing' ? site + (id === 'home' ? '' : p.file) : null;
  const head = [
    `<title>${esc(p.title)}</title>`, `<meta name="description" content="${esc(p.about)}">`,
    `<meta property="og:type" content="website">`, `<meta property="og:title" content="${esc(p.title)}">`, `<meta property="og:description" content="${esc(p.about)}">`,
    `<meta property="og:image" content="${site ?? ''}share.png">`, `<meta name="twitter:card" content="summary_large_image">`,
    ...(full ? [`<meta property="og:url" content="${full}">`, `<link rel="canonical" href="${full}">`] : []), ...(id === 'missing' ? ['<meta name="robots" content="noindex">'] : []),
  ].join('\n');
  const html = await render(id);
  writeFileSync(`dist/${p.file}`, base.replace('<html lang="en">', `<html lang="en" data-page="${id}">`).replace('<!--head-->', () => head).replace('<!--page-->', () => html));
}
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\n${site ? `Sitemap: ${site}sitemap.xml\n` : ''}`);
if (site) writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.entries(PAGES).filter(([id]) => id !== 'missing').map(([id, p]) => `<url><loc>${site}${id === 'home' ? '' : p.file}</loc></url>`).join('\n')}\n</urlset>\n`);
rmSync('dist-server', {recursive: true});
console.log(`${Object.keys(PAGES).length} pages written`);
