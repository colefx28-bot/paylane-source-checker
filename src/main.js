import { Actor, log } from 'apify';
import { runJob } from './run.js';
await Actor.init();
const input = (await Actor.getInput()) ?? {};
if (!input.articleUrls?.length && !input.text?.trim() && !input.sources?.length) await Actor.fail('Give me an article URL, pasted text, or a list of sources.');
// A clear answer costs one "clear-answer" event. "Unclear" rows are saved free.
// Turn off the automatic per-row charge in Console, or people pay twice.
// When the person's spending limit is reached, stop.
const summary = await runJob(input, { log: (m) => log.info(m), save: async (row) => !(await (row.status === 'unclear' ? Actor.pushData(row) : Actor.pushData(row, 'clear-answer')))?.eventChargeLimitReached });
await Actor.setValue('SUMMARY', summary);
const t = summary.totals;
await Actor.exit(`${summary.results} checked: ${t.broken} broken, ${t.not_found} quotes not found, ${t.unclear} unclear, ${t.works + t.confirmed} good.${summary.stopped ? ' Stopped at your spending limit.' : ''}`);
