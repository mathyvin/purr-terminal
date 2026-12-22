'use strict';
/* List prices of Anthropic per million tokens, used only as weights for the share of each project and model in the usage. No amount of money is ever shown:
   in a subscription this is not the bill, and how the limit of a subscription is counted is not published. The shares are an approximation.
   Source: platform.claude.com/docs/en/about-claude/pricing, read on 2026-12-17, the 5.6 models added on 2026-12-22. New model: add a line at the top of its family.
   [input, read from the cache, output]. Writing to the cache costs 1.25 times the input (kept 5 minutes) or 2 times (kept 1 hour). */
const PRICES = {
  fable: { '5.2': [8, 0.2, 40], '5.1': [10, 0.25, 50], '5': [10, 1, 50] },
  mythos: { '5.2': [8, 0.2, 40], '5.1': [10, 0.25, 50], '5': [10, 1, 50] },
  opus: { '5.6': [4, 0.2, 20], '5.5': [4, 0.2, 20], '5': [5, 0.5, 25], '4.8': [5, 0.5, 25], '4.7': [5, 0.5, 25], '4.6': [5, 0.5, 25], '4.5': [5, 0.5, 25], '4.1': [15, 1.5, 75], '4': [15, 1.5, 75] },
  sonnet: { '5.6': [2, 0.1, 10], '5.5': [2, 0.1, 10], '5': [2, 0.2, 10], '4.6': [3, 0.3, 15], '4.5': [3, 0.3, 15], '4': [3, 0.3, 15] },
  haiku: { '5.5': [0.1, 0.01, 0.5], '4.5': [1, 0.1, 5] }
};
/* Haiku 5.5 costs five times as much when the whole input of a request is over 100,000 tokens */
const LONG = { 'haiku 5.5': { over: 100000, times: 5 } };
const WRITE_5M = 1.25, WRITE_1H = 2, FAST = 2;
const FAMILY = /(fable|mythos|opus|sonnet|haiku)(?:-(\d{1,2}))?(?:-(\d{1,2}))?(?!\d)/;

/* The price line of a model name ("claude-opus-5-5", also with a date or a prefix). known is false if it is not in the table: then the newest of the family counts, without a family the newest Opus. */
function priceOf(model) {
  const m = FAMILY.exec(String(model ?? '').toLowerCase()), family = m ? m[1] : 'opus', list = PRICES[family], version = m && m[2] ? m[2] + (m[3] ? '.' + m[3] : '') : '';
  const hit = Object.hasOwn(list, version) ? version : ''; const used = hit || Object.keys(list).sort((a, b) => b - a)[0];
  return { key: `${family} ${used}`, price: list[used], known: !!hit };
}
/* The weight of one answer. r: { model, i, o, cw, cw1, cr, fast }, cw1 is the part of cw that is kept for an hour. */
function weigh(r) {
  const { key, price: [input, read, output] } = priceOf(r.model), hour = Math.min(r.cw1 || 0, r.cw), long = LONG[key];
  const times = (long && r.i + r.cw + r.cr > long.over ? long.times : 1) * (r.fast ? FAST : 1);
  return times * (r.i * input + (r.cw - hour) * input * WRITE_5M + hour * input * WRITE_1H + r.cr * read + r.o * output);
}
module.exports = { PRICES, priceOf, weigh };
