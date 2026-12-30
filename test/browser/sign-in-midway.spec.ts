/** `everywhere.sign-in-ends-midway`: what comes back after signing in again, to whom, and what doesn't. */
import type { Page } from '@playwright/test';
import { IDS } from '../fake/domain/store.ts';
import type { FakeService } from '../fake/service.ts';
import { TENANTS } from '../fake/users.ts';
import type { FakeIssuer } from '../fake/issuer.ts';
import {
  answer, at, atIssuer, box, button, endSignInAt, expect, field, heading, mayHaveGoneThrough, notSent, passAMinute, refuseNext, signIn, signInAgain,
  signInButton, storageOf, test, tripsToSignIn,
} from './sign-in-support.ts';
import { pickOffer } from './record-menu.ts';

const TITLE = 'A Wizard of Earthsea';
const TYPED = 'Typed before the trip';
const updateBook = at('mutations/updateBook', `&record=${IDS.bookFull}`);

/** Fills the title in and sends it when the sign-in can't be renewed any more, and then signs in again. */
async function sendAtTheEnd(page: Page, service: FakeService, issuer: FakeIssuer): Promise<void> {
  await expect(box(page, 'title')).toHaveValue(TITLE);
  await box(page, 'title').fill(TYPED);
  await endSignInAt(page, service, issuer, 'updateBook');
  await button(page, 'Send').click();
  await signInAgain(page).click();
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test.describe('everywhere.sign-in-ends-midway: a mutation', () => {
  test('comes back once they sign in again, isn’t sent, and says so', async ({ page, service, issuer }) => {
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.accept();
    });
    await signIn(page, updateBook);
    await box(page, 'blurb').fill('Also typed');
    await sendAtTheEnd(page, service, issuer);
    await expect(notSent(page)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(TYPED);
    await expect(box(page, 'blurb')).toHaveValue('Also typed');
    await expect(page).toHaveURL(updateBook);
    expect(tripsToSignIn(issuer)).toHaveLength(2);
    expect(service.ranCount('updateBook')).toBe(0);
    await expect(mayHaveGoneThrough(page)).toHaveCount(0);
    // The trip isn't asked about.
    expect(dialogs).toEqual([]);
    await button(page, 'Send').click();
    await expect(page.getByText('It worked.')).toBeVisible();
    expect(service.data().books[0]!.title).toBe(TYPED);
  });

  test('the rest starts as the record is now', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    issuer.forgetSessions();
    await sendAtTheEnd(page, service, issuer);
    await expect(atIssuer(page)).toBeVisible();
    service.data().books[0]!.blurb = 'Changed by someone else';
    await atIssuer(page).click();
    await expect(notSent(page)).toBeVisible();
    await expect(box(page, 'blurb')).toHaveValue('Changed by someone else');
    await expect(box(page, 'title')).toHaveValue(TYPED);
  });

  test('an earlier try of unknown outcome is told of', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    await box(page, 'title').fill(TYPED);
    await passAMinute(page);
    issuer.endRefreshTokens();
    service.next('updateBook', { kind: 'drop', when: 'after' });
    refuseNext(service, 'updateBook');
    await button(page, 'Send').click();
    await signInAgain(page).click();
    await expect(mayHaveGoneThrough(page)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(TYPED);
    // The page's own tries don't start again.
    await passAMinute(page);
    await page.waitForTimeout(500);
    expect(service.ranCount('updateBook')).toBe(1);
    await button(page, 'Sign out').click();
    await expect(page.getByRole('dialog', { name: 'Sign out?' })).toBeVisible();
  });

  test('an unknown outcome is still told of when it ended in the changed form, and after a second time', async ({ page, service, issuer }) => {
    await signIn(page, at('mutations/createBook'));
    await box(page, 'title').fill('First');
    await box(page, 'shelfId').fill(IDS.shelfFiction);
    service.next('createBook', { kind: 'drop', when: 'after' });
    await button(page, 'Send').click();
    await button(page, 'Change it').click();
    for (const [index, title] of ['Second', 'Third'].entries()) {
      await box(page, 'title').fill(title);
      await endSignInAt(page, service, issuer, 'createBook');
      await button(page, 'Send').click();
      await signInAgain(page).click();
      await expect.poll(() => tripsToSignIn(issuer).length).toBe(index + 2);
      await expect(notSent(page).or(mayHaveGoneThrough(page)).first()).toBeVisible();
      await expect(mayHaveGoneThrough(page)).toBeVisible();
      await expect(page.getByText('twice')).toBeVisible();
      await expect(box(page, 'title')).toHaveValue(title);
    }
    expect(service.ranCount('createBook')).toBe(1);
  });

  test('a description refused by a 401 is the same', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    await expect(box(page, 'title')).toHaveValue(TITLE);
    await box(page, 'title').fill(TYPED);
    service.next('updateBook', { kind: 'error', code: 'FORBIDDEN', message: 'Not now.' });
    await endSignInAt(page, service, issuer, 'description.json');
    await button(page, 'Send').click();
    await signInAgain(page).click();
    await expect(notSent(page)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(TYPED);
    expect(service.ranCount('updateBook')).toBe(0);
  });

  test('reading the record refused: what was typed meanwhile is back', async ({ page, service, issuer }) => {
    await signIn(page);
    const read = service.next('book', { kind: 'hold', then: { kind: 'error', code: 'UNAUTHENTICATED' } });
    await page.getByRole('main').getByRole('link', { name: 'updateBook', exact: true }).click();
    await field(page, 'id').getByRole('textbox').fill(IDS.bookFull);
    await field(page, 'id').getByRole('textbox').blur();
    await read.reached;
    await box(page, 'title').fill(TYPED);
    await passAMinute(page);
    issuer.endRefreshTokens();
    read.release();
    await signInAgain(page).click();
    await expect(notSent(page)).toBeVisible();
    await expect(field(page, 'id').getByRole('textbox')).toHaveValue(IDS.bookFull);
    await expect(box(page, 'title')).toHaveValue(TYPED);
    await expect(box(page, 'blurb')).toHaveValue('A boy learns the names of things.');
  });

  test('one that may not be repeated isn’t sent either', async ({ page, service, issuer }) => {
    await signIn(page, at('mutations/createBook'));
    await box(page, 'title').fill(TYPED);
    await box(page, 'shelfId').fill(IDS.shelfFiction);
    await endSignInAt(page, service, issuer, 'createBook');
    await button(page, 'Send').click();
    await signInAgain(page).click();
    await expect(notSent(page)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(TYPED);
    await expect(box(page, 'shelfId')).toHaveValue(IDS.shelfFiction);
    expect(service.ranCount('createBook')).toBe(0);
  });

  test('a list put together again asks to be checked', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    const tags = field(page, 'tags');
    await expect(tags.getByRole('textbox')).toHaveCount(2);
    await tags.getByRole('button', { name: /^Add/ }).click();
    await tags.getByRole('textbox').last().fill('added');
    issuer.forgetSessions();
    await sendAtTheEnd(page, service, issuer);
    await expect(atIssuer(page)).toBeVisible();
    service.data().books[0]!.tags = ['only one now'];
    await atIssuer(page).click();
    await expect(page.getByText('Check these lists.')).toBeVisible();
    await expect(page.getByText('An item of this list isn’t as before')).toBeVisible();
    await expect(tags.getByRole('textbox').first()).toHaveValue('only one now');
    await expect(tags.getByRole('textbox').last()).toHaveValue('added');
  });

  test('what no longer fits the service is named', async ({ page, service, issuer }) => {
    await signIn(page, at('mutations/chargeFine', `&record=${IDS.bookFull}`));
    await expect(heading(page, 'chargeFine')).toBeVisible();
    await field(page, 'amount').getByRole('spinbutton').fill('5.00');
    await box(page, 'currency').fill('CAD');
    await box(page, 'note').fill('Lost for a week');
    issuer.forgetSessions();
    await endSignInAt(page, service, issuer, 'chargeFine');
    await button(page, 'Send').click();
    await signInAgain(page).click();
    await expect(atIssuer(page)).toBeVisible();
    service.change({ operation: 'chargeFine', removeArgument: 'note' });
    await atIssuer(page).click();
    await expect(notSent(page)).toBeVisible();
    await expect(page.getByText('Not all that you had entered could be put back')).toBeVisible();
    await expect(page.getByText('The service doesn’t take note any more.')).toBeVisible();
    await expect(box(page, 'currency')).toHaveValue('CAD');
  });
});

test.describe('everywhere.sign-in-ends-midway: a query', () => {
  test('runs again with what was entered', async ({ page, service, issuer }) => {
    await signIn(page, at('queries/books'));
    await expect(answer(page)).toContainText('Earthsea');
    await box(page, 'titleContains').fill('Kindred');
    await endSignInAt(page, service, issuer, 'books');
    await button(page, 'Run').click();
    await signInAgain(page).click();
    await expect(answer(page)).toContainText('Kindred');
    await expect(answer(page)).not.toContainText('Earthsea');
    await expect(box(page, 'titleContains')).toHaveValue('Kindred');
    await expect(notSent(page)).toHaveCount(0);
  });

  test('one that asks for more starts from the first page', async ({ page, service, issuer }) => {
    await signIn(page, at('queries/books'));
    await expect(answer(page)).toContainText(IDS.bookFull);
    await endSignInAt(page, service, issuer, 'books');
    await button(page, 'Load more').click();
    await expect(answer(page)).toContainText(IDS.bookFull);
    await signInAgain(page).click();
    await expect.poll(() => service.ranCount('books')).toBe(2);
    await expect(answer(page)).toContainText(IDS.bookFull);
    await expect(answer(page)).not.toContainText('Volume 15');
  });
});

test.describe('everywhere.sign-in-ends-midway: to whom it comes back', () => {
  test('dropped for another person', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    issuer.forgetSessions();
    await sendAtTheEnd(page, service, issuer);
    await expect(atIssuer(page)).toBeVisible();
    await atIssuer(page, 'roamer').click();
    await expect(box(page, 'title')).toHaveValue(TITLE);
    await expect(notSent(page)).toHaveCount(0);
    expect(await storageOf(page)).not.toContain('brought-back');
  });

  test('only once the service has accepted the new token', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    issuer.forgetSessions();
    await sendAtTheEnd(page, service, issuer);
    await expect(atIssuer(page)).toBeVisible();
    const described = service.next('description.json', { kind: 'hold', then: { kind: 'error', code: 'UNAUTHENTICATED' } });
    await atIssuer(page).click();
    await described.reached;
    expect(await page.locator('body').innerText()).not.toContain(TYPED);
    await expect(page.getByRole('textbox')).toHaveCount(0);
    described.release();
    await expect(signInButton(page)).toBeVisible();
    await signInButton(page).click();
    await atIssuer(page).click();
    await expect(notSent(page)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(TYPED);
  });

  test('still there after a sign-in that failed on the way', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    issuer.knobs.token = 'fail';
    await sendAtTheEnd(page, service, issuer);
    await expect(signInButton(page)).toBeVisible();
    issuer.knobs.token = 'ok';
    await signInButton(page).click();
    await atIssuer(page).click();
    await expect(notSent(page)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(TYPED);
  });

  test('not to a page opened in that tab without having signed in', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    issuer.forgetSessions();
    await sendAtTheEnd(page, service, issuer);
    await expect(atIssuer(page)).toBeVisible();
    await page.goto(updateBook);
    await atIssuer(page).click();
    await expect(box(page, 'title')).toHaveValue(TITLE);
    await expect(notSent(page)).toHaveCount(0);
  });

  test('not after 15 minutes', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    issuer.forgetSessions();
    await sendAtTheEnd(page, service, issuer);
    await expect(atIssuer(page)).toBeVisible();
    await page.clock.fastForward(15 * 60_000 + 1000);
    await atIssuer(page).click();
    await expect(box(page, 'title')).toHaveValue(TITLE);
    await expect(notSent(page)).toHaveCount(0);
  });

  test('still after 14', async ({ page, service, issuer }) => {
    await signIn(page, updateBook);
    issuer.forgetSessions();
    await sendAtTheEnd(page, service, issuer);
    await expect(atIssuer(page)).toBeVisible();
    await page.clock.fastForward(14 * 60_000);
    await atIssuer(page).click();
    await expect(box(page, 'title')).toHaveValue(TYPED);
  });
});

test.describe('everywhere.sign-in-ends-midway: with a pasted token', () => {
  test.use({ serviceOptions: { tokenByHand: true, app: false } });

  async function paste(page: Page, token: string): Promise<void> {
    await page.getByLabel('Token', { exact: true }).fill(token);
    await button(page, 'Use this token').click();
  }

  async function endWhileSending(page: Page, service: FakeService): Promise<void> {
    await expect(box(page, 'title')).toHaveValue(TITLE);
    await box(page, 'title').fill(TYPED);
    refuseNext(service, 'updateBook');
    await button(page, 'Send').click();
    await signInAgain(page).click();
  }

  test('comes back to the same person', async ({ page, service }) => {
    await page.goto(updateBook);
    await paste(page, await service.tokenFor('librarian'));
    await endWhileSending(page, service);
    await paste(page, await service.tokenFor('librarian'));
    await expect(notSent(page)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(TYPED);
  });

  for (const [name, claims] of [['another subject', { sub: 'auth0|someone-else' }], ['no subject that can be read', { sub: undefined }]] as const) {
    test(`dropped for ${name}`, async ({ page, service }) => {
      await page.goto(updateBook);
      await paste(page, await service.tokenFor('librarian'));
      await endWhileSending(page, service);
      await paste(page, await service.tokenFor('librarian', claims));
      await expect(box(page, 'title')).toHaveValue(TITLE);
      await expect(notSent(page)).toHaveCount(0);
    });
  }

  test('dropped in another tenant', async ({ page, service }) => {
    await page.goto(at('mutations/createBook', '', TENANTS.annex));
    await paste(page, await service.tokenFor('librarian'));
    await expect(heading(page, 'createBook')).toBeVisible();
    await button(page, 'Change tenant').click();
    await page.getByRole('link', { name: TENANTS.main }).click();
    await page.getByRole('main').getByRole('link', { name: 'createBook', exact: true }).click();
    await box(page, 'title').fill(TYPED);
    await box(page, 'shelfId').fill(IDS.shelfFiction);
    refuseNext(service, 'createBook');
    await button(page, 'Send').click();
    await signInAgain(page).click();
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(at('mutations/createBook', '', TENANTS.annex));
    await paste(page, await service.tokenFor('librarian'));
    await expect(heading(page, 'createBook')).toBeVisible();
    await expect(box(page, 'title')).toHaveValue('');
    await expect(notSent(page)).toHaveCount(0);
  });

  test('not put in the form of another record they went back to', async ({ page, service }) => {
    await page.goto(at('queries/books'));
    await paste(page, await service.tokenFor('librarian'));
    const act = async (id: string) => {
      await pickOffer(page, 'book', id, 'updateBook');
      await expect(heading(page, 'updateBook')).toBeVisible();
    };
    await act(IDS.bookLent);
    await expect(box(page, 'title')).toHaveValue('Kindred');
    await page.getByRole('link', { name: 'library', exact: true }).click();
    await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
    await act(IDS.bookFull);
    await endWhileSending(page, service);
    await page.goBack();
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(at('mutations/updateBook', `&record=${IDS.bookLent}`));
    await paste(page, await service.tokenFor('librarian'));
    await expect(heading(page, 'updateBook')).toBeVisible();
    await expect(box(page, 'title')).toHaveValue('Kindred');
    await expect(notSent(page)).toHaveCount(0);
  });
});
