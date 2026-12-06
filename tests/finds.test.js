import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { setup, signup, send } from './helpers.js';
import { migrateSearchNames } from '../server/db.js';
import { listedWithin, pricedWithin } from '../shared/markets.js';
import { fallbackRates } from '../server/rates.js';

// A search is named by what it looks for, and keeps only the finds that fit it.
let env;
before(async () => { env = await setup({ ebayKeys: { clientId: 'app', clientSecret: 'secret' } }); });
after(async () => env?.close());
beforeEach(async () => { for (const name of ['users', 'sessions', 'rateLimits', 'searches', 'matches', 'deliveries', 'notifications']) await env.db.collection(name).deleteMany({}); });

const find = (userId, searchIds, source, marketplace, productId, price = '20', currency = 'GBP') => ({ _id: new ObjectId(), userId, searchIds, source, marketplace, productId, price, currency, title: productId, foundAt: new Date() });

test('a search is named by what was typed, and older searches take their search words as their name', async () => {
  const { agent, user } = await signup(env.app, 'namer');
  const created = await send(agent, 'post', '/searches', { name: 'Ignored name', query: ' leather jacket ,  bomber jacket ' });
  assert.equal(created.status, 201); assert.equal(created.body.search.name, 'leather jacket, bomber jacket');
  const edited = await send(agent, 'put', `/searches/${created.body.search._id}`, { query: 'film camera' });
  assert.equal(edited.body.search.name, 'film camera');
  await env.db.collection('searches').insertOne({ userId: new ObjectId(user.id), name: 'Camera hunt', query: '35mm camera', sources: ['vinted'], createdAt: new Date() });
  assert.equal(await migrateSearchNames(env.db), 1);
  assert.deepEqual((await agent.get('/api/searches')).body.searches.map(search => search.name).sort(), ['35mm camera', 'film camera']);
  assert.equal(await migrateSearchNames(env.db), 0);
});

test('narrowing a search’s countries clears its finds from elsewhere, with their alerts, unless another search has them', async () => {
  const { agent, user } = await signup(env.app, 'mover');
  const userId = new ObjectId(user.id);
  const input = { query: 'jacket', sources: ['vinted', 'ebay'], vintedRegions: ['GB', 'FR'], ebayRegions: ['GB', 'DE'], currency: 'GBP' };
  const search = (await send(agent, 'post', '/searches', input)).body.search, id = new ObjectId(search._id);
  const other = (await send(agent, 'post', '/searches', { query: 'coat', vintedRegions: ['GB'] })).body.search, otherId = new ObjectId(other._id);
  const uk = find(userId, [id], 'vinted', 'www.vinted.co.uk', 'uk'), france = find(userId, [id], 'vinted', 'www.vinted.fr', 'fr');
  const shared = find(userId, [id, otherId], 'vinted', 'www.vinted.co.uk', 'shared'), germany = find(userId, [id], 'ebay', 'EBAY_DE', 'de');
  const unknownSite = find(userId, [id], 'vinted', '', 'unknown');
  await env.db.collection('matches').insertMany([uk, france, shared, germany, unknownSite]);
  await env.db.collection('notifications').insertMany([uk, france, germany].map(match => ({ userId, matchId: match._id, title: match.title, readAt: null })));
  await env.db.collection('deliveries').insertOne({ userId, matchId: uk._id, botId: 'email', searchIds: [id], state: 'pending' });

  const saved = await send(agent, 'put', `/searches/${search._id}`, { ...input, vintedRegions: ['FR'], ebayRegions: ['GB'] });
  assert.equal(saved.status, 200); assert.equal(saved.body.removed, 3);
  const left = await env.db.collection('matches').find({ userId }).toArray();
  assert.deepEqual(left.map(match => match.productId).sort(), ['fr', 'shared', 'unknown']);
  assert.deepEqual(left.find(match => match.productId === 'shared').searchIds.map(String), [other._id]);
  assert.deepEqual((await env.db.collection('notifications').find({ userId }).toArray()).map(row => String(row.matchId)), [String(france._id)]);
  assert.equal((await env.db.collection('deliveries').findOne({ matchId: uk._id })).state, 'cancelled');
  assert.deepEqual((await agent.get(`/api/matches?search=${search._id}`)).body.matches.map(match => match.productId).sort(), ['fr', 'unknown']);

  // Turning a marketplace off clears what it found.
  await env.db.collection('matches').insertOne(find(userId, [id], 'ebay', 'EBAY_GB', 'ebay-uk'));
  const vintedOnly = await send(agent, 'put', `/searches/${search._id}`, { ...input, sources: ['vinted'], vintedRegions: ['FR'] });
  assert.equal(vintedOnly.body.removed, 1);
  assert.equal(await env.db.collection('matches').countDocuments({ productId: 'ebay-uk' }), 0);
});

test('a tighter budget clears finds above it, and an edit that leaves the budget alone keeps every find', async () => {
  const { agent, user } = await signup(env.app, 'saver');
  const userId = new ObjectId(user.id);
  const input = { query: 'camera', vintedRegions: ['GB', 'FR'], currency: 'GBP', maxPrice: 100 };
  const search = (await send(agent, 'post', '/searches', input)).body.search, id = new ObjectId(search._id);
  await env.db.collection('matches').insertMany([
    find(userId, [id], 'vinted', 'www.vinted.co.uk', 'cheap', '30'), find(userId, [id], 'vinted', 'www.vinted.co.uk', 'dear', '90'),
    find(userId, [id], 'vinted', 'www.vinted.fr', 'euro', '80', 'EUR'), find(userId, [id], 'vinted', 'www.vinted.co.uk', 'unpriced', null),
  ]);
  // The day's rate may now put a find just over a budget it met; an unrelated change keeps it.
  await env.db.collection('matches').insertOne(find(userId, [id], 'vinted', 'www.vinted.co.uk', 'edge', '101'));
  assert.equal((await send(agent, 'put', `/searches/${search._id}`, { ...input, notifyExisting: true })).body.removed, 0);
  const tighter = await send(agent, 'put', `/searches/${search._id}`, { ...input, maxPrice: 60 });
  assert.equal(tighter.body.removed, 3);
  assert.deepEqual((await env.db.collection('matches').find({ userId }).toArray()).map(match => match.productId).sort(), ['cheap', 'unpriced']);
});

test('a find fits a search by its marketplace, site and price', () => {
  const search = { sources: ['vinted', 'facebook', 'ebay'], vintedRegions: ['FR'], ebayRegions: ['DE'], facebookLocations: ['paris'], currency: 'EUR', minPrice: 10, maxPrice: 50 };
  assert.equal(listedWithin({ source: 'vinted', marketplace: 'www.vinted.fr' }, search), true);
  assert.equal(listedWithin({ source: 'vinted', marketplace: 'www.vinted.co.uk' }, search), false);
  assert.equal(listedWithin({ source: 'ebay', marketplace: 'EBAY_GB' }, search), false);
  assert.equal(listedWithin({ source: 'facebook', marketplace: 'facebook:paris' }, search), true);
  assert.equal(listedWithin({ source: 'facebook', marketplace: 'facebook:london' }, search), false);
  assert.equal(listedWithin({ source: 'vinted', marketplace: 'somewhere.example' }, search), true);
  assert.equal(listedWithin({ source: 'vinted', marketplace: 'www.vinted.fr' }, { ...search, sources: ['ebay'] }), false);
  assert.equal(pricedWithin({ price: '40', currency: 'GBP' }, search, fallbackRates), true);
  assert.equal(pricedWithin({ price: '60', currency: 'EUR' }, search, fallbackRates), false);
  assert.equal(pricedWithin({ price: '5', currency: 'EUR' }, search, fallbackRates), false);
  assert.equal(pricedWithin({ price: null, currency: 'EUR' }, search, fallbackRates), true);
  assert.equal(pricedWithin({ price: '999', currency: 'USD' }, search, fallbackRates), true);
});
