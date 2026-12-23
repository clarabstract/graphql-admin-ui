import { Temporal } from 'temporal-polyfill';
import type { FormValue } from './form-state.ts';

export type DateTimeValue = Extract<FormValue, { kind: 'date-time' }>;

const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const TIME = /^([0-9]{1,2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]{1,9}))?)?$/;
const WIRE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?(?:[Zz]|[+-][0-9]{2}:[0-9]{2})$/;

/** A date written as 2026-12-31, or null for one that doesn't exist or isn't written so. */
export function readDate(text: string): Temporal.PlainDate | null {
  const match = DATE.exec(text);
  if (!match || match[1] === '0000') return null;
  return orNull(() =>
    Temporal.PlainDate.from(
      { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) },
      { overflow: 'reject' },
    ),
  );
}

function readTime(text: string): Temporal.PlainTime | null {
  const match = TIME.exec(text);
  if (!match) return null;
  const fraction = (match[4] ?? '').padEnd(9, '0');
  return orNull(() =>
    Temporal.PlainTime.from(
      {
        hour: Number(match[1]),
        minute: Number(match[2]),
        second: Number(match[3] ?? 0),
        millisecond: Number(fraction.slice(0, 3)),
        microsecond: Number(fraction.slice(3, 6)),
        nanosecond: Number(fraction.slice(6, 9)),
      },
      { overflow: 'reject' },
    ),
  );
}

function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function possibleMoments(date: string, time: string, timeZone: string): Temporal.ZonedDateTime[] | null {
  const day = readDate(date);
  const clock = readTime(time);
  if (!day || !clock) return null;
  const local = day.toPlainDateTime(clock);
  const earlier = local.toZonedDateTime(timeZone, { disambiguation: 'earlier' });
  const later = local.toZonedDateTime(timeZone, { disambiguation: 'later' });
  if (!earlier.toPlainDateTime().equals(local)) return [];
  return earlier.epochNanoseconds === later.epochNanoseconds ? [earlier] : [earlier, later];
}

/**
 * The offsets a local time can have, the earlier moment first: none when
 * the clocks skip it, two when it happens twice. Null when the date or the
 * time can't be read.
 */
export function localTimeChoices(date: string, time: string, timeZone: string): readonly string[] | null {
  return possibleMoments(date, time, timeZone)?.map((moment) => moment.offset) ?? null;
}

/** A wire value in the given zone, or null when it isn't one. */
export function dateTimeFromWire(wire: string, timeZone: string): DateTimeValue | null {
  if (!WIRE.test(wire)) return null;
  const moment = orNull(() => Temporal.Instant.from(wire).toZonedDateTimeISO(timeZone));
  if (!moment) return null;
  return {
    kind: 'date-time',
    date: moment.toPlainDate().toString(),
    time: moment.toPlainTime().toString(),
    offset: moment.offset,
    asRead: wire,
  };
}

/**
 * The value after the person typed in it. An offset stays only where it
 * was a choice between two and still is one: the offset of a time that
 * happens once says nothing about which of two is meant.
 */
export function withDateAndTime(before: DateTimeValue | null, date: string, time: string, timeZone: string): DateTimeValue {
  const had = before && localTimeChoices(before.date, before.time, timeZone);
  const chosen = before && (!had || had.length === 2) ? before.offset : null;
  const choices = localTimeChoices(date, time, timeZone);
  const holds = chosen !== null && (!choices || (choices.length === 2 && choices.includes(chosen)));
  return { kind: 'date-time', date, time, offset: holds ? chosen : null, asRead: null };
}

export function dateTimeToWire(
  value: DateTimeValue,
  timeZone: string,
): { readonly wire: string } | { readonly problem: string } {
  if (value.asRead !== null) return { wire: value.asRead };
  if (value.date === '') return { problem: 'Add the date.' };
  if (!readDate(value.date)) return { problem: NOT_A_DATE };
  if (value.time === '') return { problem: 'Add the time.' };
  const moments = possibleMoments(value.date, value.time, timeZone);
  if (!moments) return { problem: 'This isn’t a time. Write it as 14:30, 14:30:05 or 14:30:05.123, with up to nine digits after the point.' };
  if (moments.length === 0) return { problem: 'This time doesn’t happen: the clocks skip it that day.' };
  const moment = moments.length === 1 ? moments[0] : moments.find((one) => one.offset === value.offset);
  if (!moment) return { problem: 'This time happens twice, because the clocks go back. Choose which one you mean.' };
  const instant = moment.toInstant();
  const year = instant.toZonedDateTimeISO('UTC').year;
  if (year < 1 || year > 9999) return { problem: 'This date is outside the years the service takes.' };
  // Before standard time an offset can have seconds, which the wire has no room for.
  return { wire: /^[+-]\d\d:\d\d$/.test(moment.offset) ? `${moment.toPlainDateTime().toString()}${moment.offset}` : instant.toString() };
}

export const NOT_A_DATE = 'This isn’t a date. Write one that exists, as year-month-day, such as 2026-12-31.';
