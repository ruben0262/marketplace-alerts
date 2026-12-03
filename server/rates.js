import { currencyCodes, convert } from '../shared/markets.js';

export { convert };

// Euro reference rates from the European Central Bank, published each working day.
// Stored in MongoDB so the web and worker processes share one copy; refreshed every
// six hours at most. If the ECB can't be reached, the last good copy is used, and on
// a brand-new server an approximate table keeps conversions working until then.
const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
const REFRESH_MS = 6 * 3600000, RETRY_MS = 15 * 60000;
export const fallbackRates = { EUR: 1, GBP: 0.86, PLN: 4.25, CZK: 24.5, HUF: 395, RON: 5.05, SEK: 11, DKK: 7.46 };

export function parseEcbRates(xml) {
  const rates = { EUR: 1 };
  for (const [, code, rate] of String(xml).matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    if (currencyCodes.includes(code) && Number(rate) > 0) rates[code] = Number(rate);
  }
  const date = String(xml).match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1] || null;
  return currencyCodes.every(code => rates[code]) ? { rates, date } : null;
}

export function createRates({ db, fetcher = fetch, now = () => Date.now() }) {
  const config = db.collection('serverConfig');
  let memory = null, pending = null;
  async function refresh(stored) {
    try {
      const response = await fetcher(ECB_URL, { signal: AbortSignal.timeout(10000) });
      const parsed = response.ok ? parseEcbRates(await response.text()) : null;
      if (!parsed) throw new Error('Unexpected exchange-rate response.');
      const value = { ...parsed, source: 'ecb', fetchedAt: new Date(now()), retryAt: null };
      await config.updateOne({ _id: 'exchangeRates' }, { $set: value }, { upsert: true });
      return value;
    } catch {
      const value = { ...(stored || { rates: fallbackRates, date: null, source: 'fallback', fetchedAt: null }), retryAt: new Date(now() + RETRY_MS) };
      await config.updateOne({ _id: 'exchangeRates' }, { $set: { retryAt: value.retryAt }, $setOnInsert: { rates: value.rates, date: value.date, source: value.source, fetchedAt: value.fetchedAt } }, { upsert: true });
      return value;
    }
  }
  const fresh = value => value && (value.retryAt ? value.retryAt > new Date(now()) : value.fetchedAt && now() - value.fetchedAt.getTime() < REFRESH_MS);
  return async function current() {
    if (!fresh(memory)) {
      pending ||= (async () => {
        const stored = await config.findOne({ _id: 'exchangeRates' });
        memory = fresh(stored) ? stored : await refresh(stored);
      })().finally(() => { pending = null; });
      await pending;
    }
    return { rates: { ...fallbackRates, ...memory.rates }, date: memory.date, source: memory.source };
  };
}
