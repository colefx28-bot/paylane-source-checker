// The whole job without Apify, so it can be tested on its own.
import { linkResult, openPage, quoteResult, norm, MIN_QUOTE_CHARS } from './check.js';
import { extract, textToHtml } from './extract.js';

export async function runJob(input, { save, open = openPage, log = () => {}, parallel = 8 }) {
  const cache = new Map(), perHost = new Map(), silent = new Map();
  const get = (url) => {
    if (cache.has(url)) return cache.get(url);
    let host = url; try { host = new URL(url).hostname; } catch { /* openPage says NOT_A_URL */ }
    const job = (perHost.get(host) ?? Promise.resolve()).then(async () => { // one page at a time per site
      if ((silent.get(host) ?? 0) >= 2) return { state: 'unknown', reason: 'SITE_NOT_RESPONDING' };
      const p = await open(url);
      silent.set(host, p.reason === 'NO_RESPONSE' || p.reason === 'TIMED_OUT' ? (silent.get(host) ?? 0) + 1 : 0);
      return p;
    });
    perHost.set(host, job.catch(() => {})); cache.set(url, job); return job;
  };
  const max = Math.min(Math.max(1, input.maxResults ?? 100), 5000);
  const tasks = [], totals = { works: 0, broken: 0, confirmed: 0, not_found: 0, unclear: 0 };
  let results = 0, stopped = false;
  const add = (article, found) => {
    for (const q of found.quotes) tasks.push(async () => ({ kind: 'quote', article, quote: q.quote, linkText: null, ...quoteResult(q.quote, await Promise.all(q.urls.map(async (u) => [u, await get(u)]))) }));
    for (const l of found.links) tasks.push(async () => ({ kind: 'link', article, quote: null, linkText: l.text || null, sourceUrl: l.url, ...linkResult(await get(l.url)) }));
  };
  const quotesOn = input.checkQuotes !== false;
  for (const a of input.articleUrls ?? []) {
    const p = await open(String(a).trim());
    if (p.state !== 'ok' || !p.html) { log(`Could not read article ${a}: ${p.unreadable ?? p.reason}. Not charged.`); continue; }
    const f = extract(p.html, p.finalUrl, quotesOn); log(`${a}: ${f.links.length} links, ${f.quotes.length} quotes`); add(a, f);
  }
  if (input.text?.trim()) add('pasted text', extract(textToHtml(input.text), undefined, quotesOn));
  for (const s of input.sources ?? []) {
    const url = typeof s === 'string' ? s : s?.url, quote = typeof s === 'object' ? s?.quote : null;
    if (typeof url !== 'string') { log('Skipped a source with no url. Not charged.'); continue; }
    if (quote && norm(String(quote)).length < 8) { log(`Skipped a quote that is too short to check: ${quote}. Not charged.`); continue; }
    if (quote) tasks.push(async () => ({ kind: 'quote', article: null, quote: String(quote), linkText: null, ...quoteResult(String(quote), [[url, await get(url)]]) }));
    else add(null, { links: [{ url, text: '' }], quotes: [] });
  }
  if (tasks.length > max) log(`${tasks.length} links and quotes found; checking the first ${max}. Raise "Most results" for more.`);
  const queue = tasks.slice(0, max);
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (queue.length && !stopped) {
      const row = { ...(await queue.shift()()), checkedAt: new Date().toISOString() };
      if (stopped) return;
      results++; totals[row.status]++;
      if ((await save(row)) === false) stopped = true;
    }
  }));
  return { found: tasks.length, results, stopped, totals };
}
export { MIN_QUOTE_CHARS };
