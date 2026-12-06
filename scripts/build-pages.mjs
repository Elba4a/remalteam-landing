#!/usr/bin/env node
// Builds the city/service pages from content/pages/*.json into public/<slug>/index.html,
// and refreshes everything else that carries office data: the build:* blocks in
// public/index.html, 404.html, sitemap.xml and llms.txt. Office data lives only in content/site.json.
// Usage: node scripts/build-pages.mjs   (no dependencies)
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readUnitsDocument, buildUnitPages, publishedUnits, renderHomeUnits, SITE_WA_TEXT, siteWaHref } from './units-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const read = (p) => readFileSync(join(root, p), 'utf8');
const site = JSON.parse(read('content/site.json'));

// site.json must agree with the brand source of truth when this repo sits inside ~/Code/RT.
const brandPath = join(root, '../brand/design-system/company.json');
if (existsSync(brandPath)) {
  const c = JSON.parse(readFileSync(brandPath, 'utf8'));
  const pairs = [
    [c.name.ar, site.name.ar], [c.name.en, site.name.en],
    [c.commercial_registration, site.commercial_registration], [c.fal_license, site.fal_license],
    [c.whatsapp.number, site.whatsapp.number], [c.whatsapp.url, site.whatsapp.url], [c.email, site.email],
    [c.location_url, site.location_url], [c.google_business_profile_url, site.google_business_profile_url],
    [c.snapchat?.url, site.snapchat.url], [c.tiktok?.url, site.tiktok.url],
  ];
  for (const [want, got] of pairs) if (want !== undefined && want !== got) throw new Error(`content/site.json "${got}" != company.json "${want}"`);
}

const GROUPS = { city: 'المدن', service: 'الخدمات' };
const pages = readdirSync(join(root, 'content/pages')).filter((f) => f.endsWith('.json')).sort().map((f) => {
  const p = JSON.parse(read(`content/pages/${f}`));
  for (const k of ['slug', 'group', 'label', 'updated', 'title', 'description', 'h1', 'lead']) if (!p[k]) throw new Error(`${f}: missing "${k}"`);
  if (!GROUPS[p.group]) throw new Error(`${f}: group must be ${Object.keys(GROUPS).join('/')}`);
  if (!/^[a-z0-9-]+$/.test(p.slug)) throw new Error(`${f}: bad slug`);
  return p;
});
// Drafts are built for local preview only: noindex, and left out of links, sitemap and llms.txt.
const live = pages.filter((p) => !p.draft);
if (pages.some((p) => p.slug === 'units')) throw new Error('slug "units" is reserved for the listings index');
const unitsDoc = readUnitsDocument(root, pub);
for (const warning of unitsDoc.warnings) console.warn(`units: ${warning}`);
const unitsLive = publishedUnits(unitsDoc.units);
const previewDrafts = process.argv.includes('--preview-drafts');
const CITY_UNIT_SLUGS = new Set(['abha', 'khamis-mushait']);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// One prefilled link for every non-unit button, including the footer.
// Per-page wa_text is not used. Unit cards keep their own message in waHref().
const siteWa = siteWaHref(site.whatsapp.url);
const HOME_FAQ = [
  { q: 'هل حسبة التمويل ومقارنة البنوك مجانية؟', a: 'نعم. حسبة التمويل ومقارنة البنوك مجاناً لأي شخص يسأل.' },
  { q: 'هل المعاينة مجانية؟', a: 'نعم. المعاينة مجانية.' },
  { q: 'كيف أتواصل معكم؟', a: `عبر واتساب: ${site.whatsapp.url}`, href: siteWa },
];

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const url = (p) => `${site.origin}/${p ? p.slug + '/' : ''}`;
const json = (o) => JSON.stringify(o, null, 2).replace(/</g, '\\u003c');

const office = {
  '@type': 'RealEstateAgent',
  '@id': `${site.origin}/#office`,
  name: site.name.ar,
  alternateName: [site.name.en, ...(site.alternate_names || [])],
  url: url(),
  logo: `${site.origin}/assets/favicon-192.png`,
  telephone: site.whatsapp.number,
  email: site.email,
  address: { '@type': 'PostalAddress', streetAddress: site.address.street, addressLocality: site.address.locality, postalCode: site.address.postal_code, addressRegion: site.address.region, addressCountry: site.address.country },
  geo: { '@type': 'GeoCoordinates', latitude: site.geo.latitude, longitude: site.geo.longitude },
  openingHoursSpecification: site.opening_hours.map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: h.days, opens: h.opens, closes: h.closes })),
  areaServed: site.area_served,
  hasMap: site.location_url,
  sameAs: [site.google_business_profile_url, site.snapchat.url, site.tiktok.url],
  identifier: [
    { '@type': 'PropertyValue', name: 'السجل التجاري', value: site.commercial_registration },
    { '@type': 'PropertyValue', name: 'رخصة فال', value: site.fal_license },
  ],
};
const schema = (graph) => `<script type="application/ld+json">\n${json({ '@context': 'https://schema.org', '@graph': graph })}\n</script>`;

// Links to the live city/service pages, grouped; empty string while there are none.
const pageLinks = (cls) => {
  const groups = Object.entries(GROUPS).map(([g, title]) => {
    const ps = live.filter((p) => p.group === g);
    return ps.length ? `<div><h3>${title}</h3><ul>${ps.map((p) => `<li><a href="/${p.slug}/">${esc(p.label)}</a></li>`).join('')}</ul></div>` : '';
  }).join('');
  const units = `<div><h3>الوحدات</h3><ul><li><a href="/units/">الوحدات</a></li></ul></div>`;
  return `<nav class="${cls}" aria-label="صفحات الموقع">${groups}${units}</nav>`;
};

const legal = (whatsappHref) => `<div class="legal">
          <span>السجل التجاري: <b class="ltr">${site.commercial_registration}</b></span>
          <span>رخصة فال: <b class="ltr">${site.fal_license}</b></span>
          <span>واتساب: <a class="ltr" href="${whatsappHref}">${site.whatsapp.number}</a></span>
          <span>البريد: <a class="ltr" href="mailto:${site.email}">${site.email}</a></span>
          <span>سناب شات: <a class="ltr" href="${site.snapchat.url}">${site.snapchat.handle}</a></span>
          <span>تيك توك: <a class="ltr" href="${site.tiktok.url}">${site.tiktok.handle}</a></span>
          <span>© <span class="ltr">${new Date().getFullYear()}</span> ${site.name.ar}</span>
        </div>`;

// Unit-card links already carry "جيتكم من الموقع - وحدة RT-xxx". Everything else
// on a non-unit page opens with the shared greeting.
function applySiteWhatsapp(html) {
  return html.replace(/href="(https:\/\/(?:wa\.me|api\.whatsapp\.com)[^"]*)"/g, (full, href) => {
    let parsed;
    try {
      parsed = new URL(href);
    } catch {
      return full;
    }
    if (parsed.hostname !== 'wa.me' && parsed.hostname !== 'api.whatsapp.com') return full;
    const text = parsed.searchParams.get('text') || '';
    if (text.startsWith(`${SITE_WA_TEXT} - وحدة `)) return full;
    return `href="${siteWa}"`;
  });
}

const ICON_CHAT = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>';

function latestDate(dates) {
  let best = '';
  for (const date of dates) {
    if (typeof date === 'string' && ISO_DATE.test(date) && date > best) best = date;
  }
  if (!best) throw new Error('sitemap: missing lastmod');
  return best;
}

function unitPrice(unit) {
  const price = unit.price;
  return price && !price.hidden && Number.isFinite(price.amount) && price.amount > 0 ? price.amount : 0;
}

function fmtNum(n) {
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fmtDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function unitsInCity(city) {
  return unitsLive.filter((unit) => (typeof unit.city === 'string' ? unit.city.trim() : '') === city);
}

function cityUnitsSection(p) {
  if (!CITY_UNIT_SLUGS.has(p.slug)) return '';
  const matches = unitsInCity(p.label);
  const sand = (p.sections || []).length % 2 === 1;
  const priced = matches.filter((unit) => unitPrice(unit) && unit.area_m2 > 0);
  const items = matches.length
    ? `<ul class="city-units">${matches.map((unit) => {
      const label = typeof unit.title === 'string' && unit.title.trim() ? unit.title.trim() : unit.code;
      return `<li><a href="/units/${unit.code}/">${esc(label)}</a></li>`;
    }).join('')}</ul>`
    : '<p><a href="/units/">كل الوحدات</a></p>';
  const table = priced.length ? `
      <h3 id="city-prices-title">${esc(`أسعار وحداتنا المعروضة في ${p.label}`)}</h3>
      <p>الأسعار والمساحات من ترخيص الإعلان لكل وحدة. سعر المتر = السعر ÷ المساحة، مقرّب لأقرب ريال.</p>
      <div class="table-wrap"><table class="price-table" aria-labelledby="city-prices-title">
        <thead><tr><th scope="col">الوحدة</th><th scope="col">الحي</th><th scope="col">المساحة (م²)</th><th scope="col">السعر (ر.س)</th><th scope="col">سعر المتر (ر.س)</th></tr></thead>
        <tbody>
${priced.map((unit) => `          <tr><td><a href="/units/${unit.code}/">${esc(unit.code)}</a> ${esc(unit.type || '')}</td><td>${esc(unit.neighbourhood || '')}</td><td class="ltr">${fmtNum(unit.area_m2)}</td><td class="ltr">${fmtNum(unitPrice(unit))}</td><td class="ltr">${fmtNum(Math.round(unitPrice(unit) / unit.area_m2))}</td></tr>`).join('\n')}
        </tbody>
      </table></div>` : '';
  return `  <section${sand ? ' class="sand"' : ''} aria-labelledby="city-units-title">
    <div class="wrap prose">
      <div class="sec-head"><h2 id="city-units-title">${esc(`وحدات متاحة في ${p.label}`)}</h2></div>
      ${items}${table}
    </div>
  </section>
`;
}

function faqAnswerHtml(item) {
  if (!item.href) return esc(item.a);
  const href = esc(item.href);
  const text = esc(item.a);
  const shown = esc(site.whatsapp.url);
  if (text.includes(shown)) return text.replace(shown, `<a class="ltr" href="${href}">${shown}</a>`);
  return text.includes(href) ? text.replace(href, `<a class="ltr" href="${href}">${href}</a>`) : text;
}

function homeFaqSection() {
  const items = HOME_FAQ.map((item) => `      <details><summary>${esc(item.q)}</summary><p>${faqAnswerHtml(item)}</p></details>`).join('\n');
  return `  <section id="faq" class="faq" aria-labelledby="faq-title">
    <div class="wrap">
      <div class="sec-head"><h2 id="faq-title">أسئلة شائعة</h2><p class="en">FAQ</p></div>
${items}
    </div>
  </section>`;
}

function homeFaqSchema() {
  return {
    '@type': 'FAQPage',
    mainEntity: HOME_FAQ.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

function homeItemList() {
  if (!unitsLive.length) return null;
  return {
    '@type': 'ItemList',
    name: 'وحدات متاحة للبيع الآن',
    itemListElement: unitsLive.map((unit, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: typeof unit.title === 'string' && unit.title.trim() ? unit.title.trim() : unit.code,
      url: `${site.origin}/units/${unit.code}/`,
    })),
  };
}

const page = (p) => {
  const faq = p.faq?.length ? p.faq : null;
  const graph = [
    office,
    { '@type': 'WebPage', '@id': url(p), url: url(p), name: p.title, description: p.description, inLanguage: 'ar', dateModified: pageLastmod(p), isPartOf: { '@id': `${site.origin}/#site` }, about: { '@id': office['@id'] } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'الرئيسية', item: url() }, { '@type': 'ListItem', position: 2, name: p.label, item: url(p) }] },
  ];
  if (faq) graph.push({ '@type': 'FAQPage', mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
${p.draft ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${url(p)}">
<meta name="theme-color" content="#1C1D21">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/assets/favicon-48.png" type="image/png" sizes="48x48">
<link rel="icon" href="/assets/favicon-96.png" type="image/png" sizes="96x96">
<link rel="icon" href="/assets/favicon-192.png" type="image/png" sizes="192x192">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:locale" content="ar_SA">
<meta property="og:site_name" content="${esc(site.name.ar)}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${url(p)}">
<meta property="og:image" content="${site.origin}/assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Alexandria:wght@500;600&family=Barlow+Condensed:wght@500;600&family=Barlow+Semi+Condensed:wght@500;600&family=IBM+Plex+Sans+Arabic:wght@400;500;600&display=swap">
<link rel="stylesheet" href="/assets/pages.css">
${schema(graph)}
</head>
<body>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
<header class="site-head night">
  <div class="wrap">
    <a class="logo" href="/" aria-label="${esc(site.name.ar)} — الصفحة الرئيسية"><img src="/assets/logo-ivory.svg" alt="الرمال تيم العقارية" width="164" height="36"></a>
    <a class="btn btn-gold" href="${siteWa}">${ICON_CHAT}واتساب</a>
  </div>
</header>
<main id="main">
  <section class="page-hero night" aria-labelledby="page-title">
    <div class="wrap">
      <nav class="crumbs" aria-label="مسار الصفحة"><a href="/">الرئيسية</a> / <span>${esc(p.label)}</span></nav>
      ${p.kicker ? `<p class="eyebrow">${esc(p.kicker)}</p>` : ''}
      <h1 id="page-title">${esc(p.h1)}</h1>
      ${p.en ? `<p class="en en-line">${esc(p.en)}</p>` : ''}
      <p class="lead">${esc(p.lead)}</p>
      <a class="btn btn-gold" href="${siteWa}">${ICON_CHAT}تواصل عبر واتساب</a>
      <p class="updated">آخر تحديث: <time datetime="${pageLastmod(p)}">${fmtDate(pageLastmod(p))}</time></p>
    </div>
  </section>
${(p.sections || []).map((s, i) => `  <section class="${i % 2 ? 'sand' : ''}">
    <div class="wrap prose">
      <div class="sec-head"><h2>${esc(s.h2)}</h2>${s.en ? `<p class="en">${esc(s.en)}</p>` : ''}</div>
      ${s.html}
    </div>
  </section>`).join('\n')}
${cityUnitsSection(p)}${faq ? `  <section class="faq" aria-labelledby="faq-title">
    <div class="wrap prose">
      <div class="sec-head"><h2 id="faq-title">أسئلة شائعة</h2><p class="en">FAQ</p></div>
${faq.map((f) => `      <details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n')}
    </div>
  </section>` : ''}
  <section id="contact" class="contact night" aria-labelledby="contact-title">
    <div class="wrap">
      <div class="contact-grid">
        <div>
          <h2 id="contact-title">تواصل معنا</h2>
          <p class="en">Get in touch</p>
          <p>اكتب لنا على واتساب: نوع العقار، الحي، والميزانية أو بيانات التمويل. حسبة التمويل ومقارنة البنوك نرسلها لك خلال دقائق، وباقي الطلبات نرد عليها في أقرب وقت.</p>
          <a class="btn btn-gold" href="${siteWa}">${ICON_CHAT}تواصل عبر واتساب</a>
        </div>
        ${pageLinks('page-links')}
      </div>
      <footer class="site-foot">
        <img src="/assets/logo-ivory.svg" alt="الرمال تيم العقارية" width="137" height="30" loading="lazy">
        ${legal(siteWa)}
        <a href="https://calc.remalteam.com" rel="nofollow">دخول الفريق</a>
      </footer>
    </div>
  </section>
</main>
</body>
</html>
`;
};

for (const p of pages) {
  mkdirSync(join(pub, p.slug), { recursive: true });
  writeFileSync(join(pub, p.slug, 'index.html'), applySiteWhatsapp(page(p)));
}

const builtUnits = buildUnitPages({
  publicDir: pub,
  site,
  office,
  legal: legal(site.whatsapp.url),
  pageLinks: pageLinks('page-links'),
  units: unitsDoc.units,
  preview: previewDrafts,
  mediaRoot: join(root, 'content/unit-media'),
});

const homeUnits = renderHomeUnits(unitsDoc.units, { whatsapp: site.whatsapp.url });

// Home page: hand-written, except the blocks between <!-- build:NAME --> and <!-- /build:NAME -->.
const homeGraph = [
  { ...office, url: url() },
  { '@type': 'WebSite', '@id': `${site.origin}/#site`, url: url(), name: site.name.ar, inLanguage: 'ar', publisher: { '@id': office['@id'] } },
];
const itemList = homeItemList();
if (itemList) homeGraph.push(itemList);
homeGraph.push(homeFaqSchema());
const blocks = {
  schema: schema(homeGraph),
  faq: homeFaqSection(),
  'home-links': pageLinks('page-links reveal'),
  'foot-links': pageLinks('page-links'),
  legal: legal(siteWa),
  units: homeUnits.section,
  'units-cta': homeUnits.cta,
};
let home = readFileSync(join(pub, 'index.html'), 'utf8');
for (const [name, html] of Object.entries(blocks)) {
  const re = new RegExp(`(<!-- build:${name} -->)[\\s\\S]*?(<!-- /build:${name} -->)`);
  if (!re.test(home)) throw new Error(`public/index.html: missing <!-- build:${name} --> block`);
  // Replacer function, so '$' in content is never read as a replacement pattern.
  home = home.replace(re, (_, open, close) => open + (html ? `\n${html}\n` : '') + close);
}
home = applySiteWhatsapp(home);
writeFileSync(join(pub, 'index.html'), home);

// 404: self-contained (inline styles), but the office line comes from site.json like every other page.
writeFileSync(join(pub, '404.html'), `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>الصفحة غير موجودة | الرمال تيم العقارية</title><meta name="robots" content="noindex"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#1C1D21;color:#F7F4EF;font:16px/28px 'IBM Plex Sans Arabic',Tahoma,sans-serif;text-align:center;padding:16px">
<div><img src="/assets/mark-gold.svg" alt="" width="72" style="margin:0 auto 16px"><h1 style="font-size:28px;margin:0 0 8px">الصفحة غير موجودة</h1><p style="color:#B9B2A6;margin:0 0 24px">Page not found</p><a href="/" style="color:#C8A46B">العودة للرئيسية</a><p style="color:#B9B2A6;font-size:13px;margin-top:32px">السجل التجاري ${site.commercial_registration} · رخصة فال ${site.fal_license} · واتساب <a href="${siteWa}" style="color:#B9B2A6" dir="ltr">${site.whatsapp.number}</a></p></div></body></html>
`);

// One urlset at public/sitemap.xml (https://remalteam.com/sitemap.xml). Not a sitemap index.
// Published units are appended here, so a new public unit appears on the next build.
function pageLastmod(p) {
  const dates = [p.updated];
  if (CITY_UNIT_SLUGS.has(p.slug)) dates.push(...unitsInCity(p.label).map((unit) => unit.updated));
  return latestDate(dates);
}
const homeLastmod = latestDate([site.home_updated, ...unitsLive.map((unit) => unit.updated)]);
const unitsLastmod = latestDate([unitsDoc.updated, ...unitsLive.map((unit) => unit.updated)]);
const sitemapUrls = [
  `  <url><loc>${url()}</loc><lastmod>${homeLastmod}</lastmod></url>`,
  ...live.map((p) => `  <url><loc>${url(p)}</loc><lastmod>${pageLastmod(p)}</lastmod></url>`),
  `  <url><loc>${site.origin}/units/</loc><lastmod>${unitsLastmod}</lastmod></url>`,
  ...unitsLive.map((unit) => `  <url><loc>${site.origin}/units/${unit.code}/</loc><lastmod>${unit.updated}</lastmod></url>`),
];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.join('\n')}
</urlset>
`;
for (const unit of unitsLive) {
  if (!sitemap.includes(`<loc>${site.origin}/units/${unit.code}/</loc>`)) throw new Error(`sitemap missing published unit ${unit.code}`);
}
if ((sitemap.match(/<loc>/g) || []).length !== live.length + 2 + unitsLive.length) throw new Error('sitemap URL count drifted');
writeFileSync(join(pub, 'sitemap.xml'), sitemap);

const INDEX_NOTE = 'الوحدات المنشورة لدى المكتب بعد اعتماد المواصفات والسعر.';
writeFileSync(join(pub, 'llms.txt'), `# ${site.name.ar} (${site.name.en})

> ${site.summary}

- السجل التجاري: ${site.commercial_registration}
- رخصة فال: ${site.fal_license}
- واتساب: ${site.whatsapp.number} (${site.whatsapp.url})
- البريد: ${site.email}
- العنوان: ${site.address.street}، ${site.address.locality} ${site.address.postal_code}، ${site.address.region}
- الخريطة: ${site.location_url}
- سناب شات: ${site.snapchat.url}
- تيك توك: ${site.tiktok.url}

## الصفحات

- [الرئيسية](${url()}): ${site.summary}
${live.map((p) => `- [${p.label}](${url(p)}): ${p.description}\n`).join('')}
## الوحدات

- [الوحدات](${site.origin}/units/): ${INDEX_NOTE}
${unitsLive.map((u) => `- [${u.code}](${site.origin}/units/${u.code}/): ${u.seo.description}${unitPrice(u) ? ` السعر: ${fmtNum(unitPrice(u))} ر.س، المساحة: ${fmtNum(u.area_m2)} م² (من ترخيص الإعلان ${u.ad_license_number}).` : ''}\n`).join('')}`);

console.log(`built ${pages.length} page(s) (${pages.length - live.length} draft), ${builtUnits.published.length} published unit(s)${previewDrafts ? `, previewing ${builtUnits.visible.length}` : ''}, units/index.json (${builtUnits.feed.units.length}), index.html blocks, 404.html, sitemap.xml (${live.length + 2 + unitsLive.length} urls), llms.txt`);

// Retired /rent URLs are redirected in worker.js (run_worker_first skips public/_redirects).
const redirectCheck = spawnSync(process.execPath, ['--test', join(root, 'scripts/rent-redirect.test.mjs')], { stdio: 'inherit' });
if (redirectCheck.status !== 0) {
  throw new Error('rent redirect check failed');
}
