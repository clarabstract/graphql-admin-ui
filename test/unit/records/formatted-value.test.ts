import assert from 'node:assert/strict';
import { describe as suite, it } from 'node:test';
import { formattedValue } from '../../../src/records/formatted-value.ts';
import type { JsonValue, LabelFormat } from '../../../src/service/description.ts';

const written = (value: JsonValue, type: LabelFormat['type'], style: string, timeZone = 'America/Toronto', locale: string | undefined = 'en-US') =>
  formattedValue(value, { type, style }, timeZone, locale)?.replace(/\s/g, ' ');

const NEW_YEAR = '2027-01-01T03:04:05.123456Z';

suite('a value with a format', () => {
  it('is a date or a time in the time zone, and without the offset', () => {
    assert.equal(written(NEW_YEAR, 'date', '::yMMM'), 'Dec 2026');
    assert.equal(written(NEW_YEAR, 'date', '::yMMM', 'UTC'), 'Jan 2027');
    assert.equal(written(NEW_YEAR, 'date', 'medium'), 'Dec 31, 2026');
    assert.equal(written(NEW_YEAR, 'time', 'short'), '10:04 PM');
    assert.equal(written(NEW_YEAR, 'date', '::yMMMdjmmz'), 'Dec 31, 2026, 10:04 PM EST');
  });

  it('is in the language', () => {
    assert.equal(written(NEW_YEAR, 'date', '::yMMMM', 'UTC', 'fr-CA'), 'janvier 2027');
    assert.equal(written(NEW_YEAR, 'time', '::jmm', 'UTC', 'de-DE'), '3:04');
    assert.equal(written(NEW_YEAR, 'date', '::y', 'UTC', 'th-TH'), '2027');
  });

  it('is the same day everywhere when it has no time', () => {
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) assert.equal(written('2026-12-30', 'date', 'medium', zone), 'Dec 30, 2026');
  });

  it('is a number, sent as one or as text, with every digit', () => {
    assert.equal(written(1234.5, 'number', '::.00'), '1,234.50');
    assert.equal(written('12345678901234567890.12', 'number', '::.00'), '12,345,678,901,234,567,890.12');
    assert.equal(written('1234.5', 'number', '::currency/CAD'), 'CA$1,234.50');
    assert.equal(written(0, 'number', 'integer'), '0');
  });

  it('is null when the format cannot write it', () => {
    for (const value of [null, '', ' ', 'soon', 5, true, [], {}, '2026-02-30', '2026-03-01junk', '2026-03-01T00:30:00']) assert.equal(written(value, 'date', 'medium'), undefined, JSON.stringify(value));
    for (const value of [null, '', ' ', 'many', '0x10', true, [], {}]) assert.equal(written(value, 'number', 'integer'), undefined, JSON.stringify(value));
    assert.equal(written(NEW_YEAR, 'date', '::yw'), undefined);
    assert.equal(written(5, 'number', '::currency/X'), undefined);
  });
});
