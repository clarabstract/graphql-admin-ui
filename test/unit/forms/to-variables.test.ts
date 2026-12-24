import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AdminInputField } from '../../../src/service/description.ts';
import type { FormContext, FormEntry, FormState, FormValue } from '../../../src/forms/form-state.ts';
import { startForm } from '../../../src/forms/start-form.ts';
import { toVariables } from '../../../src/forms/to-variables.ts';
import { BOOK, contextOf, input, text, typed, withEntry } from './library-service.ts';

const value = (given: FormValue): FormEntry => ({ is: 'value', by: 'person', value: given });
const sent = (context: FormContext, form: FormState) => {
  const result = toVariables(context, form);
  return 'variables' in result ? result.variables : assert.fail(JSON.stringify(result.problems));
};
const problems = (context: FormContext, form: FormState) => {
  const result = toVariables(context, form);
  return 'problems' in result ? result.problems : assert.fail(`sent ${JSON.stringify(result.variables)}`);
};
const one = (field: AdminInputField, entry: FormEntry) => ({ context: contextOf([field]), form: { [field.name]: entry } });
const sendsOne = (type: string, entry: FormEntry) => {
  const { context, form } = one(input('a', type), entry);
  return sent(context, form)['a'];
};
const refusesOne = (type: string, entry: FormEntry) => {
  const { context, form } = one(input('a', type), entry);
  const found = problems(context, form);
  assert.deepEqual(found.map((problem) => problem.path), [['a']]);
  return found[0]!.message;
};

describe('what is sent', () => {
  it('tells left out, no value and an empty text apart', () => {
    const context = contextOf([input('a', 'String'), input('b', 'String'), input('c', 'String')]);
    assert.deepEqual(sent(context, { a: { is: 'left-out', by: 'nobody' }, b: { is: 'null', by: 'person' }, c: typed('') }), { b: null, c: '' });
  });
  it('is an empty text where a needed one was given on purpose', () => assert.equal(sendsOne('String!', typed('')), ''));
  it('is nothing for one left at its default', () => {
    const context = contextOf([input('a', 'Int!', { default: 3 })]);
    assert.deepEqual(sent(context, startForm(context)), {});
  });
  it('keeps a text as typed, line breaks and spaces too', () => assert.equal(sendsOne('String!', typed(' a\r\n\tb ')), ' a\r\n\tb '));
  it('has numbers as numbers and a Decimal digit for digit', () => {
    assert.equal(sendsOne('Int!', typed('-12')), -12);
    assert.equal(sendsOne('Float!', typed('0.1')), 0.1);
    assert.equal(sendsOne('Float!', typed('9007199254740993')), 9007199254740992);
    assert.equal(sendsOne('Float!', typed('1e+21')), 1e21);
    const long = '-00123456789012345678901234567890.12345678901234567890000';
    assert.equal(sendsOne('Decimal!', typed(long)), long);
  });
  it('has an ID without the white space around it', () => assert.equal(sendsOne('ID!', typed(`\t${BOOK} `)), BOOK));
  it('has yes and no, an enum by name and a date', () => {
    assert.equal(sendsOne('Boolean!', value({ kind: 'boolean', value: false })), false);
    assert.equal(sendsOne('Genre', value({ kind: 'enum', name: 'POETRY' })), 'POETRY');
    assert.equal(sendsOne('Date', typed('2024-02-29')), '2024-02-29');
  });
  it('has lists in order and objects nested', () => {
    const context = contextOf([input('list', '[MoneyInput]!'), input('ids', '[[Int!]!]')]);
    const money = (amount: string) => value({ kind: 'object', fields: { amount: typed(amount), currency: typed('CAD') } });
    const form = {
      list: value({ kind: 'list', items: [{ key: 'n1', entry: money('2.0') }, { key: 'r0', entry: { is: 'null', by: 'record' } }] }),
      ids: value({ kind: 'list', items: [{ key: 'n0', entry: value({ kind: 'list', items: [{ key: 'n0', entry: typed('7') }] }) }] }),
    };
    assert.deepEqual(sent(context, form), { list: [{ amount: '2.0', currency: 'CAD' }, null], ids: [[7]] });
  });
  it('doesn’t need the key the page adds itself, but a query’s own', () => {
    const args = [input('idempotencyKey', 'String!')];
    assert.deepEqual(sent(contextOf(args), {}), {});
    assert.deepEqual(problems(contextOf(args, { kind: 'query' }), {}).map(({ path }) => path), [['idempotencyKey']]);
  });
});

describe('what isn’t sent', () => {
  it('is a needed value not given, said at its own control', () => {
    const context = contextOf([input('a', 'String!'), input('ref', 'BookRef!')]);
    assert.deepEqual(problems(context, startForm(context)), [
      { path: ['a'], message: 'This is required.' },
      { path: ['ref', 'id'], message: 'This is required.' },
    ]);
  });
  it('says what else can be done with an optional one', () => assert.match(refusesOne('Int', { is: 'blank', by: 'person' }), /leave it out/));
  it('is a number that isn’t one, or is out of range', () => {
    assert.match(refusesOne('Int!', typed('1.5')), /whole number/);
    assert.match(refusesOne('Int', typed('2147483648')), /higher than 2147483647/);
    assert.match(refusesOne('Int!', typed('99999999999999999999999')), /higher/);
    assert.match(refusesOne('Decimal', typed('1e5')), /digits and a point/);
    assert.match(refusesOne('Decimal!', typed('1,5')), /digits and a point/);
    assert.match(refusesOne('Float!', typed('1e999')), /too large/);
    assert.match(refusesOne('Float!', typed('.')), /isn’t a number/);
  });
  it('is a date that doesn’t exist, a wrong ID or a character that can’t be stored', () => {
    assert.match(refusesOne('Date!', typed('2025-02-29')), /exists/);
    assert.match(refusesOne('ID', typed('8'.repeat(26))), /isn’t an ID/);
    assert.match(refusesOne('String', typed('a\u0000b')), /U\+0000/);
  });
  it('is an enum value that is no choice, or null where a value is needed', () => {
    assert.match(refusesOne('Genre', value({ kind: 'enum', name: 'ESSAY' })), /choices/);
    assert.match(refusesOne('String!', { is: 'null', by: 'person' }), /needs a value/);
  });
  it('is said at an item by its key, whatever its place', () => {
    const context = contextOf([input('list', '[MoneyInput!]')]);
    const item = (key: string, amount: string) => ({ key, entry: value({ kind: 'object', fields: { amount: typed(amount), currency: typed('') } }) });
    const form = { list: value({ kind: 'list', items: [item('n4', '1'), item('r0', 'x')] }) };
    assert.deepEqual(problems(context, form).map(({ path }) => path), [['list', 'r0', 'amount']]);
  });
  it('has every problem at once, whoever found it', () => {
    const context = contextOf([input('a', 'Int'), input('b', 'ID'), input('c', 'Date'), input('d', 'String!')]);
    const found = problems(context, { a: typed('3000000000'), b: typed('x'), c: typed('x'), d: typed('') });
    assert.deepEqual(found.map(({ path }) => path[0]).sort(), ['a', 'b', 'c']);
  });
  it('is an object that takes exactly one field with none, two or no value', () => {
    const context = contextOf([input('at', 'Shelf!')]);
    const start = startForm(context);
    assert.match(problems(context, start)[0]!.message, /exactly one of these: room, number/);
    const room = withEntry(start, ['at', 'room'], typed('B'));
    assert.deepEqual(sent(context, room), { at: { room: 'B' } });
    assert.match(problems(context, withEntry(room, ['at', 'number'], typed('1')))[0]!.message, /exactly one/);
    assert.deepEqual(problems(context, withEntry(start, ['at', 'room'], { is: 'null', by: 'person' })).map(({ path }) => path), [['at', 'room']]);
    const far = problems(context, withEntry(start, ['at', 'number'], typed('3000000000')));
    assert.deepEqual(far, [{ path: ['at', 'number'], message: 'This can’t be higher than 2147483647.' }]);
  });
  it('is what a rule of the service’s own schema refuses', () => {
    const base = contextOf([input('a', 'String!'), input('tags', '[String!]')]);
    const argumentsSchema = {
      type: 'object',
      properties: {
        a: { type: 'string', minLength: 2, pattern: '^x' },
        tags: { anyOf: [{ type: 'array', items: { type: 'string' }, maxItems: 1 }, { type: 'null' }] },
      },
      required: ['a'],
      additionalProperties: false,
    };
    const context = { ...base, operation: { ...base.operation, argumentsSchema } };
    const tags = value({ kind: 'list', items: ['a', 'b'].map((one) => ({ key: `n${one}`, entry: value(text(one)) })) });
    assert.deepEqual(problems(context, { a: typed('x'), tags }), [
      { path: ['a'], message: 'This needs at least 2 characters.' },
      { path: ['tags'], message: 'This can have at most 1 item.' },
    ]);
  });
  it('is an argument the schema doesn’t have', () => {
    const base = contextOf([input('a', 'String')]);
    const context = { ...base, operation: { ...base.operation, argumentsSchema: { type: 'object', properties: {}, additionalProperties: false } } };
    assert.deepEqual(problems(context, { a: typed('') }).map(({ path }) => path), [['a']]);
  });
});
