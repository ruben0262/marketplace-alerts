import { Check, Minus } from 'lucide-react';
import { countries, countryCodes, regionGroups, ebaySites, ebaySiteCodes, currencies, currencyCodes, currenciesFor, convert } from '../shared/markets.js';
import { useToast } from './toast';
import { Flag, formatPrice } from './ui';

const shortRegion = group => group.id === 'uk' ? 'the UK' : group.name;
const joinNames = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const inMapOrder = codes => countryCodes.filter(code => codes.includes(code));

// "the UK and Western Europe", "France, Spain and Italy", "Eastern Europe and 3 more countries".
export function describeCountries(codes = []) {
  const picked = new Set(codes);
  if (picked.size === countryCodes.length) return 'all of Europe';
  const whole = regionGroups.filter(group => group.countries.every(code => picked.has(code)));
  const rest = inMapOrder(codes).filter(code => !whole.some(group => group.countries.includes(code)));
  if (!whole.length && rest.length > 3) return `${rest.length} countries`;
  const parts = whole.map(shortRegion);
  if (rest.length > 2) parts.push(`${rest.length} more countries`);
  else parts.push(...rest.map(code => code === 'GB' ? 'the UK' : countries[code].name));
  return joinNames(parts);
}

export const describeEbaySites = (codes = []) => codes.length === 1 ? ebaySites[codes[0]]?.name || 'eBay' : `${codes.length} eBay sites`;
const capitalize = value => value.charAt(0).toUpperCase() + value.slice(1);

// One line per marketplace a search covers, for cards and the editor summary.
export function whereLabels(search) {
  return [
    search.sources.includes('vinted') && `Vinted in ${describeCountries(search.vintedRegions)}`,
    search.sources.includes('ebay') && describeEbaySites(search.ebayRegions),
  ].filter(Boolean);
}
export const whereShort = search => [search.sources.includes('vinted') && capitalize(describeCountries(search.vintedRegions)), search.sources.includes('ebay') && describeEbaySites(search.ebayRegions)].filter(Boolean).join(' · ');

export function formatBudget(min, max, currency) {
  const low = formatPrice(min, currency), high = formatPrice(max, currency);
  if (!low && !high) return null;
  return !low ? `Up to ${high}` : !high ? `From ${low}` : `${low} to ${high}`;
}

// Countries are grouped into regions. A region switches all of its countries;
// the map switches single countries. At least one stays selected.
export function CountryPicker({ value, onChange }) {
  const toast = useToast(), picked = new Set(value);
  const update = next => {
    if (!next.length) { toast.show('info', 'Keep at least one country selected.'); return; }
    onChange(inMapOrder(next));
  };
  const toggleRegion = group => update(group.countries.every(code => picked.has(code)) ? value.filter(code => !group.countries.includes(code)) : [...value, ...group.countries]);
  const toggleCountry = code => update(picked.has(code) ? value.filter(item => item !== code) : [...value, code]);
  // Reading order follows the map: row by row, left to right.
  const tiles = [...countryCodes].sort((a, b) => countries[a].tile[1] - countries[b].tile[1] || countries[a].tile[0] - countries[b].tile[0]);
  return <fieldset className="countries">
    <legend>Vinted countries</legend>
    <p className="countries-help">Choose a region to include all its countries, or tap countries on the map.</p>
    <div className="countries-body">
    <div className="region-toggles">{regionGroups.map(group => {
      const count = group.countries.filter(code => picked.has(code)).length;
      const state = count === 0 ? 'false' : count === group.countries.length ? 'true' : 'mixed';
      return <button key={group.id} type="button" role="checkbox" aria-checked={state} className={`region-toggle region-${group.id}`} onClick={() => toggleRegion(group)}>
        <span className="region-box" aria-hidden="true">{state === 'true' ? <Check size={14} strokeWidth={3} /> : state === 'mixed' ? <Minus size={14} strokeWidth={3} /> : null}</span>
        <span className="region-text"><strong><span className="region-swatch" aria-hidden="true" />{group.name}</strong><small>{count} of {group.countries.length} {group.countries.length === 1 ? 'country' : 'countries'}</small></span>
      </button>;
    })}</div>
    <div className="country-map" role="group" aria-label="Map of Vinted countries">
      {tiles.map(code => {
        const country = countries[code], on = picked.has(code);
        return <button key={code} type="button" role="checkbox" aria-checked={on} aria-label={country.name} title={country.name} className={`country-tile region-${country.region}`} style={{ gridColumn: country.tile[0] + 1, gridRow: country.tile[1] + 1 }} onClick={() => toggleCountry(code)}>
          <Flag code={code} /><span className="country-code">{code}</span>
          {on && <span className="country-check" aria-hidden="true"><Check size={11} strokeWidth={3.5} /></span>}
        </button>;
      })}
    </div>
    </div>
    <p className="countries-summary" aria-live="polite"><strong>{value.length} of {countryCodes.length}</strong> · Searching {describeCountries(value)}</p>
  </fieldset>;
}

export function EbaySitePicker({ value, onChange }) {
  const toast = useToast();
  const toggle = code => {
    const next = value.includes(code) ? value.filter(item => item !== code) : ebaySiteCodes.filter(item => item === code || value.includes(item));
    if (!next.length) { toast.show('info', 'Keep at least one eBay site selected.'); return; }
    onChange(next);
  };
  return <fieldset className="choice-chips ebay-sites"><legend>eBay sites</legend><div>{ebaySiteCodes.map(code => <label key={code}>
    <input type="checkbox" checked={value.includes(code)} onChange={() => toggle(code)} />
    <span><Flag code={code} />{ebaySites[code].name.replace('eBay ', '')}</span>
  </label>)}</div></fieldset>;
}

export function CurrencySelect({ value, onChange, ...props }) {
  return <select {...props} value={value} onChange={event => onChange(event.target.value)}>{currencyCodes.map(code => <option key={code} value={code}>{currencies[code].symbol} · {code}</option>)}</select>;
}

// What a budget means in the other currencies a search will meet.
export function ConversionNote({ form, rates }) {
  const others = currenciesFor(form.vintedRegions, form.ebayRegions, form.sources).filter(code => code !== form.currency);
  if (!others.length) return <p className="field-note">Listings here are priced in {currencies[form.currency].symbol} ({form.currency}).</p>;
  const amount = form.maxPrice ?? form.minPrice;
  if (amount === null || !rates) return <p className="field-note">Listings in {joinNames(others)} are converted to {form.currency} at today’s rate.</p>;
  const converted = others.map(code => formatPrice(Math.round(convert(amount, form.currency, code, rates)), code));
  return <p className="field-note">Converted at today’s rate: {formatPrice(amount, form.currency)} ≈ {converted.join(' ≈ ')}.</p>;
}
