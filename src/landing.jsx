import { Link } from 'react-router-dom';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, Bell, ChevronDown, Coins, ListPlus, Mail, MoonStar, Search, SlidersHorizontal, Smartphone } from 'lucide-react';
import { countries, countryCodes, regionGroups, ebaySiteCodes, facebookPlaceIds } from '../shared/markets.js';
import { Logo, BrandLogo, Flag } from './ui';
import { ThemeControl } from './theme';
import { useSession } from './session';
import './landing.css';

const joinNames = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const countryList = codes => joinNames(codes.map(code => ['NL', 'GB'].includes(code) ? `the ${countries[code].name}` : countries[code].name));

// Example finds, shown on the phone in the hero. Prices and places are illustrative.
const notices = [
  { image: 'film-camera', title: 'Pentax K1000 35mm film camera', detail: '£85 on Vinted UK for Film camera', time: 'now' },
  { image: 'leather-jacket', title: 'Leather biker jacket, black', detail: '€45 (≈ £39) on Vinted France for Weekend jacket', time: '2m ago' },
  { image: 'sneakers', title: 'New Balance 990v5, grey', detail: '£72 on eBay UK for Running trainers', time: '9m ago' },
];

const features = [
  { icon: ListPlus, title: 'Several things, one search', text: 'Type “leather jacket, bomber jacket” and Scout looks for each, up to five in one search.' },
  { icon: Coins, title: 'A budget that travels', text: 'Set it in pounds, euros, złoty or forint. Scout converts it for every country at today’s rate.' },
  { icon: Smartphone, title: 'Alerts on your phone', text: 'Add Scout to your Home Screen and turn on notifications. Works on iPhone and Android.' },
  { icon: SlidersHorizontal, title: 'Filters that matter', text: 'Only the brands you want. Skip sizes that won’t fit and words like “kids” or “damaged”.' },
  { icon: Mail, title: 'Email and Telegram too', text: 'Send any search to your inbox or to Telegram chats, as well as the app.' },
  { icon: MoonStar, title: 'A quiet start', text: 'The first check fills your feed quietly. Alerts start with what’s new.' },
];

const examples = [
  { image: 'leather-jacket', title: 'The jacket with a past.', search: 'leather jacket, bomber jacket', where: 'Vinted in the UK and Western Europe', budget: 'Up to £60', price: '€45', source: 'vinted', alerts: 'Phone and Telegram', alt: 'Vintage black leather jacket hanging in a wooden wardrobe', width: 700, height: 933 },
  { image: 'film-camera', title: 'Your next weekend obsession.', search: '35mm film camera, rangefinder', where: 'Vinted in Eastern Europe, eBay Germany', budget: 'Up to €100', price: '€85', source: 'ebay', alerts: 'Phone and email', alt: 'Silver and black 35mm film camera on a pale tabletop', width: 1000, height: 1333 },
  { image: 'sneakers', title: 'That pair. In your size.', search: 'running trainers size 9', where: 'Vinted UK and eBay UK', budget: 'Up to £80', price: '£72', source: 'vinted', alerts: 'Phone', alt: 'Grey trainers with yellow and red accents', width: 600, height: 750 },
];

const questions = [
  ['How quickly will I hear about a listing?', 'Scout checks each active search on the schedule you choose, as often as every minute, and alerts you when a check finds something new. Marketplaces can be slow or busy at times, so Scout gives you a head start but can’t promise you’ll be first.'],
  ['Do I need a Vinted, eBay or Facebook account?', 'No. Scout searches public listings on Vinted, eBay and Facebook Marketplace for you. There’s nothing to connect and no keys to set up.'],
  ['Which countries does Scout search?', `Vinted in ${countryCodes.length} countries. ${regionGroups.map(group => group.id === 'uk' ? 'The United Kingdom' : `${group.name}: ${countryList(group.countries)}`).join('. ')}. eBay in ${countryList(ebaySiteCodes)}. Facebook Marketplace around ${facebookPlaceIds.length} cities in those countries, or a whole country at once. Each search has its own countries and places.`],
  ['Which currency is my budget in?', 'The one you choose for each search. Scout suggests one from your countries, converts your budget for the others at the European Central Bank’s daily rate, and checks every listing against it.'],
  ['Can one search look for several things?', 'Yes. Separate them with commas, like “leather jacket, bomber jacket”. Scout looks for each one, up to five per search, and tells you about each listing once.'],
  ['How do notifications reach my phone?', 'Add Scout to your Home Screen. On iPhone (iOS 16.4 or later) tap Share, then Add to Home Screen. On Android, tap Install. Open Scout and turn on notifications. You can also get alerts by email or Telegram.'],
  ['Will it tell me about old listings?', 'Not unless you ask. The first check fills your feed quietly, and alerts start with new listings after that. You can include existing listings when you create a search.'],
  ['Can different searches alert different places?', 'Yes. Each search chooses its own: the app and your phone, email, one or more Telegram chats, or any mix.'],
];

function Reveal({ children, className = '', delay = 0, as = 'div', ...props }) {
  const reduced = useReducedMotion(), Tag = m[as];
  return <Tag className={className} initial={reduced ? false : { opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .15 }} transition={{ duration: .55, delay }} {...props}>{children}</Tag>;
}

function Radar({ live = true }) {
  return <span className={`lp-radar ${live ? 'is-live' : ''}`} aria-hidden="true"><span className="radar"><span className="radar-sweep" /><i /><i /><i /></span></span>;
}

function HeroPhone() {
  const reduced = useReducedMotion();
  return <div className="lp-phone-scene" aria-label="Example: three new finds arrive as phone notifications" role="img">
    <div className="lp-phone" aria-hidden="true">
      <div className="lp-phone-screen">
        <span className="lp-phone-island" />
        <span className="lp-phone-time">9:41</span>
        <span className="lp-phone-date">Saturday</span>
        <div className="lp-phone-stack">{notices.map((notice, index) => <m.div className="lp-notice" key={notice.title} initial={reduced ? false : { opacity: 0, y: -14, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: .45, delay: reduced ? 0 : .5 + (notices.length - 1 - index) * .7 }}>
          <img className="lp-notice-icon" src="/icons/icon-192.png" alt="" width="36" height="36" />
          <div className="lp-notice-text"><span className="lp-notice-app">Scout<small>{notice.time}</small></span><strong>{notice.title}</strong><span>{notice.detail}</span></div>
          <img className="lp-notice-photo" src={`/landing/${notice.image}.webp`} alt="" width="44" height="44" decoding="async" />
        </m.div>)}</div>
      </div>
    </div>
    <m.div className="lp-watch-chip" aria-hidden="true" initial={reduced ? false : { opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: .5, delay: reduced ? 0 : .3 }}>
      <Radar /><span><strong>Watching 3 searches</strong><small>18 countries · every 2 min</small></span>
    </m.div>
  </div>;
}

function MiniEditor() {
  return <div className="lp-mini lp-mini-editor" aria-hidden="true">
    <span className="lp-mini-label">Search for</span>
    <span className="lp-mini-input">leather jacket, bomber jacket<i /></span>
    <span className="lp-mini-terms"><b>leather jacket</b><b>bomber jacket</b></span>
    <span className="lp-mini-row"><span><Flag code="GB" /><Flag code="FR" /><Flag code="DE" /> UK + Western Europe</span><span>Up to £60</span></span>
  </div>;
}

function MiniRadar() {
  return <div className="lp-mini lp-mini-radar" aria-hidden="true">
    <Radar />
    <span><span className="lp-live"><i /> Live</span><strong>Watching 2 items</strong><small>14 countries · every 2 min</small></span>
  </div>;
}

function MiniNotice() {
  return <div className="lp-mini lp-mini-notice" aria-hidden="true">
    <div className="lp-notice">
      <img className="lp-notice-icon" src="/icons/icon-192.png" alt="" width="36" height="36" />
      <div className="lp-notice-text"><span className="lp-notice-app">Scout<small>now</small></span><strong>Leather biker jacket</strong><span>€45 (≈ £39) on Vinted France</span></div>
      <img className="lp-notice-photo" src="/landing/leather-jacket.webp" alt="" width="44" height="44" loading="lazy" />
    </div>
  </div>;
}

function CoverageMap() {
  const tiles = [...countryCodes].sort((a, b) => countries[a].tile[1] - countries[b].tile[1] || countries[a].tile[0] - countries[b].tile[0]);
  return <div className="lp-map" aria-hidden="true">{tiles.map(code => <span key={code} className={`lp-map-tile region-${countries[code].region}`} style={{ gridColumn: countries[code].tile[0] + 1, gridRow: countries[code].tile[1] + 1 }}><Flag code={code} /><b>{code}</b></span>)}</div>;
}

export default function Landing() {
  const { user } = useSession();
  const start = user ? '/app/searches/new' : '/signup';
  return <div className="lp">
    <header className="lp-header"><div className="lp-wrap lp-header-inner">
      <Logo />
      <nav aria-label="Main navigation" className="lp-nav">
        <a href="#how-it-works">How it works</a><a href="#where">Where it looks</a><a href="#questions">Questions</a>
      </nav>
      <div className="lp-header-actions">
        <ThemeControl />
        {user ? <Link className="button primary small" to="/app">Open Scout</Link> : <><Link className="button ghost small lp-login" to="/login">Log in</Link><Link className="button primary small" to="/signup">Get started</Link></>}
      </div>
    </div></header>

    <main id="main" tabIndex={-1}>
      <section className="lp-hero lp-wrap" aria-labelledby="hero-title">
        <Reveal className="lp-hero-copy">
          <span className="lp-pill"><span className="dot dot-good" aria-hidden="true" /> Vinted across Europe, eBay and Facebook</span>
          <h1 id="hero-title">The good ones<br /><em>don’t wait.</em></h1>
          <p className="lp-lead">Tell Scout what you’re after. It keeps checking Vinted in {countryCodes.length} countries, eBay and Facebook Marketplace, and your phone buzzes the moment something new turns up.</p>
          <div className="lp-actions">
            <Link to={start} className="button primary lp-button-lg">Start your first search <ArrowRight size={19} aria-hidden="true" /></Link>
            <a href="#how-it-works" className="button secondary lp-button-lg">See how it works</a>
          </div>
          <ul className="lp-assurances">
            <li>No Vinted, eBay or Facebook account needed</li>
            <li>Alerts on your phone, by email or Telegram</li>
          </ul>
        </Reveal>
        <HeroPhone />
      </section>

      <section className="lp-strip lp-wrap" aria-label="Where Scout looks and how it tells you">
        <div><BrandLogo source="vinted" decorative={false} /><span><strong>{countryCodes.length} countries</strong><small>UK, Western and Eastern Europe</small></span></div>
        <div><BrandLogo source="ebay" decorative={false} /><span><strong>{ebaySiteCodes.length} sites</strong><small>UK and 5 across Europe</small></span></div>
        <div><BrandLogo source="facebook" decorative={false} /><span><strong>{facebookPlaceIds.length} cities</strong><small>Marketplace, whole countries or the cities you pick</small></span></div>
        <div><span className="lp-strip-icon" aria-hidden="true"><Bell size={20} /></span><span><strong>Your alerts</strong><small>Phone · Email · Telegram</small></span></div>
      </section>

      <section className="lp-section lp-wrap" id="how-it-works" aria-labelledby="how-title">
        <Reveal className="lp-heading"><span className="lp-kicker">How it works</span><h2 id="how-title">Posted. Matched.<br /><em>In your pocket.</em></h2><p>No more refreshing. A search that keeps looking, and a heads-up when it finds something worth your time.</p></Reveal>
        <ol className="lp-steps">
          {[[MiniEditor, 'Say what you’re after', 'Items, budget and the countries to look in. Add a few at once, separated by commas.'],
            [MiniRadar, 'Scout keeps looking', 'Every active search is checked on your schedule, across every country you chose.'],
            [MiniNotice, 'Your phone lights up', 'A new match lands as a notification, with the price in your currency. Tap to open the listing.']].map(([Mini, title, text], index) => <Reveal as="li" className="lp-step" key={title} delay={index * .08}>
            <Mini />
            <div className="lp-step-text"><span className="lp-step-number">{index + 1}</span><h3>{title}</h3><p>{text}</p></div>
          </Reveal>)}
        </ol>
      </section>

      <section className="lp-section lp-where" id="where" aria-labelledby="where-title"><div className="lp-wrap lp-where-inner">
        <Reveal className="lp-where-copy">
          <span className="lp-kicker">Where it looks</span>
          <h2 id="where-title">One search.<br /><em>Most of Europe.</em></h2>
          <p>Pick a region and Scout includes every country in it, or choose countries one at a time. eBay searches the UK, Germany, France, Italy, Spain and the Netherlands, and Facebook Marketplace covers a whole country or the cities you pick.</p>
          <ul className="lp-regions">{regionGroups.map(group => <li key={group.id} className={`region-${group.id}`}><span className="lp-region-swatch" aria-hidden="true" /><strong>{group.name}</strong><span>{group.countries.length} {group.countries.length === 1 ? 'country' : 'countries'}</span></li>)}</ul>
          <div className="lp-currency"><Coins size={20} aria-hidden="true" /><p><strong>£60 ≈ €70 ≈ 297 zł ≈ 27,600 Ft</strong><span>Your budget, converted for each country at the day’s rate.</span></p></div>
        </Reveal>
        <Reveal delay={.1}><CoverageMap /><p className="lp-map-caption">The {countryCodes.length} Vinted countries Scout can search, by region.</p></Reveal>
      </div></section>

      <section className="lp-section lp-wrap" aria-labelledby="features-title">
        <Reveal className="lp-heading"><span className="lp-kicker">Made for the hunt</span><h2 id="features-title">Small things that<br /><em>make the difference.</em></h2></Reveal>
        <ul className="lp-features">{features.map(({ icon: Icon, title, text }, index) => <Reveal as="li" key={title} delay={(index % 3) * .06}><span className="lp-feature-icon" aria-hidden="true"><Icon size={22} /></span><h3>{title}</h3><p>{text}</p></Reveal>)}</ul>
      </section>

      <section className="lp-section lp-wrap" id="your-searches" aria-labelledby="examples-title">
        <Reveal className="lp-heading"><span className="lp-kicker">Whatever you’re into</span><h2 id="examples-title">A good eye.<br /><em>Now with backup.</em></h2><p>One search for your camera, another for your wardrobe. Each has its own items, countries, budget and alerts.</p></Reveal>
        <div className="lp-examples">{examples.map((item, index) => <Reveal as="article" className="lp-example" key={item.image} delay={index * .08} aria-label={item.title}>
          <div className="lp-example-media"><img src={`/landing/${item.image}.webp`} alt={item.alt} width={item.width} height={item.height} loading="lazy" decoding="async" /><span className="lp-example-new">New</span><span className="lp-example-source"><BrandLogo source={item.source} decorative={false} /></span></div>
          <div className="lp-example-body">
            <h3>{item.title}</h3>
            <p className="lp-example-search"><Search size={15} aria-hidden="true" />{item.search}</p>
            <dl><div><dt>Where</dt><dd>{item.where}</dd></div><div><dt>Budget</dt><dd>{item.budget}</dd></div><div><dt>Alerts</dt><dd>{item.alerts}</dd></div></dl>
          </div>
        </Reveal>)}</div>
        <p className="lp-note">Example searches. Yours can be as broad or as specific as you like.</p>
      </section>

      <section className="lp-section lp-wrap lp-faq" id="questions" aria-labelledby="faq-title">
        <Reveal className="lp-heading"><span className="lp-kicker">Good to know</span><h2 id="faq-title">A few things<br /><em>before you go.</em></h2></Reveal>
        <div className="lp-questions">{questions.map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={20} aria-hidden="true" /></summary><p>{answer}</p></details>)}</div>
      </section>

      <section className="lp-wrap lp-closing-wrap" aria-labelledby="closing-title">
        <Reveal className="lp-closing">
          <Radar />
          <div><h2 id="closing-title">Less refreshing.<br /><em>More finding.</em></h2><p>Set up your first search in a minute. Scout takes it from there.</p></div>
          <Link to={start} className="button primary lp-button-lg">Start scouting <ArrowUpRight size={19} aria-hidden="true" /></Link>
        </Reveal>
      </section>
    </main>

    <footer className="lp-footer lp-wrap"><Logo /><nav aria-label="Footer"><Link to="/support">Support</Link>{!user && <Link to="/login">Log in</Link>}</nav><p>Independent of Vinted, eBay, Facebook and Telegram.</p></footer>
  </div>;
}
