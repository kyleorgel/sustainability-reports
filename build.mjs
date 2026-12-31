// build.mjs - builds the published site into ./dist (Cloudflare Pages runs it on every deploy).
//
// The repository holds the hand-written pages and the data files that n8n commits (data.json,
// changes.json, ...). This script copies them and adds what is worked out from the data:
//   /                   the index page with its rows already in the HTML (and a link on each company)
//   /company/<name>     one page per company
//   /new                the reports added lately
//   /sitemap.xml, /data.csv, /build.json
// No packages are needed: Node's own modules only.

// ---------- names ----------
// The index files names for sorting: "Coca-Cola Company (The)", "Lilly (Eli)". On a page of its
// own the company is called by its ordinary name. A share class in brackets stays where it is.
export function displayName(name) {
  const s = String(name == null ? '' : name).trim();
  const m = /^(.*\S)\s*\(([^()]+)\)$/.exec(s);
  if (!m || /^class\b/i.test(m[2])) return s;
  return m[2].trim() + ' ' + m[1].trim();
}

// ---------- web addresses ----------
// "Coca-Cola Company (The)" -> coca-cola-company, "Apple Inc." -> apple. Empty when the name has no
// letters or digits. A legal ending (Inc., Corp., Ltd., plc, LLC) is left off; "Corp" without its
// full stop is kept, because it is part of a name such as News Corp.
export function slugOf(name) {
  const shown = displayName(name);
  const m = /^(.*\S),?\s+(?:Inc\.?|Corp\.|Ltd\.?|plc|LLC)(\s*\(Class [A-Z]\))?$/.exec(shown);
  return (m ? m[1] + (m[2] || '') : shown)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')      // Estee, not Est-e
    .replace(/['\u2018\u2019]/g, '')                        // Lowe's -> lowes
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ticker -> address. Two names that would share an address both get their ticker added, so the
// result does not depend on the order of the rows.
export function assignSlugs(rows) {
  const base = rows.map(r => slugOf(r.company));
  const seen = new Map();
  base.forEach(s => seen.set(s, (seen.get(s) || 0) + 1));
  const out = new Map();
  rows.forEach((r, i) => {
    const t = slugOf(r.ticker);
    let s = base[i];
    if (!s) s = t;
    else if (seen.get(s) > 1) s = s + '-' + t;
    out.set(r.ticker, s);
  });
  return out;
}

// ---------- one company record (the same rules as _worker.js, so the pages and the API agree) ----------
function unusable(v) { if (v == null) return true; const s = String(v).trim().toLowerCase(); return s === '' || s === 'none published'; }
function cleanUrl(v) { if (unusable(v)) return null; const s = String(v).trim(); return /^https?:\/\//i.test(s) ? s : null; }
export function normalize(r) {
  const f = (r && r.fields) || r || {};
  const reportUrl = cleanUrl(f['Report URL']);
  const landingPageUrl = cleanUrl(f['Landing Page URL'] != null ? f['Landing Page URL'] : f['Landing Page']);
  const yearNum = parseInt(String(f['Report Year'] || ''), 10);
  const record = {
    company: String(f['Company Name'] || '').trim(),
    ticker: String(f['Ticker'] || '').trim(),
    sector: String(f['Sector / Industry'] || '').trim(),
    reportName: unusable(f['Report Name']) ? null : String(f['Report Name']).trim(),
    reportYear: isFinite(yearNum) ? yearNum : null,
    status: (reportUrl || landingPageUrl) ? 'Active' : 'None',
    reportUrl,
    landingPageUrl
  };
  if (leftTheIndex(f)) record.formerMember = true;      // for the pages only; the API and data.csv do not carry it
  return record;
}
// The tracker writes "No" for a company that has left the S&P 500 (Kyle, 2026-12-28: a label on the index and a sentence on its page).
function leftTheIndex(f) { return /^\s*no\s*$/i.test(f['S&P 500 Member'] || ''); }
const FORMER = '<span class="former">Former S&amp;P&nbsp;500</span>';

// ---------- html helpers ----------
// esc: the same four characters the index page's own script escapes. attr adds the single quote.
export function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

// ---------- the index page ----------
// One table row, cell for cell what renderTable() in index.html draws from the same record, so
// nothing moves when the page's script takes over. The one addition: the company name links to
// the company's own page (href), and carries its ticker so the script can keep the link.
const FILE_ICON = '<svg width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
function rawLink(f) {
  const report = f['Report URL'], landing = f['Landing Page URL'] != null ? f['Landing Page URL'] : f['Landing Page'];
  if (!unusable(report)) return String(report).trim();
  if (!unusable(landing)) return String(landing).trim();
  return null;
}
export function rowHtml(f, href) {
  const link = rawLink(f);
  const name = esc(f['Company Name'] || '');
  return '<tr>'
    + '<td>' + (href ? '<a class="company-name" data-t="' + esc(f['Ticker'] || '') + '" href="' + esc(href) + '">' + name + '</a>' : '<span class="company-name">' + name + '</span>') + (leftTheIndex(f) ? FORMER : '') + '</td>'
    + '<td><span class="ticker">' + esc(f['Ticker'] || '') + '</span></td>'
    + '<td><span class="sector-tag">' + esc(f['Sector / Industry'] || '') + '</span></td>'
    + '<td><span class="report-name">' + esc(f['Report Name'] || '') + '</span></td>'
    + '<td><span class="year-chip">' + esc(String(f['Report Year'] || '')) + '</span></td>'
    + '<td>' + (link ? '<a class="report-link" href="' + esc(link) + '" target="_blank" rel="noopener">' + FILE_ICON + ' View</a>' : '<span style="color:#aaa;font-size:0.8rem">\u2014</span>') + '</td>'
    + '</tr>';
}

// Puts the rows into <tbody id="table-body">, in place of the "Loading reports" row.
export function injectRows(indexHtml, rowsHtml) {
  const re = /(<tbody id="table-body">)[\s\S]*?(<\/tbody>)/g;
  const found = indexHtml.match(re);
  if (!found || found.length !== 1) throw new Error('index.html: expected exactly one table body, found ' + (found ? found.length : 0));
  return indexHtml.replace(re, (m, open, close) => open + '\n' + rowsHtml + '\n    ' + close);
}

// ---------- shared by every built page ----------
export const SITE = 'https://reports.orgel.us';
const HOME = 'https://www.orgel.us';
const httpOnly = u => (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) ? u.trim() : null;
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function prettyDate(iso) {                       // 2026-11-22 -> Nov 22, 2026
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m && MONTHS[Number(m[2]) - 1] ? MONTHS[Number(m[2]) - 1] + ' ' + Number(m[3]) + ', ' + m[1] : '';
}
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function longDate(iso) {                         // 2026-12-28 -> December 28th, 2026
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')), month = m && MONTH_NAMES[Number(m[2]) - 1];
  if (!month) return '';
  const day = Number(m[3]), end = day > 10 && day < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][day % 10] || 'th';
  return month + ' ' + day + end + ', ' + m[1];
}
// JSON for a <script type="application/ld+json"> block: "<" is written as < so no text can close the block.
const ldScript = obj => '<script type="application/ld+json">' + JSON.stringify(obj).replace(/</g, '\\u003c') + '</script>';

// Everything the pages need to know about each other: each company's address, the sectors, the changes.
// A sector has no page of its own: its link opens the index with that sector chosen (/?sector=Energy).
export function makeContext(rows, events, summaries) {
  const slugs = assignSlugs(rows);
  const sectors = new Map();
  rows.forEach(r => {
    const name = r.sector || 'Other';
    if (!sectors.has(name)) sectors.set(name, { name, rows: [] });
    sectors.get(name).rows.push(r);
  });
  const evs = (Array.isArray(events) ? events : []).filter(e => e && e.ticker && /^\d{4}-\d{2}-\d{2}/.test(String(e.date || '')))
    .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const byTicker = new Map();
  evs.forEach(e => { if (!byTicker.has(e.ticker)) byTicker.set(e.ticker, []); byTicker.get(e.ticker).push(e); });
  const says = new Map((Array.isArray(summaries) ? summaries : []).filter(s => s && s.ticker).map(s => [String(s.ticker), s]));
  return { rows, slugs, sectors, events: evs, byTicker, summaries: says, total: rows.length,
    pathOf: r => '/company/' + slugs.get(r.ticker), sectorLink: name => '/?sector=' + encodeURIComponent(name) };
}

// The index page's sign-up box for the Monday email, and its script, as index.html has them.
// Kyle, 2026-11-26: "on the new reports page and each company page I want a subscribe box just like the
// one on the report index page." They are copied at every build, so they can never differ from the index's.
export function signupBox(indexHtml) {
  const box = /<!-- sign-up box[^>]*-->([\s\S]*?)<!-- \/sign-up box -->/.exec(indexHtml);
  if (!box || !box[1].trim()) throw new Error('index.html: the marked sign-up box (<!-- sign-up box ... --> ... <!-- /sign-up box -->) was not found, so the company pages and the new-reports page have no sign-up box');
  const script = /<script>\s*\/\/[^\n]*EMAIL ALERTS[\s\S]*?<\/script>/.exec(indexHtml);
  if (!script) throw new Error('index.html: the script of the sign-up box (EMAIL ALERTS) was not found, so the company pages and the new-reports page have no sign-up box');
  return { box: box[1].trim(), script: script[0] };
}

// The owner-visits guard at the top of index.html (Kyle, 2026-12-19: "remove me from the counts"). Every
// page that Cloudflare Web Analytics counts gets the same two lines, copied at each build, so a browser
// marked with ?owner=me is left out on every page, not only the index. ticker.html and hold.html are not
// counted (SR19 leaves them out), so they are left as they are. developers.html is hand-written and has
// the two lines in the repository itself (the build copies repository files unchanged).
export function ownerGuard(indexHtml) {
  const m = /[ \t]*<!-- Owner visits:[^\n]*\n[ \t]*<script>\(function\(\)\{var K='orgel-owner'[^\n]*<\/script>\n/.exec(indexHtml);
  if (!m) throw new Error('index.html: the owner-visits guard (<!-- Owner visits: ... --> and its script) was not found, so the other pages count Kyle\'s own visits');
  return m[0];
}
export function addGuard(html, guard) {
  if (!guard || html.includes("var K='orgel-owner'")) return html;
  const m = /<meta charset="UTF-8"\s*\/>\n/i.exec(html);
  return m ? html.slice(0, m.index + m[0].length) + guard + html.slice(m.index + m[0].length) : html;
}

// The frame of a page: the same header as the index, a title band, the page's own part.
// No footer (Kyle, 2026-11-26): the index page has none either, and the terms are on /developers.
function shell(p) {
  const head = '<h1>' + esc(p.h1) + '</h1><p>' + p.lead + '</p>';
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n'
    + '  <meta charset="UTF-8"/>\n  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>\n'
    + '  <title>' + esc(p.title) + '</title>\n'
    + '  <meta name="description" content="' + esc(p.description) + '"/>\n'
    + (p.noindex ? '  <meta name="robots" content="noindex"/>\n' : '  <link rel="canonical" href="' + esc(SITE + p.path) + '"/>\n')
    + '  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
    + '  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=Poppins:wght@400;600&family=Wix+Madefor+Text:wght@400;500&display=swap" rel="stylesheet"/>\n'
    + '  <link rel="stylesheet" href="/site.css"/>\n'
    + '  <link rel="alternate" type="application/atom+xml" title="New sustainability reports (S&amp;P 500)" href="' + SITE + '/feed.xml"/>\n'
    + '  <meta property="og:type" content="website"/>\n  <meta property="og:url" content="' + esc(SITE + p.path) + '"/>\n'
    + '  <meta property="og:title" content="' + esc(p.title) + '"/>\n  <meta property="og:description" content="' + esc(p.description) + '"/>\n'
    + '  <meta property="og:image" content="' + SITE + '/og-image.png"/>\n  <meta name="twitter:card" content="summary"/>\n'
    + '  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"/>\n  <link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png"/>\n  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"/>\n'
    + (p.jsonld ? '  ' + ldScript(p.jsonld) + '\n' : '')
    + '</head>\n<body class="pg">\n'
    + '<header class="orgel-bar"><div class="ob-inner"><a class="ob-brand" href="' + HOME + '" aria-label="ORGEL home"><img src="/logo.png" alt="ORGEL" width="525" height="108"></a>'
    + '<nav class="ob-nav"><a href="' + HOME + '">Home</a> <a href="' + HOME + '/blog">BLOG</a> <a href="/">Report Index</a> <a href="' + HOME + '">Contact Us</a></nav></div></header>\n'
    + '<section class="orgel-band"><div class="ob-inner">' + (p.crumbs ? '<p class="pg-crumbs">' + p.crumbs + '</p>' : '')
    + (p.signup ? '<div class="ob-split"><div class="ob-text">' + head + '</div>' + p.signup.box + '</div>' : head) + '</div></section>\n'
    + '<main class="pg-main">\n' + p.body + '\n</main>\n'
    + (p.signup ? p.signup.script + '\n' : '')
    + '<script>(function(){var b=document.querySelector("header.orgel-bar");if(!b)return;var f=function(){b.classList.toggle("stuck",(window.scrollY||window.pageYOffset||0)>2)};window.addEventListener("scroll",f,{passive:true});f()})();</script>\n'
    + '</body>\n</html>\n';
}
const outLink = (url, label, cls) => '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(url) + '" target="_blank" rel="noopener">' + label + '</a>';
// A company the index has neither a report link nor a sustainability page for. Its page says only that
// ORGEL has not found a report, and Google files such a page as an error page ("Soft 404": Search Console,
// 2026-12-03, 13 such pages). So the page stays for visitors but asks search engines not to list it, and
// the sitemap leaves it out (Kyle, 2026-12-08). Both end by themselves at the first build after the index
// has a report or a sustainability page for the company.
const nothingPublished = r => !httpOnly(r.reportUrl) && !httpOnly(r.landingPageUrl);

// ---------- what the report says ----------
// summaries.json is written by SR13 from the sheet's "Summaries" tab. A summary belongs to one report: as soon as
// the index holds another link or another year for the company, the old summary is left out by itself.
const words = v => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim();
function saysLines(s) {                                  // [label, text, its name in the text for search results]
  const period = words(s.emissionsFor);
  return [['Climate goals', words(s.goals), 'climate goals'],
    ['Emissions reported for ' + period, period && words(s.emissions), 'emissions for ' + period],
    ['Reporting standards', words(s.standards), 'reporting standards'],
    ['Outside assurance', words(s.assurance), 'outside assurance']].filter(x => x[1]);
}
export function summaryOf(r, ctx) {
  const s = ctx.summaries.get(r.ticker);
  return s && r.reportUrl && cleanUrl(s.reportUrl) === r.reportUrl && String(s.reportYear || '') === String(r.reportYear || '') && saysLines(s).length ? s : null;
}
// Some companies publish their figures on a web page and not in a PDF file. Such a summary has no page count and names no
// page: the page then says on which day the web page was read, because a web page can change at any time.
const isWebPage = s => !(Number(s.pages) > 0) && !/\(pages? \d/.test(saysLines(s).map(x => x[1]).join(' '));
function saysPart(r, s, name, report) {
  const n = Number(s.pages), read = longDate(s.checked);
  return '<section class="pg-says" id="report-says">\n<h2>What the ' + (r.reportYear ? r.reportYear + ' ' : '') + 'report says</h2>\n'
    + saysLines(s).map(x => '<p><b>' + esc(x[0]) + ':</b> ' + esc(x[1]) + '</p>\n').join('')
    + '<p class="pg-src">Source: ' + esc(name) + ', ' + outLink(report, esc(r.reportName || 'sustainability report'))
    + (isWebPage(s) ? ' (web page' + (read ? ', read on ' + read : '') + ').' : (n > 0 ? ' (' + n + (n === 1 ? ' page)' : ' pages)') : '') + '. Page numbers are pages of the PDF file.')
    + ' The statements are the company\u2019s own.</p>\n</section>\n';
}
// ---------- a link that is not the company's own report ----------
// Six companies have no summary because the document on file is not a report of their own: it comes from a former
// parent, an earlier company or one subsidiary. Their page says so and does not call the document their latest
// report (Kyle, 2026-12-30). A line belongs to one link and year: once the index holds another, the page is built
// like every other page.
export const NOT_THEIR_OWN = [
  { ticker: 'ALGN', reportYear: 2025, reportUrl: 'https://investor.aligntech.com/static-files/ba2702d5-6250-4e50-88d6-b994a9118de4',
    why: 'It comes from Align Technology Switzerland GmbH, a subsidiary, and does not cover all of Align Technology, so this page has no summary.' },
  { ticker: 'FDXF', reportYear: 2026, reportUrl: 'https://www.fedex.com/content/dam/fedex/us-united-states/sustainability/gcrs/FedEx_2026_CR_Report.pdf',
    why: 'It is FedEx\u2019s report. FedEx Freight separated from FedEx in June 2026, and we have not yet found a report of its own, so this page has no summary.' },
  { ticker: 'HONA', reportYear: 2026, reportUrl: 'https://www.honeywell.com/content/dam/honcorp/us-en/company/impact-report/documents/hon-2026-impact-report.pdf',
    why: 'It is Honeywell\u2019s report. Honeywell Aerospace separated from Honeywell in 2026, and we have not yet found a report of its own, so this page has no summary.' },
  { ticker: 'L', reportYear: 2025, reportUrl: 'https://loews-esg.dcatalog.com/r/Loews-Hotels-ESG?page=1',
    why: 'It comes from Loews Hotels, one of the businesses that Loews owns, and does not cover the whole company, so this page has no summary.' },
  { ticker: 'SKYD', reportYear: 2024, reportUrl: 'https://www.skydance.com/files/documents/Paramount_ESG_Report_2023-2024.pdf',
    why: 'It is Paramount Global\u2019s report, from before Paramount combined with Skydance Media and with Warner Bros. Discovery. We have not yet found a report from the combined company, so this page has no summary.' },
  { ticker: 'SNDK', reportYear: 2024, reportUrl: 'https://documents.sandisk.com/content/dam/asset-library/en_us/assets/public/sandisk/collateral/company/WesternDigital_Sandisk_FY2024SustainabilityReport.pdf',
    why: 'It covers Western Digital and Sandisk together, from before the two companies separated. We have not yet found a report of Sandisk\u2019s own, so this page has no summary.' }
];
const notTheirOwn = r => NOT_THEIR_OWN.find(x => x.ticker === r.ticker && x.reportUrl === r.reportUrl && x.reportYear === r.reportYear) || null;

// The day a company's page last changed: its newest entry on the list of changes, or its summary when that is newer.
function lastChanged(r, ctx) {
  const h = ctx.byTicker.get(r.ticker), s = summaryOf(r, ctx);
  return [h ? String(h[0].date).slice(0, 10) : '', s && /^\d{4}-\d{2}-\d{2}$/.test(s.changed) ? s.changed : ''].sort()[1];
}

// ---------- a company's own page ----------
// Laid out as Kyle asked on 2026-11-26: one plain sentence, the report's name is the link to the
// report, and the second button opens the index with the company's sector chosen.
export function companyPage(r, ctx) {
  const name = displayName(r.company), who = name + (r.ticker ? ' (' + r.ticker + ')' : '');
  const report = httpOnly(r.reportUrl), landing = httpOnly(r.landingPageUrl);
  const path = ctx.pathOf(r), sector = r.sector || 'Other', sectorLink = r.sector ? ctx.sectorLink(r.sector) : '';
  const hist = ctx.byTicker.get(r.ticker) || [];
  const year = r.reportYear ? String(r.reportYear) : '';
  const says = summaryOf(r, ctx), notOwn = says ? null : notTheirOwn(r);
  let lead, description;
  if (report && r.reportName && notOwn) {
    lead = 'The report linked for ' + esc(who) + ' is the <b>' + esc(r.reportName) + '</b>. ' + esc(notOwn.why);
    description = 'The report linked for ' + who + ' is the ' + r.reportName + '. ' + notOwn.why;
  } else if (report && r.reportName) {
    lead = 'The latest sustainability report from ' + esc(who) + ' is the <b>' + esc(r.reportName) + '</b>.';
    description = 'Latest sustainability report from ' + who + ': ' + r.reportName + '. Direct link to the report as the company publishes it, rechecked twice a week.';
  } else if (report) {
    lead = 'The latest sustainability report from ' + esc(who) + (year ? ' is for report year ' + year + '.' : ' is linked below.');
    description = 'Latest sustainability report from ' + who + '. Direct link to the report as the company publishes it, rechecked twice a week.';
  } else if (landing) {
    lead = 'The index has no report file for ' + esc(who) + '. Its sustainability page is linked below.';
    description = 'Sustainability page of ' + who + '. The index has no report file for this company; it is rechecked twice a week.';
  } else {
    lead = 'ORGEL has not found a published sustainability report from ' + esc(who) + '.';
    description = 'ORGEL has not found a published sustainability report from ' + who + '. The company is rechecked twice a week.';
  }
  if (r.formerMember) lead += ' ' + esc(name) + ' is no longer in the S&amp;P&nbsp;500.';
  if (says) {
    const parts = saysLines(says).map(x => x[2]), last = parts.pop();
    description = who + ' ' + (r.reportName || 'sustainability report') + ': ' + (parts.length ? parts.join(', ') + ' and ' : '') + last + (isWebPage(says) ? ', with a direct link to the web page.' : ', with page numbers and a direct link to the report.');
  }
  const fact = (k, v) => '<tr><th scope="row">' + k + '</th><td>' + v + '</td></tr>';
  const none = '<span class="pg-none">\u2014</span>';
  let body = '<table class="pg-facts"><tbody>'
    + fact('Company', esc(name))
    + fact('Ticker', r.ticker ? '<span class="ticker">' + esc(r.ticker) + '</span>' : none)
    + fact('Sector', esc(sector))
    + fact('Latest Report', r.reportName ? (report ? outLink(report, esc(r.reportName)) : esc(r.reportName)) : (report ? outLink(report, 'Open the report') : none))
    + fact('Report Year', year || none)
    + fact('Sustainability Page', landing ? outLink(landing, esc(hostOf(landing) || 'Open')) : none)
    + '</tbody></table>\n';
  const peers = (ctx.sectors.get(sector) || { rows: [] }).rows.length;
  const buttons = [
    report ? outLink(report, 'Open the report', 'pg-btn') : (landing ? outLink(landing, 'Sustainability page', 'pg-btn') : ''),
    sectorLink ? '<a class="pg-btn pg-btn-line" href="' + esc(sectorLink) + '">All ' + peers + ' ' + esc(sector) + ' compan' + (peers === 1 ? 'y' : 'ies') + '</a>' : ''
  ].filter(Boolean);
  if (buttons.length) body += '<p class="pg-actions">' + buttons.join(' ') + '</p>\n';
  if (says) body += saysPart(r, says, name, report);
  if (hist.length) {
    body += '<h2>Changes on the index</h2>\n<ul class="pg-list">'
      + hist.map(e => '<li><span class="pg-date">' + esc(prettyDate(e.date)) + '</span> ' + (e.type === 'company-added' ? 'Added to the index when the company joined the S&amp;P&nbsp;500.'
        : esc(e.reportName || (e.reportYear ? e.reportYear + ' report' : 'A report')) + ' added' + (e.previousYear ? '; it replaced the ' + esc(e.previousYear) + ' report.' : ', the first report listed for this company.')) + '</li>').join('') + '</ul>\n';
  }
  const corp = { '@type': 'Corporation', name: name, ...(r.ticker ? { tickerSymbol: r.ticker } : {}) };
  const title = who + ' Sustainability Report' + (report && year ? ' ' + year : '') + ' | ORGEL';
  const page = { '@type': 'WebPage', '@id': SITE + path, url: SITE + path, name: title.replace(/ \| ORGEL$/, ''), description,
    isPartOf: { '@type': 'WebSite', name: 'ORGEL Sustainability Report Index', url: SITE + '/' },
    publisher: { '@type': 'Organization', name: 'ORGEL', url: HOME }, about: corp };
  if (report) page.mainEntity = { '@type': 'Report', name: r.reportName || (name + ' Sustainability Report'), url: report, ...(notOwn ? {} : { publisher: corp }) };
  if (says) page.mainEntity.abstract = saysLines(says).map(x => x[0] + ': ' + x[1]).join(' ');
  const changed = lastChanged(r, ctx);
  if (changed) page.dateModified = changed;
  const trail = [{ name: 'Sustainability Report Index', item: SITE + '/' }].concat(sectorLink ? [{ name: sector, item: SITE + sectorLink }] : [], [{ name: name }]);
  const crumbs = { '@type': 'BreadcrumbList', itemListElement: trail.map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })) };
  return shell({ title, description, path, h1: name + ' Sustainability Report', lead, body, signup: ctx.signup, noindex: nothingPublished(r),
    crumbs: '<a href="/">Report Index</a>' + (sectorLink ? ' <span>\u203a</span> <a href="' + esc(sectorLink) + '">' + esc(sector) + '</a>' : ''),
    jsonld: { '@context': 'https://schema.org', '@graph': [crumbs, page] } });
}

const byName = (a, b) => String(a.company || '').toLowerCase().localeCompare(String(b.company || '').toLowerCase(), 'en');
// ---------- the new-reports page ----------
export function newPage(ctx) {
  // The change log also notes when a company joins the index; this page lists the reports only.
  const SHOW = 200, all = ctx.events.filter(e => e.type !== 'company-added'), evs = all.slice(0, SHOW), byT = new Map(ctx.rows.map(r => [r.ticker, r]));
  const title = 'New sustainability reports from S&P 500 companies | ORGEL';
  const description = 'Sustainability reports newly published by S&P 500 companies, newest first, each with a direct link to the report as the company publishes it.';
  let body;
  if (!evs.length) body = '<p>No reports have been added yet.</p>';
  else {
    const oldest = all[all.length - 1];
    body = '<p class="pg-count">' + all.length + ' report' + (all.length === 1 ? '' : 's') + ' added since ' + esc(prettyDate(oldest.date)) + (all.length > SHOW ? ' &middot; the newest ' + SHOW + ' are listed' : '') + '</p>\n<ul class="pg-list pg-new">\n'
      + evs.map(e => {
        const r = byT.get(e.ticker), u = httpOnly(e.reportUrl);
        const who = r ? '<a href="' + esc(ctx.pathOf(r)) + '">' + esc(displayName(r.company)) + '</a>' : esc(displayName(e.company || e.ticker));
        const what = esc(e.reportName || ((e.reportYear || '') + ' report').trim());
        return '<li><span class="pg-date">' + esc(prettyDate(e.date)) + '</span> ' + who + ' <span class="ticker">' + esc(e.ticker) + '</span> ' + (u ? outLink(u, what) : what)
          + (e.previousYear ? ' <span class="pg-note">replaced the ' + esc(e.previousYear) + ' report</span>' : ' <span class="pg-note">first report listed</span>') + '</li>';
      }).join('\n') + '\n</ul>';
  }
  // No row of links under the list (Kyle, 2026-11-27): the sign-up box is at the top of the page, and the feed is listed on /developers.
  const jsonld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Sustainability Report Index', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'New reports' }] },
    { '@type': 'CollectionPage', '@id': SITE + '/new', url: SITE + '/new', name: title.replace(/ \| ORGEL$/, ''), description,
      isPartOf: { '@type': 'WebSite', name: 'ORGEL Sustainability Report Index', url: SITE + '/' }, publisher: { '@type': 'Organization', name: 'ORGEL', url: HOME },
      ...(evs.length ? { dateModified: String(evs[0].date).slice(0, 10) } : {}) }] };
  return shell({ title, description, path: '/new', h1: 'New sustainability reports', body, jsonld, signup: ctx.signup,
    lead: 'Reports added to the index, newest first. Each one was traced to the company&rsquo;s own disclosure page and confirmed by a person before it was listed.',
    crumbs: '<a href="/">Report Index</a>' });
}

// ---------- sitemap.xml, data.csv, site.css ----------
export function sitemap(ctx, today) {
  const u = (p, lastmod) => '  <url><loc>' + esc(SITE + p) + '</loc>' + (lastmod ? '<lastmod>' + esc(lastmod) + '</lastmod>' : '') + '</url>';
  const newest = ctx.events.length ? String(ctx.events[0].date).slice(0, 10) : today;
  const lines = [u('/', ctx.dataUpdated || today), u('/developers'), u('/new', newest)];
  ctx.rows.filter(r => !nothingPublished(r)).sort(byName).forEach(r => lines.push(u(ctx.pathOf(r), lastChanged(r, ctx))));
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + lines.join('\n') + '\n</urlset>\n';
}
const CSV_COLS = [['company', 'Company'], ['ticker', 'Ticker'], ['sector', 'Sector'], ['reportName', 'Report Name'], ['reportYear', 'Report Year'], ['status', 'Status'], ['reportUrl', 'Report URL'], ['landingPageUrl', 'Landing Page URL']];
function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;            // never let a cell execute as a formula
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
// The same columns as /api/v1/reports?format=csv, as a plain file: no byte-order mark, \n line ends.
export function csv(rows) { return [CSV_COLS.map(c => c[1]).join(',')].concat(rows.map(r => CSV_COLS.map(c => csvCell(r[c[0]])).join(','))).join('\n') + '\n'; }
// The index page's own styles (its first <style> block) with the built pages' rules after them.
export function siteCss(indexHtml, extra) {
  const m = /<style[^>]*>([\s\S]*?)<\/style>/.exec(indexHtml);
  if (!m) throw new Error('index.html: no <style> block');
  return m[1].replace(/^\n+/, '') + '\n' + extra.trim() + '\n';
}
// The index page with its rows already in the table, in the order the page sorts them (company, A to Z).
export function indexPage(indexHtml, records, ctx) {
  const sorted = records.slice().sort((a, b) => String((a.fields || {})['Company Name'] || '').toLowerCase().localeCompare(String((b.fields || {})['Company Name'] || '').toLowerCase(), 'en'));
  return injectRows(indexHtml, sorted.map(rec => { const f = rec.fields || {}; const slug = ctx.slugs.get(String(f['Ticker'] || '').trim()); return rowHtml(f, slug ? '/company/' + slug : ''); }).join('\n'));
}

// ---------- the "not found" page ----------
export function notFoundPage(ctx) {
  return shell({ title: 'Page not found | ORGEL', description: 'This page is not on the ORGEL Sustainability Report Index.', path: '/404', h1: 'Page not found', noindex: true,
    lead: 'There is nothing at this address. The company may be listed under another name.',
    body: '<p class="pg-actions"><a class="pg-btn" href="/">Open the Report Index</a></p>' });
}

// ---------- the build ----------
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Not published: anything hidden, the output itself, and what is only for building.
const NOT_PUBLISHED = new Set(['dist', 'test', 'node_modules', 'build.mjs', 'pages.css', 'README.md', 'summaries.json']);
function copyTree(src, dst, skip) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, e.name), to = path.join(dst, e.name);
    if (skip(e.name, from)) continue;
    if (e.isDirectory()) copyTree(from, to, () => false);
    else if (e.isFile()) fs.copyFileSync(from, to);
  }
}

// Builds the site from `root` into `out` and returns what it did (the same object is written to build.json).
// The repository is copied first, exactly as it is. If anything after that goes wrong, that copy is
// what gets published - the index page then draws its table with its own script, as it always did -
// and build.json says ok: false with the reason. The build itself never fails a deploy.
export function build({ root, out, now = new Date() }) {
  const summary = { ok: false, builtAt: now.toISOString(), companies: 0, companyPages: 0, summaries: 0, problems: [] };
  const outAbs = path.resolve(out);
  fs.rmSync(outAbs, { recursive: true, force: true });
  copyTree(root, outAbs, (name, full) => name.startsWith('.') || NOT_PUBLISHED.has(name) || path.resolve(full) === outAbs);
  try {
    const read = f => fs.readFileSync(path.join(root, f), 'utf8');
    let records;
    try { records = JSON.parse(read('data.json')); } catch (e) { throw new Error('data.json could not be read: ' + e.message); }
    if (!Array.isArray(records)) throw new Error('data.json is not a list of companies');
    records = records.filter(rec => String(((rec && rec.fields) || {})['Company Name'] || '').trim());
    const rows = records.map(normalize);
    if (!rows.length) throw new Error('data.json has no companies');
    let events = [];
    try { events = JSON.parse(read('changes.json')).events || []; } catch (e) { summary.problems.push('changes.json could not be read, pages built without the list of changes: ' + e.message); }
    let summaries = [];
    if (fs.existsSync(path.join(root, 'summaries.json'))) {
      try { const list = JSON.parse(read('summaries.json')).summaries; if (!Array.isArray(list)) throw new Error('it holds no list of summaries'); summaries = list; }
      catch (e) { summary.problems.push('summaries.json could not be read, pages built without summaries: ' + e.message); }
    }
    const ctx = makeContext(rows, events, summaries), indexHtml = read('index.html');
    // SR13 writes meta.json only when it publishes new data, so its date is when the index's rows last changed.
    try { const d = String(JSON.parse(read('meta.json')).updatedAt || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) ctx.dataUpdated = d; } catch (e) { /* no meta.json: the sitemap dates the index with the build day */ }
    try { ctx.signup = signupBox(indexHtml); } catch (e) { summary.problems.push(e.message); }
    let guard = '';
    try { guard = ownerGuard(indexHtml); } catch (e) { summary.problems.push(e.message); }
    // Everything is worked out before anything is written, so a failure leaves the plain copy whole.
    const files = new Map();
    files.set('index.html', indexPage(indexHtml, records, ctx));
    files.set('site.css', siteCss(indexHtml, read('pages.css')));
    for (const r of rows) {
      try { files.set('company/' + ctx.slugs.get(r.ticker) + '.html', companyPage(r, ctx)); summary.companyPages++; }
      catch (e) { summary.problems.push('no page for ' + r.company + ': ' + e.message); }
    }
    files.set('new.html', newPage(ctx));
    files.set('404.html', notFoundPage(ctx));
    files.set('sitemap.xml', sitemap(ctx, now.toISOString().slice(0, 10)));
    files.set('data.csv', csv(rows));
    for (const [f, t] of files) if (f.endsWith('.html') && f !== 'index.html') files.set(f, addGuard(t, guard));
    for (const [f, text] of files) { const to = path.join(outAbs, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text, 'utf8'); }
    summary.companies = rows.length;
    summary.summaries = rows.filter(r => summaryOf(r, ctx)).length;
    summary.ok = true;
  } catch (e) {
    summary.problems.push(String((e && e.message) || e));
  }
  fs.writeFileSync(path.join(outAbs, 'build.json'), JSON.stringify(summary, null, 1) + '\n', 'utf8');
  return summary;
}

// Run as a program (Cloudflare Pages: build command "node build.mjs", output directory "dist").
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const s = build({ root: here, out: path.join(here, 'dist') });
  console.log((s.ok ? 'Built ' : 'NOT built (the repository was published as it is): ') + JSON.stringify(s));
}
