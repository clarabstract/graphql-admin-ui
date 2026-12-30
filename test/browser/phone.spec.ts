/** The page on a phone: a small screen, touched. */
import { devices, type Page } from '@playwright/test';
import { answer, at, box, button, expect, field, heading, IDS, onRecord, sent, signInAs, test } from './mutation-support.ts';
import { pickOffer } from './record-menu.ts';

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

/** Nothing sticks out sideways, and a finger can hit every control. */
async function expectFits(page: Page): Promise<void> {
  const { wide, small } = await page.evaluate(() => {
    const controls = document.querySelectorAll('a, button, select, summary, textarea, input:not([type=radio], [type=checkbox]), label:has(input), [role=menuitem], [role=option]');
    return {
      wide: document.documentElement.scrollWidth - window.innerWidth,
      small: [...controls]
        .filter((one) => {
          const { width, height } = one.getBoundingClientRect();
          // What only a screen reader meets is a pixel or nothing.
          return width > 1 && height > 1 && (height < 35.5 || width < 24);
        })
        .map((one) => one.outerHTML.slice(0, 120)),
    };
  });
  expect(wide).toBeLessThanOrEqual(0);
  expect(small).toEqual([]);
}

test('on a phone: every screen fits, and the menu leads from one to the next', async ({ page }) => {
  await signInAs(page, 'librarian', '/admin/');
  await expect(heading(page, 'library')).toBeVisible();
  await expectFits(page);
  await button(page, 'Menu').tap();
  await expectFits(page);
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'books', exact: true }).tap();
  await expect(answer(page)).toContainText('Kindred');
  await expectFits(page);
  await button(page, 'Table').tap();
  await expect(answer(page).getByRole('table')).toBeVisible();
  await expectFits(page);
  await page.goto(onRecord('updateBook', IDS.bookFull));
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await expectFits(page);
  await page.goto(onRecord('deleteBook', IDS.bookFull));
  await button(page, 'Send').tap();
  await expect(heading(page, 'Send deleteBook?')).toBeVisible();
  await expectFits(page);
});

test('on a phone: a record’s operations and the records to pick from open by touch', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await answer(page).getByRole('button', { name: `Operations on shelf ${IDS.shelfFiction}` }).first().tap();
  await expect(page.getByRole('menuitem', { name: 'renameShelf' })).toBeVisible();
  await expectFits(page);
  await page.keyboard.press('Escape');
  await answer(page).getByRole('group', { name: 'Show items as' }).getByRole('button', { name: 'Table' }).tap();
  await answer(page).getByRole('button', { name: `Operations on book ${IDS.bookFull}` }).tap();
  await expect(page.getByRole('menuitem', { name: 'updateBook' })).toBeVisible();
  await expectFits(page);
  await page.getByRole('menuitem', { name: 'updateBook' }).tap();
  await expect(heading(page, 'updateBook')).toBeVisible();
  await page.getByRole('button', { name: 'Pick shelf for shelfId' }).tap();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(4);
  await expectFits(page);
  await page.getByRole('option', { name: 'D4 · Empty shelf' }).tap();
  await expect(box(page, 'shelfId')).toHaveValue(/sh0004$/);
});

test('on a phone: a list item is dragged by its handle', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await pickOffer(page, 'book', IDS.bookFull, 'updateBook');
  const tags = field(page, 'tags').getByRole('textbox');
  await expect(tags.first()).toHaveValue('fantasy');
  const before = await tags.evaluateAll((all) => all.map((one) => (one as HTMLTextAreaElement).value));
  const handle = page.getByRole('button', { name: 'Move item 1 of tags', exact: true });
  await handle.scrollIntoViewIfNeeded();
  const from = (await handle.boundingBox())!;
  const to = (await page.getByRole('button', { name: `Move item ${before.length} of tags`, exact: true }).boundingBox())!;
  const [x, y, end] = [from.x + from.width / 2, from.y + from.height / 2, to.y + to.height / 2 + 5];
  const finger = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    finger.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x, y: at }] });
  await touch('touchStart', y);
  for (let step = 1; step <= 10; step++) {
    await touch('touchMove', y + ((end - y) * step) / 10);
    await page.waitForTimeout(20);
  }
  await touch('touchEnd');
  const after = [...before.slice(1), before[0]!];
  await expect.poll(() => tags.evaluateAll((all) => all.map((one) => (one as HTMLTextAreaElement).value))).toEqual(after);
  await page.waitForTimeout(800);
  await button(page, 'Send').tap();
  await expect.poll(() => sent(service, 'updateBook').length).toBe(1);
  expect(sent(service, 'updateBook')[0]).toMatchObject({ changes: { tags: after } });
});
