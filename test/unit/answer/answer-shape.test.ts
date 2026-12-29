import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canBeTable, errorPath, fieldPath, itemPath, rootPath } from '../../../src/app/answer/list-path.ts';
import { holdsRecord, shapeFields } from '../../../src/app/answer/shape-fields.ts';
import { typeWords } from '../../../src/app/answer/type-words.ts';
import type { ObjectShape, ResponseShape } from '../../../src/service/description.ts';
import { describe } from '../../fake/domain/describe.ts';
import { LIBRARY } from '../../fake/domain/model.ts';
import { ADMIN_SCOPE, READ_SCOPE, WRITE_SCOPE } from '../../fake/users.ts';

const description = describe(LIBRARY, { tenantId: 't', tenants: ['t'], roles: ['LIBRARIAN'], scopes: [READ_SCOPE, WRITE_SCOPE, ADMIN_SCOPE] });
const shapeOf = (name: string) => description.operations.find((one) => one.name === name)!.responseShape;
const itemOf = (shape: ResponseShape) => (shape as Extract<ResponseShape, { kind: 'list' }>).item as ObjectShape;

test('a type is said without punctuation', () => {
  assert.equal(typeWords('Book!'), 'Book');
  assert.equal(typeWords('[Book!]!'), 'list of Book');
  assert.equal(typeWords('[[Int]!]'), 'list of list of Int');
});

test('a list path names the list and not the item it is in', () => {
  const report = rootPath({ kind: 'query', name: 'shelfReport' });
  assert.equal(fieldPath(itemPath(report), 'books'), 'query:shelfReport[].books');
  assert.notEqual(rootPath({ kind: 'mutation', name: 'shelfReport' }), report);
  assert.notEqual(fieldPath(errorPath('e', 'One'), 'books'), fieldPath(errorPath('e', 'Two'), 'books'));
});

test('a list is a table only when its items have fields', () => {
  const list = (item: ResponseShape) => canBeTable({ kind: 'list', nullable: false, item });
  assert.equal(list({ kind: 'link', type: 'Book', nullable: false }), true);
  assert.equal(list({ kind: 'object', type: 'Price', fields: [], nullable: false }), true);
  assert.equal(list({ kind: 'scalar', type: 'String', nullable: false }), false);
  assert.equal(list({ kind: 'list', item: { kind: 'link', type: 'Book', nullable: false }, nullable: false }), false);
});

test('fields are in the schema order with what the schema says of them', () => {
  const book = itemOf(shapeOf('searchBooks'));
  const fields = shapeFields(description, book);
  assert.deepEqual(fields.slice(0, 3).map(({ name, type }) => [name, type]), [['id', 'ID!'], ['title', 'String!'], ['blurb', 'String']]);
  assert.equal(fields[1]?.description, 'As printed on the cover.');
  assert.equal(shapeFields(description, book), fields);
});

test('a link has its id, and only an entity with an id is a record', () => {
  const link = { kind: 'link', type: 'Member', nullable: true } as const;
  assert.deepEqual(shapeFields(description, link).map(({ name, type }) => [name, type]), [['id', 'ID!']]);
  assert.equal(holdsRecord(description, link), true);
  assert.equal(holdsRecord(description, itemOf(shapeOf('shelfReport'))), false);
  assert.equal(holdsRecord(description, { kind: 'object', type: 'Book', fields: [] }), false);
});
