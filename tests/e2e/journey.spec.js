import { test, expect, devices } from '@playwright/test';

const password = 'BrowserPassword123!';
const pushKeys = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };

// Tests share a local fixture, but each starts with an independent rate-limit window.
// The phone install invitation is covered by its own test; elsewhere it is already dismissed.
// Chromium's own install offer is held back, so an emulated iPhone behaves like Safari;
// tests that need the offer dispatch it themselves with offerInstall().
test.beforeEach(async ({ page, request }, testInfo) => {
  await request.post('/__test/reset-rate-limits');
  await page.addInitScript(() => window.addEventListener('beforeinstallprompt', event => { if (event.isTrusted) event.stopImmediatePropagation(); }, true));
  if (!testInfo.tags.includes('@install-prompt')) await page.addInitScript(() => localStorage.setItem('scout-install-dismissed', String(Date.now())));
});

// What Chrome, Edge and Samsung Internet do while Scout is not installed on the device.
const offerInstall = page => page.evaluate(() => {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  event.prompt = async () => { window.installPrompts = (window.installPrompts || 0) + 1; };
  event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
  window.dispatchEvent(event);
});
// Scout opened from the Home Screen: Safari marks installed web apps with navigator.standalone.
async function openInstalledApp(page) {
  const app = await page.context().newPage();
  await app.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true }));
  const checkIn = app.waitForResponse(response => response.url().endsWith('/api/app/opened'));
  await app.goto('/app');
  expect((await checkIn).status()).toBe(204);
  await expect(app.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(app.getByRole('button', { name: /^(Get|Install) the app$/ })).toHaveCount(0);
  await app.close();
}

// The newest link of a kind in the fixture's mailbox, such as verify-email or reset-password.
async function mailedLink(page, email, kind) {
  let link;
  await expect.poll(async () => {
    const mail = await (await page.request.get(`/__test/mailbox?email=${encodeURIComponent(email)}`)).json();
    link = mail.map(message => message.text.match(new RegExp(`https?://\\S+/${kind}#\\S+`))?.[0]).filter(Boolean).at(-1);
    return !!link;
  }).toBe(true);
  return link;
}
// Signing up sends a link; opening it confirms the email and signs in.
async function signUp(page, email) {
  await page.goto('/signup');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
}
async function register(page, testInfo) {
  const username = `browser_${testInfo.project.name}_${Date.now().toString(36)}`, email = `${username}@example.com`;
  await signUp(page, email);
  await page.goto(await mailedLink(page, email, 'verify-email'));
  await expect(home(page, username)).toBeVisible();
  return { username, email };
}
async function logIn(page, email, secret = password) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}
const home = (page, username) => page.getByRole('heading', { level: 1, name: new RegExp(`^Good (morning|afternoon|evening), ${username}$`) });
const toast = (page, text) => page.getByRole('status').filter({ hasText: text });

async function openAccountMenu(page) {
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  return page.getByRole('region', { name: 'Account options', exact: true });
}

// The same places are reached from the sidebar on desktop and the tab bar,
// alerts bell and account menu on a phone.
async function go(page, place) {
  await expect(page).toHaveURL(/\/app(?:\/|$)/);
  if (place === 'Settings' || place === 'Help & support') return (await openAccountMenu(page)).getByRole('link', { name: place, exact: true }).click();
  if (place === 'Alerts') return page.getByRole('link', { name: /^Alerts/ }).click();
  await page.getByRole('navigation', { name: 'App navigation' }).getByRole('link', { name: place, exact: true }).click();
}

async function connections(page, name) {
  await go(page, 'Connections');
  await page.getByRole('tab', { name, exact: true }).click();
}

async function addTelegramChat(page, name, token, chat) {
  if (await page.getByRole('button', { name: 'Add Telegram destination', exact: true }).isVisible()) await page.getByRole('button', { name: 'Add Telegram destination', exact: true }).click();
  await page.getByLabel('Destination name', { exact: true }).fill(name);
  await page.getByLabel('Bot token', { exact: true }).fill(token);
  await page.getByLabel('Chat ID', { exact: true }).fill(chat);
  await page.getByRole('button', { name: 'Add destination', exact: true }).click();
  const destination = page.getByRole('article', { name, exact: true });
  await destination.getByRole('button', { name: 'Send test message', exact: true }).click();
  await expect(destination.getByText('Verified', { exact: true })).toBeVisible();
  return destination;
}

async function createSearch(page, { query, existing = false }) {
  await page.goto('/app/searches/new');
  await page.getByLabel('Search for', { exact: true }).fill(query);
  if (existing) await page.getByRole('switch', { name: 'Include existing matches in my first alerts' }).check();
  await page.getByRole('button', { name: 'Start scouting', exact: true }).click();
  await expect(toast(page, 'Search created. Scout is checking it now.')).toBeVisible();
}

const summary = page => page.getByRole('complementary', { name: 'Search summary' });
const onDesktop = () => !test.info().project.use.isMobile;
const routes = (page, name) => page.getByRole('article', { name, exact: true }).locator('.routes li');
const fitsViewport = page => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

// Notification permission and push services are browser and OS boundaries:
// record what the page asks of them instead of depending on the host's defaults.
async function fakeBrowserNotifications(page, { result = 'granted', endpoint } = {}) {
  await page.addInitScript(({ result, endpoint, keys }) => {
    window.permissionRequests = 0;
    window.browserAlerts = [];
    // The browser remembers a permission across page loads, so the fake does too.
    class BrowserNotification {
      static get permission() { return localStorage.getItem('test-permission') || 'default'; }
      static async requestPermission() {
        window.permissionRequests++;
        if (result === 'error') throw new Error('Browser permission request failed.');
        localStorage.setItem('test-permission', result === 'blocked' ? 'denied' : result);
        return result === 'blocked' ? 'granted' : result;
      }
      constructor(title, options) { window.browserAlerts.push({ title, body: options.body }); }
    }
    Object.defineProperty(window, 'Notification', { configurable: true, value: BrowserNotification });
    ServiceWorkerRegistration.prototype.showNotification = async function(title, options) {
      if (Notification.permission !== 'granted') throw new DOMException('Permission denied', 'NotAllowedError');
      window.browserAlerts.push({ title, body: options.body });
    };
    const subscription = () => localStorage.getItem('test-push') && {
      endpoint, options: {}, toJSON: () => ({ endpoint, expirationTime: null, keys }),
      unsubscribe: async () => { localStorage.removeItem('test-push'); return true; },
    };
    PushManager.prototype.subscribe = async function() { localStorage.setItem('test-push', '1'); return subscription(); };
    PushManager.prototype.getSubscription = async function() { return subscription() || null; };
  }, { result, endpoint: endpoint || 'https://fcm.googleapis.com/fcm/send/unused', keys: pushKeys });
}
const pushesTo = async (request, endpoint) => (await (await request.get('/__test/pushes')).json()).filter(push => push.endpoint === endpoint).map(({ title, body }) => ({ title, body }));

test('landing page has a working primary action and stays within the viewport', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Find it first.' })).toBeVisible();
  await expect(page.getByText('Instant alerts for new listings on Vinted, eBay and Facebook Marketplace.', { exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  const start = page.getByRole('main').getByRole('link', { name: 'Start free' }).first();
  await expect(start).toBeVisible();
  await fitsViewport(page);
  for (const name of ['Three steps. No more refreshing.', 'One search. All of Europe.', 'Questions? Answered.', 'Stop refreshing. Start finding.']) {
    const heading = page.getByRole('heading', { level: 2, name });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeVisible();
  }
  await page.getByText('Do I need a Vinted, eBay or Facebook account?', { exact: true }).click();
  await expect(page.getByText('No. Scout searches public listings for you, so there’s nothing to connect and no password to share.', { exact: true })).toBeVisible();
  await page.getByText('Which countries does Scout search?', { exact: true }).click();
  await expect(page.getByText(/^Vinted in 23 countries across the UK and Europe, eBay in the United Kingdom, Germany, France, Italy, Spain and the Netherlands, and Facebook Marketplace around \d{3} cities in those countries\.$/)).toBeVisible();
  await fitsViewport(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `test-results/landing-${test.info().project.name}.png`, fullPage: true });
  await start.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('home guides a new user, the logo stays inside the app, and an idea prefills a search', async ({ page }, testInfo) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const { username } = await register(page, testInfo);
  const setup = page.getByRole('region', { name: 'Finish setting up' });
  await expect(setup).toContainText('0 of 2 done');
  await expect(setup.getByRole('link', { name: 'Create', exact: true })).toBeVisible();
  await fitsViewport(page);
  await page.screenshot({ path: `test-results/home-new-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });
  await go(page, 'Finds');
  await expect(page.getByRole('heading', { level: 1, name: 'Finds' })).toBeVisible();
  await page.getByRole('link', { name: 'Scout home' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(home(page, username)).toBeVisible();
  await page.getByRole('link', { name: /^Leather jacket/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'New search' })).toBeVisible();
  await expect(page.getByLabel('Search for', { exact: true })).toHaveValue('leather jacket');
  await expect(page.getByLabel('Maximum price', { exact: true })).toHaveValue('60');
  await expect(page.getByRole('button', { name: /^Vinted/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Start scouting', exact: true }).click();
  await expect(page.getByRole('article', { name: 'leather jacket', exact: true })).toBeVisible();
  await page.goto('/app');
  await expect(page.getByRole('region', { name: 'Finish setting up' })).toContainText('1 of 2 done');
  await expect(page.getByRole('region', { name: 'Your searches' }).getByRole('link', { name: /^leather jacket/i })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a new user builds, edits, pauses, resumes and deletes a search, connects Telegram and sees matches', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await register(page, testInfo);
  await page.getByRole('link', { name: 'New search', exact: true }).click();
  await page.getByLabel('Search for', { exact: true }).fill('vintage adidas jacket');
  await expect(page.getByLabel('Search name')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^eBay\s*UK and 5 European sites/ })).toBeEnabled();
  await page.getByLabel('Maximum price', { exact: true }).fill('40');
  await page.getByText('More precise filters', { exact: true }).click();
  await page.getByLabel('Only these brands', { exact: true }).fill('Adidas');
  await page.getByLabel('Skip these sizes', { exact: true }).fill('XS, S');
  if (onDesktop()) await expect(summary(page)).toContainText('Up to £40');
  await page.getByRole('button', { name: 'Start scouting' }).click();
  await expect(toast(page, 'Search created. Scout is checking it now.')).toBeVisible();
  const card = page.getByRole('article', { name: 'vintage adidas jacket', exact: true });
  await expect(card.getByRole('heading', { name: /^vintage adidas jacket$/i })).toBeVisible();
  await expect(card).toContainText('Adidas');
  await expect(card).toContainText('Not XS, S');
  const state = card.getByRole('switch', { name: 'vintage adidas jacket active' });
  await expect(state).toBeChecked();
  await state.click();
  await expect(state).not.toBeChecked();
  await expect(toast(page, '“vintage adidas jacket” is paused.')).toBeVisible();
  await state.click();
  await expect(state).toBeChecked();
  await page.getByRole('link', { name: 'Edit vintage adidas jacket' }).click();
  await expect(page.getByLabel('Maximum price', { exact: true })).toHaveValue('40');
  await page.getByLabel('Search for', { exact: true }).fill('adidas track jacket');
  await page.getByRole('button', { name: 'Save search' }).click();
  await expect(toast(page, 'Search saved.')).toBeVisible();
  await expect(page.getByRole('article', { name: 'vintage adidas jacket', exact: true })).toHaveCount(0);
  await expect(page.getByRole('article', { name: 'adidas track jacket', exact: true }).getByText(/matches from \d+ listings/)).toBeVisible({ timeout: 20000 });
  await go(page, 'Finds');
  await expect(page.getByRole('heading', { name: 'Vintage Adidas track jacket', exact: true })).toBeVisible({ timeout: 20000 });
  await fitsViewport(page);
  await expect(page.locator('#main > div')).toHaveCSS('opacity', '1');
  await page.screenshot({ path: `test-results/finds-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });

  await connections(page, 'Telegram');
  const phone = await addTelegramChat(page, 'My phone', '12345:browser_token', '12345');
  await expect(page.getByRole('tab', { name: 'Telegram', exact: true })).toContainText('1 chat');
  await page.reload();
  await phone.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Bot token', { exact: true })).toHaveAttribute('placeholder', 'Saved securely · enter to replace');
  await expect(page.getByLabel('Bot token', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Chat ID', { exact: true })).toHaveValue('');
  await phone.getByRole('button', { name: 'Cancel', exact: true }).click();

  await go(page, 'Settings');
  await page.getByLabel('Password recovery destination', { exact: true }).selectOption({ label: 'My phone' });
  await page.getByRole('button', { name: 'Save recovery destination', exact: true }).click();
  await expect(toast(page, 'Password recovery will use this private chat.')).toBeVisible();

  await go(page, 'Searches');
  await page.getByRole('button', { name: 'Delete adidas track jacket' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete “adidas track jacket”?' });
  await confirm.getByRole('button', { name: 'Keep search', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('article', { name: 'adidas track jacket', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete adidas track jacket' }).click();
  await confirm.getByRole('button', { name: 'Delete search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'What’s on your wish list?' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a new account confirms its email before logging in, and a link from before logging in still opens', async ({ page }, testInfo) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const username = `waiting_${testInfo.project.name}_${Date.now().toString(36)}`, email = `${username}@example.com`;
  await signUp(page, email);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await fitsViewport(page);
  await page.screenshot({ path: `test-results/check-email-${testInfo.project.name}.png`, animations: 'disabled' });
  // Logging in first explains what's missing and sends the link again.
  await page.goto('/login');
  await logIn(page, email);
  await expect(page.getByRole('heading', { level: 1, name: 'Confirm your email first' })).toBeVisible();
  await page.getByRole('button', { name: 'Send a new link', exact: true }).click();
  await expect(toast(page, 'Sent. The newest link is in your inbox.')).toBeVisible();
  const link = await mailedLink(page, email, 'verify-email');
  await page.goto(link);
  await expect(toast(page, 'Your email is confirmed.')).toBeVisible();
  await expect(home(page, username)).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  // A spent link says so, and offers a way on.
  await (await openAccountMenu(page)).getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1, name: 'That link didn’t work' })).toBeVisible();
  // A page opened while logged out comes back after logging in.
  await page.goto('/app/matches?source=ebay');
  await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
  await logIn(page, email, 'not the password');
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  await logIn(page, email);
  await expect(page.getByRole('heading', { level: 1, name: 'Finds' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/matches\?source=ebay$/);
  expect(errors).toEqual([]);
});

test('a password changed in settings replaces the old one at once', async ({ page }, testInfo) => {
  const { username, email } = await register(page, testInfo);
  await go(page, 'Settings');
  await page.getByRole('button', { name: 'Change password', exact: true }).click();
  await page.getByLabel('Current password', { exact: true }).fill(password);
  await page.getByLabel('New password', { exact: true }).fill('ChangedPassword123!');
  await page.getByLabel('Confirm new password', { exact: true }).fill('ChangedPassword123!');
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();
  await expect(toast(page, 'Password changed. Your other devices are signed out.')).toBeVisible();
  await (await openAccountMenu(page)).getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/login');
  await logIn(page, email);
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  await logIn(page, email, 'ChangedPassword123!');
  await expect(home(page, username)).toBeVisible();
});

test.describe('after an update', () => {
  // Requests that pass through a service worker can't be intercepted; Scout's only passes
  // page loads on, so without it the page asks the server for its files just the same.
  test.use({ serviceWorkers: 'block' });
  test('replaces the app’s files, an open page reloads into the new version instead of going blank', async ({ page }, testInfo) => {
    await register(page, testInfo);
    // The files of the version this page started with are gone from the server.
    let missing = 0;
    await page.route(/\/assets\/settings-[\w-]+\.js$/, route => { missing++; return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not found."}' }); }, { times: 1 });
    const reloaded = page.waitForEvent('load');
    await go(page, 'Settings');
    await reloaded;
    await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(missing).toBe(1);
  });
});

test('eBay works with the server’s keys, with nothing to set up and no proxy fields', async ({ page }, testInfo) => {
  await register(page, testInfo);
  await connections(page, 'eBay');
  const ebay = page.locator('#ebay');
  await expect(ebay.getByText('Not tested yet', { exact: true })).toBeVisible();
  await expect(page.getByLabel(/Client|proxy/i)).toHaveCount(0);
  await ebay.getByRole('button', { name: 'Test connection', exact: true }).click();
  await expect(ebay.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'eBay', exact: true })).toContainText('Connected');
  await connections(page, 'Vinted');
  await expect(page.locator('#vinted').getByRole('heading', { name: /^Eastern Europe/ })).toBeVisible();
  await expect(page.locator('#vinted')).toContainText('Croatia');
  await expect(page.getByLabel(/proxy/i)).toHaveCount(0);
  await go(page, 'Settings');
  await page.getByLabel('Check for new listings', { exact: true }).selectOption('300');
  await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
  await expect(toast(page, 'Preferences saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Check for new listings', { exact: true })).toHaveValue('300');
});

test('a search looks for several items in chosen regions and countries, with its budget in one currency', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await register(page, testInfo);
  await page.goto('/app/searches/new');
  await page.getByLabel('Search for', { exact: true }).fill('leather jacket, bomber jacket, Leather Jacket');
  await expect(page.getByText('2 items, searched separately:', { exact: true })).toBeVisible();

  const countries = page.getByRole('group', { name: 'Vinted countries', exact: true });
  const region = name => countries.getByRole('checkbox', { name: new RegExp(`^${name}\\s*\\d+ of`) });
  const country = name => countries.getByRole('checkbox', { name, exact: true });
  // A new account starts in the UK; the last country can't be removed.
  await expect(country('United Kingdom')).toHaveAttribute('aria-checked', 'true');
  await expect(region('United Kingdom')).toHaveAttribute('aria-checked', 'true');
  await country('United Kingdom').click();
  await expect(toast(page, 'Keep at least one country selected.')).toBeVisible();
  await expect(country('United Kingdom')).toHaveAttribute('aria-checked', 'true');
  // A region picks all of its countries; removing one leaves it partly chosen.
  await region('Western Europe').click();
  await expect(region('Western Europe')).toHaveAttribute('aria-checked', 'true');
  await expect(country('Portugal')).toHaveAttribute('aria-checked', 'true');
  await expect(countries).toContainText('14 of 23');
  await country('France').click();
  await expect(region('Western Europe')).toHaveAttribute('aria-checked', 'mixed');
  await expect(country('France')).toHaveAttribute('aria-checked', 'false');
  // Without the UK the budget follows the euro, until a currency is picked.
  await expect(page.getByLabel('Currency', { exact: true })).toHaveValue('GBP');
  await country('United Kingdom').click();
  await expect(page.getByLabel('Currency', { exact: true })).toHaveValue('EUR');
  await page.getByLabel('Maximum price', { exact: true }).fill('50');
  await expect(page.getByText(/^Converted at today’s rate: €50 ≈/)).toBeVisible();
  await page.getByLabel('Currency', { exact: true }).selectOption('GBP');
  await region('Eastern Europe').click();
  await expect(region('Eastern Europe')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('Currency', { exact: true })).toHaveValue('GBP');
  await expect(page.getByText(/^Converted at today’s rate: £50 ≈ €/)).toBeVisible();

  const chooseEbay = page.getByRole('button', { name: /^eBay\s*UK and 5 European sites/ });
  await chooseEbay.click();
  await expect(chooseEbay).toHaveAttribute('aria-pressed', 'true');
  const sites = page.getByRole('group', { name: 'eBay sites' });
  await expect(sites.getByRole('checkbox', { name: 'UK', exact: true })).toBeChecked();
  await sites.getByText('Germany', { exact: true }).click();
  await expect(sites.getByRole('checkbox', { name: 'Germany', exact: true })).toBeChecked();
  if (onDesktop()) {
    await expect(summary(page)).toContainText('Up to £50');
    await expect(summary(page)).toContainText('Vinted in Eastern Europe and 12 more countries');
    await expect(summary(page)).toContainText('2 eBay sites');
  }
  await page.getByRole('button', { name: 'Start scouting', exact: true }).click();
  // Repeated words are searched once, and the search is named by what is left.
  const card = page.getByRole('article', { name: 'leather jacket, bomber jacket', exact: true });
  await expect(card).toContainText('Eastern Europe and 12 more countries · 2 eBay sites');
  await expect(card).toContainText('Up to £50');

  await page.getByRole('link', { name: 'Edit leather jacket, bomber jacket' }).click();
  await expect(country('France')).toHaveAttribute('aria-checked', 'false');
  await expect(region('Eastern Europe')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('Currency', { exact: true })).toHaveValue('GBP');
  // The next search starts from the same countries and currency.
  await page.goto('/app/searches/new');
  await expect(region('Eastern Europe')).toHaveAttribute('aria-checked', 'true');
  await expect(country('United Kingdom')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByLabel('Currency', { exact: true })).toHaveValue('GBP');
  await fitsViewport(page);
  await page.screenshot({ path: `test-results/editor-countries-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('a Facebook Marketplace search covers whole countries or chosen cities, with no Facebook account to connect', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await register(page, testInfo);
  await page.goto('/app/searches/new');
  await page.getByLabel('Search for', { exact: true }).fill('road bike');
  const chooseFacebook = page.getByRole('button', { name: /^Facebook Marketplace\s*Around \d{3} cities in Europe/ });
  await chooseFacebook.click();
  await expect(chooseFacebook).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Vinted\s*23 countries/ }).click();

  const places = page.getByRole('group', { name: 'Facebook places', exact: true });
  const chosen = places.getByRole('list', { name: 'Chosen places' }).getByRole('listitem');
  const city = name => places.getByRole('checkbox', { name, exact: true });
  const cities = places.getByRole('checkbox').filter({ hasNotText: 'Whole country' });
  const wholeCountry = name => places.getByRole('checkbox', { name: new RegExp(`^Whole country: ${name}, \\d+ places$`) });
  const placeCount = async name => Number((await wholeCountry(name).getAttribute('aria-label')).match(/(\d+) places$/)[1]);
  await expect(places).toContainText('Facebook searches about 65 km around each place.');
  // A new account starts around London; the last place can't be removed.
  await expect(chosen).toHaveText(['London']);
  await expect(city('London')).toBeChecked();
  await places.getByRole('button', { name: 'Remove London', exact: true }).click();
  await expect(toast(page, 'Keep at least one place selected.')).toBeVisible();
  await expect(chosen).toHaveText(['London']);
  // Countries open to show their cities; typing opens every match, whatever the accents.
  const france = places.getByRole('button', { name: /^France/ });
  await expect(france).toHaveAttribute('aria-expanded', 'false');
  await expect(city('Paris')).toHaveCount(0);
  await france.click();
  await expect(france).toHaveAttribute('aria-expanded', 'true');
  await expect(city('Paris')).toBeVisible();
  await france.click();
  const find = places.getByLabel('Find a city', { exact: true });
  await find.fill('malmo');
  await expect(cities).toHaveCount(1);
  await places.getByText('Malmö', { exact: true }).click();
  await expect(city('Malmö')).toBeChecked();
  await find.fill('Slovenia');
  await expect(city('Ljubljana')).toBeVisible();
  await expect(city('Maribor')).toBeVisible();
  await find.fill('atlantis');
  await expect(places.getByText('No city matches “atlantis”. Choose the nearest one: Facebook includes 65 km around it.', { exact: true })).toBeVisible();
  await find.fill('');
  await places.getByRole('button', { name: 'Remove Malmö', exact: true }).click();

  // A whole country takes the places that together reach most of its people.
  const ireland = wholeCountry('Ireland'), irish = await placeCount('Ireland');
  await expect(ireland).toHaveAttribute('aria-checked', 'false');
  await ireland.click();
  await expect(ireland).toHaveAttribute('aria-checked', 'true');
  await expect(chosen).toHaveCount(1 + irish);
  await expect(chosen.first()).toHaveText('London');
  await expect(places.getByRole('list', { name: 'Chosen places' })).toContainText('Dublin');
  await expect(places).toContainText(`${1 + irish} of 15 · Searching around Ireland and London`);
  // Taking one out leaves the country partly chosen; the switch then fills it in again.
  await places.getByRole('button', { name: 'Remove Cork', exact: true }).click();
  await expect(ireland).toHaveAttribute('aria-checked', 'mixed');
  await ireland.click();
  await expect(ireland).toHaveAttribute('aria-checked', 'true');
  await ireland.click();
  await expect(ireland).toHaveAttribute('aria-checked', 'false');
  await expect(chosen).toHaveText(['London']);

  // Fifteen places at most: a country that doesn't fit says so, and cities wait for room.
  const uk = wholeCountry('United Kingdom'), british = await placeCount('United Kingdom');
  expect(british).toBeLessThan(15);
  await uk.click();
  await expect(uk).toHaveAttribute('aria-checked', 'true');
  await expect(chosen).toHaveCount(british);
  const french = await placeCount('France');
  await wholeCountry('France').click();
  await expect(toast(page, `Covering France adds ${french} places, and only ${15 - british} more fit. Remove some places first.`)).toBeVisible();
  await france.click();
  const free = ['Paris', 'Lyon', 'Marseille', 'Toulouse', 'Nice'].slice(0, 15 - british);
  for (const name of free) await places.getByText(name, { exact: true }).click();
  await expect(places).toContainText('15 of 15');
  await expect(city('Bordeaux')).toBeDisabled();
  await expect(places.getByText('That’s 15 places. Remove one to choose another.', { exact: true })).toBeVisible();
  await places.getByRole('button', { name: `Remove ${free.at(-1)}`, exact: true }).click();
  await expect(city('Bordeaux')).toBeEnabled();
  const kept = free.slice(0, -1);
  const where = kept.length > 2 ? `the UK and ${kept.length} more places` : ['the UK', ...kept].join(', ').replace(/, ([^,]+)$/, ' and $1');
  await expect(places).toContainText(`${british + kept.length} of 15 · Searching around ${where}`);
  // Two items over that many places: Facebook is checked less often than the account's two minutes.
  await page.getByLabel('Search for', { exact: true }).fill('road bike, bike frame');
  const every = Math.ceil((british + kept.length) * 2 * 6 / 60);
  await expect(places.getByText(`With ${british + kept.length} places and 2 items, Facebook is checked every ${every} minutes, so Facebook doesn’t start refusing Scout.`, { exact: true })).toBeVisible();
  // London keeps the budget in pounds; the other places' currencies are converted.
  await expect(page.getByLabel('Currency', { exact: true })).toHaveValue('GBP');
  await page.getByLabel('Maximum price', { exact: true }).fill('300');
  await expect(page.getByText(/^Converted at today’s rate: £300 ≈ €\d/)).toBeVisible();
  if (onDesktop()) {
    await expect(summary(page)).toContainText(`Facebook around ${where}`);
    await expect(summary(page)).toContainText(`Facebook every ${every} min`);
  }
  await fitsViewport(page);
  await page.screenshot({ path: `test-results/editor-facebook-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Start scouting', exact: true }).click();
  await expect(toast(page, 'Search created. Scout is checking it now.')).toBeVisible();

  const card = page.getByRole('article', { name: 'road bike, bike frame', exact: true });
  await expect(card).toContainText(`Facebook around ${where}`);
  await expect(card.getByRole('img', { name: 'Facebook Marketplace' })).toBeVisible();
  await page.getByRole('link', { name: 'Edit road bike, bike frame' }).click();
  await expect(chosen).toHaveCount(british + kept.length);
  await expect(uk).toHaveAttribute('aria-checked', 'true');
  // The next search starts from the same places.
  await page.goto('/app/searches/new');
  await page.getByRole('button', { name: /^Facebook Marketplace/ }).click();
  await expect(chosen).toHaveCount(british + kept.length);
  // Phones hide the tab bar while editing.
  await page.getByRole('link', { name: 'My searches', exact: true }).click();

  await connections(page, 'Facebook');
  const facebook = page.locator('#facebook');
  await expect(facebook.getByText('Not tested yet', { exact: true })).toBeVisible();
  await expect(facebook).toContainText('no Facebook account needed');
  await expect(facebook.getByRole('textbox')).toHaveCount(0);
  await expect(facebook.getByRole('heading', { name: /^Eastern Europe/ })).toContainText('cities');
  await expect(facebook.getByText(/^Slovenia · \d+$/)).toBeVisible();
  await facebook.getByRole('button', { name: 'Test connection', exact: true }).click();
  await expect(facebook.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Facebook', exact: true })).toContainText('Connected');
  await fitsViewport(page);

  await go(page, 'Finds');
  await page.getByRole('group', { name: 'Filter by marketplace' }).getByRole('button', { name: 'Facebook', exact: true }).click();
  await expect(page).toHaveURL(/source=facebook/);
  await expect(page.getByRole('heading', { name: 'Vintage Adidas track jacket', exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.find').first().getByRole('img', { name: 'Facebook Marketplace' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a user routes a search to multiple private destinations, changes the selection, and safely removes a bot', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await register(page, testInfo);
  await connections(page, 'Telegram');
  await addTelegramChat(page, 'My phone', '12345:phone_test', '12345');
  const group = await addTelegramChat(page, 'Trainers group', '54321:group_test', '-98765');
  await expect(group).toContainText('Group or channel');
  await group.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Bot token', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Chat ID', { exact: true })).toHaveValue('');
  await page.getByLabel('Destination name', { exact: true }).fill('Team finds');
  await page.getByRole('button', { name: 'Save destination', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Team finds', exact: true }).getByText('Verified', { exact: true })).toBeVisible();
  await fitsViewport(page);
  await page.screenshot({ path: `test-results/telegram-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });

  await go(page, 'Settings');
  const recovery = page.getByLabel('Password recovery destination', { exact: true });
  await expect(recovery.getByRole('option', { name: 'Team finds', exact: true })).toHaveCount(0);
  await recovery.selectOption({ label: 'My phone' });
  await page.getByRole('button', { name: 'Save recovery destination', exact: true }).click();
  await expect(toast(page, 'Password recovery will use this private chat.')).toBeVisible();

  await page.goto('/app/searches/new');
  await page.getByLabel('Search for', { exact: true }).fill('adidas trainers');
  await expect(page.getByRole('checkbox', { name: 'My phone', exact: true })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Team finds', exact: true })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'My phone', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Team finds', exact: true }).check();
  if (onDesktop()) await expect(summary(page)).toContainText('Scout app, My phone, Team finds');
  await page.getByRole('button', { name: 'Start scouting', exact: true }).click();
  await expect(routes(page, 'adidas trainers')).toHaveText(['Scout app', 'My phone', 'Team finds']);
  await page.getByRole('link', { name: 'Edit adidas trainers', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'My phone', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Team finds', exact: true })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Team finds', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Save search', exact: true }).click();
  await expect(routes(page, 'adidas trainers')).toHaveText(['Scout app', 'My phone']);

  await connections(page, 'Telegram');
  const phone = page.getByRole('article', { name: 'My phone', exact: true });
  await phone.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete “My phone”?' });
  await expect(confirm).toContainText('Telegram account recovery will also be turned off.');
  await confirm.getByRole('button', { name: 'Keep destination', exact: true }).click();
  await expect(phone).toBeVisible();
  await phone.getByRole('button', { name: 'Delete', exact: true }).click();
  await confirm.getByRole('button', { name: 'Delete destination', exact: true }).click();
  await expect(phone).toHaveCount(0);
  await expect(page.getByRole('article', { name: 'Team finds', exact: true })).toBeVisible();
  await go(page, 'Settings');
  await expect(page.getByLabel('Password recovery destination', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Use your recovery key. Add and test a private Telegram chat', { exact: false })).toBeVisible();
  await go(page, 'Searches');
  await expect(routes(page, 'adidas trainers')).toHaveText(['Scout app']);
  await page.getByRole('link', { name: 'Edit adidas trainers', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'My phone', exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Team finds', exact: true })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('notification switches and the account theme persist, messages fade on their own, and alerts can be marked read', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await register(page, testInfo);
  await go(page, 'Settings');
  const browserAlerts = page.getByRole('switch', { name: 'Phone and browser notifications' });
  await expect(browserAlerts).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
  const savedTheme = page.waitForResponse(response => response.url().endsWith('/api/settings') && response.request().method() === 'PATCH' && response.ok());
  await page.getByRole('radiogroup', { name: 'Theme' }).getByText('Dark', { exact: true }).click();
  await savedTheme;
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await browserAlerts.click();
  await page.mouse.move(0, 0);
  const off = toast(page, 'Phone and browser notifications are off. Alerts still appear in Scout.');
  await expect(off).toBeVisible();
  await expect(browserAlerts).not.toBeChecked();
  // Success messages leave by themselves; every message can also be dismissed.
  await expect(off).toHaveCount(0, { timeout: 8000 });
  const telegramAndEmail = page.getByRole('switch', { name: 'Telegram and email alerts' });
  await telegramAndEmail.click();
  const paused = toast(page, 'Telegram and email alerts are paused.');
  await paused.getByRole('button', { name: 'Dismiss' }).click();
  await expect(paused).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expect(browserAlerts).not.toBeChecked();
  await expect(telegramAndEmail).not.toBeChecked();
  await fitsViewport(page);
  await page.screenshot({ path: `test-results/settings-dark-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });

  await page.goto('/app/searches/new');
  await expect(page.getByRole('switch', { name: 'In-app notifications' })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Email alerts' })).not.toBeChecked();
  if (onDesktop()) await expect(summary(page)).toContainText('Telegram and email alerts are paused');
  await page.getByLabel('Search for', { exact: true }).fill('adidas jacket');
  await page.getByRole('switch', { name: 'Include existing matches in my first alerts' }).check();
  await page.getByRole('button', { name: 'Start scouting', exact: true }).click();
  await expect(page.getByText(/matches from \d+ listings/)).toBeVisible({ timeout: 20000 });
  await go(page, 'Alerts');
  const notification = page.getByRole('article', { name: 'Vintage Adidas track jacket', exact: true });
  await expect(notification).toBeVisible({ timeout: 20000 });
  await expect(notification).toContainText('£28 on Vinted for adidas jacket');
  await expect(notification.getByLabel('Unread', { exact: true })).toBeVisible();
  await page.screenshot({ path: `test-results/alerts-dark-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });
  await notification.getByRole('button', { name: 'Mark as read', exact: true }).click();
  await expect(notification.getByLabel('Read', { exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Mark all as read', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Alerts/ })).not.toContainText(/\d/);
  await page.reload();
  await expect(notification.getByLabel('Read', { exact: true })).toBeAttached();
  await expect(notification.getByRole('button', { name: 'Mark as read', exact: true })).toHaveCount(0);
  await (await openAccountMenu(page)).getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await register(page, testInfo);
  await go(page, 'Alerts');
  await expect(page.getByRole('heading', { name: 'You’re all caught up.', exact: true })).toBeVisible();
  await expect(notification).toHaveCount(0);
  await go(page, 'Settings');
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  expect(errors).toEqual([]);
});

test('an email confirmed at sign-up offers optional email alerts without changing the default in-app channel', async ({ page }, testInfo) => {
  await register(page, testInfo);
  await page.goto('/app/settings');
  await expect(page.getByText('Verified', { exact: true })).toBeVisible();
  await page.goto('/app/searches/new');
  const emailAlerts = page.getByRole('switch', { name: 'Email alerts' });
  await expect(emailAlerts).toBeEnabled();
  await expect(emailAlerts).not.toBeChecked();
  // A long address wraps instead of pushing the switches off a phone screen.
  await fitsViewport(page);
  await expect(page.getByRole('switch', { name: 'In-app notifications' })).toBeChecked();
  await page.getByLabel('Search for', { exact: true }).fill('jacket');
  await emailAlerts.check();
  await page.getByRole('button', { name: 'Start scouting', exact: true }).click();
  await expect(routes(page, 'jacket')).toHaveText(['Scout app', 'Email']);
  await page.getByRole('link', { name: 'Edit jacket', exact: true }).click();
  await expect(emailAlerts).toBeChecked();
  await expect(page.getByRole('switch', { name: 'In-app notifications' })).toBeChecked();
});

test('turning on notifications subscribes this device, and new finds arrive as push and open-page notifications', async ({ page, request }, testInfo) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${testInfo.project.name}-${Date.now().toString(36)}`;
  await fakeBrowserNotifications(page, { endpoint });
  await register(page, testInfo);
  await go(page, 'Settings');
  const device = page.locator('.device-card');
  await expect(device).toContainText('Off');
  expect(await page.evaluate(() => window.permissionRequests)).toBe(0);
  await page.getByRole('button', { name: 'Turn on notifications', exact: true }).click();
  await expect(toast(page, 'Notifications are on for this device.')).toBeVisible();
  await expect(device.getByText('On', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.permissionRequests)).toBe(1);
  await page.getByRole('button', { name: 'Send a test', exact: true }).click();
  await expect(toast(page, 'Test notification sent.')).toBeVisible();
  await expect.poll(() => pushesTo(request, endpoint)).toHaveLength(1);

  await createSearch(page, { query: 'vintage adidas jacket', existing: true });
  await go(page, 'Alerts');
  await expect(page.getByRole('article', { name: 'Vintage Adidas track jacket', exact: true })).toBeVisible({ timeout: 20000 });
  const expected = { title: 'Vintage Adidas track jacket', body: '£28 on Vinted for vintage adidas jacket' };
  await expect.poll(() => pushesTo(request, endpoint), { timeout: 20000 }).toContainEqual(expected);
  await expect.poll(() => page.evaluate(() => window.browserAlerts), { timeout: 20000 }).toEqual([expected]);
  await page.getByRole('button', { name: 'Mark all as read', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mark all as read', exact: true })).toHaveCount(0);

  await go(page, 'Settings');
  await page.getByRole('button', { name: 'Turn off', exact: true }).click();
  await expect(toast(page, 'Notifications are off for this device.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn on notifications', exact: true })).toBeVisible();
  const devices = await (await page.request.get('/api/push')).json();
  expect(devices.devices).toBe(0);
  expect(errors).toEqual([]);
});

for (const permission of ['denied', 'default', 'granted', 'blocked', 'error']) {
  test(`notification permission ${permission} gives accurate feedback`, async ({ page }, testInfo) => {
    await fakeBrowserNotifications(page, { result: permission, endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${permission}-${testInfo.project.name}-${Date.now().toString(36)}` });
    await register(page, testInfo);
    await go(page, 'Settings');
    await page.getByRole('button', { name: 'Turn on notifications', exact: true }).click();
    if (permission === 'error') {
      await expect(page.getByRole('alert')).toHaveText('Browser permission request failed.');
      await expect(page.getByRole('status')).toHaveCount(0);
    } else if (permission === 'granted') {
      await expect(toast(page, 'Notifications are on for this device.')).toBeVisible();
      await expect(page.getByRole('status', { name: 'Warning' })).toHaveCount(0);
    } else {
      await expect(page.getByRole('status', { name: 'Warning' })).toHaveText('Permission was not granted. Your alerts will still appear in Scout.');
      await expect(toast(page, 'Notifications are on')).toHaveCount(0);
      if (permission === 'denied' || permission === 'blocked') await expect(page.getByText('Notifications are blocked in this browser.', { exact: false })).toBeVisible();
      if (permission === 'default') await expect(page.getByRole('button', { name: 'Turn on notifications', exact: true })).toBeEnabled();
      await page.screenshot({ path: `test-results/permission-${permission}-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });
    }
    await expect(page.getByRole('switch', { name: 'Phone and browser notifications' })).toBeChecked();
  });
}

test('phone users are invited once to install Scout; computers only get the browser’s own install', { tag: '@install-prompt' }, async ({ page }, testInfo) => {
  await register(page, testInfo);
  const invitation = page.getByRole('dialog', { name: 'Get Scout on your iPhone' });
  if (!testInfo.project.use.isMobile) {
    await page.waitForTimeout(4500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const install = page.getByRole('complementary').getByRole('button', { name: 'Install the app' });
    await expect(install).toHaveCount(0);
    await offerInstall(page);
    await expect(install).toBeVisible();
    await expect(install).toHaveCSS('opacity', '1');
    await page.screenshot({ path: `test-results/install-sidebar-${testInfo.project.name}.png`, clip: { x: 0, y: 0, width: 300, height: 360 }, animations: 'disabled' });
    await install.click();
    await expect.poll(() => page.evaluate(() => window.installPrompts)).toBe(1);
    await expect(toast(page, 'Scout is installed. Open it from your apps.')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await expect(install).toHaveCount(0);
    return;
  }
  await expect(invitation).toBeVisible({ timeout: 8000 });
  await expect(invitation).toContainText('Add to Home Screen');
  await page.screenshot({ path: `test-results/install-${testInfo.project.name}.png`, animations: 'disabled' });
  await invitation.getByRole('button', { name: 'Got it', exact: true }).click();
  await expect(invitation).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(4500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('on iPhone, Get the app stays in the browser until Scout opens from the Home Screen, and returns if the app seems removed', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'iPhone only');
  const { username } = await register(page, testInfo);
  const getApp = page.getByRole('banner').getByRole('button', { name: 'Get the app' });
  await expect(getApp).toBeVisible();
  await page.screenshot({ path: `test-results/get-app-${testInfo.project.name}.png`, animations: 'disabled' });
  await getApp.click();
  const sheet = page.getByRole('dialog', { name: 'Get Scout on your iPhone' });
  await expect(sheet).toContainText('Add to Home Screen');
  await expect(sheet).toContainText('Already on your Home Screen?');
  await page.screenshot({ path: `test-results/get-app-sheet-${testInfo.project.name}.png`, animations: 'disabled' });
  await sheet.getByRole('button', { name: 'Got it', exact: true }).click();
  await expect(sheet).toHaveCount(0);

  // The smallest phones keep the button as an icon, and nothing spills sideways.
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(getApp).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: `test-results/get-app-320-${testInfo.project.name}.png`, clip: { x: 0, y: 0, width: 320, height: 120 }, animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 664 });

  await openInstalledApp(page);
  await page.reload();
  await expect(home(page, username)).toBeVisible();
  await expect(getApp).toHaveCount(0);

  // Safari can't see Home Screen apps. Two weeks without Scout opening suggests it was deleted.
  await page.clock.setFixedTime(Date.now() + 15 * 86400000);
  await page.reload();
  await expect(getApp).toBeVisible();
});

test.describe('on Android', () => {
  const { userAgent, viewport, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ userAgent, viewport, deviceScaleFactor, isMobile, hasTouch });
  test('Get the app installs in one tap where the browser offers it, shows menu steps where it doesn’t, and returns once the app is removed', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'One Android run is enough');
    const { username } = await register(page, testInfo);
    const getApp = page.getByRole('banner').getByRole('button', { name: 'Get the app' });
    // A browser without its own install offer, such as Firefox: show the menu steps.
    await getApp.click();
    const sheet = page.getByRole('dialog', { name: 'Get Scout on your phone' });
    await expect(sheet).toContainText('Install app or Add to Home screen');
    await sheet.getByRole('button', { name: 'Got it', exact: true }).click();

    // Chrome offers to install: one tap opens its prompt, and the button goes once installed.
    await offerInstall(page);
    await getApp.click();
    await expect.poll(() => page.evaluate(() => window.installPrompts)).toBe(1);
    await expect(toast(page, 'Scout is installed')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await expect(getApp).toHaveCount(0);

    // While installed, Chrome stays quiet and the app has checked in.
    await openInstalledApp(page);
    await page.reload();
    await expect(home(page, username)).toBeVisible();
    await expect(getApp).toHaveCount(0);

    // Uninstalled: Chrome offers to install again, and the button is back at once.
    await offerInstall(page);
    await expect(getApp).toBeVisible();
  });
});

test('account menu changes theme quietly, persists it, supports keyboard dismissal and opens settings and support', async ({ page }, testInfo) => {
  const { email } = await register(page, testInfo);
  let options = await openAccountMenu(page);
  await expect(options.getByRole('link')).toHaveText(['Settings', 'Help & support']);
  const saved = page.waitForResponse(response => response.url().endsWith('/api/settings') && response.request().method() === 'PATCH' && response.ok());
  await options.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await saved;
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: `test-results/account-menu-${testInfo.project.name}.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Account menu', exact: true })).toBeFocused();
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  options = await openAccountMenu(page);
  await options.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
  for (const name of ['Appearance', 'Notifications', 'Search preferences', 'Your account']) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  const savedLight = page.waitForResponse(response => response.url().endsWith('/api/settings') && response.request().method() === 'PATCH' && response.ok());
  await page.getByRole('radiogroup', { name: 'Theme' }).getByText('Light', { exact: true }).click();
  await savedLight;
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await fitsViewport(page);
  await page.screenshot({ path: `test-results/settings-light-${testInfo.project.name}.png`, fullPage: true, animations: 'disabled' });
  await go(page, 'Help & support');
  await expect(page.getByRole('heading', { level: 1, name: 'Help & support' })).toBeVisible();
  await expect(page.getByLabel('Your email', { exact: true })).toHaveValue(email);
});

test('a failed theme save keeps the theme on this device and offers a retry that saves it', async ({ page }, testInfo) => {
  await register(page, testInfo);
  await go(page, 'Settings');
  await page.route('**/api/settings', route => route.abort('failed'), { times: 1 });
  await page.getByRole('radiogroup', { name: 'Theme' }).getByText('Dark', { exact: true }).click();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  const warning = page.getByRole('status', { name: 'Warning' });
  await expect(warning).toContainText('Couldn’t save it to your account.');
  await warning.getByRole('button', { name: 'Retry saving theme', exact: true }).click();
  await expect(warning).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
});

test('mark all as read handles a failed request and persists a successful retry', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await register(page, testInfo);
  await createSearch(page, { query: 'jacket', existing: true });
  await expect(page.getByText(/matches from \d+ listings/)).toBeVisible({ timeout: 20000 });
  await go(page, 'Alerts');
  const item = page.getByRole('article', { name: 'Vintage Adidas track jacket', exact: true });
  await expect(item.getByLabel('Unread', { exact: true })).toBeVisible({ timeout: 20000 });
  await page.route('**/api/notifications/read', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Could not update notifications. Please try again.' }) }), { times: 1 });
  await page.getByRole('button', { name: 'Mark all as read', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Could not update notifications. Please try again.');
  await expect(item.getByLabel('Unread', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mark all as read', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(item.getByLabel('Read', { exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Mark all as read', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(item.getByLabel('Read', { exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Mark all as read', exact: true })).toHaveCount(0);
});

test('a forgotten password is reset by an emailed link that works once and logs out every other device', async ({ page, browser }, testInfo) => {
  const { email, username } = await register(page, testInfo);
  // Another device, where the email is opened.
  const phone = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const other = await phone.newPage();
  await other.goto('/login');
  await other.getByRole('link', { name: 'Forgot password?', exact: true }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeVisible();
  await other.getByLabel('Email', { exact: true }).fill(email);
  await other.getByRole('button', { name: 'Send reset link', exact: true }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  const link = await mailedLink(other, email, 'reset-password');
  await other.goto(link);
  await expect(other.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeVisible();
  await other.getByLabel('New password', { exact: true }).fill('FreshEmailPassword123!');
  await other.getByLabel('Confirm new password', { exact: true }).fill('FreshEmailPassword123!');
  await other.getByRole('button', { name: 'Save new password', exact: true }).click();
  await expect(toast(other, 'Password changed. You’re logged in.')).toBeVisible();
  await expect(home(other, username)).toBeVisible();
  await expect(other).toHaveURL(/\/app$/);

  // The first device was logged out, and the old password no longer works there.
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
  await logIn(page, email);
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  await logIn(page, email, 'FreshEmailPassword123!');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();

  // The link is spent.
  await other.goto(link);
  await other.getByLabel('New password', { exact: true }).fill('AnotherPassword123!');
  await other.getByLabel('Confirm new password', { exact: true }).fill('AnotherPassword123!');
  await other.getByRole('button', { name: 'Save new password', exact: true }).click();
  await expect(other.getByRole('alert')).toHaveText('This reset link has expired or was already used. Ask for a new one.');
  await phone.close();
});

test('public support retains the message after a lost response and delivers a retry only once', async ({ page, request }, testInfo) => {
  const subject = `Help with my search ${testInfo.project.name} ${Date.now()}`;
  await page.goto('/login');
  await page.getByRole('link', { name: 'Need help? Contact support' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Help & support', exact: true })).toBeVisible();
  await page.getByLabel('Your email', { exact: true }).fill('support-customer@example.com');
  await page.getByLabel('Subject', { exact: true }).fill(subject);
  await page.getByLabel('Message', { exact: true }).fill('I need help finding the latest listings for my saved jacket search.');
  await page.route('**/api/support', async route => {
    const response = await route.fetch();
    expect(response.status()).toBe(202);
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Connection interrupted. Please try again.' }) });
  }, { times: 1 });
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('alert')).toHaveText('Connection interrupted. Please try again.');
  await expect(page.getByLabel('Subject', { exact: true })).toHaveValue(subject);
  await expect(page.getByRole('heading', { name: 'Message received.' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('heading', { name: 'Message received.' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const receipt = await page.getByRole('status').filter({ hasText: 'Message received.' }).innerText();
  const reference = receipt.match(/SC-[A-Z0-9]{12}/)[0];
  await expect.poll(async () => {
    const mail = await (await request.get('/__test/mailbox?email=hello%40flow-solutions.xyz')).json();
    return mail.filter(message => message.subject.includes(reference)).length;
  }).toBe(1);
  const mail = await (await request.get('/__test/mailbox?email=hello%40flow-solutions.xyz')).json();
  expect(mail.find(message => message.subject.includes(reference)).replyTo).toBe('support-customer@example.com');
});
