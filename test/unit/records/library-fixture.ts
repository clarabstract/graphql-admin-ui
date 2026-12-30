import type {
  AdminDescription,
  AdminEntity,
  AdminOperation,
  JsonValue,
  LabelPart,
  PropertyDescription,
  SpecItem,
} from '../../../src/service/description.ts';
import {
  argument,
  describe,
  object,
  operation,
  output,
  property,
} from '../calls/service-fixture.ts';

export const id = (n: number) =>
  `01j000000000000000000000${String(n).padStart(2, '0')}`;

export const text = (words: string): LabelPart => ({ kind: 'text', text: words });
export const part = (name: string, link: string | null = null): LabelPart => ({
  kind: 'property',
  property: name,
  link,
});

export function propertyOf(
  name: string,
  type: PropertyDescription['type'] = { kind: 'built-in', type: 'short-text' },
): PropertyDescription {
  return { name, meaning: null, type, sensitivity: 'none', untrusted: false };
}

export function entity(
  name: string,
  parts: readonly LabelPart[],
  given: Partial<AdminEntity> = {},
): AdminEntity {
  return {
    name,
    description: name,
    label: { parts, sensitivity: 'none', untrusted: false },
    properties: [],
    lifecycles: [],
    findById: null,
    listRecords: null,
    ...given,
  };
}

const lifecycle: SpecItem = { kind: 'lifecycle', entity: 'book', lifecycle: 'lending' };
const state = (name: string): SpecItem => ({ ...lifecycle, kind: 'state', state: name });

const findBy = (name: string, of: string, returns: string): AdminOperation =>
  operation({
    name,
    document: `query ${name}($id: ID!) { ${name}(id: $id) { id } }`,
    arguments: [argument('id', 'ID!')],
    returns,
    responseShape: { kind: 'link', type: returns, nullable: false },
    actsOn: { entity: of, idPath: ['id'], allowedIn: [] },
  });

const onBook = (
  name: string,
  given: Partial<AdminOperation> = {},
  states: readonly string[] | null = null,
): AdminOperation =>
  operation({
    name,
    kind: 'mutation',
    document: `mutation ${name}($id: ID!) { ${name}(id: $id) }`,
    arguments: [argument('id', 'ID!')],
    actsOn: {
      entity: 'book',
      idPath: ['id'],
      allowedIn: states ? [{ lifecycle: 'lending', states }] : [],
    },
    ...given,
  });

export const book = findBy('book', 'book', 'Book');
export const author = findBy('author', 'author', 'Author');
export const rename = onBook('renameBook');
export const lend = onBook('lendBook', {}, ['on-shelf']);
export const takeBack = onBook('takeBackBook', {}, ['lent']);
export const remove = onBook('removeBook', { effect: 'DESTRUCTIVE' });
export const addAuthor = operation({
  name: 'addAuthor',
  kind: 'mutation',
  document: 'mutation addAuthor { addAuthor }',
});

/** Books with an author, whose label a book's label holds. */
export const library: AdminDescription = describe({
  operations: [book, author, rename, addAuthor, lend, takeBack, remove],
  types: [
    object(
      'Author',
      [output('id', 'ID!'), output('name', 'String', property('author', 'name'))],
      { kind: 'entity', entity: 'author' },
    ),
    object(
      'Book',
      [
        output('id', 'ID!'),
        output('title', 'String', property('book', 'title')),
        output('author', 'Author', property('book', 'author-id')),
        output('states', '[Lending!]!', lifecycle),
        output('note', 'String', property('book', 'lending')),
        output('lending', 'Lending', property('book', 'lending')),
        output('again', 'Lending', lifecycle),
      ],
      { kind: 'entity', entity: 'book' },
    ),
    {
      kind: 'enum',
      name: 'Lending',
      description: null,
      refersTo: lifecycle,
      values: [
        { name: 'ON_SHELF', description: null, refersTo: state('on-shelf') },
        { name: 'LENT', description: null, refersTo: state('lent') },
        { name: 'ODD', description: null, refersTo: null },
      ],
    },
    object('Price', [output('amount', 'Decimal!'), output('currency', 'String!')]),
    object('NoId', [output('name', 'String')], { kind: 'entity', entity: 'book' }),
    object('Plain', [output('id', 'ID!')]),
  ],
  entities: [
    entity('author', [part('name')], {
      properties: [propertyOf('name')],
      findById: { operation: 'author', idPath: ['id'] },
    }),
    entity('book', [part('title'), text(' by '), part('author-id', 'author')], {
      properties: [
        propertyOf('title'),
        propertyOf('author-id', { kind: 'link', entity: 'author' }),
        propertyOf('lending', { kind: 'lifecycle', lifecycle: 'lending' }),
      ],
      findById: { operation: 'book', idPath: ['id'] },
    }),
  ],
});

export const fullBook = (
  n: number,
  given: Record<string, JsonValue> = {},
): JsonValue => ({
  id: id(n),
  title: `Book ${n}`,
  author: { id: id(50) },
  states: [],
  note: null,
  lending: 'ON_SHELF',
  again: 'LENT',
  ...given,
});

