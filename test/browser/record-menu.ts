import type { Locator, Page } from '@playwright/test';

/** Opens what a record in an answer offers, where that is behind a button: in a list, or for a link. */
export async function openOffers(page: Page, entity: string, id: string): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: `Operations on ${entity} ${id}`, exact: true }).first().click();
  return page.getByRole('menu').getByRole('menuitem');
}

export async function pickOffer(page: Page, entity: string, id: string, operation: string): Promise<void> {
  await (await openOffers(page, entity, id)).filter({ hasText: new RegExp(`^${operation}\\s*$`) }).click();
}
