import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ObjectId } from 'mongodb';
import { setup, signup, send } from './helpers.js';
import { scanMarketplace, scanPlan, sendAlert } from '../server/integrations.js';
import { createWorker } from '../server/worker.js';
import { pushPayload } from '../server/push.js';
import { productEmail } from '../server/mailer.js';
import { fallbackRates } from '../server/rates.js';
import { countries, countryCodes, facebookPlaces, facebookPlaceIds, facebookCoverage, facebookInterval, MAX_FACEBOOK_PLACES, FACEBOOK_RADIUS_KM, defaultCurrency, currenciesFor, marketplaceName } from '../shared/markets.js';

// The connection test and the worker scan through this stand-in for the Python scanner.
let env, scans = [], scanFailure = null;
const scanned = (place, id, title, price, currency, city) => ({ source: 'facebook', productId: id, title, price, currency, url: `https://www.facebook.com/marketplace/item/${id}/`, image: `https://scontent.example.test/${id}.jpg`, attributes: { Location: city }, marketplace: `facebook:${place}`, description: '' });
before(async () => {
  env = await setup({ scan: async args => { scans.push(args); if (scanFailure) throw scanFailure; return { items: [], scanned: 18, warning: null }; } });
});
after(async () => env?.close());

// Places saved searches already hold: they must keep working.
const ORIGINAL_PLACES = 'london birmingham manchester liverpool sheffield bristol nottingham coventry swindon bournemouth newcastle glasgow edinburgh belfast dublin cork galway paris marseille lyon toulouse brussels antwerp ghent amsterdam rotterdam the-hague utrecht luxembourg berlin hamburg munich cologne frankfurt stuttgart vienna graz salzburg madrid barcelona valencia seville malaga lisbon porto albufeira rome milan naples turin palermo catania copenhagen aarhus odense stockholm gothenburg malmo helsinki tampere warsaw krakow poznan lodz vilnius kaunas klaipeda prague brno ostrava bratislava kosice budapest debrecen szeged bucharest iasi timisoara constanta ljubljana maribor zagreb split dubrovnik athens thessaloniki patras'.split(' ');
const distanceKm = (a, b) => {
  const rad = degrees => degrees * Math.PI / 180, h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

test('every Facebook place is a town in a Scout country, with its own link and coordinates', () => {
  assert.ok(facebookPlaceIds.length > 200, `${facebookPlaceIds.length} places`);
  assert.deepEqual(ORIGINAL_PLACES.filter(id => !facebookPlaces[id]), [], 'every place a saved search may hold still exists');
  const links = facebookPlaceIds.map(id => facebookPlaces[id].link || id);
  assert.equal(new Set(links).size, links.length, 'no two places share a Facebook link');
  for (const id of facebookPlaceIds) {
    const place = facebookPlaces[id];
    assert.ok(countries[place.country], `${id} is in a Scout country`);
    assert.match(id, /^[a-z]+(-[a-z]+)*$/, `${id} is a readable key`);
    assert.match(place.link || id, /^([a-z]+|\d{12,17})$/, `${id} links the way Facebook does`);
    assert.ok(place.lat > 34 && place.lat < 71 && place.lng > -11 && place.lng < 30, `${id} is in Europe`);
  }
  assert.deepEqual(countryCodes.filter(code => !facebookPlaceIds.some(id => facebookPlaces[id].country === code)), [], 'every country has a place');
  // Cities Facebook didn't know by name now search by their place ID, checked live.
  assert.deepEqual(['nice', 'leipzig', 'zaragoza'].map(id => facebookPlaces[id].link), ['111932052159418', '110313098992271', '106252896078918']);
  // Links that turned out to search somewhere else entirely are left out.
  for (const wrong of ['104029736299647', '112739992073844']) assert.ok(!links.includes(wrong), `${wrong} searches elsewhere`);
});

test('covering a country takes its fewest places that reach most of its people, within one search’s limit', () => {
  assert.equal(FACEBOOK_RADIUS_KM, 65);
  for (const code of countryCodes) {
    const cover = facebookCoverage[code];
    assert.ok(Array.isArray(cover) && cover.length >= 1 && cover.length <= MAX_FACEBOOK_PLACES, `${code} has a coverage within the limit`);
    assert.equal(new Set(cover).size, cover.length);
    for (const id of cover) assert.equal(facebookPlaces[id]?.country, code, `${id} is in ${code}`);
    // Spread out, not stacked: no two of a country's places sit within a few km of each other.
    for (const [i, a] of cover.entries()) for (const b of cover.slice(i + 1)) assert.ok(distanceKm(facebookPlaces[a], facebookPlaces[b]) > 20, `${a} and ${b} overlap`);
  }
  // The cities people know are the ones covering their countries.
  const known = { GB: ['london', 'birmingham', 'manchester'], FR: ['paris', 'marseille', 'lyon'], DE: ['berlin', 'hamburg', 'munich'], ES: ['madrid', 'barcelona'], IT: ['rome', 'milan'], IE: ['dublin', 'cork'] };
  for (const [code, ids] of Object.entries(known)) assert.deepEqual(ids.filter(id => !facebookCoverage[code].includes(id)), [], `${code} is covered from its main cities`);
});

test('a budget’s currency follows the places as it does the countries', () => {
  assert.equal(defaultCurrency([], [], ['facebook'], ['paris', 'berlin']), 'EUR');
  assert.equal(defaultCurrency([], [], ['facebook'], ['warsaw']), 'PLN');
  assert.equal(defaultCurrency(['FR'], [], ['vinted', 'facebook'], ['london']), 'GBP');
  assert.equal(defaultCurrency(['FR'], [], ['vinted'], ['london']), 'EUR', 'places only count when Facebook is chosen');
  assert.deepEqual(currenciesFor(['GB'], [], ['vinted', 'facebook'], ['prague', 'london']), ['GBP', 'CZK']);
});

test('alerts name Facebook and the place the listing was found around', () => {
  assert.equal(marketplaceName('facebook', 'facebook:london'), 'Facebook near London');
  assert.equal(marketplaceName('facebook', 'facebook:the-hague'), 'Facebook near The Hague');
  assert.equal(marketplaceName('facebook', 'facebook:atlantis'), 'Facebook Marketplace');
  assert.equal(marketplaceName('vinted', 'www.vinted.fr'), 'Vinted France');
  const rates = { EUR: 1, GBP: 0.86 };
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'facebook', currency: 'GBP', searchName: 'Bikes' }, { price: '70.00', currency: 'EUR', marketplace: 'facebook:paris' }, rates).body, '€70 (≈ £60) on Facebook near Paris for Bikes');
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'facebook' }, { price: null, marketplace: 'facebook:london' }).body, 'New on Facebook near London');
});

test('Telegram and email alerts for a Facebook find say where it is', async () => {
  const match = { ...scanned('london', '101', 'Carrera road bike', '55.00', 'GBP', 'Colchester'), searchName: 'Bikes' };
  const calls = [];
  await sendAlert({ telegramChatId: '1' }, match, async (...args) => calls.push(args));
  assert.match(calls[0][2].caption, /Found on Facebook near London/);
  assert.match(calls[0][2].caption, /Location: Colchester/);
  assert.equal(calls[0][2].reply_markup.inline_keyboard[0][0].url, 'https://www.facebook.com/marketplace/item/101/');
  assert.match(productEmail(match, 'me@example.com').text, /Marketplace: Facebook near London/);
  await sendAlert({ telegramChatId: '1' }, { ...match, source: 'vinted', marketplace: 'www.vinted.co.uk' }, async (...args) => calls.push(args));
  assert.match(calls[1][2].caption, /Found on Vinted UK/);
});

test('a Facebook search keeps its places, and the next search starts from them', async () => {
  const { agent } = await signup(env.app, 'facebook_places');
  const created = await send(agent, 'post', '/searches', { name: 'Bikes', query: 'road bike', sources: ['facebook'], facebookLocations: ['paris', 'berlin', 'paris'] });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.search.sources, ['facebook']);
  assert.deepEqual(created.body.search.facebookLocations, ['paris', 'berlin']);
  assert.equal(created.body.search.currency, 'EUR');
  const me = (await agent.get('/api/me')).body.user;
  assert.deepEqual(me.settings.facebookLocations, ['paris', 'berlin']);
  const next = await send(agent, 'post', '/searches', { name: 'Lamps', query: 'lamp', sources: ['vinted', 'facebook'] });
  assert.deepEqual(next.body.search.facebookLocations, ['paris', 'berlin']);
});

test('a new account looks around London until it chooses somewhere else', async () => {
  const { agent, user } = await signup(env.app, 'facebook_default');
  assert.deepEqual(user.settings.facebookLocations, ['london']);
  const created = await send(agent, 'post', '/searches', { name: 'Desk', query: 'desk', sources: ['facebook'] });
  assert.deepEqual(created.body.search.facebookLocations, ['london']);
  assert.equal(created.body.search.currency, 'GBP');
});

test('Facebook places are checked: known places only, at least one and at most fifteen', async () => {
  const { agent } = await signup(env.app, 'facebook_validation');
  const attempt = body => send(agent, 'post', '/searches', { name: 'Bikes', query: 'bike', sources: ['facebook'], ...body });
  const cases = [
    [{ facebookLocations: ['atlantis'] }, 'Choose Facebook places from the list.'],
    [{ facebookLocations: [] }, 'Choose at least one Facebook place.'],
    [{ facebookLocations: facebookPlaceIds.slice(0, MAX_FACEBOOK_PLACES + 1) }, 'Choose up to 15 Facebook places.'],
    [{ sources: [] }, 'Choose at least one marketplace.'],
  ];
  for (const [body, message] of cases) {
    const response = await attempt(body);
    assert.equal(response.status, 400, message);
    assert.equal(response.body.error, message);
  }
  assert.equal((await attempt({ sources: ['gumtree'] })).status, 400);
  assert.equal((await attempt({ facebookLocations: facebookPlaceIds.slice(0, MAX_FACEBOOK_PLACES) })).status, 201, 'a whole country and a few more fit');
  assert.equal((await send(agent, 'patch', '/settings', { settings: { facebookLocations: ['atlantis'] } })).status, 400);
});

test('choosing other Facebook places files the next results quietly; a new budget does not', async () => {
  const { agent } = await signup(env.app, 'facebook_reseed');
  const input = { name: 'Bikes', query: 'road bike', sources: ['facebook'], facebookLocations: ['london'] };
  const { body: { search } } = await send(agent, 'post', '/searches', input);
  const searches = env.db.collection('searches'), id = new ObjectId(search._id);
  const initialized = async () => (await searches.findOne({ _id: id })).initializedSources;
  await searches.updateOne({ _id: id }, { $set: { initializedSources: ['facebook'] } });
  assert.equal((await send(agent, 'put', `/searches/${search._id}`, { ...input, maxPrice: 300 })).status, 200);
  assert.deepEqual(await initialized(), ['facebook']);
  assert.equal((await send(agent, 'put', `/searches/${search._id}`, { ...input, facebookLocations: ['london', 'bristol'] })).status, 200);
  assert.deepEqual(await initialized(), []);
});

test('a Facebook scan covers each item around each place, with Facebook’s link and the place’s currency', () => {
  const plan = scanPlan('facebook', { query: 'road bike, gravel bike', sources: ['facebook'], facebookLocations: ['london', 'ghent'], currency: 'GBP' });
  assert.deepEqual(plan.terms, ['road bike', 'gravel bike']);
  assert.deepEqual(plan.sites, [
    { place: 'london', link: 'london', name: 'London', country: 'GB', latitude: 51.5074, longitude: -0.1278, currency: 'GBP' },
    { place: 'ghent', link: '102155463159279', name: 'Ghent', country: 'BE', latitude: 51.0543, longitude: 3.7174, currency: 'EUR' },
  ]);
  assert.equal(plan.currency, 'GBP');
  assert.equal(plan.timeoutMs, 120000);
  assert.equal(scanPlan('facebook', { query: 'a, b, c, d, e', sources: ['facebook'], facebookLocations: ['london', 'paris', 'berlin', 'rome', 'madrid'] }).timeoutMs, 435000);
});

test('the scanner gets the places and no secrets but the translation key', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scout-facebook-bridge-'));
  const fake = join(directory, 'python');
  await writeFile(fake, '#!/usr/bin/env node\nlet input = "";\nprocess.stdin.on("data", d => input += d).on("end", () => console.log(JSON.stringify({ items: [], scanned: 0, payload: JSON.parse(input) })));\n');
  await chmod(fake, 0o755);
  const previous = process.env.PYTHON_BIN;
  process.env.PYTHON_BIN = fake;
  try {
    const user = { _id: new ObjectId(), settings: {} };
    const search = { name: 'Bikes', query: 'road bike', sources: ['facebook'], facebookLocations: ['paris'], currency: 'EUR' };
    const { payload } = await scanMarketplace({ source: 'facebook', search, user, secrets: { telegramBotToken: '1:secret', telegramChatId: '1', deeplApiKey: 'deepl' }, ebayKeys: { clientId: 'id', clientSecret: 'secret' }, rates: { rates: fallbackRates } });
    assert.equal(payload.source, 'facebook');
    assert.deepEqual(payload.secrets, { deeplApiKey: 'deepl' });
    assert.deepEqual(payload.sites.map(site => [site.place, site.link, site.currency]), [['paris', 'paris', 'EUR']]);
  } finally {
    if (previous === undefined) delete process.env.PYTHON_BIN; else process.env.PYTHON_BIN = previous;
  }
});

test('testing the Facebook connection searches one place and reports what happened', async () => {
  const { agent } = await signup(env.app, 'facebook_connection');
  await send(agent, 'post', '/searches', { name: 'Bikes', query: 'bike', sources: ['facebook'], facebookLocations: ['manchester', 'paris'] });
  scans = []; scanFailure = null;
  const ok = await send(agent, 'post', '/connections/facebook/test');
  assert.equal(ok.status, 200);
  assert.deepEqual({ ok: ok.body.ok, message: ok.body.message }, { ok: true, message: 'Connected. Search returned 18 listings.' });
  assert.equal(scans[0].source, 'facebook');
  assert.equal(scans[0].search.query, 'chair');
  assert.deepEqual(scans[0].search.facebookLocations, ['manchester']);
  assert.deepEqual((await agent.get('/api/me')).body.user.connections.facebook.ok, true);

  scanFailure = new Error('Facebook asked for a login before showing Marketplace results. Scout will try again later.');
  const blocked = await send(agent, 'post', '/connections/facebook/test');
  assert.equal(blocked.status, 422);
  assert.equal(blocked.body.message, 'Facebook asked for a login before showing Marketplace results. Scout will try again later.');
  const status = (await agent.get('/api/me')).body.user.connections.facebook;
  assert.equal(status.ok, false); assert.match(status.message, /asked for a login/);
  assert.equal((await send(agent, 'post', '/connections/facebook/test')).status, 422);
  assert.equal((await send(agent, 'post', '/connections/facebook/test')).status, 429, 'three tests a minute');
  scanFailure = null;
});

test('the worker scans Facebook, files its finds under Facebook and alerts in the app', async () => {
  const { agent, user } = await signup(env.app, 'facebook_worker');
  const userId = new ObjectId(user.id);
  const { body: { search } } = await send(agent, 'post', '/searches', { name: 'Bikes', query: 'road bike', sources: ['vinted', 'facebook'], facebookLocations: ['london'], currency: 'GBP' });
  let rows = [scanned('london', '101', 'Carrera road bike', '55.00', 'GBP', 'Colchester')];
  const calls = [];
  const worker = createWorker({ db: env.db, vault: env.vault, scan: async args => {
    calls.push(args.source);
    return args.source === 'facebook' ? { items: rows, scanned: rows.length, knownProductIds: rows.map(row => row.productId) } : { items: [], scanned: 0 };
  } });
  const due = () => env.db.collection('searches').updateOne({ _id: new ObjectId(search._id) }, { $set: { nextRunAt: new Date(0) } });
  await worker.scanNext(userId);
  assert.deepEqual(calls, ['vinted', 'facebook']);
  let saved = await env.db.collection('searches').findOne({ _id: new ObjectId(search._id) });
  assert.deepEqual(saved.statuses.facebook, { ok: true, message: '1 matches from 1 listings', checkedAt: saved.statuses.facebook.checkedAt });
  assert.deepEqual(saved.knownProductIds.facebook, ['101']);

  rows = [...rows, scanned('london', '102', 'Specialized road bike', '250.00', 'GBP', 'London')];
  await due(); await worker.scanNext(userId);
  const finds = (await agent.get('/api/matches?source=facebook')).body.matches;
  assert.deepEqual(finds.map(find => find.productId).sort(), ['101', '102']);
  assert.equal((await agent.get('/api/matches?source=ebay')).body.matches.length, 0);
  const alerts = (await agent.get('/api/notifications')).body.notifications;
  assert.equal(alerts.length, 1, 'the first scan was quiet; only the new listing alerts');
  assert.deepEqual([alerts[0].source, alerts[0].title, alerts[0].searchName], ['facebook', 'Specialized road bike', 'road bike']);

  await due();
  const failing = createWorker({ db: env.db, vault: env.vault, scan: async ({ source }) => {
    if (source === 'facebook') throw new Error('Facebook is limiting searches from this server for now. Scout will try again later.');
    return { items: [], scanned: 0 };
  } });
  await failing.scanNext(userId);
  saved = await env.db.collection('searches').findOne({ _id: new ObjectId(search._id) });
  assert.deepEqual([saved.statuses.facebook.ok, saved.statuses.facebook.message], [false, 'Facebook is limiting searches from this server for now. Scout will try again later.']);
  assert.equal(saved.statuses.vinted.ok, true, 'one marketplace failing leaves the other');
});

test('a wide Facebook search waits its turn so Facebook isn’t asked for more than a page every few seconds', async () => {
  const { user } = await signup(env.app, 'wide_facebook');
  const userId = new ObjectId(user.id), searches = env.db.collection('searches');
  const wide = facebookPlaceIds.slice(0, MAX_FACEBOOK_PLACES);
  const base = { userId, query: 'road bike, bike frame', vintedRegions: ['GB'], ebayRegions: ['GB'], facebookLocations: wide, currency: 'GBP', active: true, nextRunAt: new Date(0), initializedSources: [], statuses: {}, requiredBrands: [], excludedSizes: [], includeKeywords: [], excludeKeywords: [], includeAnyGroups: [], ebayCategoryIds: [], vintedCatalogIds: [] };
  // 15 places × 2 items = 30 pages: every 180 seconds at most, not the account's 120.
  assert.equal(facebookInterval(wide.length, 2, 120), 180);
  assert.equal(facebookInterval(3, 1, 120), 120, 'a narrow search keeps the account’s interval');
  const { insertedId: onlyFacebook } = await searches.insertOne({ ...base, name: 'Only Facebook', sources: ['facebook'] });
  const calls = [];
  const worker = createWorker({ db: env.db, vault: env.vault, scan: async ({ source, search }) => { calls.push(`${search.name}:${source}`); return { items: [], scanned: 0 }; } });
  const secondsUntilNext = async id => Math.round(((await searches.findOne({ _id: id })).nextRunAt - Date.now()) / 1000);

  await worker.scanNext(userId);
  assert.deepEqual(calls, ['Only Facebook:facebook']);
  assert.ok(Math.abs(await secondsUntilNext(onlyFacebook) - 180) <= 2, 'checked again when Facebook is due, not after 120 seconds');
  // Woken early (an edit, say): Facebook isn't due, so nothing is asked and it sleeps until it is.
  await searches.updateOne({ _id: onlyFacebook }, { $set: { nextRunAt: new Date(0) } });
  await worker.scanNext(userId);
  assert.deepEqual(calls, ['Only Facebook:facebook']);
  assert.ok(Math.abs(await secondsUntilNext(onlyFacebook) - 180) <= 3);
  await searches.updateOne({ _id: onlyFacebook }, { $set: { nextRunAt: new Date(0), 'statuses.facebook.checkedAt': new Date(Date.now() - 181000) } });
  await worker.scanNext(userId);
  assert.deepEqual(calls, ['Only Facebook:facebook', 'Only Facebook:facebook']);

  // Alongside Vinted, the search keeps the account's interval and Facebook joins when due.
  await searches.updateOne({ _id: onlyFacebook }, { $set: { active: false } });
  const { insertedId: mixed } = await searches.insertOne({ ...base, name: 'Mixed', sources: ['vinted', 'facebook'] });
  calls.length = 0;
  await worker.scanNext(userId);
  await searches.updateOne({ _id: mixed }, { $set: { nextRunAt: new Date(0) } });
  await worker.scanNext(userId);
  assert.deepEqual(calls, ['Mixed:vinted', 'Mixed:facebook', 'Mixed:vinted']);
  assert.ok(Math.abs(await secondsUntilNext(mixed) - 120) <= 2);
});

test('a search’s marketplaces are scanned side by side, so a scan takes as long as the slowest', async () => {
  const { user } = await signup(env.app, 'parallel_worker');
  const userId = new ObjectId(user.id);
  // Inserted directly: this test server has no eBay keys, so the API wouldn't offer eBay.
  await env.db.collection('searches').insertOne({ userId, name: 'Bikes', query: 'road bike', sources: ['vinted', 'ebay', 'facebook'], vintedRegions: ['GB'], ebayRegions: ['GB'], facebookLocations: ['london'], currency: 'GBP', active: true, nextRunAt: new Date(0), initializedSources: [], statuses: {}, requiredBrands: [], excludedSizes: [], includeKeywords: [], excludeKeywords: [], includeAnyGroups: [], ebayCategoryIds: [], vintedCatalogIds: [] });
  // Each scan waits until all three have started: scanned one at a time, the first would wait forever.
  const started = [];
  let everyoneStarted;
  const together = new Promise(resolve => { everyoneStarted = resolve; });
  const worker = createWorker({ db: env.db, vault: env.vault, ebayKeys: { clientId: 'id', clientSecret: 'secret' }, scan: async ({ source }) => {
    started.push(source);
    if (started.length === 3) everyoneStarted();
    await Promise.race([together, new Promise((_, reject) => setTimeout(() => reject(new Error(`${source} scanned alone`)), 3000))]);
    return { items: [], scanned: 0 };
  } });
  await worker.scanNext(userId);
  const saved = await env.db.collection('searches').findOne({ userId });
  assert.deepEqual(started, ['vinted', 'ebay', 'facebook']);
  assert.deepEqual(['vinted', 'ebay', 'facebook'].map(source => [source, saved.statuses[source].ok]), [['vinted', true], ['ebay', true], ['facebook', true]]);
  assert.ok(saved.nextRunAt > new Date(), 'the search is scheduled again');
});
