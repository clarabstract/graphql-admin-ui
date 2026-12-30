/** A double click that starts on one screen and ends on the next. */
import { at, expect, field, heading, IDS, signInAs, test } from './query-helpers.ts';
import { openOffers } from './record-menu.ts';

for (const [operation, name] of [['updateBook', 'Pick book for id'], ['chargeFine', 'Raise amount']] as const) {
  test(`a double click on ${operation} in a record’s menu does nothing to what comes under it`, async ({ page, service }) => {
    await signInAs(page, 'librarian', at(`mutations/${operation}`, `&record=${IDS.bookFull}`));
    const under = page.getByRole('button', { name });
    // Its label moves what is below it.
    await expect(field(page, 'id')).toContainText('A Wizard of Earthsea');
    const there = (await under.boundingBox())!;
    const [x, y] = [there.x + there.width / 2, there.y + there.height / 2];
    await page.goto(at('queries/books'));
    await page.getByRole('group', { name: 'Show items as' }).getByRole('button', { name: 'Table' }).click();
    const item = (await openOffers(page, 'book', IDS.bookFull)).filter({ hasText: operation });
    // Put the item where the next screen has that control.
    await item.evaluate((element, [left, top]) => {
      const { style } = element as HTMLElement;
      style.position = 'fixed';
      // The menu is put back in its place now and then, which a style of its own can't be undone by.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('.popup-place { transform: none !important; }');
      document.adoptedStyleSheets.push(sheet);
      style.left = `${left! - 20}px`;
      style.top = `${top! - 10}px`;
    }, [x, y]);
    const ran = service.ranCount('books');
    await page.mouse.click(x, y);
    await expect(heading(page, operation)).toBeVisible();
    // While the record is read, a line about it pushes the control down. The next click still has to be part of the first.
    await expect
      .poll(() => page.evaluate(([left, top]) => document.elementFromPoint(left!, top!)?.closest('button')?.getAttribute('aria-label'), [x, y]), {
        intervals: [20],
        timeout: 400,
      })
      .toBe(name);
    await page.mouse.click(x, y);
    await page.waitForTimeout(400);
    await expect(page.getByRole('listbox')).toHaveCount(0);
    expect(service.ranCount('books')).toBe(ran);
    if (operation === 'chargeFine') await expect(page.getByRole('spinbutton', { name: 'amount' })).toHaveValue('');
    // After a moment it works again.
    await page.waitForTimeout(800);
    await page.mouse.click(x, y);
    if (operation === 'updateBook') await expect(page.getByRole('listbox')).toBeVisible();
    else await expect(page.getByRole('spinbutton', { name: 'amount' })).not.toHaveValue('');
  });
}
