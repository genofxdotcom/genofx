// Public marketplace pages for crawlers: one static HTML page per catalogue app (/marketplace/<slug>/)
// plus the index (/marketplace/). Source: the public catalogue GET https://api.genofx.com/api/marketplace.
// The last good catalogue is kept in scripts/marketplace-snapshot.json, so an offline build still works.
// Brand icons are copied from the dashboard's public/app-icons (Simple Icons, CC0; brand marks belong to their owners).
const fs = require('fs'); const path = require('path');
const OUT = path.join(__dirname, '..', 'public', 'marketplace');
const ICONS_FROM = path.join(__dirname, '..', '..', 'frontend', 'public', 'app-icons');
const ICONS_TO = path.join(__dirname, '..', 'public', 'app-icons');
const SNAP = path.join(__dirname, 'marketplace-snapshot.json');
const SITE = 'https://genofx.com';
const DASH = 'https://dash.genofx.com';
const CATALOGUE = process.env.CATALOGUE_URL || 'https://api.genofx.com/api/marketplace';

const CATEGORY_LABEL = {
  'ai-ml': 'AI and machine learning', analytics: 'Analytics', automation: 'Automation', backend: 'Backend', cms: 'Content',
  communication: 'Communication', 'dev-tools': 'Developer tools', media: 'Media', monitoring: 'Monitoring',
  productivity: 'Productivity', security: 'Security', social: 'Social', storage: 'Storage',
};
const TINTS = [['#E7F0EA','#1E2A23'],['#F4EDE1','#2A261E'],['#E3EFF8','#1D2831'],['#F5E6DC','#2C221D'],['#EEF0DF','#252A1B'],['#E9E6F4','#242133']];
function tintVar(category) {
  let h = 0; for (const ch of String(category || 'other')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [light, dark] = TINTS[h % TINTS.length];
  return `--tint-light:${light};--tint-dark:${dark};`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keyOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const monthly = (ram) => (Math.max(1, Math.ceil((ram || 256) / 256)) * 4).toFixed(2);   // $4.00 per 256 MB block
const ramLabel = (ram) => ((ram || 256) >= 1024 ? `${((ram || 256) / 1024).toFixed(1)} GB` : `${ram || 256} MB`);

async function loadCatalogue() {
  try {
    const r = await fetch(CATALOGUE, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (!Array.isArray(d.apps) || d.apps.length === 0) throw new Error('empty catalogue');
    fs.writeFileSync(SNAP, JSON.stringify(d.apps, null, 2) + '\n');
    console.log('catalogue from', CATALOGUE, d.apps.length, 'apps');
    return d.apps;
  } catch (e) {
    if (!fs.existsSync(SNAP)) throw new Error('no catalogue and no snapshot: ' + e.message);
    console.warn('catalogue unavailable (' + e.message + '); using the snapshot');
    return JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  }
}

const CSS = `:root{color-scheme:dark}
html{background:#08080a}body{margin:0;font:16px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;color:#ececef;background:#08080a}
a{color:#9fd3b8;text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:980px;margin:0 auto;padding:32px 24px}
nav{display:flex;justify-content:space-between;align-items:center;margin-bottom:32px;font-size:14px}
nav a{color:#ececef;text-decoration:none}nav span a{color:#a9b0ab}
.hero{border-radius:20px;padding:28px;display:flex;gap:24px;align-items:center;flex-wrap:wrap;background:var(--tint-dark)}
.mark{width:88px;height:88px;border-radius:18px;background:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 0 0 1px rgba(0,0,0,.06)}
.mark img{width:64px;height:64px;object-fit:contain}.mark span{color:#18181b;font-size:32px;font-weight:600}
h1{font-size:30px;margin:0 0 6px;font-weight:600;color:#f4f4f6}.tag{margin:0;color:#c3c8c4}
.cta{display:inline-block;margin-top:16px;background:#2f6b52;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:500}
.cta:hover{background:#38805f;text-decoration:none}
h2{font-size:15px;font-weight:600;margin:32px 0 10px;color:#f4f4f6}p{max-width:68ch;color:#c3c8c4}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:24px 0 0}
dl div{background:#15171c;border-radius:12px;padding:14px 16px;box-shadow:0 0 0 1px rgba(255,255,255,.06)}dt{font-size:12px;color:#8b928d}dd{margin:2px 0 0;font-weight:500;color:#f4f4f6}
ul.cards{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:12px}
ul.cards a{display:flex;gap:14px;align-items:center;min-width:240px;flex:1 1 240px;max-width:320px;border-radius:14px;padding:14px;color:#f4f4f6;background:var(--tint-dark);box-shadow:0 0 0 1px rgba(255,255,255,.06)}
ul.cards a:hover{transform:translateY(-1px);text-decoration:none}
ul.cards .ic{width:44px;height:44px;border-radius:12px;background:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 0 0 1px rgba(0,0,0,.06)}
ul.cards img{width:30px;height:30px;object-fit:contain}ul.cards .nm{font-weight:600;font-size:15px}ul.cards .ds{font-size:13px;color:#c3c8c4}
footer{margin-top:48px;font-size:13px;color:#8b928d}
html.light{color-scheme:light;background:#f6f5f1}html.light body{background:#f6f5f1;color:#1d2420}html.light h1,html.light h2,html.light nav a{color:#1d2420}
html.light a{color:#2f6b52}html.light .cta{color:#fff}html.light a.cta:hover{color:#fff}html.light .tag,html.light p,html.light .ds{color:#3d4a43}html.light dl div{background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.06)}html.light dt{color:#5b6862}html.light dd{color:#1d2420}
html.light ul.cards a{color:#1d2420;background:var(--tint-light)}html.light .hero{background:var(--tint-light)}html.light nav span a{color:#3d4a43}html.light footer{color:#5b6862}
`;
function head({ title, description, canonical, jsonld }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:site_name" content="GenofX"><meta property="og:type" content="website">
<meta name="twitter:card" content="summary"><script>(function(){var t=localStorage.getItem('theme');if(t==='light')document.documentElement.classList.add('light');})();</script><style>${CSS}</style>${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>` : ''}</head><body><div class="wrap">
<nav><a href="/">GenofX</a><span><a href="/marketplace/">Marketplace</a> · <a href="/pricing">Pricing</a> · <a href="/docs">Docs</a></span></nav>`;
}
const foot = `<footer>GenofX runs your apps, functions and databases from one account. <a href="/pricing">Pricing</a> · <a href="/terms">Terms</a></footer></div></body></html>`;

function appPage(app) {
  const key = keyOf(app.name);
  const hasIcon = fs.existsSync(path.join(ICONS_TO, key + '.svg'));
  const from = `$${monthly(app.default_ram_mb)}`;
  const fields = Array.isArray(app.env_schema) ? app.env_schema : [];
  const required = fields.filter((f) => f.required).length;
  const url = `${SITE}/marketplace/${app.slug}/`;
  const description = (app.tagline ? app.tagline.replace(/[.!?]+$/, '') + '. ' : '') + `Deploy ${app.name} on GenofX from ${from} a month, paid from one credit balance.`;
  const jsonld = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: app.name, description: app.description || app.tagline || app.name,
    applicationCategory: CATEGORY_LABEL[app.category] || 'Application', operatingSystem: 'Any (hosted)', url,
    ...(hasIcon ? { image: `${SITE}/app-icons/${key}.svg` } : {}),
    offers: { '@type': 'Offer', price: monthly(app.default_ram_mb), priceCurrency: 'USD', description: `From per month at ${ramLabel(app.default_ram_mb)} memory` } };
  const deploy = `${DASH}/auth/signup?returnTo=${encodeURIComponent(`/marketplace/${app.slug}?deploy=1`)}`;
  return head({ title: `${app.name} on GenofX`, description, canonical: url, jsonld }) + `
<section class="hero" style="${tintVar(app.category)}"><span class="mark">${hasIcon ? `<img src="/app-icons/${key}.svg" alt="">` : `<span style="font-size:32px;font-weight:600">${esc(app.name.slice(0, 1))}</span>`}</span>
<div><h1>${esc(app.name)}</h1><p class="tag">${esc(app.tagline || '')}</p><a class="cta" href="${esc(deploy)}">Deploy ${esc(app.name)}</a></div></section>
<dl><div><dt>From</dt><dd>${from} a month</dd></div><div><dt>Memory</dt><dd>${esc(ramLabel(app.default_ram_mb))}</dd></div><div><dt>Setup</dt><dd>${required ? `${required} setting${required === 1 ? '' : 's'} at deploy` : 'None'}</dd></div><div><dt>Category</dt><dd>${esc(CATEGORY_LABEL[app.category] || 'Other')}</dd></div></dl>
<h2>About ${esc(app.name)}</h2><p>${esc(app.description || app.tagline || '')}</p>
<p>You sign up, pick ${esc(app.name)}, and it runs on GenofX with its own HTTPS address. Memory is billed by the hour from your credit balance. Nothing is charged while it sleeps.</p>
${app.repo_url ? `<p><a href="${esc(app.repo_url)}" rel="noopener">Source</a></p>` : ''}
${foot}`;
}

function indexPage(apps) {
  const groups = new Map();
  for (const a of apps) { const c = a.category || 'other'; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(a); }
  const url = `${SITE}/marketplace/`;
  return head({ title: 'Marketplace: open-source apps on GenofX', description: `${apps.length} open-source apps you can deploy on GenofX in one step, from one credit balance.`, canonical: url,
    jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'GenofX marketplace', url, numberOfItems: apps.length } }) + `
<h1 style="font-size:30px;font-weight:600;margin:0 0 6px">Marketplace</h1><p class="tag">${apps.length} open-source apps, deployed in one step. You pay only for the memory and traffic they use.</p>
${[...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([c, list]) => `<h2>${esc(CATEGORY_LABEL[c] || c)}</h2><ul class="cards">${list.map((a) => {
  const key = keyOf(a.name); const icon = fs.existsSync(path.join(ICONS_TO, key + '.svg')) ? `<img src="/app-icons/${key}.svg" alt="">` : `<span style="font-size:18px;font-weight:600;color:#18181b">${esc(a.name.slice(0, 1))}</span>`;
  return `<li><a href="/marketplace/${esc(a.slug)}/" style="${tintVar(a.category)}"><span class="ic">${icon}</span><span><span class="nm" style="display:block">${esc(a.name)}</span><span class="ds" style="display:block">${esc(a.tagline || '')}</span></span></a></li>`; }).join('')}</ul>`).join('')}
${foot}`;
}

(async () => {
  const apps = (await loadCatalogue()).filter((a) => a && a.slug && a.name);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(ICONS_TO, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.html'), indexPage(apps));
  for (const app of apps) {
    const dir = path.join(OUT, app.slug); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), appPage(app));
    const key = keyOf(app.name); const src = path.join(ICONS_FROM, key + '.svg');
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(ICONS_TO, key + '.svg'));
  }
  console.log('wrote', apps.length, 'app pages and the index');
})().catch((e) => { console.error(e.message); process.exit(1); });
