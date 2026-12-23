/**
 * Publishes the legal documents from their single source of truth.
 *
 * `src/legal/{privacy,terms}.ts` is what the app renders. This script compiles
 * those, then writes:
 *   legal/PRIVACY.md, legal/TERMS.md   — reviewable snapshots
 *   docs/*.html                        — the public site (GitHub Pages)
 *
 * Both stores require a publicly reachable Privacy Policy URL, and Google
 * additionally requires a web page where a user can request account deletion
 * WITHOUT installing the app. That is what docs/delete-account.html is for.
 *
 * Run: npm run legal
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '.legal-build');

// --- compile the TS sources so we can read the rendered strings -------------
fs.rmSync(OUT, { recursive: true, force: true });
// Invoke the local compiler through Node rather than `npx`, which is a .cmd
// shim on Windows and cannot be exec'd directly.
const TSC = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
execFileSync(
  process.execPath,
  [
    TSC,
    'src/legal/config.ts',
    'src/legal/privacy.ts',
    'src/legal/terms.ts',
    'src/legal/healthData.ts',
    'src/legal/coachSafety.ts',
    'src/legal/fr/terms.ts',
    'src/legal/fr/privacy.ts',
    '--outDir',
    '.legal-build',
    '--module',
    'commonjs',
    '--target',
    'es2019',
    '--skipLibCheck',
    // TS6 refuses to mix an explicit file list with a tsconfig without this.
    '--ignoreConfig',
  ],
  { cwd: ROOT, stdio: 'inherit' },
);

const { LEGAL, hasUnresolvedPlaceholders } = require(path.join(OUT, 'config.js'));
const { PRIVACY_POLICY } = require(path.join(OUT, 'privacy.js'));
const { TERMS_OF_SERVICE } = require(path.join(OUT, 'terms.js'));
const { HEALTH_DATA_POLICY } = require(path.join(OUT, 'healthData.js'));
const { COACH_SAFETY } = require(path.join(OUT, 'coachSafety.js'));
// The French translations, for Quebec. tsc keeps the folder: src/legal/fr ->
// .legal-build/fr. A translation behind the English is a broken promise
// ("both versions are equally valid"), so the build stops on one.
const { TERMS_OF_SERVICE_FR, TERMS_FR_SOURCE_VERSION } = require(path.join(OUT, 'fr', 'terms.js'));
const { PRIVACY_POLICY_FR, PRIVACY_FR_SOURCE_VERSION } = require(path.join(OUT, 'fr', 'privacy.js'));
for (const [name, version] of [
  ['src/legal/fr/terms.ts', TERMS_FR_SOURCE_VERSION],
  ['src/legal/fr/privacy.ts', PRIVACY_FR_SOURCE_VERSION],
]) {
  if (version !== LEGAL.version) {
    console.error(
      `${name} translates version ${version}, but the English is ${LEGAL.version}. ` +
        'Update the translation (and its version constant) before building.',
    );
    process.exit(1);
  }
}

// --- minimal markdown renderer ---------------------------------------------
// The input is ours and uses a small, known subset, so a full parser would be
// more risk than it removes.
function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function inline(s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    // Bare https URLs, which the documents write out because the app can't
    // render links. Not ones already inside a link, and not a trailing stop.
    .replace(/(^|[\s(])(https:\/\/[^\s<)]*[^\s<).,])/g, '$1<a href="$2">$2</a>');
}

function markdownToHtml(md) {
  const out = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };
  // Pipe tables: the first row is the header, the |---| row is skipped.
  let table = [];
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const flushTable = () => {
    if (table.length === 0) return;
    const [head, ...body] = table;
    out.push('<div class="table"><table>');
    out.push(`<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`);
    out.push('<tbody>');
    for (const row of body) out.push(`<tr>${row.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`);
    out.push('</tbody></table></div>');
    table = [];
  };

  for (const rawLine of md.split('\n')) {
    const line = rawLine.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(line)) {
      closeList();
      if (!/^\s*\|[\s|:-]+\|\s*$/.test(line)) table.push(cells(line));
      continue;
    }
    flushTable();
    if (line.trim() === '') {
      closeList();
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line.trim());
    if (bullet) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  flushTable();
  closeList();
  return out.join('\n');
}

// --- page shell ------------------------------------------------------------
const STYLE = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body {
  margin: 0; padding: 2rem 1.25rem 5rem;
  background: #0B0D10; color: #F2F5F8;
  font: 16px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
main { max-width: 46rem; margin: 0 auto; }
header { max-width: 46rem; margin: 0 auto 2.5rem; }
.brand { display: flex; align-items: center; gap: .7rem; text-decoration: none; color: inherit; }
.brand img { width: 40px; height: 40px; border-radius: 9px; }
.brand span { font-weight: 800; font-size: 1.15rem; }
nav { margin-top: 1.25rem; display: flex; flex-wrap: wrap; gap: 1.25rem; }
nav a { color: #D96F32; text-decoration: none; font-weight: 600; font-size: .95rem; }
nav a:hover { text-decoration: underline; }
h1 { font-size: 1.9rem; line-height: 1.2; margin: 0 0 1rem; }
h2 { font-size: 1.25rem; margin: 2.25rem 0 .6rem; }
h3 { font-size: 1.02rem; margin: 1.5rem 0 .4rem; color: #C7D2DC; }
p, li { color: #C9D3DD; }
ul { padding-left: 1.2rem; }
.table { overflow-x: auto; margin: 1rem 0; }
table { border-collapse: collapse; width: 100%; font-size: .92rem; }
th, td { border: 1px solid #2A323C; padding: .5rem .6rem; text-align: left; vertical-align: top; color: #C9D3DD; }
th { background: #14181D; color: #F2F5F8; }
li { margin: .3rem 0; }
code {
  background: #1C222A; padding: .12em .38em; border-radius: 4px;
  font-size: .9em; color: #E6ECF2;
}
a { color: #D96F32; }
strong { color: #F2F5F8; }
footer {
  max-width: 46rem; margin: 3.5rem auto 0; padding-top: 1.5rem;
  border-top: 1px solid #2A323C; color: #7E8B98; font-size: .875rem;
}
.card {
  background: #14181D; border: 1px solid #2A323C; border-radius: 14px;
  padding: 1.25rem 1.35rem; margin: 1.25rem 0;
}
.card h2 { margin-top: 0; }
.step { display: flex; gap: .85rem; margin: .9rem 0; }
.step .n {
  flex: 0 0 1.6rem; height: 1.6rem; border-radius: 50%;
  background: #B7521E; color: #fff; font-weight: 800; font-size: .85rem;
  display: flex; align-items: center; justify-content: center;
}
`;

/**
 * Rust Strength's App Store id (eas.json submit.production.ios.ascAppId).
 * Every page carries Apple's Smart App Banner: Safari on an iPhone shows an
 * "Open" or "Get" bar for the app at the top. Other browsers ignore the tag.
 */
const APP_STORE_ID = '6811736131';

function page(title, body, { description, lang = 'en', head = '' } = {}) {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}">
<title>${escapeHtml(title)} · ${escapeHtml(LEGAL.appName)}</title>
${description ? `<meta name="description" content="${escapeHtml(description)}">` : ''}
<link rel="icon" href="./icon.png">
<style>${STYLE}</style>
${head}</head>
<body>
<header>
  <a class="brand" href="./index.html">
    <img src="./icon.png" alt="">
    <span>${escapeHtml(LEGAL.appName)}</span>
  </a>
  <nav>
    <a href="./index.html">Home</a>
    <a href="./privacy.html">Privacy Policy</a>
    <a href="./terms.html">Terms of Service</a>
    <a href="./health-data.html">Consumer Health Data Privacy Policy</a>
    <a href="./delete-account.html">Delete your account</a>
    <a href="./support.html">Support</a>
    <a href="./conditions.html" hreflang="fr" lang="fr">Français</a>
  </nav>
</header>
<main>
${body}
</main>
<footer>
  <p>${escapeHtml(LEGAL.appName)} ${lang.startsWith('fr') ? 'est exploitée par' : 'is operated by'} ${escapeHtml(LEGAL.entity)}.
  ${lang.startsWith('fr') ? 'Courriel :' : 'Contact:'} <a href="mailto:${escapeHtml(LEGAL.contactEmail)}">${escapeHtml(LEGAL.contactEmail)}</a></p>
</footer>
</body>
</html>
`;
}

// --- write everything ------------------------------------------------------
const docs = path.join(ROOT, 'docs');
const legalDir = path.join(ROOT, 'legal');
fs.mkdirSync(docs, { recursive: true });
fs.mkdirSync(legalDir, { recursive: true });

fs.writeFileSync(path.join(legalDir, 'PRIVACY.md'), PRIVACY_POLICY);
fs.writeFileSync(path.join(legalDir, 'TERMS.md'), TERMS_OF_SERVICE);
fs.writeFileSync(path.join(legalDir, 'HEALTH_DATA.md'), HEALTH_DATA_POLICY);
fs.writeFileSync(path.join(legalDir, 'TERMS_FR.md'), TERMS_OF_SERVICE_FR);
fs.writeFileSync(path.join(legalDir, 'PRIVACY_FR.md'), PRIVACY_POLICY_FR);
fs.writeFileSync(path.join(legalDir, 'COACH_SAFETY.md'), COACH_SAFETY);

// The French pages. Their file names are LEGAL.termsFrUrl and
// LEGAL.privacyFrUrl, which the English documents print.
fs.writeFileSync(
  path.join(docs, 'conditions.html'),
  page('Conditions d’utilisation', markdownToHtml(TERMS_OF_SERVICE_FR), {
    lang: 'fr-CA',
    description: `Les conditions d’utilisation de ${LEGAL.appName}.`,
  }),
);
fs.writeFileSync(
  path.join(docs, 'confidentialite.html'),
  page('Politique de confidentialité', markdownToHtml(PRIVACY_POLICY_FR), {
    lang: 'fr-CA',
    description: `Comment ${LEGAL.appName} traite vos données.`,
  }),
);

fs.writeFileSync(
  path.join(docs, 'privacy.html'),
  page('Privacy Policy', markdownToHtml(PRIVACY_POLICY), {
    description: `How ${LEGAL.appName} handles your data.`,
  }),
);
fs.writeFileSync(
  path.join(docs, 'terms.html'),
  page('Terms of Service', markdownToHtml(TERMS_OF_SERVICE)),
);
// Washington's My Health My Data Act wants this as its own page, linked on
// its own from the homepage below.
fs.writeFileSync(
  path.join(docs, 'health-data.html'),
  page('Consumer Health Data Privacy Policy', markdownToHtml(HEALTH_DATA_POLICY), {
    description: `The health data ${LEGAL.appName} handles, who receives it, and your rights.`,
  }),
);

// The AI coach's self-harm and crisis protocol, which California's SB 243
// asks to be published on the website. Its address is LEGAL.coachSafetyUrl.
fs.writeFileSync(
  path.join(docs, 'coach-safety.html'),
  page('How the AI coach handles crisis messages', markdownToHtml(COACH_SAFETY), {
    description: `How the ${LEGAL.appName} AI coach responds to messages about self-harm or a crisis.`,
  }),
);

// The home page is also what AI assistants and search engines read about the
// app, so it says plainly what the app does, who it's for, links both stores
// and carries schema.org data. Store links carry campaign tags so installs
// from the site show up in App Store Connect and Play Console.
const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}?pt=129445150&ct=website_home&mt=8`;
const PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.ruststrength.app' +
  '&referrer=utm_source%3Dwebsite%26utm_medium%3Downed%26utm_campaign%3Dhome';
const HOME_DESCRIPTION =
  'Workout log for iPhone and Android that suggests your next set’s weight from your reps and RPE, ' +
  'records GPS runs, and has an AI coach that knows your training. Free, no ads.';
// JSON.stringify output is safe inside <script> once "<" is escaped.
const HOME_JSON_LD = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'MobileApplication',
  name: LEGAL.appName,
  description: HOME_DESCRIPTION,
  applicationCategory: 'HealthApplication',
  operatingSystem: 'iOS, Android',
  url: 'https://bluestemsoftware.com/rust-strength/',
  installUrl: [
    `https://apps.apple.com/app/id${APP_STORE_ID}`,
    'https://play.google.com/store/apps/details?id=com.ruststrength.app',
  ],
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  publisher: { '@type': 'Organization', name: LEGAL.entity },
}).replace(/</g, '\\u003c');
const HOME_HEAD = `<script type="application/ld+json">${HOME_JSON_LD}</script>
<style>
.lede { font-size: 1.1rem; color: #E6ECF2; }
.stores { display: flex; flex-wrap: wrap; gap: .75rem; margin: 1.5rem 0 .5rem; }
.stores a {
  display: inline-block; padding: .7rem 1.1rem; border-radius: 10px;
  background: #B7521E; color: #fff; font-weight: 700; text-decoration: none;
}
.stores a:hover { background: #D96F32; }
.faq h3 { color: #F2F5F8; }
</style>
`;

fs.writeFileSync(
  path.join(docs, 'index.html'),
  page(
    'Home',
    `<h1>${escapeHtml(LEGAL.appName)}: the lifting log that tells you what to lift next</h1>
<p class="lede">Log a set’s weight, reps and how hard it felt. ${escapeHtml(LEGAL.appName)}
estimates your one-rep max and suggests the weight for your next set, rounded to
something your machine or plates can actually be set to. It records GPS runs too,
and Pro adds an AI coach that answers from your own training.</p>
<div class="stores">
  <a href="${APP_STORE_URL}">Download on the App Store</a>
  <a href="${PLAY_STORE_URL}">Get it on Google Play</a>
</div>

<h2>Who it’s for</h2>
<p><strong>Made for</strong> people who lift at a gym or a home gym and want each set
to be a little better than the last, without a spreadsheet. It also suits lifters
who run, since GPS runs live in the same log.</p>
<p><strong>Not made for</strong> follow-along video classes or guided home workouts.
There’s no video library: it’s a log that does the math for you.</p>

<h2>What it does</h2>
<h3>Next-set weight</h3>
<p>Rate each set with RPE (how hard it felt). The app turns that into reps in
reserve, estimates your one-rep max from your recent sets, and suggests the weight
that should land you in your rep range. Every suggestion comes with a one-line
reason.</p>
<h3>GPS runs</h3>
<p>Pace, splits and records from the mile to the marathon.</p>
<h3>AI coach (Pro)</h3>
<p>Ask about your lifting, running or eating, and the answer is built from your own
last 8 weeks of workouts, runs, food and weigh-ins. Ask mid-workout and it sees the
sets you’ve just done. It’s an AI and can be wrong, and it isn’t medical advice.
Not for children under 13.</p>
<h3>Free, no ads</h3>
<p>Lifting, running, friends and trophies are free. Pro (the AI coach and a food
diary) is monthly or yearly with a one-month free trial, or a one-time Lifetime
purchase.</p>

<div class="faq">
<h2>Questions</h2>
<h3>Is ${escapeHtml(LEGAL.appName)} free?</h3>
<p>Yes. Logging lifts and runs, friends and trophies are free with no ads. Pro adds
the AI coach and a food diary.</p>
<h3>Is it on Android?</h3>
<p>Yes, on <a href="${PLAY_STORE_URL}">Google Play</a> as well as the
<a href="${APP_STORE_URL}">App Store</a>.</p>
<h3>How does it pick my next weight?</h3>
<p>It turns your RPE into reps in reserve, estimates your one-rep max with the Epley
formula from your last few working sets (the newest counts most), then suggests the
weight that puts you in your rep range. It keeps each change within about 15% of
your last set and rounds to your machine’s increments, so on a machine with big
steps one step can be more than that.</p>
<h3>What’s RPE?</h3>
<p>A 1 to 10 rating of how hard a set felt. RPE 8 means you had about two reps
left.</p>
<h3>What does the AI coach see?</h3>
<p>Only what you’ve logged in the app, and only when you ask it something, finish a
workout or get your Monday check-in. The <a href="./privacy.html">Privacy Policy</a> has the details.</p>
<h3>Does it track runs?</h3>
<p>Yes, with GPS: pace, splits and personal records.</p>
</div>

<div class="card">
  <h2>Legal &amp; support</h2>
  <ul>
    <li><a href="./privacy.html">Privacy Policy</a></li>
    <li><a href="./terms.html">Terms of Service</a></li>
    <li><a href="./health-data.html">Consumer Health Data Privacy Policy</a></li>
    <li><a href="./coach-safety.html">How the AI coach handles crisis messages</a></li>
    <li><a href="./delete-account.html">Delete your account and data</a></li>
    <li><a href="./support.html">Support</a></li>
  </ul>
  <p lang="fr">En français : <a href="./conditions.html">Conditions d’utilisation</a> ·
  <a href="./confidentialite.html">Politique de confidentialité</a></p>
</div>
<p><strong>Not medical advice.</strong> ${escapeHtml(LEGAL.appName)} suggests
training weights from the numbers you enter. It does not know your health,
injuries or experience. Use your own judgement, warm up, and stop if something
hurts.</p>`,
    { description: HOME_DESCRIPTION, head: HOME_HEAD },
  ),
);

fs.writeFileSync(
  path.join(docs, 'delete-account.html'),
  page(
    'Delete your account',
    `<h1>Delete your account and data</h1>
<p>You can delete your ${escapeHtml(LEGAL.appName)} account at any time. You do
not need to contact us, and you do not need to ask permission.</p>

<div class="card">
  <h2>In the app (fastest)</h2>
  <div class="step"><div class="n">1</div><div>Open ${escapeHtml(LEGAL.appName)} and go to the <strong>Profile</strong> tab.</div></div>
  <div class="step"><div class="n">2</div><div>Tap <strong>Privacy &amp; legal</strong>.</div></div>
  <div class="step"><div class="n">3</div><div>Tap <strong>Delete my account</strong> and confirm by typing <strong>DELETE</strong>.</div></div>
  <p>Deletion happens immediately and cannot be undone.</p>
</div>

<div class="card">
  <h2>By email</h2>
  <p>If you can no longer sign in, email
  <a href="mailto:${escapeHtml(LEGAL.contactEmail)}?subject=Account%20deletion%20request">${escapeHtml(LEGAL.contactEmail)}</a>
  from the address on your account with the subject
  &ldquo;Account deletion request&rdquo;. We will verify you own the address and
  delete the account within <strong>30 days</strong>.</p>
</div>

<h2>What gets deleted</h2>
<p>Everything tied to your account is removed permanently:</p>
<ul>
  <li>Your login and email address</li>
  <li>Your username, display name, bodyweight and preferences</li>
  <li>Every workout, set, exercise, preset, planned session and rest day,
  including workouts you imported and the record of each import</li>
  <li>Every activity you logged, including any distance, steps or calories</li>
  <li>Every run, with its route, splits and best efforts, and your privacy
  zones, saved routes, running settings and daily step totals</li>
  <li>Your food diary: entries, your own foods, recipes and saved meals, day
  notes, water, weigh-ins, nutrition goals and settings</li>
  <li>Your gyms and machines</li>
  <li>Your body measurements, progress photos, training program and adaptive
  goal check-ins</li>
  <li>Your league goals, lineups, drafted exercises, score details and
  cheers</li>
  <li>Your friendships and any pending friend requests, blocks, badges,
  reactions you left and reports you filed</li>
  <li>Your AI coach chat, notes, check-ins and their usage record</li>
  <li>Our record of your ${escapeHtml(LEGAL.appName)} Pro subscription, if you
  have one. We also ask our subscription provider, RevenueCat, to delete its
  record of you</li>
</ul>

<p><strong>Deleting your account does not cancel a ${escapeHtml(LEGAL.appName)}
Pro subscription.</strong> Cancel it first where you bought it, or the store
will keep charging you: on an iPhone, in Settings (your name &rarr;
Subscriptions); on Android, in the Google Play Store app (your profile picture
&rarr; Payments &amp; subscriptions &rarr; Subscriptions).</p>

<h2>What may be kept, and for how long</h2>
<ul>
  <li><strong>Routine server logs</strong> held by our hosting provider, which
  may contain an IP address. These expire on their own, under the provider's
  retention schedule.</li>
  <li><strong>Apple's or Google's record of your purchases</strong>, which each
  keeps under its own privacy policy.</li>
  <li><strong>A league team's final points and results</strong>, shown as
  "Former member" with no username or team name, so the season still adds up for
  the others in it. They are deleted when the last person leaves the league.</li>
</ul>
<p>Backups are overwritten on a rolling cycle, so a copy of deleted data may
persist in backup storage for a short period before being cycled out.</p>

<h2>Delete some of your data and keep your account</h2>
<ul>
  <li><strong>In the app:</strong> open a workout, a run (then Edit), a saved
  route, a food diary entry, or one of your own foods or recipes, and tap its
  Delete button. Single sets, and presets in the Presets list, can be deleted
  the same way. Deleted items are removed from your account straight away.</li>
  <li><strong>By email:</strong> to have other data deleted, email
  <a href="mailto:${escapeHtml(LEGAL.contactEmail)}?subject=Data%20deletion%20request">${escapeHtml(LEGAL.contactEmail)}</a>
  from the address on your account with the subject &ldquo;Data deletion
  request&rdquo;, saying what you want deleted. We will verify you own the
  address and delete it within <strong>30 days</strong>.</li>
</ul>

<h2>Export instead</h2>
<p>If you want a copy of your data before deleting it, use
<strong>Profile → Privacy &amp; legal → Download my data</strong> first. Deletion
is permanent and we cannot restore an account afterwards.</p>`,
    { description: `How to delete your ${LEGAL.appName} account and data.` },
  ),
);

fs.writeFileSync(
  path.join(docs, 'support.html'),
  page(
    'Support',
    `<h1>Support</h1>
<p>Email <a href="mailto:${escapeHtml(LEGAL.contactEmail)}">${escapeHtml(LEGAL.contactEmail)}</a>
and we will get back to you.</p>
<div class="card">
  <h2>Common requests</h2>
  <ul>
    <li><a href="./delete-account.html">Delete my account and data</a></li>
    <li>Download my data — <strong>Profile → Privacy &amp; legal → Download my data</strong></li>
    <li>Report a user — open their profile, tap the <strong>...</strong> button at the top right, then <strong>Report</strong></li>
    <li>Privacy questions — see the <a href="./privacy.html">Privacy Policy</a>
    and, for health data, the <a href="./health-data.html">Consumer Health Data Privacy Policy</a></li>
  </ul>
</div>
<h2>Reporting abuse</h2>
<p>If someone is using ${escapeHtml(LEGAL.appName)} to harass you, report them
from their profile in the app, or email us. We review every report and can
remove content or terminate accounts.</p>`,
  ),
);

// Where the "confirm your email" link lands. Supabase redirects here after
// confirming the address, so this page has to reassure and point back to the
// app — before it existed the link opened a blank localhost page and people
// assumed sign-up had failed.
//
// Supabase appends session tokens (or an error) to the URL. The script reads
// only the error fields to pick a message, then strips the whole fragment and
// query from the address bar and history, so no token lingers in a URL that
// might be copied or shared. Nothing is stored or sent anywhere.
fs.writeFileSync(
  path.join(docs, 'email-confirmed.html'),
  page(
    'Email confirmed',
    `<div id="confirmed">
<h1>Your email is confirmed</h1>
<p>Your ${escapeHtml(LEGAL.appName)} account is ready.</p>
<div class="card">
  <div class="step"><div class="n">1</div><div>Go back to the <strong>${escapeHtml(LEGAL.appName)}</strong> app on your phone.</div></div>
  <div class="step"><div class="n">2</div><div>Sign in with the email and password you just signed up with.</div></div>
</div>
<p>You can close this page.</p>
</div>

<div id="failed" hidden>
<h1>This link has expired or was already used</h1>
<p>Confirmation links work once and expire after a while.</p>
<div class="card">
  <div class="step"><div class="n">1</div><div>Open the <strong>${escapeHtml(LEGAL.appName)}</strong> app and try to sign in.</div></div>
  <div class="step"><div class="n">2</div><div>If your email is already confirmed, you are in. If not, tap <strong>Resend confirmation email</strong> and use the newest email.</div></div>
</div>
<p>Still stuck? Email <a href="mailto:${escapeHtml(LEGAL.contactEmail)}">${escapeHtml(LEGAL.contactEmail)}</a>.</p>
</div>

<script>
(function () {
  var params = new URLSearchParams(
    (location.hash || '').replace(/^#/, '') + '&' + (location.search || '').replace(/^\\?/, '')
  );
  if (params.get('error') || params.get('error_code')) {
    document.getElementById('confirmed').hidden = true;
    document.getElementById('failed').hidden = false;
  }
  if (location.hash || location.search) {
    history.replaceState(null, '', location.pathname);
  }
})();
</script>`,
    { description: `Your ${LEGAL.appName} email address is confirmed.` },
  ),
);

// The published site lives in its own PUBLIC repo so this app repo can stay
// private (GitHub Pages is only free on public repos): the rust-strength/
// folder of the Bluestem Software website. The old rust-strength-site repo
// only redirects there now. Nothing is synced unless SITE_DIR names the
// folder to copy the pages into (store/LEGAL_1.7_PUBLISH.md, step 2), so
// pages are published on purpose, by hand.
const SITE_REPO = process.env.SITE_DIR || '';

// Copy the app icon so the site has a favicon and header mark.
const icon = path.join(ROOT, 'assets', 'icon.png');
if (fs.existsSync(icon)) fs.copyFileSync(icon, path.join(docs, 'icon.png'));

// GitHub Pages otherwise runs the folder through Jekyll, which drops files
// beginning with an underscore and slows publishing down for no benefit.
fs.writeFileSync(path.join(docs, '.nojekyll'), '');

// A placeholder must never reach the public site, so an unfilled config value
// stops the sync rather than only warning about it.
const unresolved = hasUnresolvedPlaceholders();
if (unresolved) {
  console.log('Not syncing the published site: src/legal/config.ts still has placeholders.');
} else if (!SITE_REPO) {
  console.log('Not syncing the published site: set SITE_DIR to the folder to copy the pages into.');
} else if (fs.existsSync(SITE_REPO)) {
  for (const f of fs.readdirSync(docs)) {
    // The Bluestem site has its own .nojekyll at its root.
    if (f === '.nojekyll') continue;
    fs.copyFileSync(path.join(docs, f), path.join(SITE_REPO, f));
  }
  console.log('Synced the published site at', SITE_REPO);
} else {
  console.log(
    'No site repo at',
    SITE_REPO,
    '- skipping publish sync (set SITE_DIR to override).',
  );
}

fs.rmSync(OUT, { recursive: true, force: true });

console.log(
  '\nWrote legal/PRIVACY.md, legal/TERMS.md, legal/HEALTH_DATA.md, legal/COACH_SAFETY.md, ' +
    'legal/PRIVACY_FR.md, legal/TERMS_FR.md and docs/*.html',
);
if (unresolved) {
  console.log(
    '\n⚠️  src/legal/config.ts still has TODO placeholders. Fill them in and\n' +
      '   re-run `npm run legal` before publishing the site or submitting.',
  );
}
