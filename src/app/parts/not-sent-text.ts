import type { NotSentReason } from '../../calls/sending-with-sign-in.ts';

/**
 * Why a call wasn't sent, in the page's own words.
 * @spec(ui.everywhere.renewal-fails)
 */
export function notSentText(because: NotSentReason): string {
  switch (because) {
    case 'not-renewed':
      return 'This wasn’t sent, because your sign-in couldn’t be renewed.';
    case 'ended':
      return 'This wasn’t sent, because your sign-in has ended.';
    case 'left':
      return 'This wasn’t sent, because you had left the screen.';
  }
}
