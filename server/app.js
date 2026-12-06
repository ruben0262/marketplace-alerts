import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import compression from 'compression';
import { SUPPORT_EMAIL } from './support.js';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { resolve } from 'node:path';
import { hashPassword, verifyPassword, token, digest } from './security.js';
import { defaults, username, password, searchSchema, settingsSchema, credentialsSchema, publicUser, publicSearch, regions, botSchema, email, searchMarkets, appPlatforms } from './schema.js';
import { createRates } from './rates.js';
import { decryptSecrets, scanMarketplace, telegram } from './integrations.js';
import { isSameOriginRequest } from './origins.js';
import { migrateTelegramAccounts, migrateTelegramUser, telegramMigration, newBot, findBot, botSecrets, publicBot } from './telegram-bots.js';
import { cancelDeliveries } from './deliveries.js';
import { pushKeys, createPushSender, subscriptionSchema, MAX_SUBSCRIPTIONS } from './push.js';
import { marketplaces, listedWithin, pricedWithin } from '../shared/markets.js';

// `reason` tells the app which screen to show for an error, such as "unverified".
const failure = (status, message, reason) => Object.assign(new Error(message), { status, ...(reason && { reason }) });
const objectId = id => { if (!/^[a-f\d]{24}$/i.test(id)) throw failure(404, 'Not found.'); return new ObjectId(id); };
// Sessions last 30 days from the last time Scout was opened, renewed at most once a day,
// so the installed app only asks to log in again after a month away.
const SESSION_AGE = 30 * 86400000, SESSION_RENEW = 86400000;
const VERIFY_AGE = 86400000, RESET_AGE = 3600000;
const checkInbox = { verify: true, message: 'Check your email for a link to finish signing up.' };

// eBay searches use the server's own keys (EBAY_CLIENT_ID / EBAY_CLIENT_SECRET), so
// nobody has to create an eBay developer account.
export const serverEbayKeys = (env = process.env) => ({ clientId: env.EBAY_CLIENT_ID || '', clientSecret: env.EBAY_CLIENT_SECRET || '' });

export async function createApp({ db, vault, appUrl = 'http://localhost:5173', secureCookies = false, trustProxy = false, scan = scanMarketplace, sendTelegram = telegram, clientDirectory = 'dist', sendEmail = null, sendPush, ebayKeys = serverEbayKeys(), rates = createRates({ db }), logger = { info() {}, warn() {}, error() {} } }) {
  const ebayAvailable = !!(ebayKeys.clientId && ebayKeys.clientSecret);
  await migrateTelegramAccounts(db);
  const push = createPushSender({ db, vault, ...(sendPush && { send: sendPush }) });
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);
  app.use('/api', (req, res, next) => {
    const started = performance.now();
    req.requestId = token();
    res.set('X-Request-Id', req.requestId);
    res.on('finish', () => {
      if (req.route?.path === '/api/health' && res.statusCode < 400) return;
      logger.info('api.request', { requestId: req.requestId, method: req.method, route: req.route?.path || 'unmatched', statusCode: res.statusCode, durationMs: Math.round(performance.now() - started), ...(req.user && { userId: req.user._id.toString() }) });
    });
    next();
  });
  app.use(helmet({ contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'https:', 'data:'], connectSrc: ["'self'"], fontSrc: ["'self'"],
    upgradeInsecureRequests: secureCookies ? [] : null,
  } }, strictTransportSecurity: secureCookies }));
  app.use(express.json({ limit: '24kb' }), cookieParser());
  const users = db.collection('users'), sessions = db.collection('sessions'), searches = db.collection('searches'), matches = db.collection('matches');
  const dummyHash = await hashPassword(token());
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/', maxAge: SESSION_AGE };
  const origin = new URL(appUrl).origin;
  const safeUser = user => ({ ...publicUser(user), emailDeliveryAvailable: !!sendEmail, ebayAvailable });
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !isSameOriginRequest(req, origin)) {
      return next(failure(403, 'This request could not be verified. Reload the page and try again.'));
    }
    next();
  });

  async function limit(key, maximum, windowMs = 900000) {
    const now = Date.now(), bucket = Math.floor(now / windowMs);
    const value = await db.collection('rateLimits').findOneAndUpdate({ _id: `${key}:${bucket}` }, {
      $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * windowMs) },
    }, { upsert: true, returnDocument: 'after' });
    if (value.count > maximum) throw failure(429, 'Too many attempts. Please try again later.');
  }
  const authLimit = async (req, res, next) => {
    await limit(`auth:${req.ip}`, 40);
    const identifier = req.body?.email || req.body?.username;
    if (typeof identifier === 'string') await limit(`account:${digest(identifier.trim().toLowerCase())}`, 15);
    next();
  };
  async function startSession(user, res) {
    const raw = token();
    await sessions.insertOne({ _id: digest(raw), userId: user._id, version: user.authVersion || 0, expiresAt: new Date(Date.now() + SESSION_AGE) });
    res.cookie('scout_session', raw, cookieOptions);
  }
  // Signing in on a browser that holds another session ends that one first.
  async function replaceSession(req, user, res) {
    if (typeof req.cookies.scout_session === 'string') await sessions.deleteOne({ _id: digest(req.cookies.scout_session) });
    await startSession(user, res);
  }
  async function authenticate(req, res, next) {
    const raw = req.cookies.scout_session;
    const session = typeof raw === 'string' && raw.length < 128 && await sessions.findOne({ _id: digest(raw), expiresAt: { $gt: new Date() } });
    const user = session && await users.findOne({ _id: session.userId });
    if (!user || (user.authVersion || 0) !== session.version) throw failure(401, 'Please log in to continue.');
    if (session.expiresAt.getTime() - Date.now() < SESSION_AGE - SESSION_RENEW) {
      await sessions.updateOne({ _id: session._id }, { $set: { expiresAt: new Date(Date.now() + SESSION_AGE) } });
      res.cookie('scout_session', raw, cookieOptions);
    }
    req.user = await migrateTelegramUser(db, user);
    next();
  }

  app.get('/api/health', async (req, res) => { await db.command({ ping: 1 }); res.json({ ok: true }); });
  app.get('/api/meta', (req, res) => res.json({ regions, emailDeliveryAvailable: !!sendEmail, ebayAvailable }));
  const newAccount = fields => ({ _id: new ObjectId(), authVersion: 0, settings: defaults(), secrets: {}, connections: {}, telegramBots: [], telegramMigration, recoveryTelegramBotId: null, createdAt: new Date(), ...fields });
  const handleFor = address => `${address.split('@')[0].replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'scout'}_${token().replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase()}`;
  async function mail(user, message, event) {
    try { await sendEmail({ to: user.email, ...message }); return true; }
    catch (error) { logger.warn(event, { errorName: error.name }); return false; }
  }
  // Each new link is added to the last five, and all of them work for a day from the newest:
  // iPhone Mail threads these emails oldest first, so an older link is often the one opened.
  async function sendVerification(user) {
    if (!sendEmail || !user.email) return false;
    const verificationToken = token(), link = `${origin}/verify-email#${verificationToken}`;
    const updated = await users.updateOne({ _id: user._id, email: user.email }, { $push: { emailVerificationHashes: { $each: [digest(verificationToken)], $slice: -5 } }, $set: { emailVerificationExpiresAt: new Date(Date.now() + VERIFY_AGE) } });
    if (!updated.matchedCount) return false;
    return mail(user, user.pendingVerification
      ? { subject: 'Confirm your email for Scout', text: `Welcome to Scout.\n\nConfirm your email to finish creating your account:\n${link}\n\nThe link works for 24 hours. If you didn’t sign up for Scout, you can ignore this email.` }
      : { subject: 'Verify your Scout email', text: `Verify your email to get Scout alerts in your inbox:\n${link}\n\nThe link works for 24 hours. If you didn’t ask for it, you can ignore this email.` }, 'email.verification_failed');
  }
  // A one-hour reset link, by email or the account's private Telegram chat. Null if the
  // account changed meanwhile. `channel` says whether opening it proves the inbox is theirs.
  async function issueReset(user, channel, conditions = {}) {
    const resetToken = token();
    const updated = await users.updateOne({ _id: user._id, email: user.email ?? null, passwordHash: user.passwordHash, ...conditions }, { $set: { resetHash: digest(resetToken), resetExpiresAt: new Date(Date.now() + RESET_AGE), resetChannel: channel } });
    return updated.matchedCount ? resetToken : null;
  }
  // Someone signed up with an address that already has an account: tell its owner how to get in.
  async function sendAlreadyRegistered(user) {
    const resetToken = await issueReset(user, 'email');
    if (!resetToken) return false;
    return mail(user, { subject: 'You already have a Scout account', text: `Someone, hopefully you, tried to create a Scout account with this email. It already has one.\n\nLog in: ${origin}/login\n\nForgot your password? Choose a new one here (the link works for an hour):\n${origin}/reset-password#${resetToken}\n\nIf this wasn’t you, you can ignore this email. Nothing has changed.` }, 'email.existing_account_failed');
  }
  // With email set up, a new account waits for its owner to open the link sent to it, and
  // signing up gives the same answer whether or not the address already has an account.
  // Without email, signing up signs in at once and gives a recovery key instead.
  app.post('/api/auth/signup', authLimit, async (req, res) => {
    const input = z.object({ email: email.optional(), username: username.optional(), password }).strict().refine(v => v.email || v.username, 'Enter your email address.').parse(req.body);
    // An email address is confirmed before its account can log in. Without email on the
    // server, or for an account named only by a username (nothing to confirm), the account
    // starts at once and is given a recovery key instead.
    if (!sendEmail || !input.email) {
      const recoveryKey = token();
      const user = newAccount({ username: input.username || handleFor(input.email), ...(input.email && { email: input.email }), passwordHash: await hashPassword(input.password), recoveryHash: digest(recoveryKey) });
      try { await users.insertOne(user); } catch (e) { if (e.code === 11000) throw failure(409, input.email ? 'An account with this email already exists. Log in, or reset your password.' : 'That username is already taken.'); throw e; }
      await startSession(user, res);
      return res.status(201).json({ user: safeUser(user), recoveryKey });
    }
    await limit(`signup:${digest(input.email)}`, 5, 3600000);
    const passwordHash = await hashPassword(input.password);
    let user = newAccount({ username: handleFor(input.email), email: input.email, passwordHash, pendingVerification: true });
    try { await users.insertOne(user); }
    catch (error) {
      if (error.code !== 11000) throw error;
      // Whoever signs up for an unconfirmed address last sets its password, so a stranger who
      // used somebody's address first is left with nothing once its owner confirms it.
      user = await users.findOneAndUpdate({ email: input.email, pendingVerification: true }, { $set: { passwordHash } }, { returnDocument: 'after' });
      if (!user) {
        const existing = await users.findOne({ email: input.email });
        if (existing && !await sendAlreadyRegistered(existing)) throw failure(502, 'We couldn’t send the email. Please try again in a minute.');
        return res.status(202).json(checkInbox);
      }
    }
    if (!await sendVerification(user)) throw failure(502, 'We couldn’t send the email. Please try again in a minute.');
    res.status(202).json(checkInbox);
  });
  app.post('/api/auth/resend', authLimit, async (req, res) => {
    const input = z.object({ email }).strict().parse(req.body);
    if (!sendEmail) throw failure(503, 'Email isn’t set up on this server.');
    await limit(`resend:${digest(input.email)}`, 3, 3600000);
    const user = await users.findOne({ email: input.email });
    if (user?.pendingVerification) await sendVerification(user);
    else if (user) await sendAlreadyRegistered(user);
    res.status(202).json(checkInbox);
  });
  app.post('/api/auth/login', authLimit, async (req, res) => {
    const input = z.object({ email: email.optional(), username: z.string().trim().min(1).max(254).optional(), password: z.string().min(1).max(128) }).strict().refine(v => v.email || v.username, 'Enter your email.').parse(req.body);
    const identifier = (input.email || input.username).toLowerCase();
    const user = await users.findOne(identifier.includes('@') ? { email: identifier } : { username: identifier });
    const valid = await verifyPassword(input.password, user?.passwordHash || dummyHash);
    if (!user || !valid) throw failure(401, 'Incorrect email or password.');
    if (user.pendingVerification) throw failure(403, 'Confirm your email to finish signing up. The link is in your inbox.', 'unverified');
    await replaceSession(req, user, res);
    res.json({ user: safeUser(user) });
  });
  // Opening the link proves the inbox is theirs, so it also signs them in.
  app.post('/api/auth/verify-email', authLimit, async (req, res) => {
    const input = z.object({ token: z.string().min(20).max(128) }).strict().parse(req.body);
    // emailVerificationHash held the one link of versions before 2026-12; it lasts a day.
    const hash = digest(input.token);
    const user = await users.findOneAndUpdate({ $or: [{ emailVerificationHashes: hash }, { emailVerificationHash: hash }], emailVerificationExpiresAt: { $gt: new Date() } }, { $set: { emailVerifiedAt: new Date() }, $unset: { emailVerificationHashes: '', emailVerificationHash: '', emailVerificationExpiresAt: '', pendingVerification: '' } }, { returnDocument: 'after' });
    if (!user) throw failure(400, 'This link has expired or was already used.');
    await replaceSession(req, user, res);
    res.json({ user: safeUser(user) });
  });
  app.post('/api/auth/logout', async (req, res) => {
    if (typeof req.cookies.scout_session === 'string') await sessions.deleteOne({ _id: digest(req.cookies.scout_session) });
    res.clearCookie('scout_session', { ...cookieOptions, maxAge: undefined });
    res.json({ ok: true });
  });
  app.post('/api/auth/forgot', authLimit, async (req, res) => {
    const input = z.object({ email: email.optional(), username: username.optional() }).strict().refine(v => v.email || v.username, 'Enter your email.').parse(req.body);
    const user = await users.findOne(input.email ? { email: input.email } : { username: input.username });
    const recoveryBot = user && findBot(user, user.recoveryTelegramBotId);
    const canEmail = user?.email && sendEmail;
    const canTelegram = recoveryBot?.connection?.ok && recoveryBot.connection.chatType === 'private';
    if (canEmail || canTelegram) {
      const resetToken = await issueReset(user, canEmail ? 'email' : 'telegram', canEmail ? {} : { recoveryTelegramBotId: recoveryBot.id, telegramBots: { $elemMatch: { id: recoveryBot.id, revision: recoveryBot.revision, 'connection.ok': true, 'connection.chatType': 'private' } } });
      const text = `Choose a new Scout password (the link works for an hour):\n${origin}/reset-password#${resetToken}\n\nIf you didn’t ask for this, you can ignore it. Your password hasn’t changed.`;
      try {
        if (!resetToken) throw new Error('Account changed during recovery');
        if (canEmail) await sendEmail({ to: user.email, subject: 'Reset your Scout password', text });
        else { const secrets = botSecrets(recoveryBot, vault); await sendTelegram(secrets, 'sendMessage', { chat_id: secrets.telegramChatId, text }); }
      } catch (error) { logger.warn('email.recovery_failed', { errorName: error.name }); /* Keep existing and unknown accounts indistinguishable. */ }
    }
    res.json({ message: 'If an account uses this email, a reset link is on its way.' });
  });
  // A reset signs out every device and signs in here. Accounts that kept a recovery key get
  // a new one; accounts made with email sign-up never needed one.
  app.post('/api/auth/reset', authLimit, async (req, res) => {
    const input = z.object({ username: username.optional(), email: email.optional(), recoveryKey: z.string().min(20).max(128).optional(), resetToken: z.string().min(20).max(128).optional(), password }).strict()
      .refine(v => !!v.resetToken !== !!((v.username || v.email) && v.recoveryKey), { message: 'Use a reset link or your username and recovery key.' }).parse(req.body);
    const filter = input.resetToken ? { resetHash: digest(input.resetToken), resetExpiresAt: { $gt: new Date() } } : { ...(input.email ? { email: input.email } : { username: input.username }), recoveryHash: digest(input.recoveryKey) };
    const refused = input.resetToken ? 'This reset link has expired or was already used. Ask for a new one.' : 'That recovery key doesn’t match this account.';
    const current = await users.findOne(filter);
    if (!current) throw failure(400, refused);
    const recoveryKey = current.recoveryHash ? token() : null;
    // A link that came by email proves the inbox is theirs, as confirming it would.
    const byEmail = !!input.resetToken && current.resetChannel === 'email' && !!current.email;
    const user = await users.findOneAndUpdate({ _id: current._id, ...filter }, {
      $set: { passwordHash: await hashPassword(input.password), ...(recoveryKey && { recoveryHash: digest(recoveryKey) }), ...(byEmail && !current.emailVerifiedAt && { emailVerifiedAt: new Date() }) },
      $inc: { authVersion: 1 },
      $unset: { resetHash: '', resetExpiresAt: '', resetChannel: '', ...(byEmail && { pendingVerification: '', emailVerificationHashes: '', emailVerificationExpiresAt: '' }) },
    }, { returnDocument: 'after' });
    if (!user) throw failure(400, refused);
    if (user.pendingVerification) throw failure(403, 'Confirm your email to finish signing up. The link is in your inbox.', 'unverified');
    await sessions.deleteMany({ userId: user._id });
    await startSession(user, res);
    res.json({ user: safeUser(user), ...(recoveryKey && { recoveryKey }) });
  });

  app.post('/api/support', async (req, res) => {
    const input = z.object({ requestId: z.uuid(), email, subject: z.string().trim().min(5).max(120).regex(/^[^\r\n]+$/), message: z.string().trim().min(20).max(4000) }).strict().parse(req.body);
    if (!sendEmail) throw failure(503, 'Support delivery is temporarily unavailable. Please email hello@flow-solutions.xyz.');
    await limit(`support-ip:${req.ip}`, 5, 3600000);
    await limit(`support-email:${digest(input.email)}`, 3, 3600000);
    const tickets = db.collection('supportTickets');
    const document = { ...input, to: SUPPORT_EMAIL, reference: `SC-${token().replace(/[^a-z0-9]/gi, '').slice(0, 12).toUpperCase()}`, state: 'pending', attempts: 0, retryAt: new Date(), createdAt: new Date(), expiresAt: new Date(Date.now() + 90 * 86400000) };
    try { await tickets.updateOne({ requestId: input.requestId }, { $setOnInsert: document }, { upsert: true }); }
    catch (error) { if (error.code !== 11000) throw error; }
    const saved = await tickets.findOne({ requestId: input.requestId });
    if (['email', 'subject', 'message'].some(key => saved[key] !== input[key])) throw failure(409, 'This message changed after it was received. Reload to send a new request.');
    res.status(202).json({ reference: saved.reference });
  });

  app.use('/api', authenticate);
  app.get('/api/me', (req, res) => res.json({ user: safeUser(req.user) }));
  app.post('/api/email/verification', async (req, res) => {
    await limit(`verify-email:${req.user._id}`, 3, 3600000);
    if (!sendEmail) throw failure(503, 'Email delivery is not configured on this server yet.');
    if (!req.user.email) throw failure(400, 'Add an email address to your account first.');
    if (req.user.emailVerifiedAt) return res.json({ message: 'Your email is already verified.' });
    if (!await sendVerification(req.user)) throw failure(502, 'The verification email could not be sent. Please try again later.');
    res.json({ message: 'Verification email sent. Check your inbox.' });
  });
  app.patch('/api/email', async (req, res) => {
    await limit(`change-email:${req.user._id}`, 10);
    const input = z.object({ email, currentPassword: z.string().max(128) }).strict().parse(req.body);
    if (!await verifyPassword(input.currentPassword, req.user.passwordHash)) throw failure(400, 'Your current password is incorrect.');
    if (input.email === req.user.email) return res.json({ user: safeUser(req.user) });
    let user;
    try { user = await users.findOneAndUpdate({ _id: req.user._id, passwordHash: req.user.passwordHash }, { $set: { email: input.email }, $unset: { emailVerifiedAt: '', emailVerificationHashes: '', emailVerificationHash: '', emailVerificationExpiresAt: '', resetHash: '', resetExpiresAt: '', resetChannel: '' } }, { returnDocument: 'after' }); }
    catch (error) { if (error.code === 11000) throw failure(409, 'That email address is already in use.'); throw error; }
    if (!user) throw failure(409, 'Your account changed in another session. Please log in again.');
    await cancelDeliveries(db, { userId: user._id, botId: 'email' });
    const verificationSent = await sendVerification(user);
    res.json({ user: safeUser(user), verificationSent });
  });
  app.post('/api/password', async (req, res) => {
    const input = z.object({ currentPassword: z.string().max(128), password }).strict().parse(req.body);
    await limit(`password:${req.user._id}`, 10);
    if (!await verifyPassword(input.currentPassword, req.user.passwordHash)) throw failure(400, 'Your current password is incorrect.');
    const recoveryKey = req.user.recoveryHash ? token() : null;
    const user = await users.findOneAndUpdate({ _id: req.user._id, passwordHash: req.user.passwordHash }, {
      $set: { passwordHash: await hashPassword(input.password), ...(recoveryKey && { recoveryHash: digest(recoveryKey) }) }, $inc: { authVersion: 1 }, $unset: { resetHash: '', resetExpiresAt: '', resetChannel: '' },
    }, { returnDocument: 'after' });
    if (!user) throw failure(409, 'Your password changed in another session. Please log in again.');
    await sessions.deleteMany({ userId: user._id });
    await startSession(user, res);
    res.json({ message: 'Password changed. Your other devices are signed out.', ...(recoveryKey && { recoveryKey }) });
  });
  app.patch('/api/settings', async (req, res) => {
    const { settings, credentials, recoveryTelegramBotId } = z.object({ settings: settingsSchema.optional(), credentials: credentialsSchema.optional(), recoveryTelegramBotId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional() }).strict().parse(req.body);
    const set = Object.fromEntries(Object.entries(settings || {}).map(([k, v]) => [`settings.${k}`, v]));
    const filter = { _id: req.user._id }, update = { $set: set };
    let changedBot;
    for (const [key, value] of Object.entries(credentials || {})) if (!key.startsWith('telegram')) set[`secrets.${key}`] = vault.seal(value);
    if (recoveryTelegramBotId !== undefined) {
      const bot = recoveryTelegramBotId && findBot(req.user, recoveryTelegramBotId);
      if (recoveryTelegramBotId && (!bot?.connection?.ok || bot.connection.chatType !== 'private')) throw failure(400, 'Choose one verified private Telegram destination for recovery.');
      set.recoveryTelegramBotId = recoveryTelegramBotId;
      if (bot) filter.telegramBots = { $elemMatch: { id: bot.id, revision: bot.revision, 'connection.ok': true, 'connection.chatType': 'private' } };
      update.$unset = { resetHash: '', resetExpiresAt: '' };
    }
    // Compatibility for clients that used the former single-destination settings.
    if (credentials && ('telegramBotToken' in credentials || 'telegramChatId' in credentials)) {
      const bot = req.user.telegramBots?.[0];
      const changes = { revision: (bot?.revision || 0) + 1, connection: { ok: false, message: 'Configuration updated. Test the connection.' } };
      if ('telegramBotToken' in credentials) changes.botToken = vault.seal(credentials.telegramBotToken);
      if ('telegramChatId' in credentials) changes.chatId = vault.seal(credentials.telegramChatId);
      if (bot) {
        if (recoveryTelegramBotId) throw failure(400, 'Test the updated destination before choosing it for recovery.');
        filter.telegramBots = { $elemMatch: { id: bot.id, revision: bot.revision } };
        Object.assign(set, Object.fromEntries(Object.entries(changes).map(([key, value]) => [`telegramBots.$.${key}`, value])));
        changedBot = bot.id;
      } else {
        filter['telegramBots.0'] = { $exists: false };
        update.$push = { telegramBots: { id: new ObjectId().toString(), name: 'My Telegram', createdAt: new Date(), ...changes } };
      }
    }
    if (!Object.keys(set).length && !update.$push) throw failure(400, 'No settings were supplied.');
    let user = await users.findOneAndUpdate(filter, update, { returnDocument: 'after' });
    if (!user) throw failure(409, 'Your account changed in another session. Reload and try again.');
    if (changedBot) {
      await users.updateOne({ _id: user._id, recoveryTelegramBotId: changedBot }, { $set: { recoveryTelegramBotId: null }, $unset: { resetHash: '', resetExpiresAt: '' } });
      await cancelDeliveries(db, { userId: user._id, botId: changedBot });
      user = await users.findOne({ _id: user._id });
    }
    res.json({ user: safeUser(user) });
  });
  async function testBot(req, res, bot) {
    if (!bot) throw failure(404, 'Telegram destination not found.');
    await limit(`connection:${req.user._id}:telegram:${bot.id}`, 3, 60000);
    let status;
    try {
      const secrets = botSecrets(bot, vault);
      const result = await sendTelegram(secrets, 'sendMessage', { chat_id: secrets.telegramChatId, text: `Scout is connected ✓\nTest message for ${bot.name}. Choose this destination on a search to send its matches here.` });
      status = { ok: true, message: 'Test message delivered to Telegram.', chatType: result?.chat?.type || 'unknown', checkedAt: new Date() };
    } catch (error) { status = { ok: false, message: error.message, checkedAt: new Date() }; }
    const updated = await users.findOneAndUpdate({ _id: req.user._id, telegramBots: { $elemMatch: { id: bot.id, revision: bot.revision } } }, { $set: { 'telegramBots.$.connection': status } }, { returnDocument: 'after' });
    if (!updated) throw failure(409, 'This destination changed while it was being tested. Test it again.');
    res.status(status.ok ? 200 : 422).json({ ...status, user: safeUser(updated) });
  }
  app.post('/api/telegram-bots', async (req, res) => {
    const input = botSchema.parse(req.body);
    await limit(`create-bot:${req.user._id}`, 20, 60000);
    const bot = newBot(input, vault);
    const user = await users.findOneAndUpdate({ _id: req.user._id, 'telegramBots.19': { $exists: false } }, { $push: { telegramBots: bot } }, { returnDocument: 'after' });
    if (!user) throw failure(400, 'You can save up to 20 Telegram destinations.');
    res.status(201).json({ user: safeUser(user), bot: publicBot(bot) });
  });
  app.patch('/api/telegram-bots/:id', async (req, res) => {
    const input = botSchema.partial().refine(v => Object.keys(v).length, 'Supply at least one change.').parse(req.body);
    const bot = findBot(req.user, req.params.id);
    if (!bot) throw failure(404, 'Telegram destination not found.');
    const set = {};
    if (input.name !== undefined) set['telegramBots.$.name'] = input.name;
    for (const key of ['botToken', 'chatId']) if (input[key] !== undefined) set[`telegramBots.$.${key}`] = vault.seal(input[key]);
    const credentialsChanged = input.botToken !== undefined || input.chatId !== undefined;
    if (credentialsChanged) {
      set['telegramBots.$.connection'] = { ok: false, message: 'Configuration updated. Test the connection.' };
      set['telegramBots.$.revision'] = bot.revision + 1;
      if (req.user.recoveryTelegramBotId === bot.id) set.recoveryTelegramBotId = null;
    }
    let user = await users.findOneAndUpdate({ _id: req.user._id, telegramBots: { $elemMatch: { id: bot.id, revision: bot.revision } } }, { $set: set, ...(credentialsChanged && req.user.recoveryTelegramBotId === bot.id && { $unset: { resetHash: '', resetExpiresAt: '' } }) }, { returnDocument: 'after' });
    if (!user) throw failure(409, 'This destination changed in another session. Reload and try again.');
    if (credentialsChanged) {
      await users.updateOne({ _id: user._id, recoveryTelegramBotId: bot.id }, { $set: { recoveryTelegramBotId: null }, $unset: { resetHash: '', resetExpiresAt: '' } });
      await cancelDeliveries(db, { userId: user._id, botId: bot.id, botRevision: { $ne: bot.revision + 1 } });
      user = await users.findOne({ _id: user._id });
    }
    res.json({ user: safeUser(user) });
  });
  app.delete('/api/telegram-bots/:id', async (req, res) => {
    if (!findBot(req.user, req.params.id)) throw failure(404, 'Telegram destination not found.');
    let user = await users.findOneAndUpdate({ _id: req.user._id, 'telegramBots.id': req.params.id }, { $pull: { telegramBots: { id: req.params.id } } }, { returnDocument: 'after' });
    if (!user) throw failure(404, 'Telegram destination not found.');
    await Promise.all([
      searches.updateMany({ userId: user._id, telegramBotIds: req.params.id }, { $pull: { telegramBotIds: req.params.id }, $inc: { revision: 1 } }),
      cancelDeliveries(db, { userId: user._id, botId: req.params.id }),
      users.updateOne({ _id: user._id, recoveryTelegramBotId: req.params.id }, { $set: { recoveryTelegramBotId: null }, $unset: { resetHash: '', resetExpiresAt: '' } }),
    ]);
    user = await users.findOne({ _id: user._id });
    res.json({ user: safeUser(user) });
  });
  app.post('/api/telegram-bots/:id/test', (req, res) => testBot(req, res, findBot(req.user, req.params.id)));
  app.post('/api/connections/:source/test', async (req, res) => {
    const source = z.enum(['telegram', ...marketplaces]).parse(req.params.source);
    if (source === 'telegram') return testBot(req, res, req.user.telegramBots?.[0]);
    await limit(`connection:${req.user._id}:${source}`, 3, 60000);
    const secrets = decryptSecrets(req.user, vault);
    let status;
    try {
      if (source === 'ebay' && !ebayAvailable) throw new Error('eBay isn’t available on this server yet.');
      // Facebook pads a rare word with unrelated listings that Scout then drops, so it gets a common one.
      const search = searchSchema.parse({ query: source === 'facebook' ? 'chair' : 'boxraw', sources: [source] });
      // One site or place is enough to show the marketplace can be reached.
      const markets = searchMarkets(search, req.user.settings);
      const result = await scan({ source, user: req.user, secrets, ebayKeys, rates: await rates(), search: { ...search, ...markets, vintedRegions: markets.vintedRegions.slice(0, 1), ebayRegions: markets.ebayRegions.slice(0, 1), facebookLocations: markets.facebookLocations.slice(0, 1) } });
      status = { ok: !result.warning, message: result.warning || `Connected. Search returned ${result.scanned} listings.` };
    } catch (error) { status = { ok: false, message: error.message }; }
    status.checkedAt = new Date();
    await users.updateOne({ _id: req.user._id }, { $set: { [`connections.${source}`]: status } });
    res.status(status.ok ? 200 : 422).json(status);
  });
  const ownSearch = req => ({ _id: objectId(req.params.id), userId: req.user._id });
  function verifySources(input, user) {
    if (input.emailAlerts && (!sendEmail || !user.email || !user.emailVerifiedAt)) throw failure(400, !sendEmail ? 'Email delivery is not configured on this server yet.' : 'Verify your email address before choosing email alerts.');
    if (input.telegramBotIds?.some(id => !findBot(user, id)?.botToken || !findBot(user, id)?.chatId)) throw failure(400, 'Choose Telegram destinations saved in your account.');
    if (input.sources.includes('ebay') && !ebayAvailable) throw failure(400, 'eBay isn’t available on this server yet.');
  }
  // A search keeps its own countries and currency; the account remembers the latest
  // choice so the next new search starts from it.
  const withMarkets = (input, user) => ({ ...input, ...searchMarkets(input, user.settings) });
  const rememberMarkets = (user, search) => users.updateOne({ _id: user._id }, { $set: { 'settings.vintedRegions': search.vintedRegions, 'settings.ebayRegions': search.ebayRegions, 'settings.facebookLocations': search.facebookLocations, 'settings.currency': search.currency } });
  const sameList = (a = [], b = []) => a.length === b.length && a.every((value, index) => value === b[index]);
  app.get('/api/rates', async (req, res) => res.json(await rates()));
  app.get('/api/searches', async (req, res) => res.json({ searches: (await searches.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(100).toArray()).map(publicSearch) }));
  app.post('/api/searches', async (req, res) => {
    const input = withMarkets(searchSchema.parse(req.body), req.user);
    verifySources(input, req.user);
    await limit(`create-search:${req.user._id}`, 20, 60000);
    if (await searches.countDocuments({ userId: req.user._id }) >= 50) throw failure(400, 'You can have up to 50 searches.');
    const search = { ...input, telegramBotIds: input.telegramBotIds || [], emailAlerts: !!input.emailAlerts, inAppNotifications: input.inAppNotifications !== false, _id: new ObjectId(), userId: req.user._id, createdAt: new Date(), nextRunAt: new Date(), revision: 0, initializedSources: [], statuses: {} };
    await searches.insertOne(search);
    await rememberMarkets(req.user, search);
    res.status(201).json({ search: publicSearch(search) });
  });
  app.put('/api/searches/:id', async (req, res) => {
    const input = withMarkets(searchSchema.parse(req.body), req.user);
    verifySources(input, req.user);
    const current = await searches.findOne(ownSearch(req));
    if (!current) throw failure(404, 'Search not found.');
    // New words, marketplaces, countries or places bring in listings Scout hasn't seen;
    // the next check files them quietly, like a new search, instead of alerting for each one.
    const before = { ...current, ...searchMarkets(current, req.user.settings) };
    const moved = !sameList(current.sources, input.sources) || !sameList(before.vintedRegions, input.vintedRegions) || !sameList(before.ebayRegions, input.ebayRegions)
      || !sameList(before.facebookLocations, input.facebookLocations);
    const widened = moved || current.query !== input.query;
    const rebudgeted = (current.minPrice ?? null) !== input.minPrice || (current.maxPrice ?? null) !== input.maxPrice || before.currency !== input.currency;
    const search = await searches.findOneAndUpdate(ownSearch(req), { $set: { ...input, nextRunAt: new Date(), knownProductIds: {}, ...(widened && { initializedSources: [] }) }, $inc: { revision: 1 } }, { returnDocument: 'after' });
    if (!search) throw failure(404, 'Search not found.');
    await rememberMarkets(req.user, search);
    const removed = moved || rebudgeted ? await clearFindsOutside(req.user._id, search, { where: moved, budget: rebudgeted }) : 0;
    res.json({ search: publicSearch(search), removed });
  });
  // A search keeps only the finds that fit it. Change where it looks or its budget, and the
  // finds from elsewhere or at other prices leave it, along with their alerts, unless another
  // search still has them. Only what changed is checked, so a find near the budget isn't
  // dropped later because the day's exchange rate moved.
  async function clearFindsOutside(userId, search, { where, budget }) {
    const exchange = budget && (await rates()).rates;
    const collected = await matches.find({ userId, searchIds: search._id }, { projection: { source: 1, marketplace: 1, price: 1, currency: 1 } }).toArray();
    const outside = collected.filter(match => (where && !listedWithin(match, search)) || (budget && !pricedWithin(match, search, exchange))).map(match => match._id);
    if (!outside.length) return 0;
    await matches.updateMany({ _id: { $in: outside }, userId }, { $pull: { searchIds: search._id }, $unset: { [`routing.${search._id}`]: '' } });
    await db.collection('deliveries').updateMany({ userId, matchId: { $in: outside } }, { $pull: { searchIds: search._id } });
    const orphaned = await matches.distinct('_id', { _id: { $in: outside }, userId, searchIds: { $size: 0 } });
    if (orphaned.length) {
      await Promise.all([
        matches.deleteMany({ _id: { $in: orphaned }, userId }),
        db.collection('notifications').deleteMany({ userId, matchId: { $in: orphaned } }),
      ]);
      await cancelDeliveries(db, { userId, matchId: { $in: orphaned } });
    }
    return outside.length;
  }
  app.patch('/api/searches/:id', async (req, res) => {
    const input = z.object({ active: z.boolean() }).strict().parse(req.body);
    const search = await searches.findOneAndUpdate(ownSearch(req), { $set: { active: input.active, nextRunAt: new Date() }, $inc: { revision: 1 } }, { returnDocument: 'after' });
    if (!search) throw failure(404, 'Search not found.');
    res.json({ search: publicSearch(search) });
  });
  app.post('/api/searches/:id/run', async (req, res) => {
    await limit(`run:${req.user._id}`, 5, 60000);
    const search = await searches.findOne(ownSearch(req));
    if (!search) throw failure(404, 'Search not found.');
    if (!search.active) throw failure(400, 'Resume this search before scanning.');
    if (search.lockUntil > new Date()) throw failure(409, 'This search is already scanning.');
    await searches.updateOne(ownSearch(req), { $set: { nextRunAt: new Date() } });
    res.status(202).json({ message: 'Search queued. Results will update automatically.' });
  });
  app.delete('/api/searches/:id', async (req, res) => {
    const result = await searches.deleteOne(ownSearch(req));
    if (!result.deletedCount) throw failure(404, 'Search not found.');
    res.json({ ok: true });
  });
  app.get('/api/matches', async (req, res) => {
    const input = z.object({ source: z.enum(marketplaces).optional(), search: z.string().optional(), before: z.string().optional(), limit: z.coerce.number().int().min(1).max(60).default(24) }).parse(req.query);
    const filter = { userId: req.user._id };
    if (input.source) filter.source = input.source;
    if (input.search) filter.searchIds = objectId(input.search);
    if (input.before) filter._id = { $lt: objectId(input.before) };
    const rows = await matches.find(filter, { projection: { userId: 0, lockToken: 0, lockUntil: 0, routing: 0 } }).sort({ _id: -1 }).limit(input.limit + 1).toArray();
    const more = rows.length > input.limit;
    if (more) rows.pop();
    res.json({ matches: rows, nextCursor: more ? rows.at(-1)._id.toString() : null });
  });
  app.get('/api/dashboard', async (req, res) => {
    const filter = { userId: req.user._id };
    const [totalSearches, activeSearches, totalMatches, delivered, latest] = await Promise.all([
      searches.countDocuments(filter), searches.countDocuments({ ...filter, active: true }), matches.countDocuments(filter),
      db.collection('deliveries').countDocuments({ ...filter, state: 'sent' }),
      matches.find(filter, { projection: { userId: 0, lockToken: 0, lockUntil: 0, routing: 0 } }).sort({ foundAt: -1 }).limit(6).toArray(),
    ]);
    res.json({ totalSearches, activeSearches, totalMatches, delivered, latest });
  });
  app.get('/api/notifications', async (req, res) => {
    const input = z.object({ before: z.string().optional(), unread: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(60).default(24) }).parse(req.query);
    const filter = { userId: req.user._id };
    if (input.before) filter._id = { $lt: objectId(input.before) };
    if (input.unread === 'true') filter.readAt = null;
    const [rows, unreadCount] = await Promise.all([
      db.collection('notifications').find(filter, { projection: { userId: 0, pushState: 0, pushRetryAt: 0, pushAttempts: 0, lockToken: 0, lockUntil: 0 } }).sort({ _id: -1 }).limit(input.limit + 1).toArray(),
      db.collection('notifications').countDocuments({ userId: req.user._id, readAt: null }),
    ]);
    const more = rows.length > input.limit;
    if (more) rows.pop();
    // Each alert carries its listing's photo and price so the feed reads at a glance.
    const listings = new Map((await matches.find({ _id: { $in: rows.map(row => row.matchId).filter(Boolean) }, userId: req.user._id }, { projection: { image: 1, price: 1, currency: 1 } }).toArray()).map(match => [match._id.toString(), match]));
    const notifications = rows.map(({ matchId, ...row }) => {
      const listing = matchId && listings.get(matchId.toString());
      return { ...row, ...(listing && { image: listing.image || null, price: listing.price ?? null, currency: listing.currency || '' }) };
    });
    res.json({ notifications, nextCursor: more ? rows.at(-1)._id.toString() : null, unreadCount });
  });
  app.post('/api/notifications/read', async (req, res) => {
    const input = z.union([z.object({ all: z.literal(true) }).strict(), z.object({ ids: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(100) }).strict()]).parse(req.body);
    const filter = { userId: req.user._id, readAt: null, ...(!input.all && { _id: { $in: input.ids.map(objectId) } }) };
    await db.collection('notifications').updateMany(filter, { $set: { readAt: new Date() } });
    res.json({ unreadCount: await db.collection('notifications').countDocuments({ userId: req.user._id, readAt: null }) });
  });
  // Phone and desktop push notifications for this browser.
  const pushSubscriptions = db.collection('pushSubscriptions');
  app.get('/api/push', async (req, res) => {
    const { publicKey } = await pushKeys(db, vault);
    res.json({ publicKey, devices: await pushSubscriptions.countDocuments({ userId: req.user._id }) });
  });
  app.post('/api/push/subscriptions', async (req, res) => {
    const input = subscriptionSchema.parse(req.body);
    await limit(`push:${req.user._id}`, 30);
    // Re-subscribing from the same browser replaces its entry, even across accounts.
    await pushSubscriptions.deleteOne({ endpoint: input.endpoint, userId: { $ne: req.user._id } });
    const existing = await pushSubscriptions.findOne({ userId: req.user._id, endpoint: input.endpoint });
    if (!existing && await pushSubscriptions.countDocuments({ userId: req.user._id }) >= MAX_SUBSCRIPTIONS) throw failure(409, `You can receive notifications on up to ${MAX_SUBSCRIPTIONS} devices. Turn them off on a device you no longer use.`);
    await pushSubscriptions.updateOne({ userId: req.user._id, endpoint: input.endpoint }, {
      $set: { keys: vault.seal(JSON.stringify(input.keys)), device: input.device || 'This device', updatedAt: new Date() },
      $setOnInsert: { createdAt: new Date() }, $unset: { lastError: '' },
    }, { upsert: true });
    let user = req.user;
    if (!user.settings?.browserNotifications) user = await users.findOneAndUpdate({ _id: user._id }, { $set: { 'settings.browserNotifications': true } }, { returnDocument: 'after' });
    res.status(201).json({ devices: await pushSubscriptions.countDocuments({ userId: req.user._id }), user: safeUser(user) });
  });
  app.delete('/api/push/subscriptions', async (req, res) => {
    const { endpoint } = z.object({ endpoint: z.string().max(1024) }).strict().parse(req.body);
    await pushSubscriptions.deleteOne({ userId: req.user._id, endpoint });
    res.json({ devices: await pushSubscriptions.countDocuments({ userId: req.user._id }) });
  });
  app.post('/api/push/test', async (req, res) => {
    await limit(`push-test:${req.user._id}`, 5, 60000);
    const result = await push.deliver(req.user._id, { title: 'Scout is set up on this device', body: 'New finds will show up here, even when Scout is closed.', tag: 'scout-test', url: '/app' }, 600);
    if (!result.targets) throw failure(404, 'Turn on notifications on this device first.');
    if (!result.delivered) throw failure(502, 'The push service did not accept the test. Try again in a moment.');
    res.json({ ...result, message: result.delivered === 1 ? 'Test notification sent.' : `Test notification sent to ${result.delivered} devices.` });
  });
  // The installed app checks in when it opens, so a browser on the same kind of
  // device stops suggesting it. iPhone and iPad can't tell a website this any other way.
  app.post('/api/app/opened', async (req, res) => {
    const { platform } = z.object({ platform: z.enum(appPlatforms) }).strict().parse(req.body);
    await limit(`app-opened:${req.user._id}`, 30);
    await users.updateOne({ _id: req.user._id }, { $set: { [`apps.${platform}`]: new Date() } });
    res.status(204).end();
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(compression());
  app.use('/assets', express.static(resolve(clientDirectory, 'assets'), { maxAge: '1y', immutable: true, fallthrough: false }));
  app.use(express.static(resolve(clientDirectory), { index: false, maxAge: '1h', setHeaders: (res, path) => { if (path.endsWith('.js') || path.endsWith('/index.html')) res.set('Cache-Control', 'no-cache'); } }));
  app.get('/{*path}', (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(resolve(clientDirectory, 'index.html')); });
  app.use((error, req, res, next) => {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues.map(i => i.message).join(' ') });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (!error.status || error.status >= 500) logger.error('api.failed', { requestId: req.requestId, errorName: error.name });
    if (error.status) return res.status(error.status).json({ error: error.message, ...(error.reason && { reason: error.reason }) });
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
