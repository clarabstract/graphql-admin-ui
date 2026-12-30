/** What the sign-in and sign-out tests share. It knows the screens and what crosses the wire, and nothing of the page's code. */
import type { BrowserContext, Locator, Page } from '@playwright/test';
import type { FakeIssuer } from '../fake/issuer.ts';
import { expect, test as base } from '../fake/playwright.ts';
import type { FakeService } from '../fake/service.ts';
import { TENANTS, type UserName } from '../fake/users.ts';

/** All that left the browser, and all it wrote to the console, in every tab. */
export interface Heard {
  readonly requests: { readonly url: string; readonly method: string; readonly headers: Record<string, string>; readonly body: string }[];
  readonly console: string[];
}

export const test = base.extend<{ heard: Heard }>({
  heard: [
    async ({ context }, provide) => {
      const heard: Heard = { requests: [], console: [] };
      context.on('request', (request) =>
        heard.requests.push({ url: request.url(), method: request.method(), headers: request.headers(), body: request.postData() ?? '' }),
      );
      context.on('console', (message) => heard.console.push(message.text()));
      context.on('weberror', (error) => heard.console.push(String(error.error())));
      await provide(heard);
    },
    { auto: true },
  ],
});

export { expect };

export const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name, exact: true });
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const answer = (page: Page) => page.getByRole('region', { name: /What (comes|came) back/ });
export const field = (page: Page, name: string): Locator =>
  page.locator('.field').filter({ has: page.locator(`> .field-heading .field-name:text-is("${name}")`) });
export const box = (page: Page, name: string) => field(page, name).getByRole('textbox');
export const at = (operation: string, query = '', tenant: string = TENANTS.main) => `/admin/${operation}?tenant=${tenant}${query}`;

export const signInButton = (page: Page) => button(page, 'Sign in');
export const signedOut = (page: Page) => page.getByText('You are signed out.');
export const mayStillKnow = (page: Page) => page.getByText('may still know you in this browser');
export const failed = (page: Page) => page.getByText('Signing in didn’t work.');
export const ended = (page: Page) => page.getByText('Your sign-in has ended.');
export const refused = (page: Page) => page.getByText('The service didn’t accept your token.');
/** On the screen of a sign-in that has ended: what is there stays until they press it. */
export const signInAgain = (page: Page) => button(page, 'Sign in again');
export const notSent = (page: Page) => page.getByText('You had to sign in again, so this wasn’t sent.');
export const mayHaveGoneThrough = (page: Page) => page.getByText('The earlier submission may have gone through.');

/** The button of the issuer's own login page. */
export const atIssuer = (page: Page, user: UserName = 'librarian') => page.locator(`button[name="user"][value="${user}"]`);

/** The times a tab was sent to the issuer to sign in. */
export const tripsToSignIn = (issuer: FakeIssuer) =>
  issuer.requests.map(({ path }) => new URL(path, issuer.origin).searchParams).filter((query) => query.has('response_type'));

/** Signs in where the issuer doesn't know this browser yet. */
export async function signIn(page: Page, address = '/admin/', user: UserName = 'librarian'): Promise<void> {
  await page.goto(address);
  await atIssuer(page, user).click();
  await expect(button(page, 'Sign out')).toBeVisible();
}

/** Lets the token get older than the minute in which a refusal means it never was any good. */
export async function passAMinute(page: Page): Promise<void> {
  await page.clock.fastForward(61_000);
}

/** The page's next `operation` ends its sign-in: the token is old and refused, and the issuer renews it no more. */
export async function endSignInAt(page: Page, service: FakeService, issuer: FakeIssuer, operation: string): Promise<void> {
  await passAMinute(page);
  issuer.endRefreshTokens();
  refuseNext(service, operation);
}

/** The next call the page makes with its token is refused as no longer signed in. */
export const refuseNext = (service: FakeService, operation: string, message = 'Sign in once more.') =>
  service.next(operation, { kind: 'error', code: 'UNAUTHENTICATED', message });

/** Everything the browser keeps for the page's origin, read without the page running. */
export async function kept(page: Page, service: FakeService): Promise<string> {
  const blank = `${service.origin}/blank`;
  await page.route(blank, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }));
  await page.goto(blank);
  return storageOf(page);
}

/** The storage of the origin the tab is at, with its cookies. */
export async function storageOf(page: Page): Promise<string> {
  const inPage = await page.evaluate(async () => {
    const all = (storage: Storage) => Object.keys(storage).map((key) => [key, storage.getItem(key)]);
    return JSON.stringify({
      local: all(localStorage),
      session: all(sessionStorage),
      cookie: document.cookie,
      databases: await indexedDB.databases(),
      caches: 'caches' in window ? await caches.keys() : [],
      windowName: window.name,
    });
  });
  return inPage + JSON.stringify(await page.context().cookies());
}

/** The addresses of the tab's whole history, other origins included. */
export async function historyOf(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const { entries } = await cdp.send('Page.getNavigationHistory');
  await cdp.detach();
  return entries.flatMap(({ url, userTypedURL, title }) => [url, userTypedURL, title]);
}

/** Text as it could turn up somewhere: as it is, and as an address or JSON writes it. */
const spellings = (text: string) => [...new Set([text, encodeURIComponent(text), encodeURI(text), new URLSearchParams({ t: text }).toString().slice(2), JSON.stringify(text).slice(1, -1), Buffer.from(text).toString('base64').replaceAll('=', '')])];

/** Fails when one of `secrets` is anywhere the browser keeps or shows outside the page's own screen. */
export async function expectNowhere(page: Page, heard: Heard, service: FakeService, secrets: readonly string[]): Promise<void> {
  const places: Record<string, string> = {
    storage: await storageOf(page),
    history: (await historyOf(page)).join('\n'),
    'history.state': await page.evaluate(() => JSON.stringify(history.state) ?? ''),
    address: page.url(),
    title: await page.title(),
    console: heard.console.join('\n'),
    'request targets': heard.requests.map(({ url }) => url).join('\n'),
    'request headers': heard.requests.map(({ headers }) => JSON.stringify({ ...headers, authorization: undefined })).join('\n'),
    'request bodies but for the service’s calls': heard.requests
      .filter(({ url }) => url !== `${service.origin}/graphql`)
      .map(({ body }) => body)
      .join('\n'),
  };
  for (const [place, text] of Object.entries(places)) {
    for (const secret of secrets) {
      const found = spellings(secret).filter((spelling) => text.includes(spelling));
      expect(found, `${secret.slice(0, 40)} in ${place}`).toEqual([]);
    }
  }
}

/** The tokens the page has sent, and that each went as a bearer token to the service's own origin and nowhere else. */
export function tokensSent(heard: Heard, service: FakeService): string[] {
  const tokens = new Set<string>();
  for (const { url, headers } of heard.requests) {
    const { authorization } = headers;
    if (authorization === undefined) continue;
    expect(new URL(url).origin).toBe(service.origin);
    expect(authorization).toMatch(/^Bearer [^ ]+$/);
    tokens.add(authorization.slice('Bearer '.length));
  }
  return [...tokens];
}

/** All there is to read in the tab, what is in its controls included. */
export const readable = (page: Page) =>
  page.evaluate(() => {
    const controls = [...document.querySelectorAll<HTMLInputElement>('input, textarea, select')].map(({ value }) => value);
    return [document.title, document.documentElement.outerHTML, ...controls].join('\n');
  });

/** Nothing of the service is on the screen, nor anything it answered. */
export async function expectNothingOfTheService(page: Page, ...more: string[]): Promise<void> {
  const text = await readable(page);
  for (const word of ['library', 'Fiction', 'Earthsea', 'updateBook', 'shelves', TENANTS.main, ...more]) expect(text).not.toContain(word);
}

export async function newTab(context: BrowserContext, address: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(address);
  return page;
}
