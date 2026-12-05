import { deliverSupportTicket } from './support.js';
import { token } from './security.js';
import { decryptSecrets, scanMarketplace, scanPlan, sendAlert } from './integrations.js';
import { facebookInterval } from '../shared/markets.js';
import { createRates } from './rates.js';
import { botSecrets, findBot, migrateTelegramUser } from './telegram-bots.js';
import { productEmail } from './mailer.js';
import { refreshDeliveryStates } from './deliveries.js';
import { createPushSender, pushPayload } from './push.js';

const available = now => ({ $or: [{ lockUntil: { $exists: false } }, { lockUntil: { $lte: now } }] });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function createWorker({ db, vault, scan = scanMarketplace, send = sendAlert, sendEmail = null, sendPush, ebayKeys = { clientId: process.env.EBAY_CLIENT_ID || '', clientSecret: process.env.EBAY_CLIENT_SECRET || '' }, rates = createRates({ db }), logger = { info() {}, warn() {}, error() {} } }) {
  const push = createPushSender({ db, vault, ...(sendPush && { send: sendPush }) });
  const searches = db.collection('searches'), users = db.collection('users'), matches = db.collection('matches'), deliveries = db.collection('deliveries');
  let stopping = false, running;

  async function recordResults(user, search, source, result) {
    if (!result.items.length) return;
    const seed = !search.initializedSources.includes(source) && !search.notifyExisting;
    const selected = (search.telegramBotIds || []).map(id => findBot(user, id)).filter(Boolean);
    const state = seed ? 'seeded' : user.settings.notifications ? 'pending' : 'suppressed';
    const emailTarget = search.emailAlerts && user.email && user.emailVerifiedAt ? [{ id: 'email', revision: 0, email: user.email }] : [];
    const route = { state, inApp: search.inAppNotifications !== false && !seed, bots: [...selected.map(bot => ({ id: bot.id, revision: bot.revision })), ...emailTarget] };
    const filter = { userId: user._id, source, productId: { $in: result.items.map(item => item.productId) } };
    await matches.bulkWrite(result.items.map(item => ({ updateOne: {
      filter: { userId: user._id, source, productId: item.productId },
      update: { $setOnInsert: { ...item, userId: user._id, searchName: search.name, foundAt: new Date(), alertState: seed ? 'seeded' : selected.length && user.settings.notifications ? 'pending' : 'web-only' }, $addToSet: { searchIds: search._id } }, upsert: true,
    } })), { ordered: false });
    // Record each search's destinations only on its first observation of a product.
    // Changing a route sends future finds there without replaying the old feed.
    const routeKey = `routing.${search._id}`;
    await matches.updateMany({ ...filter, [routeKey]: { $exists: false } }, { $set: { [routeKey]: route } });
    const products = await matches.find(filter).toArray();
    const operations = products.flatMap(match => (match.routing?.[search._id]?.bots || []).map(bot => ({ updateOne: {
      filter: { userId: user._id, matchId: match._id, botId: bot.id },
      update: { $setOnInsert: { userId: user._id, matchId: match._id, botId: bot.id, botRevision: bot.revision, ...(bot.email && { email: bot.email }), state: match.routing[search._id].state, retryAt: new Date(), attempts: 0, createdAt: new Date() }, $addToSet: { searchIds: search._id } }, upsert: true,
    } })));
    if (operations.length) {
      await deliveries.bulkWrite(operations, { ordered: false });
      await refreshDeliveryStates(db, products.map(match => match._id));
    }
    const notifications = products.filter(match => match.routing?.[search._id]?.inApp).map(match => ({ updateOne: {
      filter: { userId: user._id, matchId: match._id },
      update: { $setOnInsert: { userId: user._id, matchId: match._id, title: match.title, body: `New ${match.source} match for ${search.name}`, url: match.url, source: match.source, searchName: search.name, currency: search.currency, foundAt: new Date(), readAt: null, ...(user.settings.browserNotifications !== false && { pushState: 'pending', pushRetryAt: new Date(), pushAttempts: 0 }) } }, upsert: true,
    } }));
    if (notifications.length) await db.collection('notifications').bulkWrite(notifications, { ordered: false });
  }

  async function scanNext(userId) {
    const now = new Date(), lockToken = token();
    let search = await searches.findOneAndUpdate({ ...(userId && { userId }), active: true, nextRunAt: { $lte: now }, ...available(now) },
      { $set: { lockToken, lockUntil: new Date(Date.now() + 300000) } }, { sort: { nextRunAt: 1 }, returnDocument: 'after' });
    if (!search) return false;
    const lock = { _id: search._id, lockToken }, snapshot = { ...lock, revision: search.revision ?? null };
    let delay = 120;
    try {
      let user = await users.findOne({ _id: search.userId });
      if (!user) { await searches.deleteOne(lock); return false; }
      user = await migrateTelegramUser(db, user);
      search = { ...search, telegramBotIds: (await searches.findOne(lock))?.telegramBotIds || [] };
      delay = user.settings.pollInterval;
      // Many items or places make a long scan: hold the search for as long as its slowest
      // marketplace can take (they run side by side).
      const budget = 60000 + Math.max(0, ...search.sources.map(source => scanPlan(source, search, user.settings).timeoutMs));
      if (budget > 300000) await searches.updateOne(lock, { $set: { lockUntil: new Date(Date.now() + budget) } });
      const secrets = decryptSecrets(user, vault), exchange = await rates();
      // A wide Facebook search (many places and items) is checked less often than the
      // account asks, so Facebook doesn't start refusing the server. It waits its turn.
      const facebook = search.sources.includes('facebook') && scanPlan('facebook', search, user.settings);
      const facebookEvery = facebook ? facebookInterval(facebook.sites.length, facebook.terms.length, delay) : 0;
      const sinceFacebook = Date.now() - new Date(search.statuses?.facebook?.checkedAt || 0).getTime();
      const facebookWait = facebookEvery > delay ? Math.ceil((facebookEvery * 1000 - sinceFacebook) / 1000) : 0;
      const due = search.sources.filter(source => source !== 'facebook' || facebookWait <= 5);
      if (!due.length) delay = facebookWait;
      else if (due.length === 1 && due[0] === 'facebook') delay = Math.max(delay, facebookEvery);
      // Each marketplace is a separate site and process, so they're searched side by side:
      // a scan takes as long as its slowest marketplace, not all of them in turn.
      await Promise.all(due.map(async source => {
        if (stopping) return;
        const started = performance.now();
        const context = { userId: user._id.toString(), searchId: search._id.toString(), source };
        logger.info('scan.started', context);
        try {
          if (source === 'ebay' && !(ebayKeys.clientId && ebayKeys.clientSecret)) throw new Error('eBay isn’t available on this server right now.');
          const result = await scan({ source, search, user, secrets, ebayKeys, rates: exchange });
          if (!await searches.findOne({ ...snapshot, active: true })) return;
          // Read current destinations: credentials may have changed during a slow scan.
          const latestUser = await users.findOne({ _id: user._id });
          if (!latestUser) return;
          await recordResults(latestUser, search, source, result);
          await searches.updateOne(snapshot, { $set: { [`knownProductIds.${source}`]: [...new Set([...(result.knownProductIds || []), ...(search.knownProductIds?.[source] || [])])].slice(0, 5000), [`statuses.${source}`]: { ok: !result.warning, message: result.warning || `${result.items.length} matches from ${result.scanned} listings`, checkedAt: new Date() } }, $addToSet: { initializedSources: source } });
          logger.info('scan.completed', { ...context, count: result.items.length, durationMs: Math.round(performance.now() - started) });
        } catch (error) {
          logger.warn('scan.failed', { ...context, durationMs: Math.round(performance.now() - started), errorName: error.name });
          delay = Math.max(delay, 900);
          await searches.updateOne(snapshot, { $set: { [`statuses.${source}`]: { ok: false, message: error.message, checkedAt: new Date() } } });
        }
      }));
    } finally {
      const result = await searches.updateOne(snapshot, { $set: { lastRunAt: new Date(), nextRunAt: new Date(Date.now() + delay * 1000) }, $unset: { lockToken: '', lockUntil: '' } });
      if (!result.matchedCount) await searches.updateOne(lock, { $unset: { lockToken: '', lockUntil: '' } });
    }
    return true;
  }

  async function deliverNext() {
    const now = new Date(), lockToken = token();
    const job = await deliveries.findOneAndUpdate({ state: 'pending', retryAt: { $lte: now }, ...available(now) },
      { $set: { lockToken, lockUntil: new Date(Date.now() + 60000) } }, { sort: { retryAt: 1 }, returnDocument: 'after' });
    if (!job) return false;
    const lock = { _id: job._id, lockToken };
    const context = { userId: job.userId.toString(), searchId: job.searchIds[0]?.toString(), channel: job.botId === 'email' ? 'email' : 'telegram', attempt: (job.attempts || 0) + 1 };
    try {
      const [user, match] = await Promise.all([users.findOne({ _id: job.userId }), matches.findOne({ _id: job.matchId, userId: job.userId })]);
      const isEmail = job.botId === 'email';
      const bot = user && findBot(user, job.botId);
      const eligible = user && await searches.find({ _id: { $in: job.searchIds }, userId: job.userId, sources: match?.source, ...(isEmail ? { emailAlerts: true } : { telegramBotIds: job.botId }) }).project({ active: 1 }).toArray();
      const validDestination = isEmail ? user?.email === job.email && !!user.emailVerifiedAt : bot && bot.revision === job.botRevision;
      if (!match || !validDestination || !eligible?.length) {
        await deliveries.updateOne(lock, { $set: { state: 'cancelled' } });
      } else if (!user.settings.notifications || (isEmail ? !sendEmail : !bot.connection?.ok) || !eligible.some(search => search.active)) {
        await deliveries.updateOne(lock, { $set: { retryAt: new Date(Date.now() + 60000) } });
      } else {
        if (isEmail) await sendEmail(productEmail(match, job.email));
        else await send(botSecrets(bot, vault), match);
        await deliveries.updateOne(lock, { $set: { state: 'sent', sentAt: new Date() }, $unset: { deliveryError: '' } });
        logger.info('delivery.sent', context);
      }
    } catch (error) {
      logger.warn('delivery.failed', { ...context, errorName: error.name });
      const attempts = (job.attempts || 0) + 1;
      await deliveries.updateOne(lock, { $set: { attempts, deliveryError: error.message, retryAt: new Date(Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(attempts, 7))) } });
    } finally {
      await deliveries.updateOne(lock, { $unset: { lockToken: '', lockUntil: '' } });
      await refreshDeliveryStates(db, [job.matchId]);
    }
    return true;
  }

  async function loop(work, pace) {
    while (!stopping) {
      let didWork = false;
      try { didWork = await work(); } catch (error) { logger.error('worker.cycle_failed', { errorName: error.name }); }
      if (!stopping && (!didWork || pace)) await sleep(didWork ? pace : 1000);
    }
  }
  // Phone/desktop push for new in-app notifications. Best effort with a short
  // retry window: an alert that arrives hours late is no longer useful.
  async function deliverPushNext() {
    const now = new Date(), lockToken = token(), notifications = db.collection('notifications');
    const job = await notifications.findOneAndUpdate({ pushState: 'pending', pushRetryAt: { $lte: now }, ...available(now) },
      { $set: { lockToken, lockUntil: new Date(Date.now() + 60000) } }, { sort: { pushRetryAt: 1 }, returnDocument: 'after' });
    if (!job) return false;
    const lock = { _id: job._id, lockToken }, attempts = (job.pushAttempts || 0) + 1;
    try {
      const user = await users.findOne({ _id: job.userId }, { projection: { settings: 1 } });
      if (!user || user.settings?.browserNotifications === false || job.readAt) {
        await notifications.updateOne(lock, { $set: { pushState: 'skipped' } });
      } else {
        const match = await matches.findOne({ _id: job.matchId }, { projection: { price: 1, currency: 1, image: 1, marketplace: 1 } });
        const result = await push.deliver(job.userId, pushPayload(job, match, job.currency ? (await rates()).rates : null));
        if (!result.targets) await notifications.updateOne(lock, { $set: { pushState: 'none' } });
        else if (result.delivered || !result.failed || attempts >= 4) await notifications.updateOne(lock, { $set: { pushState: result.delivered ? 'sent' : 'failed', pushAttempts: attempts } });
        else await notifications.updateOne(lock, { $set: { pushAttempts: attempts, pushRetryAt: new Date(Date.now() + 30000 * attempts) } });
        if (result.targets) logger.info(result.delivered ? 'push.sent' : 'push.failed', { userId: job.userId.toString(), devices: result.targets, delivered: result.delivered, attempt: attempts });
      }
    } catch (error) {
      logger.warn('push.failed', { userId: job.userId.toString(), errorName: error.name, attempt: attempts });
      await notifications.updateOne(lock, { $set: attempts >= 4 ? { pushState: 'failed', pushAttempts: attempts } : { pushAttempts: attempts, pushRetryAt: new Date(Date.now() + 30000 * attempts) } });
    } finally {
      await notifications.updateOne(lock, { $unset: { lockToken: '', lockUntil: '' } });
    }
    return true;
  }
  const deliverSupport = () => deliverSupportTicket(db, sendEmail, logger);
  // Slow marketplace requests no longer block notifications already in the outbox.
  return { scanNext, deliverNext, deliverPushNext, deliverSupport, start() { running ||= Promise.all([loop(scanNext, 0), loop(deliverNext, 1200), loop(deliverPushNext, 250), ...(sendEmail ? [loop(deliverSupport, 1200)] : [])]); }, async stop() { stopping = true; await running; } };
}
