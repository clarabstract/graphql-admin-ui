/** `everywhere.token-in-memory-only` and `everywhere.leaves-nothing-behind`: looked for everywhere a browser keeps things, after each kind of flow. */
import type { Page } from '@playwright/test';
import { IDS } from '../fake/domain/store.ts';
import type { FakeService } from '../fake/service.ts';
import {
  answer, at, atIssuer, box, button, ended, expect, expectNowhere, field, heading, historyOf, kept, newTab, notSent, endSignInAt, readable, refused,
  refuseNext, signedOut, signInAgain, signIn, storageOf, test, tokensSent, type Heard,
} from './sign-in-support.ts';

const TYPED = 'Typed & “secret” words';
/** Values of records, and labels made of them. */
const RECORDS = ['A Wizard of Earthsea', 'A boy learns the names of things.', 'Fiction', 'Borrows-a-lot Bo', 'fantasy'];
const updateBook = at('mutations/updateBook', `&record=${IDS.bookFull}`);
const tokenBox = (page: Page) => page.getByLabel('Token', { exact: true });

async function expectNoToken(page: Page, heard: Heard, service: FakeService, ...more: string[]): Promise<void> {
  const tokens = [...tokensSent(heard, service), ...more];
  expect(tokens.length).toBeGreaterThan(0);
  // A part of it would do harm enough.
  const parts = tokens.flatMap((token) => [token, ...token.split('.').slice(1)]);
  await expectNowhere(page, heard, service, parts);
  const text = await readable(page);
  for (const part of parts) expect(text).not.toContain(part);
}

const everything = (heard: Heard) => heard.requests.map(({ url, body }) => url + body).join('\n');

test.describe('everywhere.token-in-memory-only', () => {
  test('after signing in, queries, a mutation, a reload and signing out', async ({ page, service, heard }) => {
    await signIn(page, at('queries/books'));
    await expect(answer(page)).toContainText('Earthsea');
    await expectNoToken(page, heard, service);
    await page.goto(updateBook);
    await expect(box(page, 'title')).toHaveValue(RECORDS[0]!);
    await box(page, 'title').fill(TYPED);
    await button(page, 'Send').click();
    await expect(page.getByText('It worked.')).toBeVisible();
    await expectNoToken(page, heard, service);
    await page.reload();
    await expect(heading(page, 'updateBook')).toBeVisible();
    await expectNoToken(page, heard, service);
    await button(page, 'Sign out').click();
    await expect(signedOut(page)).toBeVisible();
    await page.waitForURL((url) => url.pathname === '/admin/' && url.search === '');
    await expectNoToken(page, heard, service);
    // The code and what proves whose it is are no use to anyone either.
    expect(everything(heard)).not.toMatch(/id_token/);
  });

  test('after a sign-in that ended midway, while away and when back', async ({ page, service, issuer, heard }) => {
    await page.clock.install();
    await signIn(page, updateBook);
    await box(page, 'title').fill(TYPED);
    issuer.forgetSessions();
    await endSignInAt(page, service, issuer, 'updateBook');
    await button(page, 'Send').click();
    await expectNoToken(page, heard, service);
    await signInAgain(page).click();
    await expect(atIssuer(page)).toBeVisible();
    const parts = tokensSent(heard, service).flatMap((token) => [token, ...token.split('.').slice(1)]);
    expect(parts.length).toBeGreaterThan(0);
    const other = await page.context().newPage();
    const stored = await kept(other, service);
    for (const part of parts) expect(stored).not.toContain(part);
    await atIssuer(page).click();
    await expect(notSent(page)).toBeVisible();
    await expectNoToken(page, heard, service);
  });

  test('no tab hands it to another', async ({ page, context, service, heard }) => {
    await context.addInitScript(() => {
      const told: string[] = [];
      Object.assign(window, { told });
      addEventListener('message', ({ data }) => told.push(JSON.stringify(data)), true);
      addEventListener('storage', ({ key, newValue }) => told.push(`${key} ${newValue}`), true);
      const { BroadcastChannel: Real } = window;
      window.BroadcastChannel = class extends Real {
        override postMessage(message: unknown): void {
          told.push(JSON.stringify(message));
          super.postMessage(message);
        }
      };
    });
    await signIn(page);
    const other = await newTab(context, at('queries/shelves'));
    await expect(heading(other, 'shelves')).toBeVisible();
    // Each has one of its own.
    expect(tokensSent(heard, service)).toHaveLength(2);
    await button(page, 'Sign out').click();
    await expect(signedOut(other)).toBeVisible();
    const told = await other.evaluate(() => JSON.stringify((window as unknown as { told: string[] }).told));
    for (const token of tokensSent(heard, service)) expect(told).not.toContain(token.split('.')[1]);
  });

  test.describe('a pasted one', () => {
    test.use({ serviceOptions: { tokenByHand: true, app: false } });

    test('is unreadable in its box, which the browser isn’t offered to remember', async ({ page, service }) => {
      await page.goto('/admin/');
      const token = await service.tokenFor('librarian');
      const empty = await tokenBox(page).screenshot();
      await tokenBox(page).fill('iiiiiiii');
      const one = await tokenBox(page).screenshot({ caret: 'hide' });
      await tokenBox(page).fill('WWWWWWWW');
      const two = await tokenBox(page).screenshot({ caret: 'hide' });
      expect(one.equals(empty)).toBe(false);
      expect(two.equals(one), 'different texts look the same').toBe(true);
      await expect(tokenBox(page)).toHaveAttribute('autocomplete', 'off');
      // A password box is offered to remember whatever it says of itself.
      await expect(tokenBox(page)).not.toHaveAttribute('type', 'password');
      await tokenBox(page).fill(token);
      expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(token);
    });

    test('is nowhere, whether it was taken, refused or not checked', async ({ page, service, heard }) => {
      const good = await service.tokenFor('librarian');
      const bad = await service.tokenFor('librarian', { exp: 1 });
      await page.goto('/admin/');
      await tokenBox(page).fill(bad);
      await button(page, 'Use this token').click();
      await expect(refused(page)).toBeVisible();
      await expectNoToken(page, heard, service, bad);
      service.next('description.json', { kind: 'drop' });
      await tokenBox(page).fill(good);
      await button(page, 'Use this token').click();
      await expect(button(page, 'Try the same token again')).toBeVisible();
      await expect(tokenBox(page)).toHaveValue('');
      await expectNoToken(page, heard, service, good);
      await button(page, 'Try the same token again').click();
      await expect(heading(page, 'library')).toBeVisible();
      await expectNoToken(page, heard, service, good);
      await page.getByRole('main').getByRole('link', { name: 'shelves', exact: true }).click();
      await expect(answer(page)).toContainText('Fiction');
      refuseNext(service, 'shelves');
      await button(page, 'Run').click();
      await signInAgain(page).click();
      await expect(ended(page)).toBeVisible();
      await expectNoToken(page, heard, service, good);
    });

    test('text that can’t be a token is not in the console or the address either', async ({ page, service, heard }) => {
      await page.goto('/admin/');
      await tokenBox(page).fill('kein tökén');
      await button(page, 'Use this token').click();
      await expect(refused(page)).toBeVisible();
      await expectNowhere(page, heard, service, ['kein tökén', 'tökén']);
    });
  });
});

test.describe('everywhere.leaves-nothing-behind', () => {
  test('after queries, with their arguments and answers', async ({ page, service, heard }) => {
    await signIn(page, at('queries/books'));
    await box(page, 'titleContains').fill('Earthsea');
    await button(page, 'Run').click();
    await expect(answer(page)).not.toContainText('Kindred');
    await expect(answer(page)).toContainText('Earthsea');
    await expectNowhere(page, heard, service, [...RECORDS, 'Kindred', 'Earthsea']);
    await page.goto(at('queries/book', `&record=${IDS.bookLent}`));
    await expect(answer(page)).toContainText('Kindred (A1 · Fiction)');
    await expectNowhere(page, heard, service, RECORDS);
  });

  test('after a mutation that was filled in from a record, sent, refused, and done', async ({ page, service, heard }) => {
    await signIn(page, at('queries/book', `&record=${IDS.bookFull}`));
    await answer(page).getByRole('button', { name: /updateBook/ }).click();
    await expect(box(page, 'title')).toHaveValue(RECORDS[0]!);
    await box(page, 'title').fill(TYPED);
    service.next('updateBook', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Refused with words.' });
    await button(page, 'Send').click();
    await expect(page.getByText('Refused with words.')).toBeVisible();
    await expectNowhere(page, heard, service, [...RECORDS, TYPED, 'Refused with words.']);
    // A quick press would be taken as part of the last one.
    await page.waitForTimeout(800);
    await button(page, 'Send').click();
    await expect(page.getByText('It worked.')).toBeVisible();
    await expectNowhere(page, heard, service, [...RECORDS, TYPED]);
    await page.goBack();
    await expect(answer(page)).toContainText(TYPED);
    await expectNowhere(page, heard, service, [...RECORDS, TYPED]);
  });

  test('while asking to confirm', async ({ page, service, heard }) => {
    await signIn(page, at('mutations/withdrawShelf', `&record=${IDS.shelfFiction}`));
    await box(page, 'reason').fill(TYPED);
    await button(page, 'Send').click();
    await expect(heading(page, 'Send withdrawShelf?')).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Fiction');
    await expectNowhere(page, heard, service, [...RECORDS, TYPED]);
  });

  test('no control offers the browser to remember what is typed in it', async ({ page }) => {
    await signIn(page);
    for (const address of ['mutations/createBook', 'mutations/updateBook', 'mutations/lendBook', 'queries/searchBooks', 'queries/books']) {
      await page.goto(at(address, address.endsWith('updateBook') ? `&record=${IDS.bookFull}` : ''));
      await expect(page.locator('.field').first()).toBeVisible();
      // A record that is read fills some in, and what adds them goes.
      if (address.endsWith('updateBook')) await expect(box(page, 'title')).toHaveValue(RECORDS[0]!);
      const adds = await page.getByRole('button', { name: /^Add/ }).evaluateAll((all) => all.map((one) => one.getAttribute('aria-label') ?? ''));
      for (const name of adds) await page.getByRole('button', { name, exact: true }).first().click();
      const remembers = await page
        .locator('input:not([type=radio], [type=checkbox], [type=hidden]), textarea')
        .evaluateAll((controls) => controls.filter((one) => one.getAttribute('autocomplete') !== 'off' && !one.closest('form[autocomplete=off]')).map((one) => one.outerHTML));
      expect(remembers).toEqual([]);
    }
  });

  test('what was typed is not there after a reload', async ({ page, service, heard }) => {
    await signIn(page, at('mutations/createBook'));
    await box(page, 'title').fill(TYPED);
    page.on('dialog', (dialog) => void dialog.accept());
    await page.reload();
    await expect(box(page, 'title')).toHaveValue('');
    expect(await readable(page)).not.toContain(TYPED);
    await expectNowhere(page, heard, service, [TYPED]);
  });

  test.describe('what is stored while they are at the issuer', () => {
    test.beforeEach(async ({ page, service, issuer }) => {
      await page.clock.install();
      await signIn(page, updateBook);
      await expect(box(page, 'title')).toHaveValue(RECORDS[0]!);
      await box(page, 'title').fill(TYPED);
      await field(page, 'tags').getByRole('textbox').first().fill('typed tag');
      issuer.forgetSessions();
      await endSignInAt(page, service, issuer, 'updateBook');
      await button(page, 'Send').click();
      await signInAgain(page).click();
      await expect(atIssuer(page)).toBeVisible();
    });

    test('is nothing the service answered, and nothing another tab can read', async ({ page, context, service, heard }) => {
      const other = await context.newPage();
      const stored = await kept(other, service);
      for (const word of [...RECORDS, 'classic', TYPED, 'typed tag', 'auth0|librarian']) expect(stored).not.toContain(word);
      const told = heard.requests.filter(({ url }) => url !== `${service.origin}/graphql`).map(({ url, body }) => url + body).join();
      expect(decodeURIComponent(told.replaceAll('+', ' '))).not.toContain(TYPED);
      expect((await historyOf(page)).join()).not.toContain('Typed');
    });

    test('leaves out what the form started with, which is read again', async ({ page, service }) => {
      Object.assign(service.data().books[0]!, { blurb: 'Blurb of now', tags: ['x', 'tag of now'] });
      await atIssuer(page).click();
      await expect(notSent(page)).toBeVisible();
      await expect(box(page, 'title')).toHaveValue(TYPED);
      await expect(box(page, 'blurb')).toHaveValue('Blurb of now');
      const tags = field(page, 'tags').getByRole('textbox');
      await expect(tags.first()).toHaveValue('typed tag');
      await expect(tags.last()).toHaveValue('tag of now');
    });

    test('is removed when the tab is back, whoever it is', async ({ page }) => {
      const before = (await sizeOf(page)).length;
      await atIssuer(page, 'reader').click();
      await expect(button(page, 'Sign out')).toBeVisible();
      expect((await sizeOf(page)).length).toBeLessThan(before);
      expect(await storageOf(page)).not.toContain('brought-back');
    });

    test('is removed when they sign out in another tab', async ({ page, context }) => {
      const other = await newTab(context, '/admin/');
      await atIssuer(other).click();
      await expect(heading(other, 'library')).toBeVisible();
      const before = (await sizeOf(other)).length;
      await button(other, 'Sign out').click();
      await expect(signedOut(other)).toBeVisible();
      await other.waitForURL((url) => url.pathname === '/admin/' && url.search === '');
      expect((await sizeOf(other)).length).toBeLessThan(before);
      await atIssuer(page).click();
      await expect(signedOut(page)).toBeVisible();
      await expect(page.getByRole('textbox')).toHaveCount(0);
    });

    test('is removed after 15 minutes, the next time the page is open anywhere in the browser', async ({ page, context, service }) => {
      const before = await kept(await context.newPage(), service);
      await page.clock.fastForward(15 * 60_000 + 1000);
      await page.close();
      const other = await newTab(context, '/admin/');
      await expect(atIssuer(other)).toBeVisible();
      const after = await kept(await context.newPage(), service);
      expect(before).toContain('brought-back');
      expect(after).not.toContain('brought-back');
    });

    test('is removed by a page that is open all along', async ({ page, context }) => {
      const other = await newTab(context, '/admin/');
      await atIssuer(other).click();
      await expect(heading(other, 'library')).toBeVisible();
      expect(await storageOf(other)).toContain('brought-back');
      await page.clock.fastForward(15 * 60_000 + 1000);
      await expect(async () => expect(await storageOf(other)).not.toContain('brought-back')).toPass();
    });

    async function sizeOf(page: Page): Promise<string> {
      if (page.url().includes('/admin/')) return page.evaluate(() => JSON.stringify(localStorage));
      const state = await page.context().storageState();
      return JSON.stringify(Object.fromEntries((state.origins[0]?.localStorage ?? []).map(({ name, value }) => [name, value])));
    }
  });

  test('signing out leaves none of it on the screen or in the tab’s title', async ({ page, service, heard }) => {
    await signIn(page, updateBook);
    await box(page, 'title').fill(TYPED);
    await button(page, 'Sign out').click();
    // Back from the issuer.
    await page.waitForURL((url) => url.pathname === '/admin/' && url.search === '');
    await expect(signedOut(page)).toBeVisible();
    const text = await readable(page);
    for (const word of [...RECORDS, TYPED, 'updateBook', 'library']) expect(text).not.toContain(word);
    await expectNowhere(page, heard, service, [...RECORDS, TYPED]);
  });
});
