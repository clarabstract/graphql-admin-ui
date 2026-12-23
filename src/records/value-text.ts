import { Temporal } from 'temporal-polyfill';
import type { AdminDescription, JsonValue } from '../service/description.ts';
import { member } from '../calls/json.ts';
import { objectType, typeNameOf } from './description-index.ts';

/** How a value reads. The page words the three that hold nothing. */
export type ValueText =
  | { readonly is: 'text'; readonly text: string }
  | { readonly is: 'no-value' }
  | { readonly is: 'empty-text' }
  | { readonly is: 'empty-list' };

/**
 * How one value reads wherever it shows. `typeName` is the name of its
 * type without lists. An object or a list, which an answer shows as fields
 * and items, reads as its values one after the other, for a label.
 */
export function valueText(
  value: JsonValue | undefined,
  typeName: string,
  description: AdminDescription,
  timeZone: string,
  locale: string | undefined,
): ValueText {
  if (value === null || value === undefined) return { is: 'no-value' };
  if (value === '') return { is: 'empty-text' };
  if (typeof value === 'string') {
    return {
      is: 'text',
      text:
        typeName === 'DateTime' ? dateTimeText(value, timeZone, locale) : value,
    };
  }
  if (typeof value !== 'object') {
    return { is: 'text', text: String(value) };
  }
  const textsOf = (all: readonly ValueText[]) =>
    all.flatMap((one) => (one.is === 'text' ? [one.text] : []));
  if (Array.isArray(value)) {
    if (value.length === 0) return { is: 'empty-list' };
    const texts = textsOf(
      value.map((item: JsonValue) =>
        valueText(item, typeName, description, timeZone, locale),
      ),
    );
    return texts.length > 0
      ? { is: 'text', text: texts.join(', ') }
      : { is: 'no-value' };
  }
  const texts = textsOf(
    (objectType(description, typeName)?.fields ?? []).map((field) =>
      valueText(
        member(value, field.name),
        typeNameOf(field.type),
        description,
        timeZone,
        locale,
      ),
    ),
  );
  return texts.length > 0
    ? { is: 'text', text: texts.join(' ') }
    : { is: 'no-value' };
}

const DATE_TIME = /^(.+[Tt ]\d\d:\d\d:[0-5]\d)(?:\.(\d+))?([Zz]|[+-]\d\d:\d\d)$/;

const formats = new Map<string, Intl.DateTimeFormat>();

/**
 * The instant in the time zone, with every digit of a second that was sent
 * and the zone's offset at that moment. Anything that doesn't read as an
 * instant stays as sent.
 */
function dateTimeText(
  sent: string,
  timeZone: string,
  locale: string | undefined,
): string {
  const [, upToSeconds, fraction, offset] = DATE_TIME.exec(sent) ?? [];
  if (upToSeconds === undefined || offset === undefined) return sent;
  let local: Temporal.ZonedDateTime;
  try {
    local = Temporal.Instant.from(
      upToSeconds + offset,
    ).toZonedDateTimeISO(timeZone);
  } catch {
    return sent;
  }
  const key = JSON.stringify([locale, timeZone]);
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formats.set(key, format);
  }
  const text = format
    .formatToParts(local.epochMilliseconds)
    .map((part) =>
      part.type === 'second' && fraction !== undefined
        ? `${part.value}.${fraction}`
        : part.value,
    )
    .join('');
  return `${text} ${local.offset}`;
}
