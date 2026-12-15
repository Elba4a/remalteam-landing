// Every WhatsApp link on the site is the counted Worker route /wa/site. No page or
// script in public/ links to wa.me directly: the number lives in worker.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_WA_ROUTE, SITE_WA_TEXT, siteWaHref, waHref, waMessage } from './listing-view.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const TEXT_MAX = 600; // SITE_TEXT_MAX in worker.js
const DIRECT = /(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp:\/\/)/i;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const unescapeHtml = (s) => s.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
const hrefs = (html) => [...html.matchAll(/\s(?:href|action|src)="([^"]*)"/g)].map((match) => unescapeHtml(match[1]));
const htmlPages = walk(pub).filter((path) => path.endsWith('.html')).map((path) => relative(pub, path));
const REQUIRED = ['index.html', 'abha/index.html', 'khamis-mushait/index.html', 'namas/index.html', 'ahad-rafidah/index.html', 'sale/index.html', 'home-finance/index.html', 'mortgage-calculator/index.html', '404.html', 'units/index.html', 'units/RT-001/index.html'];

test('the site link is the counted route and a unit link carries its message', () => {
  assert.equal(SITE_WA_TEXT, 'السلام عليكم، جيتكم من الموقع');
  assert.equal(SITE_WA_ROUTE, '/wa/site');
  assert.equal(siteWaHref(), '/wa/site');
  assert.equal(waHref('RT-001'), `/wa/site?text=${encodeURIComponent(waMessage('RT-001'))}`);
  const worker = readFileSync(join(root, 'worker.js'), 'utf8');
  assert.ok(worker.includes(`const SITE_GREETING = '${SITE_WA_TEXT}';`), 'worker.js greeting matches SITE_WA_TEXT');
  assert.ok(worker.includes(`const SITE_TEXT_MAX = ${TEXT_MAX};`));
});

test('no page links to WhatsApp directly', () => {
  for (const rel of REQUIRED) assert.ok(htmlPages.includes(rel), rel);
  for (const rel of htmlPages) {
    const html = readFileSync(join(pub, rel), 'utf8');
    for (const href of hrefs(html)) assert.equal(DIRECT.test(href), false, `${rel} direct WhatsApp link: ${href}`);
    if (REQUIRED.includes(rel)) assert.ok(html.includes(`href="${SITE_WA_ROUTE}"`), `${rel} has no ${SITE_WA_ROUTE} link`);
  }
});

test('every /wa/ link is /wa/site, alone or with a message the Worker accepts', () => {
  let unitLinks = 0;
  for (const rel of htmlPages) {
    const html = readFileSync(join(pub, rel), 'utf8');
    for (const href of hrefs(html)) {
      if (!/^(?:https?:\/\/[^/]+)?\/wa(?:\/|$)/.test(href)) continue;
      const url = new URL(href, 'https://remalteam.com');
      assert.equal(url.origin, 'https://remalteam.com', `${rel}: ${href}`);
      assert.equal(url.pathname, SITE_WA_ROUTE, `${rel}: ${href}`);
      assert.deepEqual([...url.searchParams.keys()].filter((key) => key !== 'text'), [], `${rel}: ${href}`);
      if (!url.search) continue;
      const text = url.searchParams.get('text') || '';
      const code = text.slice(`${SITE_WA_TEXT} - وحدة `.length);
      assert.equal(text, waMessage(code), `${rel}: ${href}`);
      assert.match(code, /^RT-\d{3}$/, `${rel}: ${href}`);
      assert.ok(rel === 'index.html' || rel.startsWith('units/'), `${rel} carries a unit message`);
      assert.ok(Array.from(text).length <= TEXT_MAX);
      unitLinks += 1;
    }
  }
  assert.ok(unitLinks >= 10, `unit links: ${unitLinks}`);
  const detail = readFileSync(join(pub, 'units/RT-001/index.html'), 'utf8');
  assert.ok(detail.includes(`href="${waHref('RT-001')}"`));
});

test('no script in public/ carries the number or a direct WhatsApp link', () => {
  const scripts = walk(join(pub, 'assets')).filter((path) => path.endsWith('.js') && !path.includes(`${join('assets', 'vendor')}`));
  assert.ok(scripts.some((path) => path.endsWith('mortgage-calc.js')));
  for (const path of scripts) {
    const js = readFileSync(path, 'utf8');
    assert.equal(DIRECT.test(js), false, relative(pub, path));
    assert.equal(js.includes('966535330034'), false, relative(pub, path));
  }
});

test('the mortgage calculator sends its result through /wa/site, greeting first', () => {
  const js = readFileSync(join(pub, 'assets/mortgage-calc.js'), 'utf8');
  assert.match(js, /const waBase = '\/wa\/site';/);
  assert.ok(js.includes('`${waBase}?text=${encodeURIComponent('));
  assert.ok(js.includes(SITE_WA_TEXT), 'message opens with the site greeting');
});

test('the public calculator never shows or sends a rate', () => {
  const js = readFileSync(join(pub, 'assets/mortgage-calc.js'), 'utf8');
  const html = readFileSync(join(pub, 'mortgage-calculator/index.html'), 'utf8');
  assert.match(js, /const ESTIMATED_ANNUAL_RATE = \d+(?:\.\d+)?;/);
  assert.equal(js.includes("'rate'"), false, 'no rate input is read');
  assert.equal(/النسبة:|نسبة الربح/.test(js), false, 'no rate in the message');
  assert.equal(html.includes('name="rate"'), false);
  for (const banned of ['نسبة الربح', 'عرضها عليك البنك', 'هامش الربح']) assert.equal(html.includes(banned), false, banned);
  assert.ok(html.includes('قسط تقريبي — الحسبة الدقيقة من المكتب'));
  assert.ok(html.includes('الموافقة النهائية والمبلغ يحددهما البنك'), 'disclaimer kept');
});

test('the calculator form states its limits and wires its messages', () => {
  const js = readFileSync(join(pub, 'assets/mortgage-calc.js'), 'utf8');
  const html = readFileSync(join(pub, 'mortgage-calculator/index.html'), 'utf8');
  const limits = { salary: ['1', '1000000'], debts: ['0', '1000000'], share: ['1', '100'], years: ['1', '30'] };
  for (const [name, [min, max]] of Object.entries(limits)) {
    const input = html.match(new RegExp(`<input id="calc-${name}"[^>]*>`))?.[0] ?? '';
    assert.ok(input.includes(`min="${min}"`) && input.includes(`max="${max}"`), `${name} limits`);
    assert.ok(input.includes(`calc-${name}-msg`), `${name} aria-describedby`);
    assert.ok(html.includes(`<label for="calc-${name}">`), `${name} label`);
    assert.ok(html.includes(`<small class="calc-msg" id="calc-${name}-msg" hidden></small>`), `${name} message slot`);
  }
  assert.match(html, /<div class="calc-out" aria-live="polite">/);
  assert.ok(html.includes('<p class="calc-error" id="calc-error" hidden></p>'));
  assert.ok(html.includes('id="calc-wa" href="#contact" aria-describedby="calc-wa-hint calc-error"'));
  // An empty line («جهة العمل: ») is never sent, and an invalid form cannot send.
  assert.equal(js.includes('جهة العمل'), false);
  assert.ok(js.includes(".filter(Boolean).join('\\n')"));
  assert.ok(js.includes("wa.setAttribute('aria-disabled', 'true')") && js.includes("wa.removeAttribute('href')"));
});
