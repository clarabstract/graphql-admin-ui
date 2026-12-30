import { expect, type Locator, type Page } from '@playwright/test';

/** What a record in an answer offers. In a table and for a link it is behind a button, which this opens. */
export async function openOffers(page: Page, entity: string, id: string): Promise<Locator> {
  const name = `Operations on ${entity} ${id}`;
  const inline = page.getByRole('main').getByRole('group', { name, exact: true });
  const behind = page.getByRole('main').getByRole('button', { name, exact: true });
  await expect(inline.or(behind).first()).toBeVisible();
  if ((await inline.count()) > 0) return inline.first().getByRole('button');
  await behind.first().click();
  return page.getByRole('menu').getByRole('menuitem');
}

export async function pickOffer(page: Page, entity: string, id: string, operation: string): Promise<void> {
  await (await openOffers(page, entity, id)).filter({ hasText: new RegExp(`^${operation}\\s*$`) }).click();
}
