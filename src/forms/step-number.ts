const PLAIN = /^([+-]?)([0-9]+)(?:\.([0-9]+))?$/;
const INT_MIN = -(2n ** 31n);
const INT_MAX = 2n ** 31n - 1n;

/**
 * The number one higher or lower, exact however long it is, its decimals
 * kept. Null when there is no such step: the text isn't a plain number, or
 * an `Int` can't go further.
 */
export function stepNumber(text: string, by: 1 | -1, typeName: string): string | null {
  const match = PLAIN.exec(text === '' ? '0' : text);
  if (!match || (typeName === 'Int' && match[3] !== undefined)) return null;
  const fraction = match[3] ?? '';
  const one = 10n ** BigInt(fraction.length);
  const magnitude = BigInt(match[2]! + fraction);
  const next = (match[1] === '-' ? -magnitude : magnitude) + BigInt(by) * one;
  if (typeName === 'Int' && (next < INT_MIN || next > INT_MAX)) return null;
  const digits = (next < 0n ? -next : next).toString().padStart(fraction.length + 1, '0');
  const whole = digits.slice(0, digits.length - fraction.length);
  return `${next < 0n ? '-' : ''}${whole}${fraction ? `.${digits.slice(whole.length)}` : ''}`;
}
