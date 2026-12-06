import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { setup, signup, send, testPassword } from './helpers.js';
import { token, digest } from '../server/security.js';

// Accounts on a server that can send email: confirmed by a link before they can log in,
// reset by a link, and kept signed in while they're used.
let env, mailbox;
const linkIn = (message, page) => message.text.match(new RegExp(`/${page}#([^\\s]+)`))?.[1];
const lastMail = address => mailbox.filter(message => message.to === address).at(-1);
before(async () => { mailbox = []; env = await setup({ sendEmail: async message => { mailbox.push(message); } }); });
after(async () => env?.close());
beforeEach(async () => { mailbox.length = 0; for (const name of ['users', 'sessions', 'rateLimits', 'searches', 'matches', 'deliveries', 'notifications']) await env.db.collection(name).deleteMany({}); });

async function signUp(address, password = testPassword) {
  const agent = request.agent(env.app);
  const response = await send(agent, 'post', '/auth/signup', { email: address, password });
  return { agent, response };
}
async function confirmed(address) {
  const { agent } = await signUp(address);
  const verified = await send(agent, 'post', '/auth/verify-email', { token: linkIn(lastMail(address), 'verify-email') });
  assert.equal(verified.status, 200);
  return { agent, user: verified.body.user };
}

test('signing up sends a link, and the account can’t log in until the link is opened, which signs it in', async () => {
  const { agent, response } = await signUp('Sam@Example.com');
  assert.equal(response.status, 202); assert.equal(response.body.verify, true); assert.equal(response.body.user, undefined);
  assert.equal(response.headers['set-cookie'], undefined);
  assert.equal((await agent.get('/api/me')).status, 401);
  const refused = await send(request.agent(env.app), 'post', '/auth/login', { email: 'sam@example.com', password: testPassword });
  assert.equal(refused.status, 403); assert.equal(refused.body.reason, 'unverified');
  // The wrong password says nothing about whether the account is waiting.
  const wrong = await send(request.agent(env.app), 'post', '/auth/login', { email: 'sam@example.com', password: 'not the password' });
  assert.equal(wrong.status, 401); assert.equal(wrong.body.reason, undefined);

  const token = linkIn(lastMail('sam@example.com'), 'verify-email');
  assert.match(lastMail('sam@example.com').subject, /Confirm your email/);
  const browser = request.agent(env.app);
  const verified = await send(browser, 'post', '/auth/verify-email', { token });
  assert.equal(verified.status, 200); assert.equal(verified.body.user.emailVerified, true); assert.equal(verified.body.user.hasRecoveryKey, false);
  assert.equal((await browser.get('/api/me')).status, 200);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/verify-email', { token })).status, 400);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/login', { email: 'sam@example.com', password: testPassword })).status, 200);
});

test('signing up again gives the same answer, lets the latest sign-up set the password, and tells a confirmed owner by email', async () => {
  const first = await signUp('pat@example.com', 'FirstPassword123!');
  const firstLink = linkIn(lastMail('pat@example.com'), 'verify-email');
  const second = await signUp('pat@example.com', 'SecondPassword123!');
  assert.deepEqual(second.response.body, first.response.body); assert.equal(second.response.status, 202);
  assert.equal(await env.db.collection('users').countDocuments({ email: 'pat@example.com' }), 1);
  // An older link still works: iPhone Mail shows the oldest email of a thread first.
  assert.equal((await send(request.agent(env.app), 'post', '/auth/verify-email', { token: firstLink })).status, 200);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/login', { email: 'pat@example.com', password: 'FirstPassword123!' })).status, 401);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/login', { email: 'pat@example.com', password: 'SecondPassword123!' })).status, 200);

  const again = await signUp('pat@example.com', 'ThirdPassword123!');
  assert.deepEqual(again.response.body, first.response.body); assert.equal(again.response.status, 202);
  assert.match(lastMail('pat@example.com').subject, /already have a Scout account/);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/login', { email: 'pat@example.com', password: 'ThirdPassword123!' })).status, 401);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/login', { email: 'pat@example.com', password: 'SecondPassword123!' })).status, 200);
  // Its reset link works, as the email says.
  const reset = await send(request.agent(env.app), 'post', '/auth/reset', { resetToken: linkIn(lastMail('pat@example.com'), 'reset-password'), password: 'FourthPassword123!' });
  assert.equal(reset.status, 200);
});

test('a new link can be sent, and asking reveals nothing about the address', async () => {
  await signUp('lee@example.com');
  const before = mailbox.length;
  const waiting = await send(request.agent(env.app), 'post', '/auth/resend', { email: 'lee@example.com' });
  const unknown = await send(request.agent(env.app), 'post', '/auth/resend', { email: 'nobody@example.com' });
  assert.equal(waiting.status, 202); assert.deepEqual(waiting.body, unknown.body);
  assert.equal(mailbox.length, before + 1); assert.match(lastMail('lee@example.com').subject, /Confirm your email/);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/verify-email', { token: linkIn(lastMail('lee@example.com'), 'verify-email') })).status, 200);
  // Without email on the server, an email account can still sign up and log in at once.
  const offline = await setup({ sendEmail: null });
  try {
    const agent = request.agent(offline.app);
    const created = await send(agent, 'post', '/auth/signup', { email: 'solo@example.com', password: testPassword });
    assert.equal(created.status, 201); assert.ok(created.body.recoveryKey);
    assert.equal((await agent.get('/api/me')).status, 200);
  } finally { await offline.close(); }
});

test('a reset link sets a new password once, signs out every device, signs in, and confirms a waiting email', async () => {
  const { agent } = await confirmed('kim@example.com');
  const unknown = await send(request.agent(env.app), 'post', '/auth/forgot', { email: 'nobody@example.com' });
  const asked = await send(request.agent(env.app), 'post', '/auth/forgot', { email: 'kim@example.com' });
  assert.deepEqual(asked.body, unknown.body);
  const resetToken = linkIn(lastMail('kim@example.com'), 'reset-password');
  const browser = request.agent(env.app);
  const reset = await send(browser, 'post', '/auth/reset', { resetToken, password: 'BrandNewPassword123!' });
  assert.equal(reset.status, 200); assert.equal(reset.body.recoveryKey, undefined);
  assert.equal((await agent.get('/api/me')).status, 401); assert.equal((await browser.get('/api/me')).status, 200);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/reset', { resetToken, password: 'AnotherPassword123!' })).status, 400);

  await signUp('wren@example.com');
  await send(request.agent(env.app), 'post', '/auth/forgot', { email: 'wren@example.com' });
  const waiting = request.agent(env.app);
  const opened = await send(waiting, 'post', '/auth/reset', { resetToken: linkIn(lastMail('wren@example.com'), 'reset-password'), password: 'WrenPassword123!' });
  assert.equal(opened.status, 200); assert.equal(opened.body.user.emailVerified, true);
  assert.equal((await send(request.agent(env.app), 'post', '/auth/login', { email: 'wren@example.com', password: 'WrenPassword123!' })).status, 200);
});

test('changing the password of an email account needs no recovery key', async () => {
  const { agent } = await confirmed('ash@example.com');
  const changed = await send(agent, 'post', '/password', { currentPassword: testPassword, password: 'ChangedPassword123!' });
  assert.equal(changed.status, 200); assert.equal(changed.body.recoveryKey, undefined); assert.match(changed.body.message, /Password changed/);
  assert.equal((await agent.get('/api/me')).status, 200);
});

test('a session in use is renewed for 30 days, at most once a day', async () => {
  const { agent } = await confirmed('max@example.com');
  const fresh = await agent.get('/api/me');
  assert.equal(fresh.headers['set-cookie'], undefined);
  await env.db.collection('sessions').updateMany({}, { $set: { expiresAt: new Date(Date.now() + 2 * 86400000) } });
  const renewed = await agent.get('/api/me');
  assert.equal(renewed.status, 200); assert.match(renewed.headers['set-cookie'][0], /scout_session=/);
  const session = await env.db.collection('sessions').findOne({});
  assert.ok(session.expiresAt.getTime() > Date.now() + 29 * 86400000);
  await env.db.collection('sessions').updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await agent.get('/api/me')).status, 401);
});

test('a confirmation link sent before this version still works for its day', async () => {
  const { agent, user } = await signup(env.app, 'earlier');
  const link = token();
  await env.db.collection('users').updateOne({ username: user.username }, { $set: { email: 'earlier@example.com', emailVerificationHash: digest(link), emailVerificationExpiresAt: new Date(Date.now() + 3600000) } });
  const verified = await send(agent, 'post', '/auth/verify-email', { token: link });
  assert.equal(verified.status, 200); assert.equal(verified.body.user.emailVerified, true);
  const stored = await env.db.collection('users').findOne({ username: user.username });
  assert.equal(stored.emailVerificationHash, undefined);
  assert.equal((await send(agent, 'post', '/auth/verify-email', { token: link })).status, 400);
});
