/** What the tests of forms, submissions and the confirm screen share. */
import type { Locator, Page } from '@playwright/test';
import { operationOf } from '../fake/domain/describe.ts';
import { IDS } from '../fake/domain/store.ts';
import { expect, signInAs, test as base } from '../fake/playwright.ts';
import type { FakeService } from '../fake/service.ts';
import { TENANTS } from '../fake/users.ts';

export { expect, signInAs } from '../fake/playwright.ts';
export { IDS } from '../fake/domain/store.ts';
export { TENANTS } from '../fake/users.ts';

/** Fails on anything in the console, and on what the page's policy stops. */
export const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ context }, use) => {
      const heard: string[] = [];
      context.on('console', (message) => {
        // The browser itself writes down each answer with an error status.
        if (message.type() === 'error' && message.text().startsWith('Failed to load resource')) return;
        heard.push(`${message.type()}: ${message.text()}`);
      });
      context.on('weberror', (error) => heard.push(String(error.error())));
      await use();
      expect(heard).toEqual([]);
    },
    { auto: true },
  ],
});

type Within = Page | Locator;
const pageOf = (within: Within): Page => ('page' in within && typeof within.page === 'function' ? within.page() : (within as Page));
export const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name, exact: true });
export const button = (within: Within, name: string) => within.getByRole('button', { name, exact: true });
export const at = (operation: string, query = '') => `/admin/${operation}?tenant=${TENANTS.main}${query}`;
export const onRecord = (mutation: string, id: string) => at(`mutations/${mutation}`, `&record=${id}`);
export const answer = (page: Page) => page.getByRole('region', { name: /What (comes|came) back/ });
export const field = (within: Within, name: string) =>
  within.locator('.field').filter({ has: pageOf(within).locator(`> .field-heading .field-name:text-is("${name}")`) });
export const box = (within: Within, name: string) => field(within, name).locator('input:is([type="text"], [type="date"], [type="time"]), textarea');
/** The button that changes whether a value is sent. Typing or picking one gives it. */
export const sending = (within: Within, name: string, how: 'Leave out' | 'No value' | 'Add') =>
  field(within, name).locator('> .field-sending').getByRole('button', { name: how === 'No value' ? `Send no value for ${name}` : `${how} ${name}`, exact: true });
export const state = (within: Within, name: string) => field(within, name).locator('> .field-state');
export const problem = (within: Within, name: string) => field(within, name).locator('> .field-problem');

/** The arguments of each request for the operation, in order. */
export function sent(service: FakeService, operation: string): Record<string, unknown>[] {
  return service.requests
    .filter(({ path }) => path === '/graphql')
    .map(({ body }) => JSON.parse(body))
    .filter((body) => operationOf(body.query) === operation)
    .map((body) => body.variables ?? {});
}

export const descriptionReads = (service: FakeService) =>
  service.requests.filter(({ path }) => path.startsWith('/admin/description.json')).length;

/** Presses twice before anything can be drawn again. */
/** Long enough for the next press to be one of its own: the page takes a quick one as part of the last. */
export const pauseBetweenPresses = (page: Page) => page.waitForTimeout(800);

export async function pressTwiceAtOnce(target: Locator): Promise<void> {
  await target.evaluate((element: HTMLElement) => {
    element.click();
    element.click();
  });
}

/** Whether the browser would ask before the page is closed or reloaded. */
export function asksBeforeUnload(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

export async function openUpdateBook(page: Page, service: FakeService): Promise<void> {
  await signInAs(page, 'librarian', onRecord('updateBook', IDS.bookFull));
  await expect(box(page, 'title')).toHaveValue(service.data().books[0]!.title);
}

export async function openCreateBook(page: Page, title = 'Brand new'): Promise<void> {
  await signInAs(page, 'librarian', at('mutations/createBook'));
  await box(page, 'title').fill(title);
  await box(page, 'shelfId').fill(IDS.shelfFiction);
}

/** Stops the page's clock now, so that only `page.clock.runFor` moves it. */
export async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
}

export const WORKED = 'It worked.';
export const NOTHING_CHANGED = 'Nothing was changed.';
export const UNKNOWN = 'It isn’t known whether anything changed.';
export const MAY_HAVE_GONE = 'The earlier submission may have gone through.';
export const TWICE = 'Sending it again may make the change twice.';
