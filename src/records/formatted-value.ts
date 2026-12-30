import { IntlMessageFormat } from 'intl-messageformat';
import { Temporal } from 'temporal-polyfill';
import type { JsonValue, LabelFormat } from '../service/description.ts';

const messages = new Map<string, IntlMessageFormat>();

/**
 * A value as the format in a label writes it, or null when it can't be: it
 * isn't the date, time or number the format is for, or this browser can't
 * read the format. A date-time is in the time zone. A date has none, so it
 * is the same day everywhere.
 */
export function formattedValue(
  value: JsonValue,
  { type, style }: LabelFormat,
  timeZone: string,
  locale: string | undefined,
): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const isDay = type !== 'number' && /^\d{4}-\d\d-\d\d$/.test(String(value));
  const read = type === 'number' ? numberIn(value) : instantIn(value);
  if (read === null) return null;
  const zone = isDay ? 'UTC' : timeZone;
  try {
    const key = JSON.stringify([type, style, zone, locale]);
    let message = messages.get(key);
    if (!message) {
      message = messageFor(`{value, ${type}, ${style}}`, zone, locale);
      messages.set(key, message);
    }
    return String(message.format({ value: read }));
  } catch {
    return null;
  }
}

/** Digits stay text when they are sent as text, so that none are lost. */
function numberIn(value: string | number): string | number | null {
  return /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(String(value)) ? value : null;
}

/** A day, or an instant with its offset. Anything else, or a day no month has, isn't guessed at. */
function instantIn(value: string | number): Date | null {
  const sent = String(value);
  try {
    const instant = /^\d{4}-\d\d-\d\d$/.test(sent)
      ? Temporal.PlainDate.from(sent).toZonedDateTime('UTC').toInstant()
      : Temporal.Instant.from(sent);
    return new Date(instant.epochMilliseconds);
  } catch {
    return null;
  }
}

function messageFor(
  message: string,
  timeZone: string,
  locale: string | undefined,
): IntlMessageFormat {
  const numbers = { numberingSystem: 'latn' } as const;
  // A message has one value, so it needs one formatter, made the first time.
  let ofNumber: Intl.NumberFormat | undefined;
  let ofDate: Intl.DateTimeFormat | undefined;
  return new IntlMessageFormat(message, locale, undefined, {
    formatters: {
      getNumberFormat: (locales, options) =>
        (ofNumber ??= new Intl.NumberFormat(locales, {
          ...numbers,
          // FormatJS's types lag behind on `trailingZeroDisplay`.
          ...(options as Intl.NumberFormatOptions),
        })),
      getDateTimeFormat: (locales, options) =>
        (ofDate ??= new Intl.DateTimeFormat(locales, {
          ...numbers,
          calendar: 'gregory',
          ...options,
          timeZone,
        })),
      getPluralRules: (locales, options) =>
        new Intl.PluralRules(locales, options),
    },
  });
}
