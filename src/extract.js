// Finds the links and quotes in an article, and which links sit beside each quote.
import * as cheerio from 'cheerio';
import { MIN_QUOTE_CHARS, norm } from './check.js';

const QUOTE = /[“"]([^“”"]{15,800})[”"]/g;
const words = (s) => s.trim().split(/\s+/).length;

/** Markdown links and bare URLs become HTML links, so one path handles all. */
export function textToHtml(t) {
  if (/<(p|a|div|article|li|br)\b/i.test(t)) return t;
  const esc = t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const linked = esc.replace(/\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"”)\]]+)/g, (_, a, u, bare) => {
    const href = (u ?? bare).replace(/[.,;:!?]+$/, ''); return `<a href="${href.replace(/"/g, '%22')}">${a ?? href}</a>`; });
  return linked.split(/\n\s*\n/).map((p) => `<p>${p}</p>`).join('\n');
}

export function extract(html, baseUrl, wantQuotes = true) {
  const $ = cheerio.load(html);
  $('script,style,noscript,template,nav,header,footer,aside,form').remove();
  let root = $('article').first(); if (!root.length) root = $('main').first(); if (!root.length) root = $('body');
  const own = baseUrl ? new URL(baseUrl).hostname.replace(/^www\./, '') : null;
  const abs = (h) => { try { const u = new URL(h, baseUrl); u.hash = ''; return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch { return null; } };
  const external = (u) => u && (!own || new URL(u).hostname.replace(/^www\./, '') !== own);
  const links = new Map(), quotes = [], seen = new Set();
  root.find('a[href]').each((_, a) => { const u = abs($(a).attr('href')); if (external(u) && !links.has(u)) links.set(u, $(a).text().trim().replace(/\s+/g, ' ').slice(0, 200)); });
  if (wantQuotes) root.find('p,li,blockquote,td,figcaption').each((_, el) => {
    if ($(el).find('p,li,blockquote').length) return; // the inner block handles it
    const beside = [...new Set($(el).find('a[href]').map((__, a) => abs($(a).attr('href'))).get().filter(external))].slice(0, 5);
    if (!beside.length) return;
    // "Some Title" that is itself the link text names the source; it is not a quote from it.
    const titles = $(el).find('a[href],cite').map((__, a) => norm($(a).text())).get().filter((x) => x.length >= 8);
    for (const m of $(el).text().matchAll(QUOTE)) {
      const q = m[1].trim().replace(/\s+/g, ' ').replace(/[,.;]$/, ''), k = norm(q) + beside.join();
      if (words(q) < 4 || norm(q).length < MIN_QUOTE_CHARS || seen.has(k) || titles.some((x) => x.includes(norm(q)) || (norm(q).includes(x) && x.length > norm(q).length * 0.6))) continue;
      seen.add(k); quotes.push({ quote: q, urls: beside });
    }
  });
  return { links: [...links].map(([url, text]) => ({ url, text })), quotes };
}
