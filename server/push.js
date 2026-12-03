import webpush from 'web-push';
import { z } from 'zod';
import { countries, countryCodes, ebaySites, convert } from '../shared/markets.js';

// Web Push: phone and desktop notifications that arrive while Scout is closed.
// Endpoints are limited to the browser vendors' push services, so a stored
// subscription can never make the worker send requests to arbitrary hosts.
const pushHosts = ['fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com'];
export const allowedEndpoint = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && pushHosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch { return false; }
};
const key = z.string().trim().min(16).max(256).regex(/^[A-Za-z0-9_-]+={0,2}$/);
export const subscriptionSchema = z.object({
  endpoint: z.string().max(1024).refine(allowedEndpoint, 'This browser’s push service is not supported.'),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: key, auth: key }).strict(),
  device: z.string().trim().max(60).optional(),
}).strict();
export const MAX_SUBSCRIPTIONS = 10;

// One key pair per deployment. Set VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY to pin it;
// otherwise it is created once and stored encrypted, shared by web and worker.
export async function pushKeys(db, vault) {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  const config = db.collection('serverConfig');
  let stored = await config.findOne({ _id: 'vapid' });
  if (!stored) {
    const generated = webpush.generateVAPIDKeys();
    try { await config.insertOne({ _id: 'vapid', publicKey: generated.publicKey, privateKey: vault.seal(generated.privateKey), createdAt: new Date() }); }
    catch (error) { if (error.code !== 11000) throw error; }
    stored = await config.findOne({ _id: 'vapid' });
  }
  return { publicKey: stored.publicKey, privateKey: vault.open(stored.privateKey) };
}

// "Vinted France" or "eBay UK", from the site a match was found on.
export function marketplaceName(source, marketplace = '') {
  if (source === 'ebay') return ebaySites[String(marketplace).replace(/^EBAY_/, '')]?.name || 'eBay';
  if (source !== 'vinted') return 'Scout';
  const code = countryCodes.find(item => String(marketplace).endsWith(`vinted.${countries[item].domain}`));
  return code ? `Vinted ${code === 'GB' ? 'UK' : countries[code].name}` : 'Vinted';
}

const money = (amount, currency) => {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency || 'GBP', maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount); }
  catch { return `${amount} ${currency || ''}`.trim(); }
};

// The listing's own price, plus roughly what it is in the search's currency when they differ.
export function pushPayload(notification, match, rates = null) {
  const amount = Number(match?.price);
  let price = null;
  if (match?.price !== null && match?.price !== undefined && match?.price !== '' && Number.isFinite(amount)) {
    price = money(amount, match.currency);
    const target = notification.currency;
    if (target && match.currency && target !== match.currency && rates?.[target] && rates?.[match.currency]) price += ` (≈ ${money(Math.round(convert(amount, match.currency, target, rates)), target)})`;
  }
  const where = marketplaceName(notification.source, match?.marketplace);
  return {
    title: notification.title,
    body: [price && `${price} on ${where}`, !price && `New on ${where}`, notification.searchName && `for ${notification.searchName}`].filter(Boolean).join(' '),
    tag: `scout-${notification._id}`,
    url: /^https:\/\//.test(notification.url || '') ? notification.url : '/app/notifications',
    ...(/^https:\/\//.test(match?.image || '') && { image: match.image }),
  };
}

export function createPushSender({ db, vault, send = webpush.sendNotification.bind(webpush) }) {
  let keys;
  const subscriptions = db.collection('pushSubscriptions');
  async function deliver(userId, payload, ttl = 3600) {
    keys ||= await pushKeys(db, vault);
    const targets = await subscriptions.find({ userId }).toArray();
    let delivered = 0, failed = 0;
    for (const target of targets) {
      try {
        await send({ endpoint: target.endpoint, keys: JSON.parse(vault.open(target.keys)) }, JSON.stringify(payload), {
          TTL: ttl, urgency: 'high', topic: payload.tag?.slice(-32).replace(/[^A-Za-z0-9_-]/g, ''),
          vapidDetails: { subject: process.env.VAPID_SUBJECT || 'mailto:hello@flow-solutions.xyz', publicKey: keys.publicKey, privateKey: keys.privateKey },
        });
        delivered++;
        await subscriptions.updateOne({ _id: target._id }, { $set: { lastSuccessAt: new Date() }, $unset: { lastError: '' } });
      } catch (error) {
        // 404/410: the browser dropped this subscription. Anything else may recover.
        if (error.statusCode === 404 || error.statusCode === 410) await subscriptions.deleteOne({ _id: target._id });
        else { failed++; await subscriptions.updateOne({ _id: target._id }, { $set: { lastError: String(error.statusCode || error.name) } }); }
      }
    }
    return { targets: targets.length, delivered, failed };
  }
  return { deliver };
}
