// Tests for build.mjs - run with:  node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../build.mjs';

// ---------- names ----------
test('displayName moves a trailing "(The)" to the front', () => {
  assert.equal(B.displayName('Coca-Cola Company (The)'), 'The Coca-Cola Company');
  assert.equal(B.displayName('Hartford (The)'), 'The Hartford');
});
test('displayName moves a first name in brackets to the front', () => {
  assert.equal(B.displayName('Lilly (Eli)'), 'Eli Lilly');
});
test('displayName keeps share classes and plain names as they are', () => {
  assert.equal(B.displayName('Alphabet Inc. (Class A)'), 'Alphabet Inc. (Class A)');
  assert.equal(B.displayName('3M'), '3M');
  assert.equal(B.displayName('  Apple Inc. '), 'Apple Inc.');
});

// ---------- web addresses ----------
test('slugOf makes a lower-case address from the name', () => {
  assert.equal(B.slugOf('Apple'), 'apple');
  assert.equal(B.slugOf('3M'), '3m');
  assert.equal(B.slugOf('A. O. Smith'), 'a-o-smith');
});
test('slugOf drops "The", keeps share classes, handles & and apostrophes and accents', () => {
  assert.equal(B.slugOf('Coca-Cola Company (The)'), 'coca-cola-company');
  assert.equal(B.slugOf('Lilly (Eli)'), 'eli-lilly');
  assert.equal(B.slugOf('Fox Corporation (Class A)'), 'fox-corporation-class-a');
  assert.equal(B.slugOf('AT&T'), 'at-t');
  assert.equal(B.slugOf("Lowe's"), 'lowes');
  assert.equal(B.slugOf('Lowe’s'), 'lowes');
  assert.equal(B.slugOf('Estée Lauder Companies (The)'), 'estee-lauder-companies');
  assert.equal(B.slugOf('J.M. Smucker Company (The)'), 'j-m-smucker-company');
});
test('slugOf leaves off a legal ending such as Inc., Corp., Ltd. or plc', () => {
  assert.equal(B.slugOf('Apple Inc.'), 'apple');
  assert.equal(B.slugOf('Block, Inc.'), 'block');
  assert.equal(B.slugOf('Coherent Corp.'), 'coherent');
  assert.equal(B.slugOf('Flex Ltd.'), 'flex');
  assert.equal(B.slugOf('Aon plc'), 'aon');
  assert.equal(B.slugOf('Alphabet Inc. (Class A)'), 'alphabet-class-a');
});
test('slugOf keeps those letters when they are part of the name', () => {
  assert.equal(B.slugOf('Incyte'), 'incyte');
  assert.equal(B.slugOf('Arthur J. Gallagher & Co.'), 'arthur-j-gallagher-co');
  assert.equal(B.slugOf('Deere & Company'), 'deere-company');
  assert.equal(B.slugOf('Inc.'), 'inc');                // nothing would be left
});
test('slugOf never returns an empty address', () => {
  assert.equal(B.slugOf('***'), '');           // the caller falls back to the ticker
});
test('assignSlugs gives every company its own address, by ticker', () => {
  const rows = [{ company: 'Apple Inc.', ticker: 'AAPL' }, { company: 'News Corp (Class A)', ticker: 'NWSA' }, { company: 'News Corp (Class B)', ticker: 'NWS' }];
  const m = B.assignSlugs(rows);
  assert.equal(m.get('AAPL'), 'apple');
  assert.equal(m.get('NWSA'), 'news-corp-class-a');
  assert.equal(m.get('NWS'), 'news-corp-class-b');
});
test('assignSlugs adds the ticker when two names would share an address, the same way whatever the order', () => {
  const a = B.assignSlugs([{ company: 'Acme', ticker: 'ACM' }, { company: 'ACME!', ticker: 'ACX' }]);
  const b = B.assignSlugs([{ company: 'ACME!', ticker: 'ACX' }, { company: 'Acme', ticker: 'ACM' }]);
  assert.equal(a.get('ACM'), 'acme-acm'); assert.equal(a.get('ACX'), 'acme-acx');
  assert.deepEqual([...a.entries()].sort(), [...b.entries()].sort());
  assert.equal(new Set(a.values()).size, 2);
});
test('assignSlugs uses the ticker when the name gives no address', () => {
  assert.equal(B.assignSlugs([{ company: '***', ticker: 'BRK.B' }]).get('BRK.B'), 'brk-b');
});

// ---------- one company record ----------
test('normalize reads a data.json record the way the API does', () => {
  const r = B.normalize({ fields: { 'Company Name': ' 3M ', 'Ticker': 'MMM', 'Sector / Industry': 'Industrials', 'Report Name': '2026 Global Impact Report', 'Report Year': '2026', 'Report URL': 'https://x.example/r.pdf', 'Landing Page URL': 'https://x.example/s', 'Status': 'Active' } });
  assert.deepEqual(r, { company: '3M', ticker: 'MMM', sector: 'Industrials', reportName: '2026 Global Impact Report', reportYear: 2026, status: 'Active', reportUrl: 'https://x.example/r.pdf', landingPageUrl: 'https://x.example/s' });
});
test('normalize treats "None Published", blanks and non-links as nothing', () => {
  const r = B.normalize({ fields: { 'Company Name': 'Reddit', 'Ticker': 'RDDT', 'Sector / Industry': 'Communication Services', 'Report Name': 'None Published', 'Report Year': '', 'Report URL': 'None Published', 'Landing Page URL': 'javascript:alert(1)' } });
  assert.equal(r.reportName, null); assert.equal(r.reportYear, null); assert.equal(r.reportUrl, null); assert.equal(r.landingPageUrl, null); assert.equal(r.status, 'None');
});
test('normalize: a landing page alone still counts as Active', () => {
  const r = B.normalize({ fields: { 'Company Name': 'Vylor', 'Ticker': 'VYLR', 'Landing Page URL': 'https://v.example/esg' } });
  assert.equal(r.status, 'Active'); assert.equal(r.reportUrl, null);
});

// ---------- the index page: one table row, as the page's own script draws it ----------
const F = { 'Company Name': '3M', 'Ticker': 'MMM', 'Sector / Industry': 'Industrials', 'Report Name': '2026 Global Impact Report', 'Report Year': '2026', 'Report URL': 'https://multimedia.3m.com/r.pdf?a=1&b=2', 'Landing Page URL': 'https://www.3m.com/s', 'Status': 'Active' };
const cells = html => [...html.matchAll(/<td>([\s\S]*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
test('rowHtml: six cells with the company, ticker, sector, report, year and the View link - no status (Kyle, 2026-11-26)', () => {
  const h = B.rowHtml(F, '/company/3m');
  assert.deepEqual(cells(h), ['3M', 'MMM', 'Industrials', '2026 Global Impact Report', '2026', 'View']);
  assert.match(h, /<a class="report-link" href="https:\/\/multimedia\.3m\.com\/r\.pdf\?a=1&amp;b=2" target="_blank" rel="noopener">/);
  assert.ok(!/status/i.test(h));
});
test('rowHtml: the company name is a link to its page and carries the ticker', () => {
  assert.match(B.rowHtml(F, '/company/3m'), /<td><a class="company-name" data-t="MMM" href="\/company\/3m">3M<\/a><\/td>/);
});
test('rowHtml: without a page address the name is plain text, as before', () => {
  assert.match(B.rowHtml(F, ''), /<td><span class="company-name">3M<\/span><\/td>/);
});
test('rowHtml: falls back to the landing page, and shows a dash when there is no link at all', () => {
  const lp = B.rowHtml({ ...F, 'Report URL': 'None Published' }, '/company/3m');
  assert.match(lp, /href="https:\/\/www\.3m\.com\/s"/);
  const none = B.rowHtml({ ...F, 'Report URL': '', 'Landing Page URL': 'None Published', 'Report Name': '', 'Report Year': '' }, '/company/3m');
  assert.deepEqual(cells(none), ['3M', 'MMM', 'Industrials', '', '', '—']);
  assert.ok(!/status/i.test(lp + none));
});
test('rowHtml: text from the sheet cannot break out of the page', () => {
  const h = B.rowHtml({ ...F, 'Company Name': 'A <b>&</b> "Co"', 'Report Name': '<script>x</script>' }, '/company/a');
  assert.ok(!/<script>|<b>/.test(h));
  assert.match(h, /A &lt;b&gt;&amp;&lt;\/b&gt; &quot;Co&quot;/);
});

const INDEX_STUB = '<html><body><table id="main-table"><thead><tr><th>Company</th></tr></thead>\n    <tbody id="table-body">\n      <tr class="state-row">\n        <td colspan="7"><span class="spinner"></span> Loading reports…</td>\n      </tr>\n    </tbody>\n  </table><script>var a = 1;</script></body></html>';
test('injectRows puts the rows inside the table body and takes the "Loading" row out', () => {
  const out = B.injectRows(INDEX_STUB, '<tr><td>ROW1</td></tr><tr><td>ROW2</td></tr>');
  assert.match(out, /<tbody id="table-body">\s*<tr><td>ROW1<\/td><\/tr><tr><td>ROW2<\/td><\/tr>\s*<\/tbody>/);
  assert.ok(!/Loading reports/.test(out));
  assert.ok(out.startsWith('<html><body><table id="main-table"><thead>') && out.endsWith('</table><script>var a = 1;</script></body></html>'));
});
test('injectRows refuses a page whose table body it cannot find exactly once', () => {
  assert.throws(() => B.injectRows('<html><body>no table</body></html>', '<tr></tr>'), /table body/);
  assert.throws(() => B.injectRows(INDEX_STUB + INDEX_STUB, '<tr></tr>'), /table body/);
});
test('injectRows leaves a "$" in the rows alone', () => {
  assert.match(B.injectRows(INDEX_STUB, '<tr><td>$1 and $& and $`</td></tr>'), /<td>\$1 and \$& and \$`<\/td>/);
});

// ---------- a company's own page ----------
const ROWS = [
  { company: 'Apple Inc.', ticker: 'AAPL', sector: 'Information Technology', reportName: '2026 Environmental Progress Report', reportYear: 2026, status: 'Active', reportUrl: 'https://www.apple.com/environment/pdf/Apple_Environmental_Progress_Report_2026.pdf', landingPageUrl: 'https://www.apple.com/environment/' },
  { company: 'Coca-Cola Company (The)', ticker: 'KO', sector: 'Consumer Staples', reportName: '2025 Environmental Update', reportYear: 2025, status: 'Active', reportUrl: 'https://www.coca-colacompany.com/r.pdf', landingPageUrl: 'https://www.coca-colacompany.com/sustainability' },
  { company: 'Fair Isaac', ticker: 'FICO', sector: 'Information Technology', reportName: 'Corporate Sustainability', reportYear: null, status: 'Active', reportUrl: null, landingPageUrl: 'https://www.fico.com/en/corporate-sustainability' },
  { company: 'Reddit', ticker: 'RDDT', sector: 'Communication Services', reportName: null, reportYear: null, status: 'None', reportUrl: null, landingPageUrl: null }
];
const EVENTS = [
  { date: '2026-11-22', type: 'new-report', company: 'Apple Inc.', ticker: 'AAPL', sector: 'Information Technology', reportYear: 2026, previousYear: 2025, reportName: '2026 Environmental Progress Report', reportUrl: 'https://www.apple.com/environment/pdf/Apple_Environmental_Progress_Report_2026.pdf' },
  { date: '2026-09-10', type: 'new-report', company: 'Apple Inc.', ticker: 'AAPL', sector: 'Information Technology', reportYear: 2025, previousYear: 2024, reportName: '2025 Environmental Progress Report', reportUrl: 'https://www.apple.com/old.pdf' },
  { date: '2026-10-01', type: 'new-report', company: 'Coca-Cola Company (The)', ticker: 'KO', sector: 'Consumer Staples', reportYear: 2025, previousYear: null, reportName: '2025 Environmental Update', reportUrl: 'https://www.coca-colacompany.com/r.pdf' }
];
const CTX = B.makeContext(ROWS, EVENTS);
const text = html => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<\/?(b|a|span|strong|em)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&rsquo;/g, '’').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const ld = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const graph = html => ld(html).flatMap(j => j['@graph'] || [j]);

test('company page: the title, the address and the heading name the company', () => {
  const h = B.companyPage(ROWS[0], CTX);
  assert.match(h, /<title>Apple Inc\. \(AAPL\) Sustainability Report 2026 \| ORGEL<\/title>/);
  assert.match(h, /<link rel="canonical" href="https:\/\/reports\.orgel\.us\/company\/apple"\/>/);
  assert.match(h, /<h1>Apple Inc\. Sustainability Report<\/h1>/);      // capital S and R (Kyle, 2026-11-26)
});
test('company page: says in one plain sentence which report is the latest, and nothing more', () => {
  const lead = /<h1>[^<]*<\/h1><p>([\s\S]*?)<\/p>/.exec(B.companyPage(ROWS[0], CTX))[1];
  assert.equal(text(lead), 'The latest sustainability report from Apple Inc. (AAPL) is the 2026 Environmental Progress Report.');
});
test('company page: links straight to the report and to the sustainability page on the company’s own site', () => {
  const h = B.companyPage(ROWS[0], CTX);
  assert.match(h, /<a class="pg-btn" href="https:\/\/www\.apple\.com\/environment\/pdf\/Apple_Environmental_Progress_Report_2026\.pdf" target="_blank" rel="noopener">Open the report<\/a>/);
  assert.match(h, /href="https:\/\/www\.apple\.com\/environment\/" target="_blank" rel="noopener"/);
});
test('company page: shows ticker and sector (plain text), and no status', () => {
  const h = B.companyPage(ROWS[0], CTX);
  assert.match(h, /<th scope="row">Sector<\/th><td>Information Technology<\/td>/);
  assert.ok(text(h).includes('Ticker AAPL'));
  for (const r of ROWS) assert.ok(!/status/i.test(B.companyPage(r, CTX).split('<main')[1]), r.company);
});
test('company page: uses the ordinary name for a company filed as "(The)"', () => {
  const h = B.companyPage(ROWS[1], CTX);
  assert.match(h, /<h1>The Coca-Cola Company Sustainability Report<\/h1>/);
  assert.match(h, /href="https:\/\/reports\.orgel\.us\/company\/coca-cola-company"/);
  assert.equal(text(/<h1>[^<]*<\/h1><p>([\s\S]*?)<\/p>/.exec(h)[1]), 'The latest sustainability report from The Coca-Cola Company (KO) is the 2025 Environmental Update.');
});
test('company page: a company with a sustainability page but no report file says so and links the page', () => {
  const h = B.companyPage(ROWS[2], CTX), t = text(h);
  assert.ok(t.includes('The index has no report file for Fair Isaac (FICO).'), t.slice(0, 600));
  assert.ok(!/class="pg-btn" href=[^>]*>Open the report/.test(h));
  assert.match(h, /href="https:\/\/www\.fico\.com\/en\/corporate-sustainability" target="_blank" rel="noopener"/);
  assert.match(h, /<title>Fair Isaac \(FICO\) Sustainability Report \| ORGEL<\/title>/);
  assert.equal(text(/<h1>[^<]*<\/h1><p>([\s\S]*?)<\/p>/.exec(h)[1]), 'The index has no report file for Fair Isaac (FICO). Its sustainability page is linked below.');
  assert.match(h, /<a class="pg-btn" href="https:\/\/www\.fico\.com\/en\/corporate-sustainability" target="_blank" rel="noopener">Sustainability page<\/a>/);      // its one outside link keeps a button
});
test('company page: a company with nothing published says so and has no outside link', () => {
  const h = B.companyPage(ROWS[3], CTX), t = text(h);
  assert.equal(text(/<h1>[^<]*<\/h1><p>([\s\S]*?)<\/p>/.exec(h)[1]), 'ORGEL has not found a published sustainability report from Reddit (RDDT).');
  assert.equal((h.match(/target="_blank"/g) || []).length, 0);
});
// Google files a page that says "not found" above an empty table as an error page ("Soft 404": Search Console,
// 2026-12-03, the 13 company pages with nothing published). Kyle, 2026-12-08: keep them out of search engines.
const NOINDEX = /<meta name="robots" content="noindex"\/>/, CANONICAL = /<link rel="canonical" href="https:\/\/reports\.orgel\.us\/company\/[a-z0-9-]+"\/>/;
test('company page: with nothing published the page asks search engines not to list it', () => {
  const h = B.companyPage(ROWS[3], CTX);
  assert.match(h, NOINDEX);
  assert.ok(!/rel="canonical"/.test(h), 'a page that is not to be listed names no address to list');
  assert.ok(text(h).includes('ORGEL has not found a published sustainability report from Reddit (RDDT).'));     // the page itself is unchanged for a visitor
});
test('company page: with a report, or with only a sustainability page, the page is listed as before', () => {
  for (const r of ROWS.slice(0, 3)) {
    const h = B.companyPage(r, CTX);
    assert.ok(!/name="robots"/.test(h), r.company);
    assert.match(h, CANONICAL, r.company);
  }
});
test('company page: a report name alone, or a link that is not http(s), is still nothing published', () => {
  assert.match(B.companyPage({ ...ROWS[3], reportName: '2025 Impact Report' }, CTX), NOINDEX);
  assert.match(B.companyPage({ ...ROWS[3], reportUrl: 'javascript:alert(1)', landingPageUrl: 'ftp://files.example/r.pdf' }, CTX), NOINDEX);
});
test('company page: the day a report or a sustainability page is on the index, the page is listed again', () => {
  for (const add of [{ reportUrl: 'https://www.redditinc.com/impact-2026.pdf', reportName: '2026 Impact Report' }, { landingPageUrl: 'https://www.redditinc.com/impact' }]) {
    const h = B.companyPage({ ...ROWS[3], ...add }, CTX);
    assert.ok(!/name="robots"/.test(h), JSON.stringify(add));
    assert.match(h, /<link rel="canonical" href="https:\/\/reports\.orgel\.us\/company\/reddit"\/>/);
  }
});
test('company page: lists what changed on the index for this company, newest first', () => {
  const t = text(B.companyPage(ROWS[0], CTX));
  const a = t.indexOf('Nov 22, 2026'), b = t.indexOf('Sep 10, 2026');
  assert.ok(a > 0 && b > a, t);
  assert.ok(t.includes('2026 Environmental Progress Report added; it replaced the 2025 report.'));
  assert.ok(!text(B.companyPage(ROWS[3], CTX)).includes('Changes on the index'));
});
test('company page: the structured data says the same as the page', () => {
  const g = graph(B.companyPage(ROWS[0], CTX));
  const page = g.find(x => x['@type'] === 'WebPage'), crumbs = g.find(x => x['@type'] === 'BreadcrumbList');
  assert.equal(page.url, 'https://reports.orgel.us/company/apple');
  assert.deepEqual(page.about, { '@type': 'Corporation', name: 'Apple Inc.', tickerSymbol: 'AAPL' });
  assert.equal(page.mainEntity['@type'], 'Report');
  assert.equal(page.mainEntity.name, '2026 Environmental Progress Report');
  assert.equal(page.mainEntity.url, ROWS[0].reportUrl);
  assert.deepEqual(crumbs.itemListElement.map(x => x.name), ['Sustainability Report Index', 'Information Technology', 'Apple Inc.']);
  assert.equal(crumbs.itemListElement[1].item, 'https://reports.orgel.us/?sector=Information%20Technology');
  assert.equal(page.dateModified, '2026-11-22');
});
test('company page: no report, no Report in the structured data', () => {
  const page = graph(B.companyPage(ROWS[3], CTX)).find(x => x['@type'] === 'WebPage');
  assert.equal(page.mainEntity, undefined); assert.equal(page.dateModified, undefined);
});
test('company page: text from the sheet cannot break out of the page or of the structured data', () => {
  const evil = { ...ROWS[0], company: 'A <b>&</b> Co', reportName: 'x</script><script>alert(1)</script>' };
  const h = B.companyPage(evil, B.makeContext([evil], []));
  assert.ok(!/<script>alert/.test(h)); assert.ok(!h.includes('A <b>&</b> Co')); assert.ok(h.includes('A &lt;b&gt;&amp;&lt;/b&gt; Co'));
  assert.equal(graph(h).find(x => x['@type'] === 'WebPage').mainEntity.name, 'x</script><script>alert(1)</script>');
});
test('company page: a link that is not http(s) is never written into the page', () => {
  const h = B.companyPage({ ...ROWS[0], reportUrl: 'javascript:alert(1)', landingPageUrl: 'data:text/html,x' }, CTX);
  assert.ok(!/javascript:|data:text/.test(h));
});
// ---------- Kyle's changes to the company pages, 2026-11-26 ----------
test('company page: the rows are named Latest Report, Report Year and Sustainability Page, and Status is not one of them', () => {
  const heads = [...B.companyPage(ROWS[0], CTX).matchAll(/<th scope="row">([^<]*)<\/th>/g)].map(m => m[1]);
  assert.deepEqual(heads, ['Company', 'Ticker', 'Sector', 'Latest Report', 'Report Year', 'Sustainability Page']);
});
test('company page: the report\u2019s name is the link to the report, and there is no separate Report row', () => {
  const h = B.companyPage(ROWS[0], CTX);
  assert.match(h, /<th scope="row">Latest Report<\/th><td><a href="https:\/\/www\.apple\.com\/environment\/pdf\/Apple_Environmental_Progress_Report_2026\.pdf" target="_blank" rel="noopener">2026 Environmental Progress Report<\/a><\/td>/);
  assert.ok(!/<th scope="row">Report<\/th>/.test(h));
});
test('company page: a report name without a report file is plain text, and a company with nothing shows a dash', () => {
  assert.match(B.companyPage(ROWS[2], CTX), /<th scope="row">Latest Report<\/th><td>Corporate Sustainability<\/td>/);
  assert.match(B.companyPage(ROWS[3], CTX), /<th scope="row">Latest Report<\/th><td><span class="pg-none">\u2014<\/span><\/td>/);
});
test('company page: the second button opens the index with the company\u2019s sector chosen', () => {
  const h = B.companyPage(ROWS[0], CTX);
  assert.match(h, /<a class="pg-btn pg-btn-line" href="\/\?sector=Information%20Technology">All 2 Information Technology companies<\/a>/);
  assert.ok(!/class="pg-btn[^"]*"[^>]*>Sustainability page</.test(h), 'the sustainability page is in the table, not on a button');
  assert.match(B.companyPage(ROWS[3], CTX), /<a class="pg-btn pg-btn-line" href="\/\?sector=Communication%20Services">All 1 Communication Services company<\/a>/);
});
test('company page: no page for a sector is linked anywhere', () => {
  for (const r of ROWS) assert.ok(!B.companyPage(r, CTX).includes('/sector/'), r.company);
});
test('company page: there is no "How this page is kept right" part and no row of extra links', () => {
  for (const r of ROWS) {
    const h = B.companyPage(r, CTX), main = h.split('<main')[1].split('</main>')[0];
    assert.ok(!/kept right|does not host|recheck/i.test(text(main)), r.company);
    assert.ok(!main.includes('pg-more'), r.company);
    assert.ok(!/All \d+ companies<|New reports by email|href="\/new"|href="\/#alerts"/.test(main), r.company);
  }
});
test('built pages have no footer block (Kyle, 2026-11-26)', () => {
  for (const h of ROWS.map(r => B.companyPage(r, CTX)).concat([B.newPage(CTX), B.notFoundPage(CTX)])) {
    assert.ok(!/<footer/.test(h)); assert.ok(!h.includes('Free for any use with credit')); assert.ok(!/Data &amp; API<\/a>/.test(h));
  }
});
test('the new-reports page is linked from the index page only: not from a company page, the not-found page or itself', () => {
  for (const h of ROWS.map(r => B.companyPage(r, CTX)).concat([B.newPage(CTX), B.notFoundPage(CTX)])) assert.ok(!/<a [^>]*href="\/new"/.test(h));
  assert.match(B.notFoundPage(CTX), /<a class="pg-btn" href="\/">Open the Report Index<\/a>/);
});
test('there is no builder for sector pages any more', () => {
  assert.equal(B.sectorPage, undefined);
});
test('company page: the trail above the title reads properly as plain text', () => {
  assert.ok(text(B.companyPage(ROWS[0], CTX)).includes('Report Index \u203a Information Technology'));
  assert.match(B.companyPage(ROWS[0], CTX), /<p class="pg-crumbs"><a href="\/">Report Index<\/a> <span>\u203a<\/span> <a href="\/\?sector=Information%20Technology">Information Technology<\/a><\/p>/);
});
test('company page: carries the site header with its four links and nothing unfinished', () => {
  for (const r of ROWS) {
    const h = B.companyPage(r, CTX);
    assert.match(h, /<header class="orgel-bar">[\s\S]*<a href="https:\/\/www\.orgel\.us">Home<\/a> <a href="https:\/\/www\.orgel\.us\/blog">BLOG<\/a> <a href="\/">Report Index<\/a> <a href="https:\/\/www\.orgel\.us">Contact Us<\/a>/);
    assert.ok(text(h).includes('Home BLOG Report Index Contact Us'));
    assert.ok(!/[a-z](All \d+|New reports|Feed)\b/.test(text(h)), 'link texts run together: ' + text(h).slice(-400));
    assert.match(h, /<link rel="stylesheet" href="\/site\.css"\/>/);
    assert.ok(!/undefined|\bnull\b|NaN|\[object/.test(text(h)), r.company);
    assert.ok(h.startsWith('<!DOCTYPE html>') && h.trimEnd().endsWith('</html>'));
  }
});

// ---------- the new-reports page ----------
test('new-reports page: newest first, each with its date, company page, report and link', () => {
  const h = B.newPage(CTX), t = text(h);
  assert.match(h, /<link rel="canonical" href="https:\/\/reports\.orgel\.us\/new"\/>/);
  const a = t.indexOf('Nov 22, 2026'), b = t.indexOf('Oct 1, 2026'), c = t.lastIndexOf('Sep 10, 2026');      // the first "Sep 10" is in the count line
  assert.ok(a > 0 && b > a && c > b, t);
  assert.match(h, /<a href="\/company\/coca-cola-company">The Coca-Cola Company<\/a>/);
  assert.match(h, /href="https:\/\/www\.coca-colacompany\.com\/r\.pdf" target="_blank" rel="noopener"/);
  assert.ok(t.includes('3 reports added since Sep 10, 2026'));
});
test('new-reports page: a change for a company that is no longer in the data is shown without a link', () => {
  const ctx = B.makeContext(ROWS, [{ date: '2026-11-01', type: 'new-report', company: 'Gone Corp', ticker: 'GONE', reportYear: 2026, reportName: 'R', reportUrl: 'https://g.example/r.pdf' }]);
  const h = B.newPage(ctx);
  assert.ok(text(h).includes('Gone Corp')); assert.ok(!h.includes('/company/undefined'));
});
test('new-reports page: with no changes it says so', () => {
  assert.ok(text(B.newPage(B.makeContext(ROWS, []))).includes('No reports have been added yet.'));
});
test('new-reports page: no row of links at the bottom (Kyle, 2026-11-27); feed readers still find the feed', () => {
  for (const ctx of [CTX, B.makeContext(ROWS, [])]) {
    const h = B.newPage(ctx), main = h.split('<main')[1].split('</main>')[0];
    assert.ok(!main.includes('pg-more'));
    assert.ok(!/Get these by email|All \d+ compan/.test(text(main)), text(main).slice(-200));
    assert.ok(!/<a [^>]*href="\/(#alerts|feed\.xml)?"/.test(main));
    assert.match(h, /<link rel="alternate" type="application\/atom\+xml"[^>]* href="https:\/\/reports\.orgel\.us\/feed\.xml"\/>/);
  }
});

// ---------- sitemap, CSV, styles, the index page ----------
test('sitemap lists the index, the data page, the new-reports page and every company with something published, and no sector page', () => {
  const x = B.sitemap(CTX, '2026-11-25');
  const locs = [...x.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.deepEqual(locs.slice(0, 3), ['https://reports.orgel.us/', 'https://reports.orgel.us/developers', 'https://reports.orgel.us/new']);
  assert.deepEqual(locs.slice(3), ['https://reports.orgel.us/company/apple', 'https://reports.orgel.us/company/coca-cola-company', 'https://reports.orgel.us/company/fair-isaac']);
  assert.ok(!locs.some(l => l.includes('/sector/')) && locs.includes('https://reports.orgel.us/company/eli-lilly') === false);
  assert.ok(locs.includes('https://reports.orgel.us/company/coca-cola-company'));
  assert.equal(new Set(locs).size, locs.length);
  assert.match(x, /<loc>https:\/\/reports\.orgel\.us\/company\/apple<\/loc><lastmod>2026-11-22<\/lastmod>/);
  assert.match(x, /<loc>https:\/\/reports\.orgel\.us\/<\/loc><lastmod>2026-11-25<\/lastmod>/);
  assert.ok(x.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
});
// A page that asks not to be listed is not offered for listing either (Kyle, 2026-12-08; see the company page's tests).
test('sitemap: a company with nothing published is left out, and comes back with its first report or sustainability page', () => {
  const locsOf = rows => [...B.sitemap(B.makeContext(rows, EVENTS), '2026-12-08').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const REDDIT = 'https://reports.orgel.us/company/reddit';
  assert.ok(!locsOf(ROWS).includes(REDDIT));
  assert.ok(locsOf(ROWS.map(r => r.ticker === 'RDDT' ? { ...r, landingPageUrl: 'https://www.redditinc.com/impact' } : r)).includes(REDDIT));
  assert.ok(locsOf(ROWS.map(r => r.ticker === 'RDDT' ? { ...r, reportUrl: 'https://www.redditinc.com/impact-2026.pdf' } : r)).includes(REDDIT));
  assert.ok(!locsOf(ROWS.map(r => r.ticker === 'RDDT' ? { ...r, reportName: '2025 Impact Report' } : r)).includes(REDDIT));      // a name without a link is still nothing
  assert.equal(locsOf(ROWS.map(r => ({ ...r, reportUrl: null, landingPageUrl: null }))).length, 3);                              // the three fixed pages are always there
});
// Bing (2025-07-31): lastmod "should reflect the true last modification time of the page content".
// The index's rows change only when SR13 publishes new data, and SR13 writes meta.json only then.
test('sitemap: the index is dated by its last data change, not by the day of the build', () => {
  const x = B.sitemap({ ...CTX, dataUpdated: '2026-11-22' }, '2026-11-27');
  assert.match(x, /<loc>https:\/\/reports\.orgel\.us\/<\/loc><lastmod>2026-11-22<\/lastmod>/);
  assert.ok(!x.includes('2026-11-27'));
});
test('csv has the API’s columns, one line per company, quoted where needed', () => {
  const c = B.csv([ROWS[0], { ...ROWS[3], company: 'Block, Inc.', reportName: 'He said "hi"' }]);
  const lines = c.trimEnd().split('\n');
  assert.equal(lines[0], 'Company,Ticker,Sector,Report Name,Report Year,Status,Report URL,Landing Page URL');
  assert.equal(lines[1], 'Apple Inc.,AAPL,Information Technology,2026 Environmental Progress Report,2026,Active,https://www.apple.com/environment/pdf/Apple_Environmental_Progress_Report_2026.pdf,https://www.apple.com/environment/');
  assert.equal(lines[2], '"Block, Inc.",RDDT,Communication Services,"He said ""hi""",,None,,');
  assert.equal(lines.length, 3); assert.ok(c.charCodeAt(0) !== 0xFEFF);
});
test('csv never lets a cell start a spreadsheet formula', () => {
  assert.match(B.csv([{ ...ROWS[0], reportName: '=HYPERLINK("x")' }]), /,"'=HYPERLINK\(""x""\)",/);
});
const INDEX_FULL = '<html><head><style>\n  body { color: red; }\n</style><style>.second{}</style></head><body><table id="main-table">\n    <tbody id="table-body">\n      <tr class="state-row"><td colspan="7">Loading reports…</td></tr>\n    </tbody>\n  </table></body></html>';
test('siteCss is the index page’s own first style block followed by the pages’ rules', () => {
  const c = B.siteCss(INDEX_FULL, '.pg-main { margin: 0; }');
  assert.ok(c.includes('body { color: red; }')); assert.ok(c.trimEnd().endsWith('.pg-main { margin: 0; }'));
  assert.ok(c.indexOf('body { color: red; }') < c.indexOf('.pg-main')); assert.ok(!c.includes('.second')); assert.ok(!/<\/?style/.test(c));
});
test('indexPage writes one row per record into the table, by company name as the page sorts them, each linked to its page', () => {
  const recs = [
    { fields: { 'Company Name': 'Reddit', 'Ticker': 'RDDT', 'Sector / Industry': 'Communication Services', 'Report Name': 'None Published', 'Report Year': '', 'Report URL': 'None Published', 'Landing Page URL': 'None Published' } },
    { fields: { 'Company Name': 'apple Inc.', 'Ticker': 'AAPL', 'Sector / Industry': 'Information Technology', 'Report Name': 'R', 'Report Year': '2026', 'Report URL': 'https://a.example/r.pdf', 'Landing Page URL': 'https://a.example/' } },
    { fields: { 'Company Name': 'Coca-Cola Company (The)', 'Ticker': 'KO', 'Sector / Industry': 'Consumer Staples', 'Report Name': 'U', 'Report Year': '2025', 'Report URL': 'https://k.example/r.pdf', 'Landing Page URL': '' } }
  ];
  const ctx = B.makeContext(recs.map(B.normalize), []);
  const h = B.indexPage(INDEX_FULL, recs, ctx);
  const names = [...h.matchAll(/class="company-name" data-t="([^"]+)" href="([^"]+)">([^<]+)</g)].map(m => m.slice(1).join('|'));
  assert.deepEqual(names, ['AAPL|/company/apple|apple Inc.', 'KO|/company/coca-cola-company|Coca-Cola Company (The)', 'RDDT|/company/reddit|Reddit']);
  assert.equal((h.match(/<tr>/g) || []).length, 3); assert.ok(!/Loading reports/.test(h));
  assert.ok(text(h).includes('None Published'));        // the cell shows what the page's script would show
});

// ---------- the whole build, on this repository ----------
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = name => fs.mkdtempSync(path.join(os.tmpdir(), 'orgel-' + name + '-'));
const walk = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')]);
const NOT_PUBLISHED = /^(\.|dist\/|test\/|node_modules\/|build\.mjs$|pages\.css$|README\.md$|summaries\.json$)/;
let OUT = null, SUMMARY = null;
const built = () => { if (!OUT) { OUT = tmp('dist'); SUMMARY = B.build({ root: ROOT, out: OUT, now: new Date('2026-11-25T16:00:00Z') }); } return OUT; };
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8'));
// the companies the index has neither a report nor a sustainability page for
const EMPTY = DATA.map(B.normalize).filter(r => !r.reportUrl && !r.landingPageUrl);

test('build: reports a good build and how much it made', () => {
  built();
  assert.equal(SUMMARY.ok, true, JSON.stringify(SUMMARY));
  assert.equal(SUMMARY.companies, DATA.length); assert.equal(SUMMARY.companyPages, DATA.length); assert.equal('sectorPages' in SUMMARY, false); assert.deepEqual(SUMMARY.problems, []);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(OUT, 'build.json'), 'utf8')), SUMMARY);
});
test('build: every published file of the repository is in the output, unchanged', () => {
  const out = built(), GENERATED = new Set(['index.html', 'sitemap.xml']);
  const src = walk(ROOT).filter(f => !NOT_PUBLISHED.test(f));
  assert.ok(src.includes('_worker.js') && src.includes('ticker.html') && src.includes('data.json') && src.includes('developers.html') && src.includes('logo.png'));
  for (const f of src) {
    assert.ok(fs.existsSync(path.join(out, f)), 'missing in the output: ' + f);
    if (!GENERATED.has(f)) assert.ok(fs.readFileSync(path.join(ROOT, f)).equals(fs.readFileSync(path.join(out, f))), 'changed by the build: ' + f);
  }
});
test('build: nothing that is only for building is published', () => {
  const files = walk(built());
  for (const f of files) assert.ok(!/^(build\.mjs|pages\.css|README\.md|summaries\.json|test\/|\.git)/.test(f), f);
});
test('build: the sitemap dates the index with meta.json’s last update', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'meta.json'), 'utf8')), day = String(meta.updatedAt).slice(0, 10);
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(fs.readFileSync(path.join(built(), 'sitemap.xml'), 'utf8').includes('<loc>https://reports.orgel.us/</loc><lastmod>' + day + '</lastmod>'));
});
test('build: the IndexNow key file is published at the site root and holds exactly its own name', () => {
  const keys = fs.readdirSync(ROOT).filter(f => /^[0-9a-f]{32}\.txt$/.test(f));
  assert.equal(keys.length, 1, 'exactly one IndexNow key file at the repository root');
  assert.equal(fs.readFileSync(path.join(built(), keys[0]), 'utf8'), keys[0].slice(0, -4));
});
test('build: one page per company, the new-reports page, sitemap, csv and styles, and no sector pages', () => {
  const out = built(), files = walk(out);
  assert.equal(files.filter(f => /^company\/[a-z0-9-]+\.html$/.test(f)).length, DATA.length);
  assert.equal(files.filter(f => /^sector\//.test(f)).length, 0);
  for (const f of ['new.html', 'sitemap.xml', 'data.csv', 'site.css', 'build.json', '404.html', 'llms.txt', 'index.html']) assert.ok(files.includes(f), f);
  assert.equal(fs.readFileSync(path.join(out, 'data.csv'), 'utf8').trimEnd().split('\n').length, DATA.length + 1);
  assert.equal((fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8').match(/<loc>/g) || []).length, 3 + DATA.length - EMPTY.length);
  assert.ok(fs.readFileSync(path.join(out, 'site.css'), 'utf8').includes('.pg-main'));
});
test('build: the index page has every company in the table, linked, and keeps its own script', () => {
  const h = fs.readFileSync(path.join(built(), 'index.html'), 'utf8'), src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const body = /<tbody id="table-body">([\s\S]*?)<\/tbody>/.exec(h)[1];
  assert.equal((body.match(/<tr>/g) || []).length, DATA.length);
  assert.equal((body.match(/<a class="company-name" data-t="[^"]+" href="\/company\/[a-z0-9-]+">/g) || []).length, DATA.length);
  assert.ok(!/Loading reports/.test(h));
  for (const name of ['3M', 'Apple Inc.', 'Microsoft', 'Walmart', 'Zoetis']) assert.ok(body.includes('>' + name + '</a>'), name);
  assert.equal(h.replace(/<tbody id="table-body">[\s\S]*?<\/tbody>/, ''), src.replace(/<tbody id="table-body">[\s\S]*?<\/tbody>/, ''));    // nothing else touched
});
test('build: every link inside the site leads to a file that exists', () => {
  const out = built(), files = new Set(walk(out));
  const exists = href => { const p = href.replace(/[#?].*$/, ''); if (p === '/' || p === '') return files.has('index.html'); const f = p.replace(/^\//, ''); return files.has(f) || files.has(f + '.html'); };
  let checked = 0;
  for (const f of [...files].filter(f => f.endsWith('.html') && !['ticker.html', 'hold.html'].includes(f))) {
    const h = fs.readFileSync(path.join(out, f), 'utf8');
    for (const m of h.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      if (/^\/(api|relay)(\/|$)/.test(m[1])) continue;            // answered by _worker.js, not by a file
      checked++; assert.ok(exists(m[1]), f + ' links to ' + m[1]);
    }
  }
  assert.ok(checked > DATA.length * 8, 'links checked: ' + checked);
});
test('build: every built page is whole, says nothing unfinished, and its structured data can be read', () => {
  const out = built();
  for (const f of walk(out).filter(f => /^company\//.test(f) || f === 'new.html' || f === '404.html')) {
    const h = fs.readFileSync(path.join(out, f), 'utf8');
    assert.ok(h.startsWith('<!DOCTYPE html>') && h.trimEnd().endsWith('</html>'), f);
    assert.ok(!/undefined|\bnull\b|NaN|\[object/.test(text(h)), f + ': ' + (text(h).match(/.{40}(undefined|\bnull\b|NaN|\[object).{40}/) || [''])[0]);
    assert.equal((h.match(/<h1>/g) || []).length, 1, f);
    if (f !== '404.html') { assert.ok(ld(h).length >= 1, f); assert.ok(/<link rel="canonical" href="https:\/\/reports\.orgel\.us\/[^"]*"\/>/.test(h) !== /<meta name="robots" content="noindex"\/>/.test(h), f + ': an address to list, or the request not to list it - one of the two'); }
  }
});
test('build: each company page says what the index says about that company', () => {
  const out = built(), rows = DATA.map(B.normalize), ctx = B.makeContext(rows, []);
  for (const r of rows) {
    const h = fs.readFileSync(path.join(out, 'company', ctx.slugs.get(r.ticker) + '.html'), 'utf8'), t = text(h);
    assert.ok(t.includes(B.displayName(r.company)), r.company);
    if (r.reportName) assert.ok(h.includes(B.esc(r.reportName)), r.company + ': report name');
    if (r.reportUrl) assert.ok(h.includes('href="' + B.esc(r.reportUrl) + '"'), r.company + ': report link');
    if (r.landingPageUrl) assert.ok(h.includes('href="' + B.esc(r.landingPageUrl) + '"'), r.company + ': landing link');
    assert.ok(!/\bStatus\b/.test(t), r.company + ': no status on the page');
  }
});
test('build: the pages of companies with nothing published are not offered to search engines; every other company page is', () => {
  const out = built(), rows = DATA.map(B.normalize), ctx = B.makeContext(rows, []);
  const sm = new Set([...fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]));
  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.ok(EMPTY.length >= 1 && EMPTY.length < 60, 'companies with nothing published in data.json: ' + EMPTY.length);      // the check below has something to check
  let listed = 0, unlisted = 0;
  for (const r of rows) {
    const slug = ctx.slugs.get(r.ticker), url = 'https://reports.orgel.us/company/' + slug;
    const h = fs.readFileSync(path.join(out, 'company', slug + '.html'), 'utf8');       // the page is always built
    assert.ok(index.includes('href="/company/' + slug + '"'), r.company + ': still linked from the index');
    if (r.reportUrl || r.landingPageUrl) {
      listed++;
      assert.ok(sm.has(url), r.company + ': in the sitemap');
      assert.ok(!/name="robots"/.test(h), r.company + ': no noindex');
      assert.ok(h.includes('<link rel="canonical" href="' + url + '"/>'), r.company + ': canonical');
    } else {
      unlisted++;
      assert.ok(!sm.has(url), r.company + ': not in the sitemap');
      assert.match(h, /<meta name="robots" content="noindex"\/>/, r.company);
      assert.ok(text(h).includes('ORGEL has not found a published sustainability report from'), r.company);
    }
  }
  assert.equal(unlisted, EMPTY.length); assert.equal(listed + unlisted, DATA.length); assert.equal(sm.size, 3 + listed);
});
test('build: the 404 page is a real "not found" page with a way back', () => {
  const h = fs.readFileSync(path.join(built(), '404.html'), 'utf8');
  assert.match(h, /<meta name="robots" content="noindex"\/>/); assert.match(h, /<a[^>]* href="\/"/); assert.ok(text(h).includes('Page not found'));
});
test('build: a second build clears what the first one left', () => {
  const out = tmp('twice');
  fs.mkdirSync(path.join(out, 'company'), { recursive: true }); fs.writeFileSync(path.join(out, 'company', 'gone-company.html'), 'old');
  B.build({ root: ROOT, out, now: new Date('2026-11-25T16:00:00Z') });
  assert.ok(!fs.existsSync(path.join(out, 'company', 'gone-company.html')));
});
test('build: if the data cannot be read, the site is still published as it is in the repository, and the build says what went wrong', () => {
  const root = tmp('broken'), out = tmp('broken-out');
  for (const f of ['index.html', 'developers.html', '_worker.js', '_routes.json', 'logo.png', 'changes.json', 'pages.css', 'llms.txt', '404.html']) if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  fs.writeFileSync(path.join(root, 'data.json'), '{ not json');
  const s = B.build({ root, out, now: new Date('2026-11-25T16:00:00Z') });
  assert.equal(s.ok, false); assert.match(s.problems.join(' '), /data\.json/);
  assert.ok(fs.readFileSync(path.join(root, 'index.html')).equals(fs.readFileSync(path.join(out, 'index.html'))));       // the page as written by hand: its script still draws the table
  assert.ok(fs.existsSync(path.join(out, '_worker.js')) && fs.existsSync(path.join(out, 'data.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'build.json'), 'utf8')).ok, false);
  assert.ok(!fs.existsSync(path.join(out, 'company')));
});
test('build: a record without a company name is left out, as the API leaves it out', () => {
  const root = tmp('no-name'), out = tmp('no-name-out');
  for (const f of ['index.html', 'pages.css', 'changes.json']) fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  fs.writeFileSync(path.join(root, 'data.json'), JSON.stringify(DATA.slice(0, 3).concat([{ fields: { 'Company Name': '', 'Ticker': 'NONAME' } }])));
  const s = B.build({ root, out, now: new Date('2026-11-25T16:00:00Z') });
  assert.equal(s.ok, true); assert.equal(s.companies, 3); assert.equal(s.companyPages, 3);
  const tbody = /<tbody id="table-body">([\s\S]*?)<\/tbody>/.exec(fs.readFileSync(path.join(out, 'index.html'), 'utf8'))[1];
  assert.equal((tbody.match(/data-t="/g) || []).length, 3); assert.ok(!tbody.includes('NONAME'));
});

// ---------- terms: credit is required (Kyle, 2026-11-25) ----------
test('terms: the data page says credit is required, names the licence, and its structured data points to it', () => {
  const h = fs.readFileSync(path.join(ROOT, 'developers.html'), 'utf8'), t = text(h);
  assert.ok(!/appreciated/i.test(h));
  assert.ok(t.includes('Creative Commons Attribution 4.0'), 'licence named');
  assert.ok(t.includes('Credit is required'), 'credit required');
  assert.ok(t.includes('Source: ORGEL Sustainability Report Index, reports.orgel.us'));
  assert.match(h, /href="https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/"/);
  assert.equal(ld(h).find(x => x['@type'] === 'Dataset').license, 'https://creativecommons.org/licenses/by/4.0/');
});
// ---------- the dataset's DOI on Zenodo (Kyle approved publishing it, 2026-11-27) ----------
test('data page: the dataset markup carries the Zenodo DOI and names its copies on Zenodo, Hugging Face and Kaggle', () => {
  const d = ld(fs.readFileSync(path.join(ROOT, 'developers.html'), 'utf8')).find(x => x['@type'] === 'Dataset');
  const ids = [].concat(d.identifier);
  assert.equal(ids[0], 'https://doi.org/10.5281/zenodo.24602352', 'the DOI that always points to the newest version comes first');
  assert.ok(ids.includes('https://reports.orgel.us/developers'), 'the old identifier is kept');
  assert.deepEqual([].concat(d.sameAs), [
    'https://doi.org/10.5281/zenodo.24602352',
    'https://huggingface.co/datasets/kyleorgel/sp500-sustainability-report-index',
    'https://www.kaggle.com/datasets/kyleorgel/s-and-p-500-sustainability-report-index-orgel',
  ]);
});
test('terms: the data page and the summary file give the DOI to cite in papers (Kyle, 2026-11-27)', () => {
  const LINE = 'To cite it in a paper: https://doi.org/10.5281/zenodo.24602352';
  const terms = /<h2 id="terms">[\s\S]*?<\/main>/.exec(fs.readFileSync(path.join(ROOT, 'developers.html'), 'utf8'))[0];
  assert.ok(text(terms).includes(LINE), 'the line is in the Terms section');
  assert.match(terms, /<a href="https:\/\/doi\.org\/10\.5281\/zenodo\.24602352">/, 'the DOI is a link');
  const l = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');
  assert.ok(/## Terms\n([\s\S]*?)(?=\n## )/.exec(l)[1].includes(LINE), 'the same line under Terms in llms.txt');
});
test('terms: the summary file says the same as the data page', () => {
  const out = built();
  const l = fs.readFileSync(path.join(out, 'llms.txt'), 'utf8');
  assert.ok(!/appreciated/i.test(l)); assert.ok(l.includes('CC BY 4.0') && l.includes('Credit is required'));
});

// ---------- the change log's other kind of entry: a company added to the index ----------
const ADDED = [
  { date: '2026-11-20', type: 'company-added', company: 'Reddit', ticker: 'RDDT', sector: 'Communication Services', reportYear: null, previousYear: null, reportName: '', reportUrl: '' },
  { date: '2026-11-21', type: 'new-report', company: 'Apple Inc.', ticker: 'AAPL', sector: 'Information Technology', reportYear: 2026, previousYear: 2025, reportName: '2026 Environmental Progress Report', reportUrl: 'https://www.apple.com/r.pdf' }
];
test('new-reports page: a company joining the index is not listed as a report', () => {
  const t = text(B.newPage(B.makeContext(ROWS, ADDED)));
  assert.ok(!t.includes('Reddit'), t); assert.ok(t.includes('1 report added since Nov 21, 2026'));
});
test('company page: says when the company was added to the index', () => {
  const t = text(B.companyPage(ROWS[3], B.makeContext(ROWS, ADDED)));
  assert.ok(t.includes('Changes on the index'));
  assert.ok(t.includes('Nov 20, 2026 Added to the index when the company joined the S&P 500.'), t);
  assert.ok(!t.includes('first report listed')); assert.ok(!/\breport added\b/.test(t));
});

// ---------- the old sector addresses (2026-11-26) ----------
// The sector pages were live for a few hours on 2026-11-25 and Kyle had them removed. Cloudflare
// Pages keeps a page it has served answering for up to a week after a deploy removes it, so the
// worker answers every /sector address itself, first: not found. Nothing is forwarded.
test('old sector addresses: none is forwarded anywhere', () => {
  const lines = fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  assert.equal(lines.filter(l => /sector/i.test(l)).length, 0, JSON.stringify(lines));
  assert.ok(lines.some(l => /^\/subscribe\s+\/\s+301$/.test(l)), 'the older /subscribe rule is still there');
});
test('old sector addresses: the worker is given them', () => {
  const routes = JSON.parse(fs.readFileSync(path.join(ROOT, '_routes.json'), 'utf8'));
  assert.ok(routes.include.includes('/sector') && routes.include.includes('/sector/*'), JSON.stringify(routes.include));
  for (const p of ['/api', '/api/*', '/feed.xml', '/relay', '/relay/*']) assert.ok(routes.include.includes(p), p);
});
test('old sector addresses: the worker answers "not found" without ever asking for the kept page', async () => {
  const W = (await import('../_worker.js')).default;
  for (const p of ['/sector/industrials', '/sector/industrials/', '/sector/energy', '/sector', '/sector/', '/sector/a/b', '/sector/industrials.html']) {
    const asked = [];
    const env = { ASSETS: { fetch: async req => { asked.push(new URL(req.url).pathname); return new Response('<h1>Page not found</h1>', { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }); } } };
    const r = await W.fetch(new Request('https://reports.orgel.us' + p + '?x=1'), env, { waitUntil() {} });
    assert.equal(r.status, 404, p); assert.ok((await r.text()).includes('Page not found'), p);
    assert.equal(asked.length, 1, p); assert.ok(!/^\/sector/.test(asked[0]), p + ' asked the site for ' + asked[0]);
  }
});
test('the worker still hands every other page address to the site untouched', async () => {
  const W = (await import('../_worker.js')).default;
  for (const p of ['/', '/company/3m', '/new', '/sectors', '/sector-x']) {
    const asked = [];
    const env = { ASSETS: { fetch: async req => { asked.push(new URL(req.url).pathname); return new Response('ok'); } } };
    const r = await W.fetch(new Request('https://reports.orgel.us' + p), env, { waitUntil() {} });
    assert.equal(r.status, 200, p); assert.deepEqual(asked, [p]);
  }
});
// A company's address comes from its name, so a new name in the index gives a new address (PYPL became PayPal on 2026-12-28).
// Cloudflare Pages forwards before it looks for a page, so a forward from an address that is still in use would hide that page.
test('renamed companies: the old address leads to the page under the new name', () => {
  const rules = fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').split('\n').map(l => l.trim().split(/\s+/)).filter(l => /^\/company\//.test(l[0]));
  assert.deepEqual(rules.find(l => l[0] === '/company/pypl'), ['/company/pypl', '/company/paypal', '301']);
  const pages = new Set([...B.assignSlugs(JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8')).map(B.normalize)).values()].map(x => '/company/' + x));
  for (const [from, to] of rules) { assert.ok(pages.has(to), to + ' is a page'); assert.ok(!pages.has(from), from + ' is no longer a page'); }
});
test('build: the redirects file is published as it is', () => {
  assert.ok(fs.readFileSync(path.join(ROOT, '_redirects')).equals(fs.readFileSync(path.join(built(), '_redirects'))));
});

// ---------- the index page without Status, with the New Reports link (Kyle, 2026-11-26) ----------
const INDEX_SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
test('index page: nothing about status is left in it - no column, no filter, no Excel column', () => {
  assert.ok(!/status/i.test(INDEX_SRC), (INDEX_SRC.match(/.{60}status.{40}/i) || [''])[0]);
  assert.ok(!/colspan="7"/.test(INDEX_SRC)); assert.equal((INDEX_SRC.match(/colspan="6"/g) || []).length, 3);
  assert.deepEqual([...INDEX_SRC.matchAll(/<th(?: data-col="[^"]*")?>([^<]+)/g)].map(m => m[1]), ['Company', 'Ticker', 'Sector', 'Report Name', 'Report Year', 'Report Link']);
  assert.deepEqual([...INDEX_SRC.matchAll(/\{ header: '([^']+)'/g)].map(m => m[1]), ['Company', 'Ticker', 'Sector', 'Report Name', 'Report Year', 'Report URL', 'Landing Page URL']);
});
test('index page: a New Reports link sits where the status filter was, between the sector filter and Download', () => {
  const link = INDEX_SRC.search(/<a class="data-btn" href="\/new"[^>]*>[\s\S]{0,600}?<span>New Reports<\/span>/);
  assert.ok(link > 0, 'the link is there');
  assert.ok(INDEX_SRC.indexOf('id="sector-filter"') < link && link < INDEX_SRC.indexOf('id="download-xlsx"'));
  assert.equal((INDEX_SRC.match(/href="\/new"/g) || []).length, 1);
});
test('the data keeps its Status column: the CSV file and the API are unchanged', () => {
  assert.ok(B.csv([ROWS[0]]).startsWith('Company,Ticker,Sector,Report Name,Report Year,Status,Report URL,Landing Page URL\n'));
  assert.match(fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8'), /\['status', 'Status'\]/);
  assert.equal(B.normalize(DATA[0]).status === 'Active' || B.normalize(DATA[0]).status === 'None', true);
});

// ---------- the sign-up box on the new-reports page and on every company page (Kyle, 2026-11-26) ----------
// "on the new reports page and each company page I want a subscribe box just like the one on the report
// index page. they should be able to subscribe to the index email updates from any of these pages."
// The box and its script are copied out of index.html at every build, so they cannot differ from the index's.
// Read when a test asks for it, so a missing signupBox fails each test on its own instead of the whole file.
const boxOf = (() => { let v; return () => (v = v || B.signupBox(INDEX_SRC)); })();
const BOX = new Proxy({}, { get: (o, k) => boxOf()[k] });
const ctxBox = () => Object.assign(B.makeContext(ROWS, EVENTS), { signup: boxOf() });
const bandOf = h => h.split('<section class="orgel-band">')[1].split('</section>')[0];
test('signupBox takes the sign-up box and its script out of index.html exactly as they are there', () => {
  assert.ok(BOX.box.startsWith('<div class="ob-alerts" id="alerts"'), BOX.box.slice(0, 80));
  assert.ok(BOX.box.endsWith('</div>'));
  assert.ok(INDEX_SRC.includes(BOX.box) && INDEX_SRC.includes(BOX.script));
  assert.equal((BOX.box.match(/<div\b/g) || []).length, (BOX.box.match(/<\/div>/g) || []).length, 'the box is whole');
  assert.ok(BOX.box.includes('<p class="oa-note" id="oa-note">New Reports in your Inbox on Mondays</p>'));
  assert.ok(BOX.box.includes('<button id="oa-btn" type="submit">Subscribe</button>'));
  assert.ok(BOX.box.includes('You&rsquo;re now subscribed.'));
  assert.match(BOX.script, /^<script>[\s\S]*'https:\/\/website\.orgel\.us\/webhook\/reports-subscribe'[\s\S]*<\/script>$/);
  assert.equal((BOX.script.match(/<script>/g) || []).length, 1, 'one script only');
});
test('signupBox says what is missing when index.html has no box or no script for it', () => {
  assert.throws(() => B.signupBox(INDEX_SRC.replace(/<!-- sign-up box[\s\S]*?<!-- \/sign-up box -->/, '')), /sign-up box/);
  assert.throws(() => B.signupBox(INDEX_SRC.replace(/<script>\s*\/\/[^\n]*EMAIL ALERTS[\s\S]*?<\/script>/, '')), /script/);
});
test('company page: the sign-up box sits beside the title, below the trail, exactly as on the index, and its script is there once', () => {
  for (const r of ROWS) {
    const h = B.companyPage(r, ctxBox());
    assert.match(bandOf(h), /^<div class="ob-inner"><p class="pg-crumbs">[\s\S]*?<\/p><div class="ob-split"><div class="ob-text"><h1>[^<]*<\/h1><p>[\s\S]*?<\/p><\/div><div class="ob-alerts" id="alerts"/, r.company);
    assert.ok(bandOf(h).includes(BOX.box), r.company);
    assert.equal(h.split(BOX.script).length - 1, 1, r.company);
    assert.equal((h.match(/id="oa-form"/g) || []).length, 1);
    assert.ok(h.indexOf(BOX.script) > h.indexOf('</main>'), 'the script comes after the page itself');
  }
});
test('new-reports page: carries the same sign-up box and script', () => {
  const h = B.newPage(ctxBox());
  assert.ok(bandOf(h).includes(BOX.box)); assert.equal(h.split(BOX.script).length - 1, 1);
  assert.match(bandOf(h), /<div class="ob-split"><div class="ob-text"><h1>New sustainability reports<\/h1>/);
});
test('the not-found page has no sign-up box', () => {
  const h = B.notFoundPage(ctxBox());
  assert.ok(!h.includes('oa-form') && !h.includes('reports-subscribe') && !h.includes('ob-split'));
});
test('without a box (index.html has none) the pages are built as before', () => {
  for (const h of [B.companyPage(ROWS[0], CTX), B.newPage(CTX)]) assert.ok(!h.includes('oa-form') && !h.includes('ob-split'));
});
test('build: every company page and the new-reports page carry the box and script exactly as the index has them; the not-found page does not', () => {
  const out = built(), box = B.signupBox(fs.readFileSync(path.join(out, 'index.html'), 'utf8'));
  const pages = walk(out).filter(f => /^company\//.test(f)).concat(['new.html']);
  assert.equal(pages.length, DATA.length + 1);
  for (const f of pages) { const h = fs.readFileSync(path.join(out, f), 'utf8'); assert.ok(h.includes(box.box) && h.includes(box.script), f); }
  assert.ok(!fs.readFileSync(path.join(out, '404.html'), 'utf8').includes('oa-form'));
});
test('build: without a sign-up box in index.html the pages are still built, and build.json says the box is missing', () => {
  const root = tmp('nobox'), out = tmp('nobox-out');
  for (const f of ['pages.css', 'changes.json']) fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  fs.writeFileSync(path.join(root, 'index.html'), INDEX_SRC.replace(/<!-- sign-up box[\s\S]*?<!-- \/sign-up box -->/, ''));
  fs.writeFileSync(path.join(root, 'data.json'), JSON.stringify(DATA.slice(0, 3)));
  const s = B.build({ root, out, now: new Date('2026-11-25T16:00:00Z') });
  assert.equal(s.ok, true); assert.equal(s.companyPages, 3);
  assert.match(s.problems.join(' '), /sign-up box/);
  assert.ok(!fs.readFileSync(path.join(out, 'new.html'), 'utf8').includes('oa-form'));
});

// ---------- where the reports are: never "on the company's own website" (Kyle, 2026-11-26: "yes reword it") ----------
// Some companies keep the file with a provider, so the pages say where the link goes, not whose website it is on.
test('no page or summary file says a report is on the company’s own website', () => {
  const out = built();
  for (const f of ['new.html', 'developers.html', 'llms.txt', 'index.html', 'company/3m.html']) {
    const t = fs.readFileSync(path.join(out, f), 'utf8');
    assert.ok(!/own web ?sites?\b/i.test(t), f + ': ' + (t.match(/.{80}own web ?sites?.{20}/i) || [''])[0]);
  }
  assert.ok(text(B.newPage(CTX)).includes('Each one was traced to the company’s own disclosure page and confirmed by a person before it was listed.'));
});

// ---------- Kyle's own visits (Kyle, 2026-12-19: "remove me from the counts") ----------
// SR19 counts every page of the index site, so every counted page carries the guard from index.html.
test('every counted page carries the owner-visits guard from index.html, exactly once', () => {
  const out = built(), guard = B.ownerGuard(INDEX_SRC);
  for (const f of ['index.html', 'new.html', '404.html', 'developers.html', 'company/3m.html']) {
    const t = fs.readFileSync(path.join(out, f), 'utf8');
    assert.equal(t.split(guard).length - 1, 1, f);
    assert.ok(t.indexOf(guard) < t.indexOf('</head>'), f);
  }
  for (const f of ['ticker.html', 'hold.html']) assert.ok(!fs.readFileSync(path.join(out, f), 'utf8').includes("var K='orgel-owner'"), f);
});
test('addGuard puts the guard right after the charset line and never twice', () => {
  const g = '  <!-- Owner visits: x -->\n  <script>(function(){var K=\'orgel-owner\'})();</script>\n';
  const once = B.addGuard('<head>\n  <meta charset="UTF-8"/>\n  <title>t</title>', g);
  assert.equal(once, '<head>\n  <meta charset="UTF-8"/>\n' + g + '  <title>t</title>');
  assert.equal(B.addGuard(once, g), once);
});

// ---------- what the report says (summaries.json, written by SR13 from the "Summaries" tab; Kyle, 2026-12-23) ----------
const ACME_REPORT = 'https://www.example.com/files/acme-2025-report.pdf';
const ACME_RECORD = { fields: { 'Company Name': 'Acme Energy', 'Ticker': 'ACME', 'Sector / Industry': 'Energy', 'Report Name': '2025 Sustainability Report',
  'Report Year': '2025', 'Report URL': ACME_REPORT, 'Landing Page URL': 'https://www.example.com/sustainability', 'Status': 'Active' } };
const ACME = B.normalize(ACME_RECORD);
const SAYS = { ticker: 'ACME', reportUrl: ACME_REPORT, reportYear: 2025, pages: 88, checked: '2026-12-23', changed: '2026-12-24',
  goals: 'Acme Energy aims to cut its Scope 1 and 2 emissions by 30% by 2030 (page 9).',
  emissionsFor: '2025', emissions: 'Scope 1: 1.2 million metric tons of CO2e; Scope 2 (location-based): 0.4 million metric tons of CO2e (page 40).',
  standards: 'The report uses the GRI Standards and SASB (page 60).',
  assurance: 'ERM CVS gave limited assurance on the 2025 emissions (page 85).' };
const ACME_EVENTS = [{ date: '2026-09-10', ticker: 'ACME', type: 'report-added', reportName: '2025 Sustainability Report', previousYear: 2024 }];
const sayPage = (says, row = ACME, events = []) => B.companyPage(row, B.makeContext([row], events, says ? [says] : []));
const mainOf = h => h.split('<main')[1].split('</main>')[0];
const partOf = h => (/<section class="pg-says"[\s\S]*?<\/section>/.exec(h) || [''])[0];
const graphPage = h => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(h)[1])['@graph'].find(x => x['@type'] === 'WebPage');
const descriptionOf = h => /<meta name="description" content="([^"]*)"/.exec(h)[1];

test('summary: the four lines stand on the page with their labels, in the order of the sheet', () => {
  const part = partOf(sayPage(SAYS));
  assert.ok(part.includes('<h2>What the 2025 report says</h2>'), part);
  const lines = [...part.matchAll(/<p><b>([^<]*)<\/b> ([^<]*)<\/p>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(lines, [['Climate goals:', SAYS.goals], ['Emissions reported for 2025:', SAYS.emissions], ['Reporting standards:', SAYS.standards], ['Outside assurance:', SAYS.assurance]]);
});
test('summary: it stands below the buttons and above the list of changes', () => {
  const m = mainOf(sayPage(SAYS, ACME, ACME_EVENTS));
  const at = ['class="pg-facts"', 'class="pg-actions"', 'class="pg-says"', 'Changes on the index'].map(x => m.indexOf(x));
  assert.ok(at.every(i => i > 0), String(at));
  assert.deepEqual(at, at.slice().sort((a, b) => a - b));
});
test('summary: the source line links the report, gives its length and says whose statements these are', () => {
  const src = /<p class="pg-src">([\s\S]*?)<\/p>/.exec(partOf(sayPage(SAYS)))[1];
  assert.equal(src, 'Source: Acme Energy, <a href="' + ACME_REPORT + '" target="_blank" rel="noopener">2025 Sustainability Report</a> (88 pages). Page numbers are pages of the PDF file. '
    + 'The statements are the company\u2019s own.');
});
test('summary: the page does not say how the summary was made (Kyle, 2026-12-28)', () => {
  assert.ok(!/\bAI\b|tools|written and checked|December 23rd/.test(partOf(sayPage(SAYS))));
});
test('summary: a line without a text is left out, and with no text at all there is no such part', () => {
  const part = partOf(sayPage({ ...SAYS, goals: '', assurance: null }));
  assert.deepEqual([...part.matchAll(/<p><b>([^<]*)<\/b>/g)].map(m => m[1]), ['Emissions reported for 2025:', 'Reporting standards:']);
  assert.ok(!/undefined|null/.test(part));
  assert.equal(partOf(sayPage({ ...SAYS, goals: ' ', emissions: '', standards: null, assurance: undefined })), '');
});
test('summary: emissions without the year they are for are not shown', () => {
  assert.ok(!partOf(sayPage({ ...SAYS, emissionsFor: '' })).includes('Emissions reported'));
});
test('summary: it disappears by itself when the index holds another report or another year', () => {
  assert.notEqual(partOf(sayPage(SAYS)), '');
  assert.equal(partOf(sayPage(SAYS, { ...ACME, reportUrl: 'https://www.example.com/files/acme-2026-report.pdf' })), '');
  assert.equal(partOf(sayPage(SAYS, { ...ACME, reportYear: 2026 })), '');
  assert.equal(partOf(sayPage(SAYS, { ...ACME, reportUrl: null })), '');
});
test('summary: a company without one keeps the page it has today', () => {
  const plain = B.companyPage(ACME, B.makeContext([ACME], ACME_EVENTS));
  assert.equal(B.companyPage(ACME, B.makeContext([ACME], ACME_EVENTS, [{ ...SAYS, ticker: 'OTHER' }])), plain);
  assert.ok(!plain.includes('pg-says'));
  assert.ok(descriptionOf(plain).startsWith('Latest sustainability report from Acme Energy (ACME)'));
});
test('summary: the text for search results names what the page holds', () => {
  assert.equal(descriptionOf(sayPage(SAYS)), 'Acme Energy (ACME) 2025 Sustainability Report: climate goals, emissions for 2025, reporting standards and outside assurance, with page numbers and a direct link to the report.');
  assert.equal(descriptionOf(sayPage({ ...SAYS, goals: '', assurance: '' })), 'Acme Energy (ACME) 2025 Sustainability Report: emissions for 2025 and reporting standards, with page numbers and a direct link to the report.');
  assert.equal(descriptionOf(sayPage({ ...SAYS, emissions: '', standards: '', assurance: '' })), 'Acme Energy (ACME) 2025 Sustainability Report: climate goals, with page numbers and a direct link to the report.');
});
test('summary: the structured data holds the same words, and the day the page last changed', () => {
  const page = graphPage(sayPage(SAYS, ACME, ACME_EVENTS));
  assert.equal(page.mainEntity.abstract, 'Climate goals: ' + SAYS.goals + ' Emissions reported for 2025: ' + SAYS.emissions + ' Reporting standards: ' + SAYS.standards + ' Outside assurance: ' + SAYS.assurance);
  assert.equal(page.dateModified, '2026-12-24');
  assert.equal(graphPage(sayPage(SAYS, ACME, [{ ...ACME_EVENTS[0], date: '2027-01-05' }])).dateModified, '2027-01-05');
  assert.equal(graphPage(sayPage(null)).mainEntity.abstract, undefined);
});
test('summary: text from the sheet cannot break out of the page or of the structured data', () => {
  const h = sayPage({ ...SAYS, goals: 'A <b>bold</b> goal & </script><script>alert(1)</script> (page 1).', emissionsFor: '<i>2025</i>' });
  assert.ok(!/<script>alert|<i>2025/.test(h));
  assert.ok(partOf(h).includes('A &lt;b&gt;bold&lt;/b&gt; goal &amp; &lt;/script&gt;'));
  assert.ok(graphPage(h).mainEntity.abstract.startsWith('Climate goals: A <b>bold</b> goal & </script>'));
});
test('summary: a report of one page, and a summary without a page count, still read as whole sentences', () => {
  const src = s => /<p class="pg-src">([\s\S]*?)<\/p>/.exec(partOf(sayPage(s)))[1].replace(/<[^>]*>/g, '');
  assert.ok(src({ ...SAYS, pages: 1 }).startsWith('Source: Acme Energy, 2025 Sustainability Report (1 page). Page numbers'));
  assert.equal(src({ ...SAYS, pages: null }), 'Source: Acme Energy, 2025 Sustainability Report. Page numbers are pages of the PDF file. The statements are the company\u2019s own.');
});
test('sitemap: the date of a company page is the day its summary changed when that is the later day', () => {
  const dates = (events, says) => { const m = /<loc>https:\/\/reports\.orgel\.us\/company\/acme-energy<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?/.exec(B.sitemap(B.makeContext([ACME], events, says), '2027-01-01')); return m && m[1]; };
  assert.equal(dates(ACME_EVENTS, []), '2026-09-10');
  assert.equal(dates(ACME_EVENTS, [SAYS]), '2026-12-24');
  assert.equal(dates([{ ...ACME_EVENTS[0], date: '2027-01-05' }], [SAYS]), '2027-01-05');
  assert.equal(dates(ACME_EVENTS, [{ ...SAYS, reportYear: 2024 }]), '2026-09-10');
});

// ---------- the build itself ----------
function buildSays(summariesText) {
  const root = tmp('says'), out = path.join(root, 'dist');
  for (const f of ['index.html', 'pages.css']) fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  fs.writeFileSync(path.join(root, 'data.json'), JSON.stringify([ACME_RECORD]));
  fs.writeFileSync(path.join(root, 'changes.json'), JSON.stringify({ events: ACME_EVENTS }));
  if (summariesText !== undefined) fs.writeFileSync(path.join(root, 'summaries.json'), summariesText);
  const summary = B.build({ root, out });
  const got = { summary, page: fs.readFileSync(path.join(out, 'company/acme-energy.html'), 'utf8'), published: fs.readdirSync(out) };
  fs.rmSync(root, { recursive: true, force: true });
  return got;
}
test('build: summaries.json fills the pages, is counted in build.json, and is not itself published', () => {
  const g = buildSays(JSON.stringify({ summaries: [SAYS] }));
  assert.equal(g.summary.ok, true); assert.deepEqual(g.summary.problems, []);
  assert.equal(g.summary.summaries, 1);
  assert.ok(partOf(g.page).includes('What the 2025 report says'));
  assert.ok(!g.published.includes('summaries.json'));
});
test('build: a summary of a report that is no longer on the index is not counted', () => {
  const g = buildSays(JSON.stringify({ summaries: [{ ...SAYS, reportYear: 2024 }] }));
  assert.equal(g.summary.summaries, 0); assert.equal(partOf(g.page), ''); assert.deepEqual(g.summary.problems, []);
});
test('build: without summaries.json the pages are built as before and nothing is reported', () => {
  const g = buildSays(undefined);
  assert.equal(g.summary.ok, true); assert.deepEqual(g.summary.problems, []); assert.equal(g.summary.summaries, 0);
  assert.equal(partOf(g.page), '');
});
test('build: a summaries.json that cannot be read costs only the summaries, and build.json says so', () => {
  for (const bad of ['{ not json', '{"summaries": 7}', '[]']) {
    const g = buildSays(bad);
    assert.equal(g.summary.ok, true, bad); assert.equal(g.summary.companyPages, 1, bad);
    assert.equal(g.summary.problems.length, 1, bad); assert.match(g.summary.problems[0], /^summaries\.json could not be read, pages built without summaries: /, bad);
    assert.equal(partOf(g.page), '', bad);
  }
});
test('build: one broken entry does not cost the others', () => {
  const g = buildSays(JSON.stringify({ summaries: [null, 'x', { ticker: 'ACME' }, SAYS] }));
  assert.equal(g.summary.ok, true); assert.ok(partOf(g.page).includes('Climate goals:'));
});
test('styles: the summary part has its rules in pages.css', () => {
  const css = fs.readFileSync(path.join(ROOT, 'pages.css'), 'utf8');
  for (const rule of ['.pg-says {', '.pg-says p {', '.pg-says p b {', '.pg-says p.pg-src {']) assert.ok(css.includes(rule), rule);
});

// ---------- a report that is a web page (2026-12-29): no page numbers, and the day it was read, because a web page can change at any time ----------
const WEB = { ...SAYS, pages: 0, checked: '2026-12-28', goals: 'Acme Energy aims to cut its Scope 1 and 2 emissions by 30% by 2030.', emissions: 'Scope 1 emissions were 1.2 million metric tons of CO2e.',
  standards: 'The page names the GRI Standards.', assurance: 'ERM CVS gave limited assurance on the 2025 emissions.' };
const sourceOf = h => /<p class="pg-src">([\s\S]*?)<\/p>/.exec(partOf(h))[1];
test('summary of a web page: the source line names the day on which it was read, and speaks of no PDF file', () => {
  const link = 'Source: Acme Energy, <a href="' + ACME_REPORT + '" target="_blank" rel="noopener">2025 Sustainability Report</a> ';
  assert.equal(sourceOf(sayPage(WEB)), link + '(web page, read on December 28th, 2026). The statements are the company\u2019s own.');
  assert.equal(sourceOf(sayPage({ ...WEB, checked: '' })), link + '(web page). The statements are the company\u2019s own.');
  assert.ok(!/PDF|page number/i.test(text(partOf(sayPage(WEB)))));
});
test('summary of a web page: the text for search results promises no page numbers', () => {
  assert.equal(descriptionOf(sayPage(WEB)), 'Acme Energy (ACME) 2025 Sustainability Report: climate goals, emissions for 2025, reporting standards and outside assurance, with a direct link to the web page.');
});
test('longDate: a day as Kyle writes it, and nothing for a text that is no day', () => {
  const days = { '2026-12-01': 'December 1st, 2026', '2026-01-02': 'January 2nd, 2026', '2026-03-03': 'March 3rd, 2026', '2026-02-04': 'February 4th, 2026', '2026-07-11': 'July 11th, 2026', '2026-08-12': 'August 12th, 2026',
    '2026-09-13': 'September 13th, 2026', '2026-05-21': 'May 21st, 2026', '2026-06-22': 'June 22nd, 2026', '2026-10-23': 'October 23rd, 2026', '2026-08-31': 'August 31st, 2026' };
  for (const [iso, said] of Object.entries(days)) assert.equal(B.longDate(iso), said);
  for (const none of ['', null, undefined, 'soon', '2026-13-01', '2026-00-10']) assert.equal(B.longDate(none), '');
});

// ---------- former members of the S&P 500 (Kyle, 2026-12-28: "Label plus a sentence") ----------
const LABEL = '<span class="former">Former S&amp;P&nbsp;500</span>';
const GONE = { ...F, 'S&P 500 Member': 'No' };
test('former member: a small label stands beside the name on the index, and no other company has one', () => {
  assert.match(B.rowHtml(GONE, '/company/3m'), /<td><a class="company-name" data-t="MMM" href="\/company\/3m">3M<\/a><span class="former">Former S&amp;P&nbsp;500<\/span><\/td>/);
  assert.ok(B.rowHtml({ ...GONE, 'S&P 500 Member': ' no ' }, '').includes('3M</span>' + LABEL + '</td>'));
  for (const v of ['Yes', '', undefined, null, 'Renamed (VMRK)', 'Yes, missing since 2026-12-29']) assert.equal(B.rowHtml({ ...F, 'S&P 500 Member': v }, '/company/3m'), B.rowHtml(F, '/company/3m'), String(v));
});
test('former member: the first sentence of the company page is followed by one that says so', () => {
  const leadOf = h => text(/<h1>[^<]*<\/h1><p>([\s\S]*?)<\/p>/.exec(h)[1]);
  const page = f => B.companyPage(B.normalize({ fields: f }), B.makeContext([B.normalize({ fields: f })], []));
  assert.equal(leadOf(page(GONE)), 'The latest sustainability report from 3M (MMM) is the 2026 Global Impact Report. 3M is no longer in the S&P 500.');
  assert.equal(leadOf(page({ ...GONE, 'Report URL': 'None Published' })), 'The index has no report file for 3M (MMM). Its sustainability page is linked below. 3M is no longer in the S&P 500.');
  assert.equal(leadOf(page({ ...GONE, 'Company Name': 'Mosaic Company (The)' })), 'The latest sustainability report from The Mosaic Company (MMM) is the 2026 Global Impact Report. The Mosaic Company is no longer in the S&P 500.');
  assert.ok(!page(F).includes('no longer in the S&amp;P')); assert.ok(!page({ ...F, 'S&P 500 Member': 'Yes' }).includes('no longer in the S&amp;P'));
});
test('former member: only the company page and the index carry the mark; the record, the CSV file and the API stay as they are', () => {
  assert.equal(B.normalize({ fields: GONE }).formerMember, true);
  assert.deepEqual(B.normalize({ fields: { ...F, 'S&P 500 Member': 'Yes' } }), B.normalize({ fields: F }));
  assert.equal(B.csv([B.normalize({ fields: GONE })]), B.csv([B.normalize({ fields: F })]));
});
test('former member: the page\u2019s own script draws the same label, and the label has its style', () => {
  assert.ok(INDEX_SRC.includes("/^\\s*no\\s*$/i.test(f['S&P 500 Member']"), 'the script reads the same field');
  assert.ok(INDEX_SRC.includes(LABEL), 'the script draws the same label');
  assert.match(INDEX_SRC, /\.former \{[^}]*white-space: nowrap;[^}]*\}/);
});
test('former member: the data page and the summary file say how the data marks them', () => {
  const dev = fs.readFileSync(path.join(ROOT, 'developers.html'), 'utf8'), llms = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');
  for (const t of [dev, llms]) assert.ok(!/does not mark which companies/.test(t));
  assert.ok(dev.includes('<code>S&amp;P 500 Member</code>')); assert.ok(llms.includes('"S&P 500 Member"'));
});

// ---------- a link that is not the company's own report (Kyle, 2026-12-30) ----------
const SANDISK = { company: 'Sandisk', ticker: 'SNDK', sector: 'Information Technology', reportName: 'FY2024 Sustainability Report', reportYear: 2024, status: 'Active', reportUrl: 'https://documents.sandisk.com/content/dam/asset-library/en_us/assets/public/sandisk/collateral/company/WesternDigital_Sandisk_FY2024SustainabilityReport.pdf', landingPageUrl: 'https://www.sandisk.com/company/corporate-responsibility/resource-center' };
const leadOf = h => text(/<h1>[^<]*<\/h1><p>([\s\S]*?)<\/p>/.exec(h)[1]);
const webPage = h => graph(h).find(g => g['@type'] === 'WebPage');

test('company page: a report that is not the company’s own is not called its latest, and the page says why it has no summary', () => {
  const h = B.companyPage(SANDISK, B.makeContext([SANDISK], []));
  assert.equal(leadOf(h), 'The report linked for Sandisk (SNDK) is the FY2024 Sustainability Report. It covers Western Digital and Sandisk together, from before the two companies separated. We have not yet found a report of Sandisk’s own, so this page has no summary.');
  assert.ok(!/latest sustainability report/i.test(h), 'no part of the page calls it the latest');
  assert.ok(webPage(h).description.endsWith('so this page has no summary.'));
  assert.equal(webPage(h).mainEntity.url, SANDISK.reportUrl);
  assert.equal(webPage(h).mainEntity.publisher, undefined, 'the company is not named as its publisher');
});
test('company page: that line goes away by itself once the index holds another link or another year', () => {
  for (const changed of [{ reportUrl: 'https://www.sandisk.com/own-report.pdf' }, { reportYear: 2025 }]) {
    const row = { ...SANDISK, ...changed }, h = B.companyPage(row, B.makeContext([row], []));
    assert.match(leadOf(h), /^The latest sustainability report from Sandisk \(SNDK\) is the /);
    assert.ok(!/has no summary/.test(h));
    assert.equal(webPage(h).mainEntity.publisher.name, 'Sandisk');
  }
});
test('company page: a summary, when there is one, takes the place of that line', () => {
  const ctx = B.makeContext([SANDISK], [], [{ ticker: 'SNDK', reportUrl: SANDISK.reportUrl, reportYear: 2024, goals: 'Net zero.' }]);
  const h = B.companyPage(SANDISK, ctx);
  assert.match(leadOf(h), /^The latest sustainability report/);
  assert.match(h, /id="report-says"/);
  assert.ok(!/has no summary/.test(h));
});
test('company pages: the six lines, each tied to one https link and one year', () => {
  assert.deepEqual(B.NOT_THEIR_OWN.map(x => x.ticker), ['ALGN', 'FDXF', 'HONA', 'L', 'SKYD', 'SNDK']);
  for (const x of B.NOT_THEIR_OWN) {
    assert.match(x.reportUrl, /^https:\/\//, x.ticker);
    assert.match(String(x.reportYear), /^20\d\d$/, x.ticker);
    assert.match(x.why, /, so this page has no summary\.$/, x.ticker);
    assert.ok(!/  |'|"/.test(x.why), x.ticker + ': single spaces and typographic apostrophes only');
  }
});

test('index page: carries structured data that names ORGEL, the site and the index', () => {
  const h = fs.readFileSync(path.join(built(), 'index.html'), 'utf8');
  const blocks = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.equal(blocks.length, 1);
  assert.ok(h.indexOf('application/ld+json') < h.indexOf('</head>'), 'the block belongs in the head');
  const by = Object.fromEntries(blocks[0]['@graph'].map(n => [n['@type'], n]));
  assert.equal(by.Organization.name, 'ORGEL');
  assert.equal(by.Organization.url, 'https://www.orgel.us');
  assert.ok(by.Organization.sameAs.includes('https://www.linkedin.com/company/orgel'));
  assert.equal(by.WebSite.url, 'https://reports.orgel.us/');
  assert.equal(by.WebSite.name, 'ORGEL Sustainability Report Index');
  assert.equal(by.CollectionPage.url, 'https://reports.orgel.us/');
  assert.equal(by.CollectionPage.description, /<meta name="description" content="([^"]*)"/.exec(h)[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
  assert.equal(by.CollectionPage.mainEntity['@type'], 'Dataset');
  assert.ok(by.CollectionPage.mainEntity.sameAs.includes('https://doi.org/10.5281/zenodo.24602352'));
});
