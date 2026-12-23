import { freshIdempotencyKey } from '../../calls/idempotency-key.ts';

/** An ID that means something only in this page's memory. */
export const freshId = (): string => freshIdempotencyKey();
