import { useState } from 'react';
import { Check, ChevronDown, Minus, X } from 'lucide-react';
import { countries, countryCodes, regionGroups, ebaySites, ebaySiteCodes, currencies, currencyCodes, currenciesFor, convert, facebookPlaces, facebookPlaceIds, facebookCoverage, facebookInterval, FACEBOOK_RADIUS_KM, MAX_FACEBOOK_PLACES } from '../shared/markets.js';
import { useToast } from './toast';
import { Field, Flag, formatPrice } from './ui';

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
const inPlaceOrder = ids => facebookPlaceIds.filter(id => ids.includes(id));

const countryLabel = code => code === 'GB' ? 'the UK' : code === 'NL' ? 'the Netherlands' : countries[code].name;
// Whether a search covers all of a country: every place of its coverage is chosen.
const coversCountry = (picked, code) => facebookCoverage[code]?.length > 1 && facebookCoverage[code].every(id => picked.has(id));

// "London", "London and Paris", "London, Paris and 2 more places", "the UK and Dublin".
export function describePlaces(ids = []) {
  const picked = new Set(ids), whole = countryCodes.filter(code => coversCountry(picked, code));
  const names = inPlaceOrder(ids).filter(id => !whole.includes(facebookPlaces[id].country)).map(id => facebookPlaces[id].name);
  if (!whole.length) return names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more places` : joinNames(names);
  const parts = whole.map(countryLabel);
  if (names.length > 2) parts.push(`${names.length} more places`);
  else parts.push(...names);
  return joinNames(parts);
}

// One line per marketplace a search covers, for cards and the editor summary.
export function whereLabels(search) {
  return [
    search.sources.includes('vinted') && `Vinted in ${describeCountries(search.vintedRegions)}`,
    search.sources.includes('ebay') && describeEbaySites(search.ebayRegions),
    search.sources.includes('facebook') && `Facebook around ${describePlaces(search.facebookLocations)}`,
  ].filter(Boolean);
}
export const whereShort = search => [
  search.sources.includes('vinted') && capitalize(describeCountries(search.vintedRegions)),
  search.sources.includes('ebay') && describeEbaySites(search.ebayRegions),
  search.sources.includes('facebook') && `Facebook around ${describePlaces(search.facebookLocations)}`,
].filter(Boolean).join(' · ');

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

// Accents and case don't matter when finding a city: "malmo" finds Malmö.
const fold = value => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Facebook searches about 65 km around each place. A country's switch covers it with the
// fewest places that reach most of its people; cities can also be chosen one by one.
// Countries open to show their cities, and all open while you type a city or country.
export function FacebookPlacePicker({ value, onChange, items = 1, pollInterval = 120 }) {
  const toast = useToast(), [filter, setFilter] = useState('');
  const [open, setOpen] = useState(() => new Set(value.map(id => facebookPlaces[id]?.country)));
  const picked = new Set(value), room = MAX_FACEBOOK_PLACES - value.length, full = room <= 0, needle = fold(filter);
  const update = next => {
    if (!next.length) { toast.show('info', 'Keep at least one place selected.'); return; }
    onChange(inPlaceOrder(next));
  };
  const toggle = id => update(picked.has(id) ? value.filter(item => item !== id) : [...value, id]);
  const coverState = code => coversCountry(picked, code) ? 'true' : value.some(id => facebookPlaces[id].country === code) ? 'mixed' : 'false';
  const toggleCountry = code => {
    if (coverState(code) === 'true') { update(value.filter(id => facebookPlaces[id].country !== code)); return; }
    const adding = facebookCoverage[code].filter(id => !picked.has(id));
    if (adding.length > room) {
      toast.show('info', `Covering ${countryLabel(code)} adds ${adding.length} places, and ${room ? `only ${room} more fit` : 'there’s no room left'}. Remove some places first.`);
      return;
    }
    update([...value, ...adding]);
    setOpen(current => new Set(current).add(code));
  };
  const toggleOpen = code => setOpen(current => {
    const next = new Set(current);
    if (!next.delete(code)) next.add(code);
    return next;
  });
  const groups = countryCodes.map(code => {
    const all = facebookPlaceIds.filter(id => facebookPlaces[id].country === code);
    const shown = !needle || fold(countries[code].name).includes(needle) ? all : all.filter(id => fold(facebookPlaces[id].name).includes(needle));
    return { code, all, shown };
  }).filter(group => group.shown.length);
  const every = facebookInterval(value.length, items, pollInterval);
  return <fieldset className="places">
    <legend>Facebook places</legend>
    <p className="countries-help">Facebook searches about {FACEBOOK_RADIUS_KM} km around each place. Cover a whole country, or choose cities: up to {MAX_FACEBOOK_PLACES} places.</p>
    <ul className="place-chips" aria-label="Chosen places">{inPlaceOrder(value).map(id => <li key={id}>
      <button type="button" className="place-chip" aria-label={`Remove ${facebookPlaces[id].name}`} onClick={() => toggle(id)}><Flag code={facebookPlaces[id].country} />{facebookPlaces[id].name}<X size={14} aria-hidden="true" /></button>
    </li>)}</ul>
    <Field className="place-find" label="Find a city" type="search" value={filter} onChange={event => setFilter(event.target.value)} placeholder="City or country" autoComplete="off" hint={full ? `That’s ${MAX_FACEBOOK_PLACES} places. Remove one to choose another.` : undefined} />
    <div className="place-list" role="group" aria-label="Countries and cities">
      {groups.map(group => {
        const name = countries[group.code].name, expanded = !!needle || open.has(group.code), state = coverState(group.code);
        const chosen = group.all.filter(id => picked.has(id)).length, cover = facebookCoverage[group.code] || [];
        return <section className="place-group" key={group.code}>
          <div className="place-group-head">
            <button type="button" className="place-country" aria-expanded={expanded} aria-controls={`places-${group.code}`} onClick={() => toggleOpen(group.code)}>
              <Flag code={group.code} /><span className="place-country-name">{name}<small>{chosen ? `${chosen} chosen · ` : ''}{group.all.length} {group.all.length === 1 ? 'city' : 'cities'}</small></span><ChevronDown size={18} aria-hidden="true" />
            </button>
            {cover.length > 1 && <button type="button" role="checkbox" aria-checked={state} className="place-cover" aria-label={`Whole country: ${name}, ${cover.length} places`} onClick={() => toggleCountry(group.code)}>
              <span className="region-box" aria-hidden="true">{state === 'true' ? <Check size={14} strokeWidth={3} /> : state === 'mixed' ? <Minus size={14} strokeWidth={3} /> : null}</span>
              <span>Whole country<small>{cover.length} places</small></span>
            </button>}
          </div>
          {expanded && <div className="place-options" id={`places-${group.code}`}>{group.shown.map(id => <label key={id} className="place-option">
            <input type="checkbox" checked={picked.has(id)} disabled={full && !picked.has(id)} onChange={() => toggle(id)} />
            <span>{facebookPlaces[id].name}</span>
          </label>)}</div>}
        </section>;
      })}
      {!groups.length && <p className="field-note place-empty">No city matches “{filter.trim()}”. Choose the nearest one: Facebook includes {FACEBOOK_RADIUS_KM} km around it.</p>}
    </div>
    <p className="countries-summary" aria-live="polite"><strong>{value.length} of {MAX_FACEBOOK_PLACES}</strong> · Searching around {describePlaces(value)}</p>
    {every > pollInterval && <p className="field-note">With {value.length} places and {items} {items === 1 ? 'item' : 'items'}, Facebook is checked every {Math.ceil(every / 60)} minutes, so Facebook doesn’t start refusing Scout.</p>}
  </fieldset>;
}

export function CurrencySelect({ value, onChange, ...props }) {
  return <select {...props} value={value} onChange={event => onChange(event.target.value)}>{currencyCodes.map(code => <option key={code} value={code}>{currencies[code].symbol} · {code}</option>)}</select>;
}

// What a budget means in the other currencies a search will meet.
export function ConversionNote({ form, rates }) {
  const others = currenciesFor(form.vintedRegions, form.ebayRegions, form.sources, form.facebookLocations).filter(code => code !== form.currency);
  if (!others.length) return <p className="field-note">Listings here are priced in {currencies[form.currency].symbol} ({form.currency}).</p>;
  const amount = form.maxPrice ?? form.minPrice;
  if (amount === null || !rates) return <p className="field-note">Listings in {joinNames(others)} are converted to {form.currency} at today’s rate.</p>;
  const converted = others.map(code => formatPrice(Math.round(convert(amount, form.currency, code, rates)), code));
  return <p className="field-note">Converted at today’s rate: {formatPrice(amount, form.currency)} ≈ {converted.join(' ≈ ')}.</p>;
}
