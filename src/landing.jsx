import { Link } from 'react-router-dom';
import { m, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { countries, countryCodes, ebaySiteCodes, facebookPlaceIds } from '../shared/markets.js';
import { Logo, BrandLogo, Flag } from './ui';
import { ThemeControl } from './theme';
import { useSession } from './session';
import './landing.css';

// The landing page says what Scout does in the first screen, then how, where and the
// questions people ask. Every title is two beats, the second in the accent colour; every
// section has one short line under it. Details live in the questions.

const joinNames = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const countryList = codes => joinNames(codes.map(code => ['NL', 'GB'].includes(code) ? `the ${countries[code].name}` : countries[code].name));

// Example finds, shown on the phone in the hero. Prices and places are illustrative.
const notices = [
  { image: 'film-camera', title: 'Pentax K1000 35mm film camera', detail: '£85 on Vinted UK', time: 'now' },
  { image: 'leather-jacket', title: 'Leather biker jacket, black', detail: '€45 (≈ £39) on Vinted France', time: '2m ago' },
  { image: 'sneakers', title: 'New Balance 990v5, grey', detail: '£72 on eBay UK', time: '9m ago' },
];

const questions = [
  ['Is Scout free?', 'Yes. Create an account and save up to 50 searches.'],
  ['Do I need a Vinted, eBay or Facebook account?', 'No. Scout searches public listings for you, so there’s nothing to connect and no password to share.'],
  ['How quickly will I hear about something new?', 'Scout checks each search every few minutes, as often as every minute if you like, and alerts you as soon as a check finds a new listing.'],
  ['How do alerts reach my phone?', 'Add Scout to your Home Screen and turn on notifications. It works on iPhone and Android. You can also get alerts by email or in Telegram.'],
  ['Can I set a budget, sizes or brands?', 'Yes. Set a budget in your own currency and Scout converts it for every country. You can also pick brands, skip sizes, and hide words like “kids” or “damaged”.'],
  ['Which countries does Scout search?', `Vinted in ${countryCodes.length} countries across the UK and Europe, eBay in ${countryList(ebaySiteCodes)}, and Facebook Marketplace around ${facebookPlaceIds.length} cities in those countries.`],
];

function Reveal({ children, className = '', delay = 0, as = 'div', ...props }) {
  const reduced = useReducedMotion(), Tag = m[as];
  return <Tag className={className} initial={reduced ? false : { opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .15 }} transition={{ duration: .55, delay }} {...props}>{children}</Tag>;
}

function Radar() {
  return <span className="lp-radar is-live" aria-hidden="true"><span className="radar"><span className="radar-sweep" /><i /><i /><i /></span></span>;
}

function Notice({ image, title, detail, time }) {
  return <>
    <img className="lp-notice-icon" src="/icons/icon-192.png" alt="" width="36" height="36" />
    <div className="lp-notice-text"><span className="lp-notice-app">Scout<small>{time}</small></span><strong>{title}</strong><span>{detail}</span></div>
    <img className="lp-notice-photo" src={`/landing/${image}.webp`} alt="" width="44" height="44" decoding="async" />
  </>;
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
          <Notice {...notice} />
        </m.div>)}</div>
      </div>
    </div>
  </div>;
}

// The three steps, each with a small picture of that step in the app.
const steps = [
  ['Say what you want', 'Type it in, like “leather jacket”, and add a budget if you like.', () => <div className="lp-mini lp-mini-editor">
    <span className="lp-mini-label">Search for</span>
    <span className="lp-mini-input">leather jacket<i /></span>
    <span className="lp-mini-budget">Up to £60</span>
  </div>],
  ['Scout keeps looking', 'Every few minutes, on Vinted, eBay and Facebook Marketplace.', () => <div className="lp-mini lp-mini-radar">
    <Radar />
    <span className="lp-mini-brands">{['vinted', 'ebay', 'facebook'].map(source => <BrandLogo key={source} source={source} />)}</span>
  </div>],
  ['Your phone buzzes', 'The moment a match is listed, with its photo and price.', () => <div className="lp-mini lp-mini-notice">
    <div className="lp-notice"><Notice image="leather-jacket" title="Leather biker jacket" detail="€45 (≈ £39) on Vinted France" time="now" /></div>
  </div>],
];

function CoverageMap() {
  const tiles = [...countryCodes].sort((a, b) => countries[a].tile[1] - countries[b].tile[1] || countries[a].tile[0] - countries[b].tile[0]);
  return <div className="lp-map" aria-hidden="true">{tiles.map(code => <span key={code} className={`lp-map-tile region-${countries[code].region}`} style={{ gridColumn: countries[code].tile[0] + 1, gridRow: countries[code].tile[1] + 1 }}><Flag code={code} /><b>{code}</b></span>)}</div>;
}

const Title = ({ as: Tag = 'h2', id, first, second }) => <Tag id={id}><span className="lp-beat">{first}</span> <em className="lp-beat">{second}</em></Tag>;

export default function Landing() {
  const { user } = useSession();
  const start = user ? '/app/searches/new' : '/signup';
  return <div className="lp">
    <header className="lp-header"><div className="lp-wrap lp-header-inner">
      <Logo />
      <nav aria-label="Main navigation" className="lp-nav">
        <a href="#how-it-works">How it works</a><a href="#questions">Questions</a>
      </nav>
      <div className="lp-header-actions">
        <ThemeControl />
        {user ? <Link className="button primary small" to="/app">Open Scout</Link> : <><Link className="button ghost small lp-login" to="/login">Log in</Link><Link className="button primary small" to="/signup">Start free</Link></>}
      </div>
    </div></header>

    <main id="main" tabIndex={-1}>
      <section className="lp-hero lp-wrap" aria-labelledby="hero-title">
        <Reveal className="lp-hero-copy">
          <Title as="h1" id="hero-title" first="Find it" second="first." />
          <p className="lp-tagline">Instant alerts for new listings on Vinted, eBay and Facebook Marketplace.</p>
          <p className="lp-lead">Tell Scout what you’re after. The moment someone lists it, your phone buzzes.</p>
          <div className="lp-actions">
            <Link to={start} className="button primary lp-button-lg">{user ? 'New search' : 'Start free'} <ArrowRight size={19} aria-hidden="true" /></Link>
            <a href="#how-it-works" className="button secondary lp-button-lg">How it works</a>
          </div>
        </Reveal>
        <HeroPhone />
      </section>

      <section className="lp-section lp-wrap" id="how-it-works" aria-labelledby="how-title">
        <Reveal className="lp-heading"><Title id="how-title" first="Three steps." second="No more refreshing." /></Reveal>
        <ol className="lp-steps">{steps.map(([title, text, Picture], index) => <Reveal as="li" className="lp-step" key={title} delay={index * .08}>
          <div aria-hidden="true"><Picture /></div>
          <div className="lp-step-text"><span className="lp-step-number" aria-hidden="true">{index + 1}</span><h3>{title}</h3><p>{text}</p></div>
        </Reveal>)}</ol>
      </section>

      <section className="lp-section lp-where" id="where" aria-labelledby="where-title"><div className="lp-wrap lp-where-inner">
        <Reveal className="lp-where-copy">
          <Title id="where-title" first="One search." second="All of Europe." />
          <p className="lp-section-lead">Vinted in {countryCodes.length} countries, eBay in {ebaySiteCodes.length} and Facebook Marketplace in {facebookPlaceIds.length} cities. Your budget is converted for each one.</p>
        </Reveal>
        <Reveal delay={.1}><CoverageMap /></Reveal>
      </div></section>

      <section className="lp-section lp-wrap lp-faq" id="questions" aria-labelledby="faq-title">
        <Reveal className="lp-heading"><Title id="faq-title" first="Questions?" second="Answered." /></Reveal>
        <div className="lp-questions">{questions.map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={20} aria-hidden="true" /></summary><p>{answer}</p></details>)}</div>
      </section>

      <section className="lp-wrap lp-closing-wrap" aria-labelledby="closing-title">
        <Reveal className="lp-closing">
          <Title id="closing-title" first="Stop refreshing." second="Start finding." />
          <p>Your first search takes a minute. Scout does the rest.</p>
          <Link to={start} className="button primary lp-button-lg">{user ? 'New search' : 'Start free'} <ArrowRight size={19} aria-hidden="true" /></Link>
        </Reveal>
      </section>
    </main>

    <footer className="lp-footer lp-wrap"><Logo /><nav aria-label="Footer"><Link to="/support">Support</Link>{!user && <Link to="/login">Log in</Link>}</nav><p>Independent of Vinted, eBay, Facebook and Telegram.</p></footer>
  </div>;
}
