import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dateTimeFromWire, dateTimeToWire, localTimeChoices, readDate, withDateAndTime } from '../../../src/forms/date-time.ts';

const ZONE = 'America/Vancouver';
const entered = (date: string, time: string, offset: string | null = null) =>
  ({ kind: 'date-time', date, time, offset, asRead: null }) as const;
const problem = (date: string, time: string, zone = ZONE) => {
  const sent = dateTimeToWire(entered(date, time), zone);
  return 'problem' in sent ? sent.problem : assert.fail(`sent ${sent.wire}`);
};

// In 2025 the clocks there go forward on 9 March at 02:00 and back on 2 November at 02:00.
describe('the offsets a local time can have', () => {
  it('is one on an ordinary day', () => {
    assert.deepEqual(localTimeChoices('2025-07-01', '12:00', ZONE), ['-07:00']);
    assert.deepEqual(localTimeChoices('2025-01-01', '12:00', ZONE), ['-08:00']);
  });
  it('is none for a time the clocks skip', () => {
    assert.deepEqual(localTimeChoices('2025-03-09', '02:00', ZONE), []);
    assert.deepEqual(localTimeChoices('2025-03-09', '02:59:59.999999999', ZONE), []);
    assert.deepEqual(localTimeChoices('2025-03-09', '03:00', ZONE), ['-07:00']);
    assert.deepEqual(localTimeChoices('2025-03-09', '01:59:59', ZONE), ['-08:00']);
  });
  it('is two for a time that happens twice, the earlier first', () => {
    assert.deepEqual(localTimeChoices('2025-11-02', '01:00', ZONE), ['-07:00', '-08:00']);
    assert.deepEqual(localTimeChoices('2025-11-02', '02:00', ZONE), ['-08:00']);
  });
  it('is null when the date or time can’t be read', () => {
    for (const [date, time] of [['2025-02-30', '12:00'], ['2025-01-01', '24:00'], ['', '12:00'], ['2025-01-01', '']]) {
      assert.equal(localTimeChoices(date!, time!, ZONE), null);
    }
  });
});

describe('a date and time from the service', () => {
  it('is in the browser’s zone, and goes back as it was read', () => {
    const wire = '2025-11-02T09:30:00.123456789Z';
    const value = dateTimeFromWire(wire, ZONE)!;
    assert.deepEqual(value, { kind: 'date-time', date: '2025-11-02', time: '01:30:00.123456789', offset: '-08:00', asRead: wire });
    assert.deepEqual(dateTimeToWire(value, ZONE), { wire });
  });
  it('keeps every digit when only the date is changed', () => {
    const value = dateTimeFromWire('2025-07-01T19:00:00.000000001Z', ZONE)!;
    assert.deepEqual(dateTimeToWire(withDateAndTime(value, '2025-01-01', value.time, ZONE), ZONE), {
      wire: '2025-01-01T12:00:00.000000001-08:00',
    });
  });
  it('is null when it isn’t one', () => {
    for (const wire of ['', '2025-07-01', '2025-07-01T19:00:00', '2025-13-01T00:00:00Z']) assert.equal(dateTimeFromWire(wire, ZONE), null);
  });
});

describe('sending what was typed', () => {
  it('has the offset of the zone then', () => {
    assert.deepEqual(dateTimeToWire(entered('2025-07-01', '9:05'), ZONE), { wire: '2025-07-01T09:05:00-07:00' });
    assert.deepEqual(dateTimeToWire(entered('2025-07-01', '09:05:06.5'), 'Asia/Kolkata'), { wire: '2025-07-01T09:05:06.5+05:30' });
  });
  it('asks which one is meant when the time happens twice', () => {
    assert.match(problem('2025-11-02', '01:30'), /twice/);
    assert.deepEqual(dateTimeToWire(entered('2025-11-02', '01:30', '-07:00'), ZONE), { wire: '2025-11-02T01:30:00-07:00' });
    assert.deepEqual(dateTimeToWire(entered('2025-11-02', '01:30', '-08:00'), ZONE), { wire: '2025-11-02T01:30:00-08:00' });
  });
  it('refuses a time that doesn’t happen, and says so', () => assert.match(problem('2025-03-09', '02:30'), /doesn’t happen/));
  it('refuses what isn’t a date or a time', () => {
    assert.match(problem('2025-02-29', '12:00'), /isn’t a date/);
    assert.match(problem('0000-01-01', '12:00'), /isn’t a date/);
    assert.match(problem('2025-01-01', '12'), /isn’t a time/);
    assert.match(problem('2025-01-01', '12:00:00.1234567890'), /isn’t a time/);
    assert.match(problem('', '12:00'), /date/);
    assert.match(problem('2025-01-01', ''), /time/);
  });
  it('sends UTC where the offset had seconds, and nothing outside the years there are', () => {
    const old = dateTimeToWire(entered('1800-01-01', '00:00'), ZONE);
    assert.deepEqual(old, { wire: '1800-01-01T08:12:28Z' });
    assert.match(problem('9999-12-31', '23:00'), /years/);
  });
});

describe('changing a date and time', () => {
  const twice = entered('2025-11-02', '01:30', '-08:00');
  it('keeps the offset chosen while it is still one of two, also while typing', () => {
    assert.equal(withDateAndTime(twice, '2025-11-02', '01:45', ZONE).offset, '-08:00');
    const halfway = withDateAndTime(twice, '2025-11-02', '01:4', ZONE);
    assert.equal(withDateAndTime(halfway, '2025-11-02', '01:45', ZONE).offset, '-08:00');
  });
  it('asks again when a time that was clear becomes one that happens twice', () => {
    const summer = dateTimeFromWire('2025-08-01T08:30:00Z', ZONE)!;
    const moved = withDateAndTime(summer, '2025-11-02', summer.time, ZONE);
    assert.equal(moved.offset, null);
    assert.ok('problem' in dateTimeToWire(moved, ZONE));
  });
  it('is no longer what was read', () => {
    const value = dateTimeFromWire('2025-08-01T08:30:00Z', ZONE)!;
    assert.equal(withDateAndTime(value, value.date, value.time, ZONE).asRead, null);
  });
});

describe('a date', () => {
  it('has to exist and be written year-month-day', () => {
    assert.ok(readDate('2024-02-29'));
    for (const date of ['2025-02-29', '2025-1-1', ' 2025-01-01', '01/02/2025', '2025-04-31']) assert.equal(readDate(date), null);
  });
});
