// Page chrome shared by every public page: the phone tab bar, the unit price bar,
// the drawn office map (no third-party embed) and the one reply promise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { officeHours, replyPromise, tabBar, unitHeading, waHref } from './units-lib.mjs';
import { renderListingCard } from './rt-listing-card.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const site = JSON.parse(readFileSync(join(root, 'content/site.json'), 'utf8'));
const PROMISE = 'راسلنا واتساب ونرد عليك خلال دقائق وقت الدوام: الأحد إلى الخميس 9 ص – 5 م، والسبت 9 ص – 4 م.';

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}
const pages = walk(pub).filter((path) => path.endsWith('.html')).map((path) => [relative(pub, path).split('\\').join('/'), readFileSync(path, 'utf8')]);
const count = (html, needle) => html.split(needle).length - 1;

test('hours and the reply promise are written from site.json', () => {
  assert.equal(replyPromise(site), PROMISE);
  assert.deepEqual(officeHours(site).open.map((row) => `${row.table} ${row.time}`), ['الأحد – الخميس 9 ص – 5 م', 'السبت 9 ص – 4 م']);
  assert.deepEqual(officeHours(site).closed, ['الجمعة']);
  assert.equal(replyPromise({}), '');
});

test('every page carries exactly one bottom bar: the tab bar, or the price bar on a unit page', () => {
  assert.ok(pages.length >= 20);
  for (const [rel, html] of pages) {
    const unitPage = /^units\/[A-Z]{2,4}-\d{3,4}\/index\.html$/.test(rel);
    assert.equal(count(html, '<nav class="tabbar"'), unitPage ? 0 : 1, rel);
    assert.equal(count(html, '<aside class="unit-bar"'), unitPage ? 1 : 0, rel);
    assert.ok(html.includes('href="/assets/tabbar.css"'), rel);
    assert.equal(html.includes('id="fab"'), false, rel);
    const current = [...html.matchAll(/<a href="([^"]+)" aria-current="page">/g)].map((match) => match[1]);
    const expected = { 'index.html': ['/'], 'units/index.html': ['/units/'], 'mortgage-calculator/index.html': ['/mortgage-calculator/'] }[rel] || [];
    assert.deepEqual(current, expected, rel);
  }
  const bar = tabBar('units');
  assert.ok(bar.startsWith('<nav class="tabbar" aria-label="التنقل الرئيسي">'));
  assert.deepEqual([...bar.matchAll(/href="([^"]+)"/g)].map((match) => match[1]).filter((href) => !href.includes('icons.svg')), ['/', '/units/', '/mortgage-calculator/', '/wa/site']);
});

test('a unit page has a short heading, and its price bar carries the price and the unit WhatsApp link', () => {
  const unit = JSON.parse(readFileSync(join(root, 'content/units/RT-001.json'), 'utf8'));
  assert.equal(unitHeading(unit), 'شقة دور أرضي للبيع – حي شمال التضامن، خميس مشيط');
  assert.equal(unitHeading({ code: 'RT-099', title: 'عنوان' }), 'عنوان');
  const html = readFileSync(join(pub, 'units/RT-001/index.html'), 'utf8');
  assert.ok(html.includes('<h1 id="page-title">شقة دور أرضي للبيع – حي شمال التضامن، خميس مشيط</h1>'));
  assert.equal(html.includes('Unit RT-001'), false);
  assert.ok(html.includes('<body class="has-unit-bar">'));
  const bar = html.slice(html.indexOf('<aside class="unit-bar"'), html.indexOf('</aside>'));
  assert.ok(bar.includes('<span class="ltr">550,000</span> ر.س'));
  assert.ok(bar.includes(`href="${waHref('RT-001').replaceAll('&', '&amp;')}"`));
  assert.ok(html.includes('<p><span class="ltr">7201191119</span></p>'), 'licence number sits under its label');
  assert.equal(html.includes('<p class="ltr">'), false);
});

test('the compact card keeps the whole ad-licence block', () => {
  const unit = {
    ref: 'RT-050', status: 'available', title: 'عنوان طويل', unit_type: 'فيلا', district: 'النور', city: 'أبها',
    specs: { area_m2: 300 }, features: ['أ', 'ب', 'ج', 'د', 'هـ'], price: { amount: 900000 }, photos: ['photo-1.jpg'],
    ad_licence: { number: '7200000001', expiry: '15/04/2027' }, detailHref: '/units/RT-050/',
  };
  const company = { whatsapp: 'https://wa.me/966535330034' };
  const full = renderListingCard(unit, company);
  const compact = renderListingCard(unit, company, { compact: true });
  assert.ok(compact.includes('rt-card--compact'));
  assert.ok(compact.includes('<h3 class="rt-card-title"><a href="/units/RT-050/">فيلا · للبيع</a></h3>'));
  assert.ok(compact.includes('<li>أ</li><li>ب</li><li>ج</li><li class="rt-card-features__more"><span class="rt-num">+2</span> مزايا</li>'));
  assert.equal(compact.includes('<li>د</li>'), false);
  const legal = (html) => html.slice(html.indexOf('<div class="rt-card-legal">'));
  assert.equal(legal(compact), legal(full));
  for (const part of ['ترخيص الإعلان', '7200000001', 'ينتهي', '15/04/2027', 'المعلن: مكتب الرمال تيم العقارية', '1200048445', '0535330034', 'مرجع', 'RT-050']) assert.ok(legal(compact).includes(part), part);
  const three = renderListingCard({ ...unit, features: ['أ', 'ب', 'ج'] }, company, { compact: true });
  assert.equal(three.includes('rt-card-features__more'), false);
});

test('the office map is drawn on the page: no embed, no Google frame source, hours as in site.json', () => {
  const home = readFileSync(join(pub, 'index.html'), 'utf8');
  for (const [rel, html] of pages) {
    assert.equal(/<iframe/i.test(html), false, rel);
    assert.equal(/google\.com\/maps\/embed|output=embed/.test(html), false, rel);
    assert.equal(html.includes('المحالة'), false, rel);
  }
  const map = home.slice(home.indexOf('<!-- build:office-map -->'), home.indexOf('<!-- /build:office-map -->'));
  assert.deepEqual([...map.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((match) => match[1]), ['أبها', 'خميس مشيط']);
  assert.ok(map.includes('شارع ذو الحليفة، أبها'));
  assert.ok(map.includes('رسم توضيحي للموقع'));
  assert.ok(map.includes('<div><dt>الأحد – الخميس</dt><dd>9 ص – 5 م</dd></div><div><dt>السبت</dt><dd>9 ص – 4 م</dd></div><div><dt>الجمعة</dt><dd>مغلق</dd></div>'));
  assert.ok(map.includes(`href="${site.location_url}"`) && map.includes('افتح في خرائط جوجل'));
  assert.equal(home.includes('موقع المكتب على الخريطة'), false);
  const headers = readFileSync(join(pub, '_headers'), 'utf8');
  assert.equal(/frame-src[^;]*google/.test(headers), false);
  assert.ok(headers.includes("frame-src 'none';"));
});

test('"within minutes" is promised only inside working hours, and home offers a phone call', () => {
  for (const [rel, html] of pages) {
    assert.equal(count(html, 'خلال دقائق'), count(html, 'خلال دقائق وقت الدوام'), rel);
    assert.equal(html.includes('في أقرب وقت'), false, rel);
  }
  for (const rel of ['index.html', 'abha/index.html', 'units/index.html', 'units/RT-001/index.html', 'mortgage-calculator/index.html']) {
    const html = pages.find(([name]) => name === rel)[1];
    assert.ok(html.includes(`<p>${PROMISE}</p>`), rel);
    assert.ok(html.includes('<p>اكتب لنا على واتساب: نوع العقار، الحي، والميزانية أو بيانات التمويل.</p>'), rel);
  }
  const home = pages.find(([name]) => name === 'index.html')[1];
  const contact = home.slice(home.indexOf('<!-- build:contact -->'), home.indexOf('<!-- /build:contact -->'));
  assert.ok(contact.includes('<a class="btn btn-gold" href="/wa/site">'));
  assert.ok(contact.includes('<a class="btn btn-ghost" href="tel:+966535330034">'));
});
