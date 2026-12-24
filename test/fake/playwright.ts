/** Playwright tests with a fresh fake service and issuer each. */
import { test as base, type Page } from '@playwright/test';
import { startFakeIssuer, type FakeIssuer } from './issuer.ts';
import { startFakeService, type FakeService, type FakeServiceOptions } from './service.ts';
import type { UserName } from './users.ts';

export interface Fixtures {
  /** Set with `test.use({ serviceOptions: { tokenByHand: true } })`. */
  serviceOptions: Omit<FakeServiceOptions, 'issuer' | 'port'>;
  issuer: FakeIssuer;
  service: FakeService;
}

// Points the tests at another build than `dist/page`.
const pageDir = process.env['ADMIN_PAGE_DIR'];

export const test = base.extend<Fixtures>({
  serviceOptions: [{}, { option: true }],
  issuer: async ({}, provide) => {
    const issuer = await startFakeIssuer();
    await provide(issuer);
    await issuer.close();
  },
  service: async ({ issuer, serviceOptions }, provide) => {
    const service = await startFakeService({ ...(pageDir ? { pageDir } : {}), ...serviceOptions, issuer });
    await provide(service);
    await service.close();
  },
  baseURL: async ({ service }, provide) => {
    await provide(service.origin);
  },
});

export { expect } from '@playwright/test';

/**
 * Opens `address` and signs in as `user` at the issuer's login page, ending
 * back on the page. For a service with a sign-in app, where the page goes to
 * the issuer by itself.
 */
export async function signInAs(page: Page, user: UserName, address = '/admin/'): Promise<void> {
  await page.context().clearCookies({ name: /^fake_issuer_/ });
  await page.goto(address);
  await page.locator(`button[name="user"][value="${user}"]`).click();
  await page.waitForURL(
    (url) => url.pathname.startsWith('/admin') && !url.searchParams.has('code') && !url.searchParams.has('state'),
  );
}
