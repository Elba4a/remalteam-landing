#!/usr/bin/env node
// Builds the city/service pages from content/pages/*.json into public/<slug>/index.html,
// and refreshes everything else that carries office data: the build:* blocks in
// public/index.html, 404.html, sitemap.xml and llms.txt. Office data lives only in content/site.json.
// Usage: node scripts/build-pages.mjs   (no dependencies)
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readUnitsDocument, buildUnitPages, publishedUnits, renderHomeUnits, SITE_WA_ROUTE, SITE_WA_TEXT, siteWaHref, contactLead, officeHours, tabBar } from './units-lib.mjs';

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
// One counted link (/wa/site) for every non-unit button, including the footer.
// The Worker adds the shared greeting. Per-page wa_text is not used. Unit cards
// keep their own message in waHref().
const siteWa = siteWaHref();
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
  alternateName: site.name.en,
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

// Safety net for hand-written HTML (public/index.html, content/pages/*.json): a
// direct wa.me link becomes the counted /wa/site link. A unit message
// ("جيتكم من الموقع - وحدة RT-xxx") is kept in ?text=.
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
    if (text.startsWith(`${SITE_WA_TEXT} - وحدة `)) return `href="${SITE_WA_ROUTE}?text=${encodeURIComponent(text)}"`;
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

function unitsInCity(city) {
  return unitsLive.filter((unit) => (typeof unit.city === 'string' ? unit.city.trim() : '') === city);
}

function cityUnitsSection(p) {
  if (!CITY_UNIT_SLUGS.has(p.slug)) return '';
  const matches = unitsInCity(p.label);
  const sand = (p.sections || []).length % 2 === 1;
  const items = matches.length
    ? `<ul class="city-units">${matches.map((unit) => {
      const label = typeof unit.title === 'string' && unit.title.trim() ? unit.title.trim() : unit.code;
      return `<li><a href="/units/${unit.code}/">${esc(label)}</a></li>`;
    }).join('')}</ul>`
    : '<p><a href="/units/">كل الوحدات</a></p>';
  return `  <section${sand ? ' class="sand"' : ''} aria-labelledby="city-units-title">
    <div class="wrap prose">
      <div class="sec-head"><h2 id="city-units-title">${esc(`وحدات متاحة في ${p.label}`)}</h2></div>
      ${items}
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
    { '@type': 'WebPage', '@id': url(p), url: url(p), name: p.title, description: p.description, inLanguage: 'ar', isPartOf: { '@id': `${site.origin}/#site` }, about: { '@id': office['@id'] } },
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
<link rel="stylesheet" href="/assets/tabbar.css">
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
          ${contactLead(site)}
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
${tabBar(p.slug === 'mortgage-calculator' ? 'calc' : '')}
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
  legal: legal(siteWa),
  pageLinks: pageLinks('page-links'),
  units: unitsDoc.units,
  preview: previewDrafts,
  mediaRoot: join(root, 'content/unit-media'),
});

// Office location on the home page: a drawn schematic (no third-party embed), the address,
// the hours and one link to Google Maps. Address, hours and link come from site.json.
function officeMap() {
  const place = `${site.address.street}، ${site.address.locality}`;
  const hours = officeHours(site);
  const rows = [
    ...hours.open.map((row) => `<div><dt>${esc(row.table)}</dt><dd>${esc(row.time)}</dd></div>`),
    ...hours.closed.map((day) => `<div><dt>${esc(day)}</dt><dd>مغلق</dd></div>`),
  ].join('');
  return `      <figure class="office-map reveal">
        <svg class="office-map__draw" viewBox="0 0 358 220" role="img" aria-label="رسم توضيحي: المكتب على ${esc(site.address.street)} بين أبها وخميس مشيط">
          <g class="office-map__minor"><path d="M-10 60C60 80 110 60 150 96S250 150 368 138"/><path d="M40 230C70 170 60 120 96 70S150 20 170-10"/><path d="M190 230C200 180 188 150 176 112S210 40 250-10"/><path d="M270 230C262 170 300 120 290 60S320 20 340-10"/><path d="M-10 150C40 140 70 170 130 180S260 200 368 190"/><circle cx="72" cy="158" r="26"/><circle cx="292" cy="62" r="30"/></g>
          <path class="office-map__major" d="M72 158C110 150 140 128 176 112S250 80 292 62"/>
          <circle class="office-map__node" cx="72" cy="158" r="4"/><circle class="office-map__node" cx="292" cy="62" r="4"/>
          <text x="72" y="196" text-anchor="middle">أبها</text>
          <text x="284" y="30" text-anchor="middle">خميس مشيط</text>
          <g transform="translate(176 112)"><path class="office-map__pin" d="M0 0C-5-9-13-15-13-25A13 13 0 0 1 13-25C13-15 5-9 0 0Z"/><circle class="office-map__eye" cx="0" cy="-25" r="4.5"/></g>
        </svg>
        <figcaption class="office-map__body">
          <p class="office-map__addr"><svg aria-hidden="true"><use href="#i-pin"/></svg><span>${esc(place)}<small>${esc(site.name.ar)} · رسم توضيحي للموقع</small></span></p>
          <dl class="office-map__hours">${rows}</dl>
          <a class="btn btn-gold" href="${esc(site.location_url)}"><svg aria-hidden="true"><use href="#i-map"/></svg>افتح في خرائط جوجل</a>
        </figcaption>
      </figure>`;
}

// Home contact block: what to write, the reply promise, WhatsApp and a phone call.
const homeContact = `          ${contactLead(site)}
          <div class="contact-cta">
            <a class="btn btn-gold" href="${siteWa}"><svg aria-hidden="true"><use href="#i-chat"/></svg>تواصل عبر واتساب</a>
            <a class="btn btn-ghost" href="tel:${esc(site.whatsapp.number)}"><svg aria-hidden="true"><use href="/assets/icons.svg#phone"/></svg>اتصل بنا</a>
          </div>`;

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
  'office-map': officeMap(),
  contact: homeContact,
  tabbar: tabBar('home'),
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
writeFileSync(join(pub, '404.html'), `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>الصفحة غير موجودة | الرمال تيم العقارية</title><meta name="robots" content="noindex"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/tabbar.css">
<body style="margin:0;box-sizing:border-box;min-height:100vh;display:grid;place-items:center;background:#1C1D21;color:#F7F4EF;font:16px/28px 'IBM Plex Sans Arabic',Tahoma,sans-serif;text-align:center">
<div style="padding:16px"><img src="/assets/mark-gold.svg" alt="" width="72" style="margin:0 auto 16px"><h1 style="font-size:28px;margin:0 0 8px">الصفحة غير موجودة</h1><p style="color:#B9B2A6;margin:0 0 24px">Page not found</p><a href="/" style="color:#C8A46B">العودة للرئيسية</a><p style="color:#B9B2A6;font-size:13px;margin-top:32px">السجل التجاري ${site.commercial_registration} · رخصة فال ${site.fal_license} · واتساب <a href="${siteWa}" style="color:#B9B2A6" dir="ltr">${site.whatsapp.number}</a></p></div>${tabBar()}</body></html>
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
${unitsLive.map((u) => `- [${u.code}](${site.origin}/units/${u.code}/): ${u.seo.description}\n`).join('')}`);

console.log(`built ${pages.length} page(s) (${pages.length - live.length} draft), ${builtUnits.published.length} published unit(s)${previewDrafts ? `, previewing ${builtUnits.visible.length}` : ''}, units/index.json (${builtUnits.feed.units.length}), index.html blocks, 404.html, sitemap.xml (${live.length + 2 + unitsLive.length} urls), llms.txt`);

// Retired /rent URLs are redirected in worker.js (run_worker_first skips public/_redirects).
const redirectCheck = spawnSync(process.execPath, ['--test', join(root, 'scripts/rent-redirect.test.mjs')], { stdio: 'inherit' });
if (redirectCheck.status !== 0) {
  throw new Error('rent redirect check failed');
}
