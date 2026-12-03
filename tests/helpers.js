import { MongoMemoryServer } from 'mongodb-memory-server';
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { connectDatabase } from '../server/db.js';
import { vault } from '../server/security.js';
import { createApp } from '../server/app.js';
import { fallbackRates } from '../server/rates.js';
import request from 'supertest';

process.env.MONGOMS_DOWNLOAD_DIR ||= '/tmp/scout-mongodb-binaries';
export const testPassword = 'GoodTestPassword123!';
export async function setup(overrides = {}) {
  const mongo = await MongoMemoryServer.create();
  // Removed on close even if mongod was stopped first (Playwright signals the whole
  // process group), when the library would otherwise leave ~300 MB behind in /tmp.
  const tmpDir = mongo.instanceInfo?.tmpDir;
  const { db, client } = await connectDatabase(mongo.getUri(), 'scout_tests');
  // Fixed exchange rates: tests never reach the ECB.
  await db.collection('serverConfig').updateOne({ _id: 'exchangeRates' }, { $set: { rates: fallbackRates, date: 'test', source: 'test', fetchedAt: new Date(Date.now() + 3650 * 86400000), retryAt: null } }, { upsert: true });
  const secretVault = vault(randomBytes(32).toString('hex'));
  const app = await createApp({ db, vault: secretVault, clientDirectory: process.env.SCOUT_TEST_DIST || 'dist', ...overrides });
  return { db, vault: secretVault, app, async close() {
    // Stop mongod but remove its folder here, which works even if it already exited.
    try { await client.close(); await mongo.stop({ doCleanup: false }); }
    finally { if (tmpDir) await rm(tmpDir, { recursive: true, force: true }); }
  } };
}
export const send = (agent, method, path, body) => agent[method](`/api${path}`).set('X-Requested-With', 'marketplace-alerts').send(body);
export async function signup(app, name) {
  const agent = request.agent(app);
  const result = await send(agent, 'post', '/auth/signup', { username: name, password: testPassword });
  if (result.status !== 201) throw new Error(JSON.stringify(result.body));
  return { agent, user: result.body.user, recoveryKey: result.body.recoveryKey, cookie: result.headers['set-cookie'] };
}
