import { z } from 'zod';
import { publicBot } from './telegram-bots.js';
import { countries, countryCodes, ebaySiteCodes, currencyCodes, searchTerms, defaultCurrency, MAX_TERMS, marketplaces, facebookPlaces, facebookPlaceIds, MAX_FACEBOOK_PLACES } from '../shared/markets.js';

export const regions = countries;
// eBay uses the server's own keys and neither marketplace needs a proxy, so the
// only secrets an account holds are its Telegram chats and an optional DeepL key.
export const secretNames = ['telegramBotToken', 'telegramChatId', 'deeplApiKey'];
// vintedRegions, ebayRegions, facebookLocations and currency remember the last
// search's choices, so a new search starts where the previous one left off.
export const defaults = () => ({ pollInterval: 120, vintedRegions: ['GB'], ebayRegions: ['GB'], facebookLocations: ['london'], currency: 'GBP', notifications: true, browserNotifications: true, theme: 'light', translation: false, userAgent: '', vintedPages: 2, vintedPerPage: 15, vintedProbe: 5, vintedDetails: false, ebayPages: 2, ebayPerPage: 50, ebayDetails: true });
export const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,32}$/, 'Use 3–32 letters, numbers, or underscores.');
export const password = z.string().min(10, 'Use at least 10 characters.').max(128);
export const email = z.string().trim().toLowerCase().max(254).email('Enter a valid email address.');
const words = z.array(z.string().trim().min(1).max(80)).max(30).default([]);
const price = z.number().min(0).max(1e7).nullable().default(null);
const vintedRegions = z.array(z.enum(countryCodes)).min(1, 'Choose at least one Vinted country.').max(countryCodes.length).transform(a => [...new Set(a)]);
const ebayRegions = z.array(z.enum(ebaySiteCodes)).min(1, 'Choose at least one eBay site.').max(ebaySiteCodes.length).transform(a => [...new Set(a)]);
const facebookLocations = z.array(z.enum(facebookPlaceIds, { error: 'Choose Facebook places from the list.' })).min(1, 'Choose at least one Facebook place.').max(MAX_FACEBOOK_PLACES, `Choose up to ${MAX_FACEBOOK_PLACES} Facebook places.`).transform(a => [...new Set(a)]);
const currency = z.enum(currencyCodes);
const query = z.string().trim().min(1).max(300)
  .refine(value => searchTerms(value).length > 0, 'Enter what you’re looking for.')
  .refine(value => searchTerms(value).length <= MAX_TERMS, `Search for up to ${MAX_TERMS} items at once.`)
  .refine(value => searchTerms(value).every(term => term.length <= 80), 'Keep each item under 80 characters.')
  .transform(value => searchTerms(value).join(', '));
// A search is named by what it looks for, exactly as typed. Older copies of the app
// still send a name of their own; it is accepted and replaced.
export const searchSchema = z.object({
  name: z.string().max(300).optional(), query,
  vintedRegions: vintedRegions.optional(), ebayRegions: ebayRegions.optional(), currency: currency.optional(),
  facebookLocations: facebookLocations.optional(),
  sources: z.array(z.enum(marketplaces)).min(1, 'Choose at least one marketplace.').max(marketplaces.length).transform(a => [...new Set(a)]).default(['vinted']),
  minPrice: price, maxPrice: price, maxAgeHours: z.number().int().min(1).max(8760).nullable().default(24),
  requiredBrands: words, excludedSizes: words, includeKeywords: words, excludeKeywords: words,
  includeAnyGroups: z.array(z.array(z.string().trim().min(1).max(80)).min(1).max(20)).max(20).default([]),
  ebayCategoryIds: z.array(z.string().regex(/^\d+$/)).max(20).default([]),
  vintedCatalogIds: z.array(z.string().regex(/^\d+$/)).max(20).default([]),
  active: z.boolean().default(true), notifyExisting: z.boolean().default(false),
  telegramBotIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(20).transform(ids => [...new Set(ids)]).optional(),
  emailAlerts: z.boolean().optional(), inAppNotifications: z.boolean().optional(),
}).strict().refine(v => v.minPrice === null || v.maxPrice === null || v.minPrice <= v.maxPrice, { message: 'Maximum price must be at least the minimum price.', path: ['maxPrice'] })
  .transform(search => ({ ...search, name: search.query }));

export const settingsSchema = z.object({
  pollInterval: z.number().int().min(60).max(3600),
  vintedRegions, ebayRegions, currency, facebookLocations,
  notifications: z.boolean(), browserNotifications: z.boolean(), theme: z.enum(['light', 'dark']), translation: z.boolean(), userAgent: z.string().max(160),
  vintedPages: z.number().int().min(1).max(5), vintedPerPage: z.number().int().min(5).max(96),
  vintedProbe: z.number().int().min(0).max(96), vintedDetails: z.boolean(),
  ebayPages: z.number().int().min(1).max(5), ebayPerPage: z.number().int().min(1).max(200), ebayDetails: z.boolean(),
}).strict().partial();

const credential = z.string().trim().max(2048).nullable();
export const credentialsSchema = z.object({
  telegramBotToken: credential.refine(v => !v || /^\d+:[A-Za-z0-9_-]+$/.test(v), 'Enter a valid Telegram bot token.'),
  telegramChatId: credential.refine(v => !v || /^-?\d+$/.test(v), 'Enter a numeric chat ID.'),
  deeplApiKey: credential,
}).strict().partial();

// Where a search looks and which currency its budget is in. Searches saved before
// these were per search take the account's choices, as they did then.
export function searchMarkets(search, settings = {}) {
  const vinted = search.vintedRegions?.length ? search.vintedRegions : (settings.vintedRegions || ['GB']).filter(code => countries[code]);
  const ebay = search.ebayRegions?.length ? search.ebayRegions : (settings.ebayRegions || ['GB']).filter(code => ebaySiteCodes.includes(code));
  const places = (search.facebookLocations?.length ? search.facebookLocations : settings.facebookLocations || []).filter(id => facebookPlaces[id]);
  const vintedRegions = vinted.length ? vinted : ['GB'], ebayRegionsValue = ebay.length ? ebay : ['GB'], facebookLocations = places.length ? places : ['london'];
  return { vintedRegions, ebayRegions: ebayRegionsValue, facebookLocations,
    currency: search.currency || defaultCurrency(vintedRegions, ebayRegionsValue, search.sources || ['vinted'], facebookLocations) };
}

// Where the account's installed app was last opened, by kind of device.
export const appPlatforms = ['iphone', 'ipad', 'android', 'desktop'];
export function publicUser(user) {
  const bots = user.telegramBots || [];
  return { id: user._id.toString(), username: user.username, createdAt: user.createdAt,
    email: user.email || '', emailVerified: !!user.emailVerifiedAt, hasRecoveryKey: !!user.recoveryHash,
    settings: { ...defaults(), ...user.settings },
    configured: { ...Object.fromEntries(secretNames.map(key => [key, !!user.secrets?.[key]])), telegramBotToken: !!bots[0]?.botToken, telegramChatId: !!bots[0]?.chatId },
    connections: { ...user.connections, telegram: bots.find(bot => bot.connection?.ok)?.connection || bots[0]?.connection || { ok: false } },
    telegramBots: bots.map(publicBot), recoveryTelegramBotId: user.recoveryTelegramBotId || null,
    apps: Object.fromEntries(appPlatforms.filter(platform => user.apps?.[platform]).map(platform => [platform, user.apps[platform]])),
  };
}
export const publicSearch = ({ userId, lockToken, lockUntil, knownProductIds, ...search }) => ({ ...search, ...searchMarkets(search), telegramBotIds: search.telegramBotIds || [], emailAlerts: !!search.emailAlerts, inAppNotifications: search.inAppNotifications !== false, _id: search._id.toString() });

export const botSchema = z.object({
  name: z.string().trim().min(1).max(60),
  botToken: z.string().trim().max(2048).regex(/^\d+:[A-Za-z0-9_-]+$/, 'Enter a valid Telegram bot token.'),
  chatId: z.string().trim().max(30).regex(/^-?\d+$/, 'Enter a numeric chat ID.'),
}).strict();
