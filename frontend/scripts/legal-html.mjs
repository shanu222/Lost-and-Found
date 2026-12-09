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

// Public account-deletion page (Google Play "Delete account URL").
page(
  {
    title: 'Delete your FoundBack account',
    intro:
      'FoundBack is published by Resilience Technologies Labs (SMC-Private) Limited. This page explains how to delete your FoundBack account and what happens to your data. You can delete your account from the app at any time, or ask us to do it.',
    sections: [
      {
        h: 'Delete it in the app (immediate)',
        p: [
          '1. Open the FoundBack app (or the website) and sign in.',
          '2. Tap the gear icon to open Settings.',
          '3. Scroll to "Delete account", tap it, type DELETE to confirm and tap the delete button.',
          'Your account is deleted at once and you are signed out on every device.',
        ],
      },
      {
        h: "Can't sign in? Ask us",
        p: [
          `Email ${CONTACT} from the email address of your FoundBack account with the subject "Delete my FoundBack account". We may ask you to confirm the request from that address. We delete the account within 30 days and reply when it is done.`,
        ],
      },
      {
        h: 'What is deleted',
        p: [
          'Your email address, name, profile picture, phone number, home area, saved locations and location checks, your sign-in record at our sign-in provider (Google Firebase), saved search alerts, notification tokens and all active sessions.',
          'Your open found-item posts are removed, your open lost reports are closed, and your pending claims are withdrawn.',
        ],
      },
      {
        h: 'What is kept, and for how long',
        p: [
          'Items, claims and handovers that were already completed, and messages you sent in those conversations, stay visible to the other person involved, without your name or contact details. They are kept while the other person still has an account.',
          'Security and audit records (for example the date of sign-ins and of the deletion) are kept without your name for fraud prevention and legal obligations; IP addresses in them are erased after 12 months.',
          'Copies in encrypted backups are overwritten in the normal backup cycle, within 30 days.',
        ],
      },
    ],
  },
  'delete-account.html',
  { href: '/privacy-policy.html', title: docs.privacy.title },
);

// Child safety standards (Google Play: apps with user-to-user communication).
page(
  {
    title: 'FoundBack Child Safety Standards',
    intro:
      'FoundBack: Lost & Found is published by Resilience Technologies Labs (SMC-Private) Limited, Islamabad, Pakistan. We have zero tolerance for child sexual abuse and exploitation (CSAE) and child sexual abuse material (CSAM). These standards apply to everything on FoundBack: posts, photos, claims, proof, profiles and messages.',
    sections: [
      {
        h: 'Who can use FoundBack',
        p: [
          'FoundBack is for adults aged 18 and over. It is not directed at children, and accounts found to belong to children are closed.',
        ],
      },
      {
        h: 'What is prohibited',
        p: [
          'Any content or behaviour that sexualises, exploits or endangers children is strictly prohibited, including: child sexual abuse material of any kind (real, drawn or AI-generated); grooming, sexual or romantic contact with a minor or attempts to arrange it; sextortion or threats involving children; trafficking or offering children; and using a lost-and-found post, claim, handover or chat as a pretext to contact or meet a child.',
          'Accounts that break these rules are permanently banned, and their content is removed.',
        ],
      },
      {
        h: 'How we prevent abuse',
        p: [
          'Every uploaded photo is re-encoded with location data removed and can be checked automatically for unsafe content before it is shown; uncertain cases go to a human moderator.',
          'Chat is only possible between a finder and a person claiming their item; phone numbers, emails and links are hidden in messages; users are reminded to meet only in safe public places, and the app suggests such places.',
          'Moderators review reported content in each country, and staff access is limited and logged.',
        ],
      },
      {
        h: 'How to report',
        p: [
          'In the app: tap Report on any item, claim, message or profile and choose "Child safety concern". These reports are reviewed first and are sent to our administrators immediately.',
          `By email: ${CONTACT}, subject "Child safety". Please do not attach or forward abusive images; describe where the content is instead.`,
          'If a child is in immediate danger, contact your local emergency services first (Pakistan: 15).',
        ],
      },
      {
        h: 'What we do with reports',
        p: [
          'We review child-safety reports as a priority, remove violating content, ban the accounts involved and preserve the information needed by law enforcement.',
          'We report child sexual abuse material and exploitation to the relevant authorities, including the National Center for Missing & Exploited Children (NCMEC) CyberTipline and, in Pakistan, the FIA Cyber Crime Wing (National Cyber Crime Investigation Agency), and we cooperate with law-enforcement requests as the law requires.',
        ],
      },
      {
        h: 'Child safety contact',
        p: [
          `Our designated child safety contact can speak about FoundBack's CSAM prevention practices and compliance: ${CONTACT}.`,
        ],
      },
    ],
  },
  'child-safety.html',
  { href: '/privacy-policy.html', title: docs.privacy.title },
);
console.log('legal pages: privacy-policy, terms-of-use, delete-account, child-safety');
