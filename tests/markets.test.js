import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ObjectId } from 'mongodb';
import { setup, signup, send } from './helpers.js';
import { migrateSearchMarkets } from '../server/db.js';
import { createRates, parseEcbRates, convert, fallbackRates } from '../server/rates.js';
import { scanMarketplace, scanPlan } from '../server/integrations.js';
import { createWorker } from '../server/worker.js';
import { searchTerms, defaultCurrency, regionGroups, countries } from '../shared/markets.js';

let env;
before(async () => { env = await setup(); });
after(async () => env?.close());

test('regions group every Vinted country once, and terms split on commas without repeats', () => {
  const grouped = regionGroups.flatMap(group => group.countries);
  assert.deepEqual([...grouped].sort(), Object.keys(countries).sort());
  assert.deepEqual(regionGroups.find(group => group.id === 'uk').countries, ['GB']);
  assert.deepEqual(searchTerms(' leather  jacket ,Bomber jacket,, LEATHER JACKET '), ['leather jacket', 'Bomber jacket']);
  assert.equal(defaultCurrency(['FR', 'DE']), 'EUR');
  assert.equal(defaultCurrency(['PL']), 'PLN');
  assert.equal(defaultCurrency(['GB', 'FR']), 'GBP');
  assert.equal(defaultCurrency(['FR', 'PL']), 'EUR');
});

test('each search keeps its own countries and currency, and new searches start from the last choice', async () => {
  const { agent } = await signup(env.app, 'regions_user');
  const first = await send(agent, 'post', '/searches', { name: 'Jackets', query: ' leather jacket ,bomber jacket', vintedRegions: ['FR', 'PL', 'FR'] });
  assert.equal(first.status, 201);
  assert.equal(first.body.search.query, 'leather jacket, bomber jacket');
  assert.deepEqual(first.body.search.vintedRegions, ['FR', 'PL']);
  assert.equal(first.body.search.currency, 'EUR');
  const me = (await agent.get('/api/me')).body.user;
  assert.deepEqual(me.settings.vintedRegions, ['FR', 'PL']); assert.equal(me.settings.currency, 'EUR');
  const second = await send(agent, 'post', '/searches', { name: 'Cameras', query: 'film camera', currency: 'GBP', minPrice: 20, maxPrice: 80 });
  assert.deepEqual(second.body.search.vintedRegions, ['FR', 'PL']); assert.equal(second.body.search.currency, 'GBP');
});

test('editing what a search covers files the next results quietly; editing only the budget does not', async () => {
  const { agent } = await signup(env.app, 'reseed_user');
  const input = { name: 'Cameras', query: 'film camera', vintedRegions: ['GB'] };
  const { body: { search } } = await send(agent, 'post', '/searches', input);
  const searches = env.db.collection('searches'), id = new ObjectId(search._id);
  const initialized = async () => (await searches.findOne({ _id: id })).initializedSources;
  await searches.updateOne({ _id: id }, { $set: { initializedSources: ['vinted'] } });
  assert.equal((await send(agent, 'put', `/searches/${search._id}`, { ...input, maxPrice: 90 })).status, 200);
  assert.deepEqual(await initialized(), ['vinted']);
  for (const change of [{ vintedRegions: ['GB', 'IE'] }, { query: 'film camera, rangefinder' }]) {
    await searches.updateOne({ _id: id }, { $set: { initializedSources: ['vinted'] } });
    assert.equal((await send(agent, 'put', `/searches/${search._id}`, { ...input, ...change })).status, 200);
    assert.deepEqual(await initialized(), []);
  }
});

test('searches saved before per-search countries take the account’s countries and a matching currency', async () => {
  const userId = new ObjectId();
  await env.db.collection('users').insertOne({ _id: userId, username: 'legacy_regions', settings: { vintedRegions: ['HU'], ebayRegions: ['DE'] } });
  const { insertedId } = await env.db.collection('searches').insertOne({ userId, name: 'Old', query: 'boxraw', sources: ['vinted'] });
  assert.equal(await migrateSearchMarkets(env.db), 1);
  const migrated = await env.db.collection('searches').findOne({ _id: insertedId });
  assert.deepEqual(migrated.vintedRegions, ['HU']); assert.deepEqual(migrated.ebayRegions, ['DE']); assert.equal(migrated.currency, 'HUF');
  assert.equal(await migrateSearchMarkets(env.db), 0);
});

test('exchange rates come from the ECB, are cached, and fall back when it cannot be reached', async () => {
  const xml = `<Cube time='2026-12-02'><Cube currency='USD' rate='1.05'/>${Object.entries(fallbackRates).filter(([code]) => code !== 'EUR').map(([code, rate]) => `<Cube currency='${code}' rate='${rate * 1.01}'/>`).join('')}</Cube>`;
  const parsed = parseEcbRates(xml);
  assert.equal(parsed.date, '2026-12-02'); assert.equal(parsed.rates.EUR, 1); assert.equal(parsed.rates.USD, undefined);
  assert.equal(parseEcbRates('<Cube currency="GBP" rate="0.8"/>'), null);
  const db = env.db, calls = [];
  await db.collection('serverConfig').deleteOne({ _id: 'exchangeRates' });
  try {
    const rates = createRates({ db, fetcher: async url => { calls.push(url); return { ok: true, text: async () => xml }; } });
    assert.equal((await rates()).source, 'ecb');
    assert.equal((await rates()).rates.GBP, fallbackRates.GBP * 1.01);
    assert.equal(calls.length, 1);
    // A second process reads the stored copy instead of fetching again.
    const other = createRates({ db, fetcher: async () => { throw new Error('should not fetch'); } });
    assert.equal((await other()).date, '2026-12-02');
    await db.collection('serverConfig').deleteOne({ _id: 'exchangeRates' });
    const offline = createRates({ db, fetcher: async () => { throw new Error('offline'); } });
    const fallback = await offline();
    assert.equal(fallback.source, 'fallback'); assert.equal(fallback.rates.PLN, fallbackRates.PLN);
    assert.ok(Math.abs(convert(100, 'GBP', 'EUR', fallback.rates) - 100 / fallbackRates.GBP) < 1e-9);
    assert.equal(convert(50, 'EUR', 'EUR', fallback.rates), 50);
  } finally {
    await db.collection('serverConfig').updateOne({ _id: 'exchangeRates' }, { $set: { rates: fallbackRates, date: 'test', source: 'test', fetchedAt: new Date(Date.now() + 3650 * 86400000), retryAt: null } }, { upsert: true });
  }
  const { agent } = await signup(env.app, 'rates_user');
  const response = await agent.get('/api/rates');
  assert.equal(response.status, 200); assert.equal(response.body.rates.EUR, 1);
});

test('a scan covers each term on each chosen site, with time to match', () => {
  const plan = scanPlan('vinted', { query: 'jacket, coat', sources: ['vinted'], vintedRegions: ['GB', 'FR', 'PL'], currency: 'GBP' });
  assert.deepEqual(plan.terms, ['jacket', 'coat']);
  assert.deepEqual(plan.sites.map(site => [site.country, site.domain, site.currency]), [['GB', 'co.uk', 'GBP'], ['FR', 'fr', 'EUR'], ['PL', 'pl', 'PLN']]);
  assert.equal(plan.currency, 'GBP'); assert.equal(plan.timeoutMs, 150000);
  const ebay = scanPlan('ebay', { query: 'jacket', sources: ['ebay'], ebayRegions: ['DE'] });
  assert.deepEqual(ebay.sites, [{ country: 'DE', currency: 'EUR' }]); assert.equal(ebay.currency, 'EUR');
  assert.equal(scanPlan('vinted', { query: 'a, b, c, d, e', vintedRegions: Object.keys(countries) }).timeoutMs, 900000);
});

test('the scanner receives the sites, terms, currency and rates, the server’s eBay keys, and no Telegram secrets', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scout-bridge-'));
  const fake = join(directory, 'python');
  await writeFile(fake, '#!/usr/bin/env node\nlet input = "";\nprocess.stdin.on("data", d => input += d).on("end", () => console.log(JSON.stringify({ items: [], scanned: 0, payload: JSON.parse(input) })));\n');
  await chmod(fake, 0o755);
  const previous = process.env.PYTHON_BIN;
  process.env.PYTHON_BIN = fake;
  try {
    const user = { _id: new ObjectId(), settings: { vintedRegions: ['GB'] } };
    const secrets = { telegramBotToken: '1:secret', telegramChatId: '1', deeplApiKey: 'deepl' };
    const search = { name: 'Jackets', query: 'jacket, coat', sources: ['vinted', 'ebay'], vintedRegions: ['GB', 'PL'], ebayRegions: ['DE'], currency: 'GBP' };
    const vinted = (await scanMarketplace({ source: 'vinted', search, user, secrets, ebayKeys: { clientId: 'id', clientSecret: 'secret' }, rates: { rates: fallbackRates } })).payload;
    assert.deepEqual(vinted.terms, ['jacket', 'coat']); assert.equal(vinted.currency, 'GBP'); assert.equal(vinted.rates.PLN, fallbackRates.PLN);
    assert.deepEqual(vinted.sites.map(site => site.domain), ['co.uk', 'pl']);
    assert.deepEqual(vinted.secrets, { deeplApiKey: 'deepl' });
    const ebay = (await scanMarketplace({ source: 'ebay', search, user, secrets, ebayKeys: { clientId: 'id', clientSecret: 'secret' }, rates: { rates: fallbackRates } })).payload;
    assert.deepEqual(ebay.secrets, { deeplApiKey: 'deepl', ebayClientId: 'id', ebayClientSecret: 'secret' });
    assert.deepEqual(ebay.sites, [{ country: 'DE', currency: 'EUR' }]);
  } finally {
    if (previous === undefined) delete process.env.PYTHON_BIN; else process.env.PYTHON_BIN = previous;
  }
});

test('the worker scans eBay with the server’s keys and passes today’s rates', async () => {
  const { user } = await signup(env.app, 'worker_markets');
  const userId = new ObjectId(user.id), calls = [];
  await env.db.collection('searches').insertOne({ userId, name: 'Both', query: 'jacket', sources: ['vinted', 'ebay'], vintedRegions: ['FR'], ebayRegions: ['GB'], currency: 'EUR', active: true, nextRunAt: new Date(0), initializedSources: [], statuses: {}, requiredBrands: [], excludedSizes: [], includeKeywords: [], excludeKeywords: [], includeAnyGroups: [], ebayCategoryIds: [], vintedCatalogIds: [] });
  const scan = async args => { calls.push(args); return { items: [], scanned: 0 }; };
  const keyless = createWorker({ db: env.db, vault: env.vault, scan, ebayKeys: { clientId: '', clientSecret: '' } });
  await keyless.scanNext(userId);
  assert.deepEqual(calls.map(call => call.source), ['vinted']);
  assert.equal((await env.db.collection('searches').findOne({ userId })).statuses.ebay.message, 'eBay isn’t available on this server right now.');
  await env.db.collection('searches').updateOne({ userId }, { $set: { nextRunAt: new Date(0) } });
  const keyed = createWorker({ db: env.db, vault: env.vault, scan, ebayKeys: { clientId: 'id', clientSecret: 'secret' } });
  await keyed.scanNext(userId);
  const ebay = calls.find(call => call.source === 'ebay');
  assert.deepEqual(ebay.ebayKeys, { clientId: 'id', clientSecret: 'secret' });
  assert.equal(ebay.rates.rates.EUR, 1); assert.equal(ebay.search.currency, 'EUR');
});
