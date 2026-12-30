import assert from 'node:assert/strict';
import { openPage, privateIp, urlProblem } from '../src/check.js';
import { extract, textToHtml } from '../src/extract.js';
import { runJob } from '../src/run.js';
let n = 0; const t = async (m, f) => { await f(); n++; console.log('ok', m); };
const fill = '<p>' + 'Plain filler text about nothing special. '.repeat(12) + '</p>', H = { 'content-type': 'text/html' };
const web = {
  'https://a.example.com/r': () => new Response(`<script>var z="only in the code of this page"</script><p>Prices rose <b>10.5&nbsp;percent</b> in March, the agency said on Friday.</p>${fill}`, { headers: H }),
  'https://a.example.com/404': () => new Response('', { status: 404 }), 'https://a.example.com/403': () => new Response('', { status: 403 }),
  'https://a.example.com/go': () => new Response(null, { status: 301, headers: { location: '/r' } }),
  'https://a.example.com/in': () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }),
  'https://a.example.com/app': () => new Response('<div id=root></div>', { headers: H }),
  'https://art.example.org/x': () => new Response(`<nav><a href="https://nav.example.com/">n</a></nav><article><p>It said “Prices rose 10.5 percent in March” in <a href="https://a.example.com/r">the report</a>.</p><p>It also said "Prices fell by forty percent overnight" <a href="https://a.example.com/r">here</a>.</p><p>See <a href="/own">ours</a> and <a href="https://a.example.com/404">this</a>.</p></article>`, { headers: H })
};
let hits = {}; const fetchFn = async (u) => { hits[u] = (hits[u] ?? 0) + 1; if (!web[u]) throw Object.assign(new TypeError('fetch failed'), { cause: { code: u.includes('fake') ? 'ENOTFOUND' : 'ECONNRESET' } }); return web[u](); };
const open = (u) => openPage(u, { fetchFn, lookupFn: async (h) => { if (h.includes('fake')) throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); return [{ address: h.includes('rebind') ? '10.0.0.5' : '93.184.216.34' }]; } });
const go = async (input, save) => { const rows = []; const s = await runJob(input, { open, save: save ?? (async (r) => { rows.push(r); }) }); return { rows, s }; };
const q = async (url, quote) => (await go({ sources: [{ url, quote }] })).rows[0].status, U = 'https://a.example.com';
await t('quotes: true, shortened, redirected, wrong number, invented, in code only', async () => {
  assert.equal(await q(U + '/r', 'Prices rose 10.5 percent in March'), 'confirmed'); assert.equal(await q(U + '/r', 'Prices rose ... the agency said on Friday'), 'confirmed'); assert.equal(await q(U + '/go', 'Prices rose 10.5 percent'), 'confirmed');
  assert.equal(await q(U + '/r', 'Prices rose 105 percent in March'), 'not_found'); assert.equal(await q(U + '/r', 'The moon is made of green cheese'), 'not_found'); assert.equal(await q(U + '/r', 'only in the code of this page'), 'unclear');
});
await t('links: broken only when it is really gone', async () => {
  const s = async (u) => (await go({ sources: [u] })).rows[0].status;
  assert.equal(await s(U + '/r'), 'works'); assert.equal(await s(U + '/404'), 'broken'); assert.equal(await s('https://fake.example.com/'), 'broken');
  for (const u of [U + '/403', 'https://down.example.com/', U + '/in', 'https://rebind.example.com/']) assert.equal(await s(u), 'unclear', u);
  assert.equal(await q(U + '/app', 'some long enough quote here'), 'unclear');
});
await t('article: right quotes with right links, no menus or own pages, each page opened once', async () => {
  hits = {}; const { rows, s } = await go({ articleUrls: ['https://art.example.org/x'] });
  assert.deepEqual(rows.filter((r) => r.kind === 'quote').map((r) => r.status).sort(), ['confirmed', 'not_found']); assert.deepEqual(rows.filter((r) => r.kind === 'link').map((r) => r.sourceUrl).sort(), [U + '/404', U + '/r']); assert.equal(hits[U + '/r'], 1); assert.equal(s.results, 4);
});
await t('pasted Markdown and bare links', async () => { const x = extract(textToHtml(`He wrote "Prices rose 10.5 percent in March" [here](${U}/r).\n\nAlso ${U}/404.`)); assert.equal(x.links.length, 2); assert.equal(x.links[1].url, U + '/404'); assert.deepEqual(x.quotes[0].urls, [U + '/r']); });
await t('titles are not quotes; a dead site is dropped after two tries', async () => {
  assert.equal(extract(`<p><a href="${U}/r">"The Long Title of the Cited Report"</a>. Publisher. "<a href="${U}/r">Another Long Title of a Report</a>".</p>`).quotes.length, 0);
  hits = {}; const { rows } = await go({ sources: [1, 2, 3, 4, 5].map((i) => `https://down.example.com/${i}`) }); assert.equal(Object.keys(hits).length, 2); assert.equal(rows.at(-1).reason, 'SITE_NOT_RESPONDING');
});
await t('limits: max results, spending limit, unreadable article costs nothing', async () => {
  assert.equal((await go({ sources: Array(9).fill(U + '/r'), maxResults: 3 })).rows.length, 3);
  let c = 0; const r = await runJob({ sources: Array(50).fill(U + '/r') }, { open, parallel: 1, save: async () => ++c < 5 }); assert.equal(c, 5); assert.equal(r.stopped, true);
  assert.equal((await go({ articleUrls: [U + '/404'] })).rows.length, 0);
});
await t('private addresses', () => { for (const i of ['10.1.1.1', '127.0.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '::1', 'fd00::1', '::ffff:10.0.0.1']) assert(privateIp(i), i); assert(!privateIp('8.8.8.8')); assert(!privateIp('2606:4700::1')); assert.equal(urlProblem('http://2130706433/'), 'IP_ADDRESS'); });
console.log(n, 'passed');
