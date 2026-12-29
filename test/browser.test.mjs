// Browser checks of the built site (needs Playwright; not run by Cloudflare):  node --test test/browser.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as B from '../build.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.xml': 'application/xml', '.js': 'text/javascript', '.txt': 'text/plain', '.csv': 'text/csv', '.ico': 'image/x-icon' };
// A static server that answers the way Cloudflare Pages does: /x is x.html, unknown addresses get 404.html.
function serve(dir) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p.endsWith('/')) p += 'index.html';
      let f = path.join(dir, p);
      if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { const nf = path.join(dir, '404.html'); res.writeHead(404, { 'Content-Type': TYPES['.html'] }); res.end(fs.existsSync(nf) ? fs.readFileSync(nf) : 'not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
    }).listen(0, '127.0.0.1', () => resolve({ srv, url: 'http://127.0.0.1:' + srv.address().port }));
  });
}
let browser, built, plain;
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8'));
// The site is tested with three companies marked as former members of the S&P 500, whatever data.json holds today.
const GONE = new Set(['AES', 'MOS', 'WBD']);
before(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orgel-root-')), out = fs.mkdtempSync(path.join(os.tmpdir(), 'orgel-browser-'));
  fs.cpSync(ROOT, root, { recursive: true, filter: src => !/^(dist|node_modules|\.git)(\/|$)/.test(path.relative(ROOT, src)) });
  fs.writeFileSync(path.join(root, 'data.json'), JSON.stringify(DATA.map(r => ({ fields: { ...r.fields, 'S&P 500 Member': GONE.has(r.fields.Ticker) ? 'No' : 'Yes' } })), null, 1));
  B.build({ root, out, now: new Date('2026-11-25T16:00:00Z') });
  built = await serve(out); plain = await serve(root);
  browser = await chromium.launch();
});
after(async () => { await browser.close(); built.srv.close(); plain.srv.close(); });
const rowsText = page => page.evaluate(() => [...document.querySelectorAll('#table-body tr')].map(tr => [...tr.children].map(td => td.innerText.trim()).join(' | ')));
const loaded = page => page.waitForFunction(() => document.querySelector('th[data-col="Company Name"]').classList.contains('sort-asc'));

test('built index: with scripts off the table is already there, every company linked', async () => {
  const ctx = await browser.newContext({ javaScriptEnabled: false }), page = await ctx.newPage();
  await page.goto(built.url + '/');
  assert.equal(await page.locator('#table-body tr').count(), DATA.length);
  assert.equal(await page.locator('#table-body a.company-name').count(), DATA.length);
  await ctx.close();
});
test('built index: after the page’s script has run, the table reads exactly the same and the names are still links', async () => {
  const off = await browser.newContext({ javaScriptEnabled: false }), p0 = await off.newPage();
  await p0.goto(built.url + '/'); const before = await rowsText(p0); const links0 = await p0.evaluate(() => [...document.querySelectorAll('#table-body a.company-name')].map(a => a.getAttribute('data-t') + ' ' + a.getAttribute('href'))); await off.close();
  const page = await browser.newPage(); await page.goto(built.url + '/'); await loaded(page);
  assert.deepEqual(await rowsText(page), before);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#table-body a.company-name')].map(a => a.getAttribute('data-t') + ' ' + a.getAttribute('href'))), links0);
  await page.close();
});
test('built index: nothing moves when the script takes over', async () => {
  const box = async (js) => { const c = await browser.newContext({ javaScriptEnabled: js, viewport: { width: 1280, height: 900 } }), p = await c.newPage(); await p.goto(built.url + '/'); if (js) await loaded(p);
    const r = await p.evaluate(() => [...document.querySelectorAll('#table-body tr')].slice(0, 40).map(tr => { const b = tr.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height), ...[...tr.children].map(td => Math.round(td.getBoundingClientRect().width))].join(','); })); await c.close(); return r; };
  assert.deepEqual(await box(true), await box(false));
});
test('built index: searching and sorting keep the links', async () => {
  const page = await browser.newPage(); await page.goto(built.url + '/'); await loaded(page);
  await page.fill('#search', 'google');
  const hit = await page.evaluate(() => [...document.querySelectorAll('#table-body tr')].map(tr => tr.querySelector('a.company-name') && tr.querySelector('a.company-name').getAttribute('href')));
  assert.ok(hit.length >= 1 && hit.every(h => /^\/company\/alphabet/.test(h || '')), JSON.stringify(hit));
  await page.fill('#search', ''); await page.click('th[data-col="Report Year"]');
  assert.equal(await page.locator('#table-body a.company-name').count(), DATA.length);
  await page.close();
});
test('built index: a company name opens that company’s page', async () => {
  const page = await browser.newPage(); await page.goto(built.url + '/'); await loaded(page);
  await page.click('#table-body a.company-name[data-t="MMM"]');
  await page.waitForURL('**/company/3m');
  assert.equal(await page.locator('h1').innerText(), '3M Sustainability Report');
  await page.close();
});
test('built index: if the data cannot be fetched, the table that came with the page stays', async () => {
  const page = await browser.newPage();
  await page.route('**/data.json', r => r.abort());
  await page.goto(built.url + '/'); await page.waitForTimeout(600);
  assert.equal(await page.locator('#table-body a.company-name').count(), DATA.length);
  await page.close();
});
test('plain index (no build): the table is drawn by the script, names are plain text, as today', async () => {
  const page = await browser.newPage(); await page.goto(plain.url + '/'); await loaded(page);
  assert.equal(await page.locator('#table-body tr').count(), DATA.length);
  assert.equal(await page.locator('#table-body a.company-name').count(), 0);
  assert.equal(await page.locator('#table-body span.company-name').count(), DATA.length);
  await page.close();
});
test('built pages: no page spills sideways on a phone, and an unknown address gets the not-found page', async () => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } }), page = await ctx.newPage();
  for (const p of ['/company/3m', '/company/coca-cola-company', '/company/reddit', '/new', '/sector/energy', '/company/no-such-company']) {
    const res = await page.goto(built.url + p);
    assert.equal(res.status(), /no-such|\/sector\//.test(p) ? 404 : 200, p);          // sectors have no pages of their own (Kyle, 2026-11-26); on Cloudflare the worker answers these itself
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0, 'sideways scroll on ' + p);
  }
  assert.equal(await page.locator('h1').innerText(), 'Page not found');
  await ctx.close();
});

// ---------- Kyle's changes, 2026-11-26 ----------
const SECTOR = name => DATA.filter(r => r.fields['Sector / Industry'] === name).length;
test('built index: /?sector=Energy opens the table with that sector chosen', async () => {
  const page = await browser.newPage(); await page.goto(built.url + '/?sector=Energy'); await loaded(page);
  assert.equal(await page.inputValue('#sector-filter'), 'Energy');
  assert.equal(await page.locator('#table-body tr').count(), SECTOR('Energy'));
  assert.deepEqual([...new Set(await page.evaluate(() => [...document.querySelectorAll('#table-body .sector-tag')].map(x => x.innerText.trim())))], ['Energy']);
  await page.close();
});
test('built index: the sector in the address may be in any letter case, and an unknown one shows every company', async () => {
  const page = await browser.newPage();
  await page.goto(built.url + '/?sector=information%20technology'); await loaded(page);
  assert.equal(await page.inputValue('#sector-filter'), 'Information Technology');
  assert.equal(await page.locator('#table-body tr').count(), SECTOR('Information Technology'));
  await page.goto(built.url + '/?sector=Nonsense'); await loaded(page);
  assert.equal(await page.inputValue('#sector-filter'), '');
  assert.equal(await page.locator('#table-body tr').count(), DATA.length);
  await page.close();
});
test('built index: a company name looks like a link (the site\u2019s red, underlined)', async () => {
  const page = await browser.newPage(); await page.goto(built.url + '/'); await loaded(page);
  const st = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('#table-body a.company-name')); return { color: c.color, line: c.textDecorationLine }; });
  assert.deepEqual(st, { color: 'rgb(196, 32, 44)', line: 'underline' });
  await page.close();
});
test('company page: the second button opens the index with that sector chosen', async () => {
  const page = await browser.newPage(); await page.goto(built.url + '/company/3m');
  assert.equal(await page.locator('.pg-actions a.pg-btn-line').innerText(), 'All ' + SECTOR('Industrials') + ' Industrials companies');
  await page.click('.pg-actions a.pg-btn-line'); await loaded(page);
  assert.equal(new URL(page.url()).search, '?sector=Industrials');
  assert.equal(await page.locator('#table-body tr').count(), SECTOR('Industrials'));
  await page.close();
});
test('company page: the title sits clear of the trail above it', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); await page.goto(built.url + '/company/3m');
  const gap = await page.evaluate(() => document.querySelector('.orgel-band h1').getBoundingClientRect().top - document.querySelector('.pg-crumbs').getBoundingClientRect().bottom);
  assert.ok(gap >= 20, 'gap between the trail and the title: ' + gap + 'px');
  await page.close();
});

// ---------- Kyle, 2026-11-26 (second round): no Status, no footer, New Reports linked from the index only ----------
test('built index: six columns, no Status, no status filter', async () => {
  const page = await browser.newPage(); await page.goto(built.url + '/'); await loaded(page);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#main-table thead th')].map(th => th.textContent.trim())), ['Company', 'Ticker', 'Sector', 'Report Name', 'Report Year', 'Report Link']);
  assert.equal(await page.evaluate(() => Math.max(...[...document.querySelectorAll('#table-body tr')].map(tr => tr.children.length))), 6);
  assert.equal(await page.locator('#status-filter').count(), 0);
  assert.equal(await page.locator('.status-badge').count(), 0);
  await page.fill('#search', 'active');          // used to match 500 rows through a status nobody could see
  assert.ok(await page.locator('#table-body tr').count() < 60, 'rows for "active": ' + await page.locator('#table-body tr').count());
  await page.close();
});
test('built index: New Reports sits between the sector filter and Download, looks like the other buttons, and opens the new-reports page', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); await page.goto(built.url + '/'); await loaded(page);
  assert.deepEqual(await page.evaluate(() => [...document.querySelector('.controls').children].map(el => el.id || el.getAttribute('href') || el.className)), ['search-wrap', 'sector-filter', '/new', 'download-xlsx', '/developers']);
  const look = await page.evaluate(() => { const css = el => { const c = getComputedStyle(el), r = el.getBoundingClientRect(); return [c.backgroundColor, c.color, Math.round(r.height), Math.round(r.top)].join(' '); }; return [css(document.querySelector('.controls a[href="/new"]')), css(document.querySelector('.controls a[href="/developers"]'))]; });
  assert.equal(look[0], look[1], 'same colours, height and line as Data & API');
  assert.equal(await page.locator('.controls a[href="/new"]').innerText(), 'New Reports');
  await page.click('.controls a[href="/new"]'); await page.waitForURL('**/new');
  assert.equal(await page.locator('h1').innerText(), 'New sustainability reports');
  await page.close();
});
test('built pages: no footer, and no link to the new-reports page except on the index', async () => {
  const page = await browser.newPage();
  for (const p of ['/company/3m', '/company/reddit', '/company/fair-isaac', '/new', '/company/no-such-company']) {
    await page.goto(built.url + p);
    assert.equal(await page.locator('footer').count(), 0, p);
    assert.equal(await page.locator('a[href="/new"]').count(), 0, p);
  }
  await page.goto(built.url + '/company/3m');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.pg-facts th')].map(th => th.textContent)), ['Company', 'Ticker', 'Sector', 'Latest Report', 'Report Year', 'Sustainability Page']);
  await page.close();
});

// ---------- the sign-up box on the new-reports page and on every company page (Kyle, 2026-11-26) ----------
// Every request to n8n is answered inside the test: these tests never reach the real sign-up.
const SIGNUP = 'https://website.orgel.us/webhook/reports-subscribe';
async function answerSignups(page, answer) {
  const seen = [];
  await page.route('https://website.orgel.us/**', async route => {
    const q = route.request(); seen.push({ url: q.url(), method: q.method(), body: q.postData() || '' });
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(answer) });
  });
  return seen;
}
const boxLook = page => page.evaluate(() => {
  const b = document.querySelector('.ob-alerts'), r = b.getBoundingClientRect(), c = getComputedStyle(b);
  const inner = document.querySelector('.orgel-band .ob-inner').getBoundingClientRect(), h1 = document.querySelector('.orgel-band h1').getBoundingClientRect();
  return { width: Math.round(r.width), height: Math.round(r.height), background: c.backgroundColor, border: c.borderTopWidth + ' ' + c.borderTopStyle + ' ' + c.borderTopColor, radius: c.borderTopLeftRadius,
    fromRight: Math.round(inner.right - r.right), topLessTitleTop: Math.round(r.top - h1.top), note: document.querySelector('#oa-note').innerText, button: document.querySelector('#oa-btn').innerText,
    input: [document.querySelector('#oa-email').placeholder, Math.round(document.querySelector('#oa-email').getBoundingClientRect().height)].join(' ') };
});
test('company pages and the new-reports page: the sign-up box sits on the title’s line at the right, exactly as on the index', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(built.url + '/'); await loaded(page); const index = await boxLook(page);
  assert.equal(index.note, 'New Reports in your Inbox on Mondays');
  for (const p of ['/company/3m', '/company/reddit', '/company/alphabet-class-a', '/new']) {
    await page.goto(built.url + p);
    assert.deepEqual(await boxLook(page), index, p);
    assert.equal(await page.locator('.ob-alerts').count(), 1, p);
  }
  await page.close();
});
test('on a phone the box sits under the title, as wide as on the index, and nothing spills sideways', async () => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } }), page = await ctx.newPage();
  const geo = () => page.evaluate(() => { const b = document.querySelector('.ob-alerts').getBoundingClientRect(), t = document.querySelector('.orgel-band .ob-text').getBoundingClientRect();
    return { under: b.top >= t.bottom, width: Math.round(b.width), sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
  await page.goto(built.url + '/'); const index = await geo();
  assert.equal(index.under, true);
  for (const p of ['/company/3m', '/company/international-flavors-fragrances', '/new']) { await page.goto(built.url + p); assert.deepEqual(await geo(), index, p); }
  await ctx.close();
});
test('signing up from a company page or the new-reports page sends what the index sends, and shows the green check', async () => {
  const sent = {};
  for (const p of ['/', '/company/3m', '/new']) {
    const page = await browser.newPage(), seen = await answerSignups(page, { ok: true, code: 'subscribed' });
    await page.goto(built.url + p);
    await page.fill('#oa-email', 'reader@example.com'); await page.click('#oa-btn');
    await page.waitForSelector('#oa-done:not([hidden])');
    assert.equal(await page.locator('#oa-done-b').innerText(), 'You’re now subscribed.', p);
    assert.equal(await page.locator('#oa-form').isHidden(), true, p);
    assert.equal(seen.length, 1, p); assert.equal(seen[0].url, SIGNUP); assert.equal(seen[0].method, 'POST');
    const q = new URLSearchParams(seen[0].body);
    assert.equal(q.get('email'), 'reader@example.com'); assert.equal(q.get('company'), ''); assert.ok(Number(q.get('t')) >= 0, p);
    sent[p] = [...q.keys()].join(',');
    await page.close();
  }
  assert.equal(sent['/company/3m'], sent['/']); assert.equal(sent['/new'], sent['/']);
});
test('an address already on the list is told so, and a wrong address is caught before anything is sent', async () => {
  let page = await browser.newPage(); let seen = await answerSignups(page, { ok: true, code: 'already_subscribed' });
  await page.goto(built.url + '/company/reddit'); await page.fill('#oa-email', 'reader@example.com'); await page.click('#oa-btn');
  await page.waitForSelector('#oa-done:not([hidden])');
  assert.equal(await page.locator('#oa-done-b').innerText(), 'You’re already subscribed.');
  await page.close();
  page = await browser.newPage(); seen = await answerSignups(page, { ok: true, code: 'subscribed' });
  await page.goto(built.url + '/new'); await page.fill('#oa-email', 'not-an-address'); await page.click('#oa-btn');
  assert.equal(await page.locator('#oa-note').innerText(), 'Please enter a valid email address.');
  assert.equal(seen.length, 0);
  await page.close();
});
test('the not-found page has no sign-up box', async () => {
  const page = await browser.newPage(); await page.goto(built.url + '/company/no-such-company');
  assert.equal(await page.locator('.ob-alerts').count(), 0);
  await page.close();
});
test('former members: the label stands in the table that comes with the page and in every later drawing, and the company page says so', async () => {
  const labelled = page => page.evaluate(() => [...document.querySelectorAll('#table-body tr')].filter(tr => tr.querySelector('.former')).map(tr => tr.querySelector('.ticker').innerText + ' ' + tr.querySelector('.former').innerText.replace(/\u00a0/g, ' ')));
  const all = ['AES Former S&P 500', 'MOS Former S&P 500', 'WBD Former S&P 500'];
  const off = await browser.newContext({ javaScriptEnabled: false }), p0 = await off.newPage(); await p0.goto(built.url + '/'); assert.deepEqual(await labelled(p0), all); await off.close();
  const page = await browser.newPage(); await page.goto(built.url + '/'); await loaded(page); assert.deepEqual(await labelled(page), all);
  await page.fill('#search', 'warner'); assert.deepEqual(await labelled(page), ['WBD Former S&P 500']);
  await page.fill('#search', ''); await page.click('th[data-col="Ticker"]'); assert.deepEqual((await labelled(page)).slice().sort(), all);
  const box = await page.evaluate(() => { const a = [...document.querySelectorAll('#table-body tr')].find(tr => tr.querySelector('.former')), n = a.querySelector('.company-name').getBoundingClientRect(), l = a.querySelector('.former').getBoundingClientRect(); return { gap: l.left - n.right, middle: Math.abs((l.top + l.bottom) / 2 - (n.top + n.bottom) / 2) }; });
  assert.ok(box.gap >= 4 && box.gap <= 14 && box.middle <= 3, JSON.stringify(box));      // beside the name, on its line
  await page.goto(built.url + '/company/warner-bros-discovery'); assert.match(await page.locator('.orgel-band').innerText(), /Warner Bros\. Discovery is no longer in the S&P\u00a0500\./);
  await page.goto(built.url + '/company/apple'); assert.ok(!/no longer in the S&P/.test(await page.locator('body').innerText()));
  await page.close();
});
