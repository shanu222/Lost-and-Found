// Writes plain-HTML copies of the Privacy Policy and Terms (English) into dist/,
// so they can be read without JavaScript (Google Play's policy checks, crawlers).
//   /privacy-policy.html   /terms-of-use.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'dist');
const tmp = path.join(root, 'node_modules', '.cache', 'legal-en.mjs');
fs.mkdirSync(path.dirname(tmp), { recursive: true });
const source = fs.readFileSync(path.join(root, 'src/legal/en.ts'), 'utf8');
// en.ts is plain data: drop its type-only import and the type annotation.
const js = source.replace(/^import type .*$/m, '').replace(/^const (\w+): \w+ =/m, 'const $1 =');
fs.writeFileSync(tmp, js);
const docs = (await import(pathToFileURL(tmp).href + `?t=${Date.now()}`)).default;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const linkify = (s) => esc(s).replace(/https:\/\/[^\s<]+[^\s<.,)]/g, (u) => `<a href="${u}">${u}</a>`);
const CONTACT = 'shahnawaz@sustainablesolution360.com';

function page(doc, file, other) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(doc.title)} · FoundBack</title><meta name="description" content="${esc(doc.intro)}">
<style>body{margin:0;background:#f4f7f6;color:#1b2a2b;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}
header{background:#0a3436;color:#fff;padding:20px}header a{color:#fff;text-decoration:none;font-weight:800;font-size:1.2rem}
main{max-width:760px;margin:0 auto;padding:24px 20px 48px;background:#fff}h1{margin:.2em 0}h2{font-size:1.15rem;margin:1.6em 0 .4em}
.muted{color:#5b6b6c;font-size:.9rem}a{color:#0f4c4f}</style></head>
<body><header><a href="/">FoundBack</a></header><main>
<h1>${esc(doc.title)}</h1><p class="muted">${esc(docs.updated)}</p><p>${linkify(doc.intro)}</p>
${doc.sections.map((s) => `<h2>${esc(s.h)}</h2>\n${s.p.map((p) => `<p>${linkify(p)}</p>`).join('\n')}`).join('\n')}
<h2>${esc(docs.contactLabel)}</h2><p>Resilience Technologies Labs (SMC-Private) Limited, Islamabad, Pakistan — <a href="mailto:${CONTACT}">${CONTACT}</a></p>
<p class="muted"><a href="${other.href}">${esc(other.title)}</a></p>
</main></body></html>
`;
  fs.writeFileSync(path.join(out, file), html);
}
page(docs.privacy, 'privacy-policy.html', { href: '/terms-of-use.html', title: docs.terms.title });
page(docs.terms, 'terms-of-use.html', { href: '/privacy-policy.html', title: docs.privacy.title });
console.log('legal pages: dist/privacy-policy.html, dist/terms-of-use.html');
