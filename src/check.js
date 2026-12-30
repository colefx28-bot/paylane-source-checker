// Opens a cited page once and answers: does it exist, and are these words on it?
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import * as cheerio from 'cheerio';

const TIMEOUT_MS = 20_000;
const MAX_HTML = 5_000_000;
const MAX_PDF = 20_000_000;
export const MIN_QUOTE_CHARS = 20;
export const UA = 'PaylaneSourceChecker/0.1 (+https://pay-lane.com/verify)';

export function urlProblem(raw) {
  let u; try { u = new URL(raw); } catch { return 'NOT_A_URL'; }
  if (!/^https?:$/.test(u.protocol)) return 'ONLY_HTTP_AND_HTTPS';
  if (u.username || u.password) return 'CREDENTIALS_IN_URL';
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (h.startsWith('[') || isIP(h)) return 'IP_ADDRESS';
  if (!h.includes('.') || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|onion)$/.test(h)) return 'PRIVATE_HOST';
  return null;
}
/** Addresses inside a private network, where a public page cannot live. */
export function privateIp(ip) {
  const v4 = ip.replace(/^::ffff:/i, '');
  if (isIP(v4) === 4) { const [a, b] = v4.split('.').map(Number); return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168); }
  return /^(::1?$|f[cd]|fe[89ab])/i.test(ip);
}
/** Letters and digits only, so spacing, markup and curly quotes do not matter.
 *  Decimal points and minus signs are kept: 10.5 never equals 105. */
export const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/[\u2012-\u2015\u2212]/g, '-')
  .replace(/(\d)[.,](?=\d)/g, '$1_').replace(/-(?=\d)/g, '~').replace(/[^\p{L}\p{N}_~%]+/gu, '');
/** Parts of a quote around "..." or [edits], so an honest shortened quote passes. */
export const quoteParts = (q) => q.split(/\s*(?:\.\s?\.\s?\.|…|\[[^\]]*\])\s*/).map(norm).filter((p) => p.length >= 8);

async function readCapped(res, max) {
  const parts = []; let size = 0;
  for await (const c of res.body ?? []) { size += c.length; parts.push(c); if (size > max) return { buf: Buffer.concat(parts), cut: true }; }
  return { buf: Buffer.concat(parts), cut: false };
}
const isGone = (e) => { for (let x = e; x; x = x.cause) if (x.code === 'ENOTFOUND') return true; return false; };

/** -> {state: ok|gone|unknown, reason, httpStatus?, finalUrl?, text?, raw?, cut?} */
export async function openPage(start, { fetchFn = fetch, lookupFn = lookup } = {}) {
  let url = start;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    for (let hop = 0; hop < 6; hop++) {
      const bad = urlProblem(url);
      if (bad) return { state: hop === 0 && bad === 'NOT_A_URL' ? 'gone' : 'unknown', reason: bad };
      const ips = await lookupFn(new URL(url).hostname, { all: true });
      if (ips.some((i) => privateIp(i.address))) return { state: 'unknown', reason: 'PRIVATE_HOST' };
      const res = await fetchFn(url, { redirect: 'manual', signal, headers: { 'user-agent': UA, accept: 'text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5' } });
      const to = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && to) { await res.body?.cancel().catch(() => {}); url = new URL(to, url).toString(); continue; }
      const at = { httpStatus: res.status, finalUrl: url };
      if (res.status === 404 || res.status === 410) { await res.body?.cancel().catch(() => {}); return { state: 'gone', reason: 'PAGE_NOT_FOUND', ...at }; }
      if (!res.ok) { await res.body?.cancel().catch(() => {}); return { state: 'unknown', reason: 'SITE_REFUSED_OR_FAILED', ...at }; }
      const type = (res.headers.get('content-type') ?? '').toLowerCase();
      const pdf = type.includes('pdf') || (/octet-stream/.test(type) && /\.pdf($|\?)/i.test(url));
      if (!pdf && type && !/text\/|json|xml/.test(type)) { await res.body?.cancel().catch(() => {}); return { state: 'ok', reason: 'PAGE_LOADS', unreadable: 'UNREADABLE_FILE_TYPE', ...at }; }
      const { buf, cut } = await readCapped(res, pdf ? MAX_PDF : MAX_HTML);
      if (pdf) {
        if (cut) return { state: 'ok', reason: 'PAGE_LOADS', unreadable: 'PDF_TOO_LARGE', ...at };
        try {
          const { extractText, getDocumentProxy } = await import('unpdf');
          const { text } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true });
          return { state: 'ok', reason: 'PAGE_LOADS', text: norm(text.replace(/-\s*\n\s*/g, '')), raw: '', ...(norm(text).length < 200 ? { unreadable: 'PDF_HAS_NO_TEXT' } : {}), ...at };
        } catch { return { state: 'ok', reason: 'PAGE_LOADS', unreadable: 'PDF_NOT_READABLE', ...at }; }
      }
      const body = buf.toString('utf8');
      const html = /html|xml/.test(type) || !type;
      let text = body;
      if (html) { const $ = cheerio.load(body); $('script,style,noscript,template').remove(); text = $.root().text(); }
      return { state: 'ok', reason: 'PAGE_LOADS', text: norm(text), raw: html ? norm(body.replace(/<[^>]{0,2000}>/g, ' ')) : '', cut, html: html ? body : undefined, ...at };
    }
    return { state: 'unknown', reason: 'TOO_MANY_REDIRECTS' };
  } catch (e) {
    if (signal.aborted) return { state: 'unknown', reason: 'TIMED_OUT' };
    if (isGone(e)) return { state: 'gone', reason: 'DOMAIN_DOES_NOT_EXIST' };
    return { state: 'unknown', reason: 'NO_RESPONSE' };
  }
}

export function linkResult(p) {
  const { httpStatus = null, finalUrl = null, reason } = p;
  return { status: p.state === 'ok' ? 'works' : p.state === 'gone' ? 'broken' : 'unclear', reason, httpStatus, finalUrl };
}
/** Quote against every page linked beside it. Found on any one is enough. */
export function quoteResult(quote, pages) {
  const parts = quoteParts(quote);
  let unclear = null, gone = null, read = null;
  for (const [url, p] of pages) {
    const at = { sourceUrl: url, httpStatus: p.httpStatus ?? null, finalUrl: p.finalUrl ?? null };
    if (p.state === 'gone') { gone ??= { ...at, reason: p.reason }; continue; }
    if (p.state !== 'ok' || p.unreadable) { unclear ??= { ...at, reason: p.unreadable ?? p.reason }; continue; }
    if (parts.length && parts.every((x) => p.text.includes(x))) return { status: 'confirmed', reason: 'QUOTE_FOUND', ...at };
    if (parts.every((x) => p.raw?.includes(x))) unclear ??= { ...at, reason: 'QUOTE_ONLY_IN_PAGE_CODE' };
    else if (p.cut) unclear ??= { ...at, reason: 'PAGE_TOO_LARGE' };
    else if (p.text.length < 200) unclear ??= { ...at, reason: 'PAGE_MAY_NEED_JAVASCRIPT' };
    else read ??= { ...at, reason: 'QUOTE_NOT_ON_PAGE' };
  }
  if (unclear) return { status: 'unclear', ...unclear };
  if (read) return { status: 'not_found', ...read };
  return { status: 'broken', ...gone };
}
