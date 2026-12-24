import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Browser } from '../../../src/session/browser.ts';
import { createUnsettled } from '../../../src/session/unsettled.ts';

test('where the browser can’t say what other tabs are sending, there may be something', async () => {
  const unsettled = createUnsettled({ locks: null } as unknown as Browser);
  assert.equal(unsettled.anyHere(), false);
  assert.equal(await unsettled.anyInOpenTabs(), true);
});
