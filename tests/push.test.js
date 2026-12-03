import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signup, send } from './helpers.js';
import { createWorker } from '../server/worker.js';
import { allowedEndpoint, pushPayload } from '../server/push.js';

let env, account, pushes, pushFailure;
const subscription = (endpoint = 'https://fcm.googleapis.com/fcm/send/device-one') => ({ endpoint, expirationTime: null, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' }, device: 'Pixel' });
before(async () => {
  env = await setup({ sendPush: async (target, payload) => { if (pushFailure) throw pushFailure; pushes.push({ endpoint: target.endpoint, payload: JSON.parse(payload) }); } });
});
after(async () => env?.close());
beforeEach(async () => {
  for (const name of ['users', 'sessions', 'rateLimits', 'searches', 'matches', 'deliveries', 'notifications', 'pushSubscriptions']) await env.db.collection(name).deleteMany({});
  account = await signup(env.app, 'push_user'); pushes = []; pushFailure = null;
});
const worker = () => createWorker({ db: env.db, vault: env.vault, scan: async () => ({ scanned: 1, items: [{ source: 'vinted', productId: 'p1', title: 'Leica M6', price: '850', currency: 'GBP', url: 'https://www.vinted.co.uk/items/1', image: 'https://images.vinted.net/1.jpg', attributes: {} }] }), send: async () => ({}), sendPush: async (target, payload) => { if (pushFailure) throw pushFailure; pushes.push({ endpoint: target.endpoint, payload: JSON.parse(payload) }); } });

test('only browser push services are accepted as endpoints', () => {
  for (const url of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-db5p.notify.windows.com/w/?token=x']) assert.equal(allowedEndpoint(url), true, url);
  for (const url of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8443/x', 'not a url']) assert.equal(allowedEndpoint(url), false, url);
});

test('a browser subscribes once, can be replaced, and unsubscribes', async () => {
  const key = await account.agent.get('/api/push');
  assert.equal(key.status, 200); assert.match(key.body.publicKey, /^[A-Za-z0-9_-]{80,}$/); assert.equal(key.body.devices, 0);
  assert.equal((await account.agent.get('/api/push')).body.publicKey, key.body.publicKey);
  assert.equal((await send(account.agent, 'post', '/push/subscriptions', subscription('https://127.0.0.1/hook'))).status, 400);
  assert.equal((await send(account.agent, 'post', '/push/subscriptions', subscription())).status, 201);
  assert.equal((await send(account.agent, 'post', '/push/subscriptions', subscription())).body.devices, 1);
  const stored = await env.db.collection('pushSubscriptions').findOne({});
  assert.doesNotMatch(stored.keys, /tBHItJI5svbpez7KI4CCXg/);
  const other = await signup(env.app, 'push_other');
  assert.equal((await send(other.agent, 'post', '/push/subscriptions', subscription())).status, 201);
  assert.equal((await account.agent.get('/api/push')).body.devices, 0);
  assert.equal((await send(other.agent, 'delete', '/push/subscriptions', { endpoint: subscription().endpoint })).body.devices, 0);
});

test('new matches are pushed with price and photo, and expired devices are removed', async () => {
  await send(account.agent, 'post', '/push/subscriptions', subscription());
  await send(account.agent, 'post', '/searches', { name: 'Cameras', query: 'leica', notifyExisting: true });
  const scout = worker();
  await scout.scanNext();
  assert.equal(await scout.deliverPushNext(), true);
  assert.equal(pushes.length, 1);
  assert.deepEqual({ ...pushes[0].payload, tag: 'tag' }, { title: 'Leica M6', body: '£850 on Vinted for Cameras', tag: 'tag', url: 'https://www.vinted.co.uk/items/1', image: 'https://images.vinted.net/1.jpg' });
  assert.equal((await env.db.collection('notifications').findOne({})).pushState, 'sent');
  assert.equal(await scout.deliverPushNext(), false);
  await env.db.collection('notifications').updateMany({}, { $set: { pushState: 'pending', pushRetryAt: new Date(0) } });
  pushFailure = Object.assign(new Error('Gone'), { statusCode: 410 });
  await scout.deliverPushNext();
  assert.equal(await env.db.collection('pushSubscriptions').countDocuments(), 0);
  assert.equal((await env.db.collection('notifications').findOne({})).pushState, 'failed');
});

test('turning off device notifications skips pushes; the first quiet scan never pushes', async () => {
  await send(account.agent, 'post', '/push/subscriptions', subscription());
  await send(account.agent, 'post', '/searches', { name: 'Quiet', query: 'leica' });
  const scout = worker();
  await scout.scanNext();
  assert.equal(await scout.deliverPushNext(), false);
  await send(account.agent, 'post', '/searches', { name: 'Loud', query: 'leica', notifyExisting: true });
  await send(account.agent, 'patch', '/settings', { settings: { browserNotifications: false } });
  await env.db.collection('matches').deleteMany({});
  await scout.scanNext();
  assert.equal(pushes.length, 0);
  assert.equal(await env.db.collection('notifications').countDocuments({ pushState: 'pending' }), 0);
});

test('a test push reaches subscribed devices and explains when none exist', async () => {
  assert.equal((await send(account.agent, 'post', '/push/test')).status, 404);
  await send(account.agent, 'post', '/push/subscriptions', subscription());
  const result = await send(account.agent, 'post', '/push/test');
  assert.equal(result.status, 200); assert.equal(result.body.message, 'Test notification sent.');
  assert.equal(pushes[0].payload.title, 'Scout is set up on this device');
});

test('push text handles unusual prices', () => {
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'ebay', searchName: 'S' }, { price: null }).body, 'New on eBay for S');
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'vinted' }, { price: '12.5', currency: 'EUR' }).body, '€12.50 on Vinted');
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'vinted' }, { price: '9', currency: '??' }).body, '9 ?? on Vinted');
});

test('push text names the country and converts the price into the search’s currency', () => {
  const rates = { EUR: 1, GBP: 0.86, PLN: 4.25 };
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'vinted', currency: 'GBP', searchName: 'Jackets' }, { price: '45', currency: 'EUR', marketplace: 'www.vinted.fr' }, rates).body, '€45 (≈ £39) on Vinted France for Jackets');
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'vinted', currency: 'GBP' }, { price: '30', currency: 'GBP', marketplace: 'www.vinted.co.uk' }, rates).body, '£30 on Vinted UK');
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'ebay', currency: 'EUR' }, { price: '20', currency: 'GBP', marketplace: 'EBAY_GB' }, null).body, '£20 on eBay UK');
  assert.equal(pushPayload({ _id: 'a', title: 'x', source: 'vinted', currency: 'EUR' }, { price: '200', currency: 'PLN', marketplace: 'www.vinted.pl' }, rates).body, 'PLN\u00a0200 (≈ €47) on Vinted Poland');
});

test('the installed app checks in per kind of device, and only for its own account', async () => {
  assert.deepEqual((await account.agent.get('/api/me')).body.user.apps, {});
  assert.equal((await send(account.agent, 'post', '/app/opened', { platform: 'iphone' })).status, 204);
  const apps = (await account.agent.get('/api/me')).body.user.apps;
  assert.deepEqual(Object.keys(apps), ['iphone']);
  assert.ok(Date.now() - Date.parse(apps.iphone) < 5000);
  assert.equal((await send(account.agent, 'post', '/app/opened', { platform: 'android' })).status, 204);
  assert.deepEqual(Object.keys((await account.agent.get('/api/me')).body.user.apps).sort(), ['android', 'iphone']);
  for (const body of [{ platform: 'windows-phone' }, { platform: 'iphone', extra: true }, {}]) assert.equal((await send(account.agent, 'post', '/app/opened', body)).status, 400);
  const other = await signup(env.app, 'app_other');
  assert.deepEqual((await other.agent.get('/api/me')).body.user.apps, {});
  assert.equal((await account.agent.post('/api/app/opened').send({ platform: 'ipad' })).status, 403);
});
