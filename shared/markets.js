// Where Scout can search, shared by the server, the scanner payload and the app.
import { facebookPlaces, facebookCoverage } from './facebook-places.js';

// Vinted countries are grouped into regions; picking a region picks its countries.
// `tile` is [column, row] on the small map of Europe in the search editor.
export const countries = {
  GB: { name: 'United Kingdom', domain: 'co.uk', currency: 'GBP', region: 'uk', tile: [1, 1] },
  IE: { name: 'Ireland', domain: 'ie', currency: 'EUR', region: 'west', tile: [0, 1] },
  FR: { name: 'France', domain: 'fr', currency: 'EUR', region: 'west', tile: [1, 3] },
  BE: { name: 'Belgium', domain: 'be', currency: 'EUR', region: 'west', tile: [2, 3] },
  NL: { name: 'Netherlands', domain: 'nl', currency: 'EUR', region: 'west', tile: [2, 2] },
  LU: { name: 'Luxembourg', domain: 'lu', currency: 'EUR', region: 'west', tile: [3, 3] },
  DE: { name: 'Germany', domain: 'de', currency: 'EUR', region: 'west', tile: [3, 2] },
  AT: { name: 'Austria', domain: 'at', currency: 'EUR', region: 'west', tile: [3, 4] },
  ES: { name: 'Spain', domain: 'es', currency: 'EUR', region: 'west', tile: [1, 4] },
  PT: { name: 'Portugal', domain: 'pt', currency: 'EUR', region: 'west', tile: [0, 4] },
  IT: { name: 'Italy', domain: 'it', currency: 'EUR', region: 'west', tile: [2, 5] },
  DK: { name: 'Denmark', domain: 'dk', currency: 'DKK', region: 'west', tile: [3, 1] },
  SE: { name: 'Sweden', domain: 'se', currency: 'SEK', region: 'west', tile: [4, 0] },
  FI: { name: 'Finland', domain: 'fi', currency: 'EUR', region: 'west', tile: [5, 0] },
  PL: { name: 'Poland', domain: 'pl', currency: 'PLN', region: 'east', tile: [4, 2] },
  LT: { name: 'Lithuania', domain: 'lt', currency: 'EUR', region: 'east', tile: [5, 1] },
  CZ: { name: 'Czechia', domain: 'cz', currency: 'CZK', region: 'east', tile: [4, 3] },
  SK: { name: 'Slovakia', domain: 'sk', currency: 'EUR', region: 'east', tile: [5, 3] },
  HU: { name: 'Hungary', domain: 'hu', currency: 'HUF', region: 'east', tile: [4, 4] },
  RO: { name: 'Romania', domain: 'ro', currency: 'RON', region: 'east', tile: [5, 4] },
  SI: { name: 'Slovenia', domain: 'si', currency: 'EUR', region: 'east', tile: [3, 5] },
  HR: { name: 'Croatia', domain: 'hr', currency: 'EUR', region: 'east', tile: [4, 5] },
  GR: { name: 'Greece', domain: 'gr', currency: 'EUR', region: 'east', tile: [5, 6] },
};
export const countryCodes = Object.keys(countries);

export const regionGroups = [
  { id: 'uk', name: 'United Kingdom' },
  { id: 'west', name: 'Western Europe' },
  { id: 'east', name: 'Eastern Europe' },
].map(group => ({ ...group, countries: countryCodes.filter(code => countries[code].region === group.id) }));

// eBay sites Scout searches with the server's own eBay keys.
export const ebaySites = {
  GB: { name: 'eBay UK', currency: 'GBP' },
  DE: { name: 'eBay Germany', currency: 'EUR' },
  FR: { name: 'eBay France', currency: 'EUR' },
  IT: { name: 'eBay Italy', currency: 'EUR' },
  ES: { name: 'eBay Spain', currency: 'EUR' },
  NL: { name: 'eBay Netherlands', currency: 'EUR' },
};
export const ebaySiteCodes = Object.keys(ebaySites);

export const marketplaces = ['vinted', 'ebay', 'facebook'];

// Facebook Marketplace searches around a place, not a country site: about 65 km around
// it, logged out, whatever distance it is given. The places and each country's coverage
// live in facebook-places.js. Facebook searches somewhere else entirely for a link it
// doesn't know, so the scanner also refuses results from further than 40 km away.
export { facebookPlaces, facebookCoverage };
export const facebookPlaceIds = Object.keys(facebookPlaces);
export const FACEBOOK_RADIUS_KM = 65;
// Each place is one page load per item searched: enough to cover a large country.
export const MAX_FACEBOOK_PLACES = 15;
// A wide search is checked less often than the account asks, so one search averages no
// more than one Facebook page every few seconds. Seconds between Facebook checks:
export const FACEBOOK_SECONDS_PER_PAGE = 6;
export const facebookInterval = (places, items, pollInterval) => Math.max(pollInterval, places * items * FACEBOOK_SECONDS_PER_PAGE);

export const currencies = {
  GBP: { name: 'British pound', symbol: '£' },
  EUR: { name: 'Euro', symbol: '€' },
  PLN: { name: 'Polish złoty', symbol: 'zł' },
  CZK: { name: 'Czech koruna', symbol: 'Kč' },
  HUF: { name: 'Hungarian forint', symbol: 'Ft' },
  RON: { name: 'Romanian leu', symbol: 'lei' },
  SEK: { name: 'Swedish krona', symbol: 'kr' },
  DKK: { name: 'Danish krone', symbol: 'kr' },
};
export const currencyCodes = Object.keys(currencies);

export const MAX_TERMS = 5;
// "leather jacket, bomber jacket" → two searches. Repeats are ignored.
export function searchTerms(query) {
  const terms = new Map();
  for (const term of String(query || '').split(',').map(value => value.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
    if (!terms.has(term.toLowerCase())) terms.set(term.toLowerCase(), term);
  }
  return [...terms.values()];
}

// [country, currency] for every site and place a search covers.
function marketsCovered(vinted = [], ebay = [], sources = ['vinted'], facebook = []) {
  return [
    ...(sources.includes('vinted') ? vinted.filter(code => countries[code]).map(code => [code, countries[code].currency]) : []),
    ...(sources.includes('ebay') ? ebay.filter(code => ebaySites[code]).map(code => [code, ebaySites[code].currency]) : []),
    ...(sources.includes('facebook') ? facebook.filter(id => facebookPlaces[id]).map(id => [facebookPlaces[id].country, countries[facebookPlaces[id].country].currency]) : []),
  ];
}

// The currency a budget is most likely meant in: the one every chosen country uses,
// otherwise pounds when the UK is included, otherwise euros.
export function defaultCurrency(vinted = [], ebay = [], sources = ['vinted'], facebook = []) {
  const covered = marketsCovered(vinted, ebay, sources, facebook);
  const used = new Set(covered.map(([, currency]) => currency));
  if (used.size === 1) return [...used][0];
  return covered.some(([country]) => country === 'GB') ? 'GBP' : 'EUR';
}

// Every currency a search will meet, so the app can say what a budget converts to.
export function currenciesFor(vinted = [], ebay = [], sources = ['vinted'], facebook = []) {
  return [...new Set(marketsCovered(vinted, ebay, sources, facebook).map(([, currency]) => currency))];
}

// "Vinted France", "eBay UK" or "Facebook near London", from the site a match was found on.
export function marketplaceName(source, marketplace = '') {
  if (source === 'ebay') return ebaySites[String(marketplace).replace(/^EBAY_/, '')]?.name || 'eBay';
  if (source === 'facebook') {
    const place = facebookPlaces[String(marketplace).replace(/^facebook:/, '')];
    return place ? `Facebook near ${place.name}` : 'Facebook Marketplace';
  }
  if (source !== 'vinted') return 'Scout';
  const code = countryCodes.find(item => String(marketplace).endsWith(`vinted.${countries[item].domain}`));
  return code ? `Vinted ${code === 'GB' ? 'UK' : countries[code].name}` : 'Vinted';
}

// Amount in `from` expressed in `to`, using euro-based rates (EUR = 1).
export const convert = (amount, from, to, rates) => from === to ? amount : amount / rates[from] * rates[to];

// Whether a find was listed somewhere its search still looks: one of its marketplaces, and
// one of its Vinted countries, eBay sites or Facebook places. A site Scout can't read is kept.
export function listedWithin(match, search) {
  if (!search.sources.includes(match.source)) return false;
  const site = String(match.marketplace || '');
  if (match.source === 'vinted') {
    const code = countryCodes.find(item => site.endsWith(`vinted.${countries[item].domain}`));
    return !code || search.vintedRegions.includes(code);
  }
  if (match.source === 'ebay') {
    const code = site.replace(/^EBAY_/, '');
    return !ebaySites[code] || search.ebayRegions.includes(code);
  }
  if (match.source === 'facebook') {
    const place = site.replace(/^facebook:/, '');
    return !facebookPlaces[place] || search.facebookLocations.includes(place);
  }
  return true;
}

// Whether a find's price is within its search's budget, converted as the scanner converts it.
// A find without a price, or in a currency without a rate, is kept.
export function pricedWithin(match, search, rates) {
  const price = Number(match.price);
  if (match.price === null || match.price === undefined || match.price === '' || !Number.isFinite(price)) return true;
  const from = match.currency || search.currency;
  if (!rates?.[from] || !rates?.[search.currency]) return true;
  const amount = convert(price, from, search.currency, rates);
  return (search.minPrice === null || search.minPrice === undefined || amount >= search.minPrice)
    && (search.maxPrice === null || search.maxPrice === undefined || amount <= search.maxPrice);
}
