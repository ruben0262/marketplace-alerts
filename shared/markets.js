// Where Scout can search, shared by the server, the scanner payload and the app.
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

// The currency a budget is most likely meant in: the one every chosen country uses,
// otherwise pounds when the UK is included, otherwise euros.
export function defaultCurrency(vinted = [], ebay = [], sources = ['vinted']) {
  const used = new Set([
    ...(sources.includes('vinted') ? vinted.map(code => countries[code]?.currency) : []),
    ...(sources.includes('ebay') ? ebay.map(code => ebaySites[code]?.currency) : []),
  ].filter(Boolean));
  if (used.size === 1) return [...used][0];
  return (sources.includes('vinted') && vinted.includes('GB')) || (sources.includes('ebay') && ebay.includes('GB')) ? 'GBP' : 'EUR';
}

// Every currency a search will meet, so the app can say what a budget converts to.
export function currenciesFor(vinted = [], ebay = [], sources = ['vinted']) {
  return [...new Set([
    ...(sources.includes('vinted') ? vinted.map(code => countries[code]?.currency) : []),
    ...(sources.includes('ebay') ? ebay.map(code => ebaySites[code]?.currency) : []),
  ].filter(Boolean))];
}

// Amount in `from` expressed in `to`, using euro-based rates (EUR = 1).
export const convert = (amount, from, to, rates) => from === to ? amount : amount / rates[from] * rates[to];
