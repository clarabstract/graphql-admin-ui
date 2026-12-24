/** `everywhere.signed-out-stays-out` with the browser's back/forward cache on, which Playwright turns off otherwise. */
import { IDS } from '../fake/domain/store.ts';
import { answer, at, button, expect, expectNothingOfTheService, heading, newTab, signedOut, signIn, test } from './sign-in-support.ts';

test.use({ launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } });

test('everywhere.signed-out-stays-out: a page left before a sign-out in another tab shows nothing when they go back to it', async ({ page, context, service }) => {
  await page.addInitScript(() =>
    addEventListener('pageshow', ({ persisted }) => {
      const nav = performance.getEntriesByType('navigation')[0] as unknown as { notRestoredReasons?: unknown };
      Object.assign(window, { shown: { persisted, why: JSON.stringify(nav?.notRestoredReasons ?? null) } });
    }),
  );
  await page.route('**/elsewhere', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Elsewhere</title>' }));
  await signIn(page, at('queries/book', `&record=${IDS.bookFull}`));
  await expect(answer(page)).toContainText('Earthsea');
  const other = await newTab(context, '/admin/');
  await expect(heading(other, 'library')).toBeVisible();
  await page.goto(`${service.origin}/elsewhere`);
  await button(other, 'Sign out').click();
  await expect(signedOut(other)).toBeVisible();
  await page.goBack({ waitUntil: 'commit' });
  await expect(signedOut(page)).toBeVisible();
  await expectNothingOfTheService(page, IDS.bookFull);
  const shown = await page.evaluate(() => (window as unknown as { shown: { persisted: boolean; why: string } }).shown);
  test.info().annotations.push({ type: 'back/forward cache', description: JSON.stringify(shown) });
});

test('everywhere.signed-out-stays-out: a page kept by the browser clears itself when it is shown again', async ({ page, context }) => {
  // As the browser does it for a page it kept, whether or not this one keeps it.
  await signIn(page, at('queries/shelves'));
  await expect(answer(page)).toContainText('Fiction');
  const other = await newTab(context, '/admin/');
  await expect(heading(other, 'library')).toBeVisible();
  // It hears nothing of other tabs while it is away.
  await page.evaluate(() => {
    for (const type of ['storage', 'message']) addEventListener(type, (event) => event.stopImmediatePropagation(), true);
  });
  await button(other, 'Sign out').click();
  await expect(signedOut(other)).toBeVisible();
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(signedOut(page)).toBeVisible();
  await expectNothingOfTheService(page);
});
