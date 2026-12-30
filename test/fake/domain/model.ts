/** The library service's schema, entities and operations, written by hand. */
import type {
  AdminEntity,
  AdminInputField,
  AdminOperation,
  JsonValue,
  LifecycleDescription,
  PropertyDescription,
  SpecItem,
} from '../../../src/service/description.ts';
import type { Role } from '../users.ts';

export interface FieldDef {
  readonly name: string;
  /** As the schema writes it. */
  readonly type: string;
  readonly description: string | null;
  readonly refersTo: SpecItem | null;
  /** An output field that holds a link: only the ID comes back. */
  readonly link?: true;
  /** The members of the union an `errors` field lists. */
  readonly members?: readonly string[];
  readonly default?: JsonValue;
}

export type TypeDef = {
  readonly name: string;
  readonly description: string | null;
  readonly refersTo: SpecItem | null;
} & (
  | { readonly kind: 'object' | 'input'; readonly fields: readonly FieldDef[] }
  | {
      readonly kind: 'enum';
      readonly values: readonly { readonly name: string; readonly description: string | null; readonly refersTo: SpecItem | null }[];
    }
  | { readonly kind: 'scalar' }
);

export interface OperationDef {
  readonly name: string;
  readonly kind: 'query' | 'mutation';
  readonly description: string | null;
  readonly effect: 'WRITE' | 'DESTRUCTIVE' | null;
  /** A mutation that isn't takes `idempotencyKey`. */
  readonly idempotent: boolean;
  readonly roles: readonly Role[];
  /** Without `expectedVersion` and `idempotencyKey`. */
  readonly args: readonly FieldDef[];
  readonly returns: string;
  readonly actsOn: AdminOperation['actsOn'];
  /** It gives a property of the record it acts on a new value. */
  readonly edits: boolean;
  /** Transitions it performs, as `entity.lifecycle.transition`. */
  readonly performs: readonly string[];
  readonly aliases: AdminOperation['aliases'];
}

/** An entity with all its properties and lifecycles; a description lists only what it needs. */
export type EntityDef = Omit<AdminEntity, 'findById' | 'listRecords'>;

export interface Model {
  readonly name: string;
  readonly description: string | null;
  readonly types: readonly TypeDef[];
  readonly entities: readonly EntityDef[];
  readonly operations: readonly OperationDef[];
}

const entity = (e: string): SpecItem => ({ kind: 'entity', entity: e });
const prop = (e: string, property: string): SpecItem => ({ kind: 'property', entity: e, property });
const value = (e: string, property: string, v: string): SpecItem => ({ kind: 'value', entity: e, property, value: v });
const state = (s: string): SpecItem => ({ kind: 'state', entity: 'book', lifecycle: 'loan', state: s });
const loan: SpecItem = { kind: 'lifecycle', entity: 'book', lifecycle: 'loan' };

type Extra = Partial<Pick<FieldDef, 'description' | 'link' | 'members' | 'default'>>;
function f(name: string, type: string, refersTo: SpecItem | null = null, extra: Extra = {}): FieldDef {
  return { name, type, refersTo, description: null, ...extra };
}
function object(name: string, fields: FieldDef[], refersTo: SpecItem | null = null, description: string | null = null): TypeDef {
  return { kind: 'object', name, description, refersTo, fields };
}
function input(name: string, fields: FieldDef[], description: string | null = null): TypeDef {
  return { kind: 'input', name, description, refersTo: null, fields };
}
const scalar = (name: string, description: string): TypeDef => ({ kind: 'scalar', name, description, refersTo: null });
const message = f('message', 'String!');
const errors = (union: string, members: string[]): FieldDef => f('errors', `[${union}!]!`, null, { members });

const types: TypeDef[] = [
  scalar('Date', 'A calendar date, YYYY-MM-DD.'),
  scalar('DateTime', 'An instant, as RFC 3339.'),
  scalar('Decimal', 'An exact decimal number.'),
  scalar('Cursor', 'A place in a list.'),
  object('Shelf', [f('id', 'ID!'), f('code', 'String!', prop('shelf', 'code')), f('name', 'String!', prop('shelf', 'name')), f('version', 'Int!')], entity('shelf'), 'A shelf.'),
  object('Member', [f('id', 'ID!'), f('name', 'String!', prop('member', 'name'))], entity('member'), 'Someone who borrows.'),
  object('Price', [f('amount', 'Decimal!'), f('currency', 'String!')], null, 'An amount of money.'),
  object(
    'Book',
    [
      f('id', 'ID!'),
      f('title', 'String!', prop('book', 'title'), { description: 'As printed on the cover.' }),
      f('blurb', 'String', prop('book', 'blurb')),
      f('pages', 'Int', prop('book', 'pages')),
      f('rating', 'Decimal', prop('book', 'rating')),
      f('signed', 'Boolean!', prop('book', 'signed')),
      f('acquiredOn', 'Date', prop('book', 'acquired-on')),
      f('lastSeenAt', 'DateTime', prop('book', 'last-seen')),
      f('format', 'BookFormat!', prop('book', 'format')),
      f('shelf', 'Shelf!', prop('book', 'shelf'), { link: true }),
      f('price', 'Price', prop('book', 'price')),
      f('finesOwed', 'Price', prop('book', 'fines-owed')),
      f('state', 'LoanState!', loan),
      f('borrower', 'Member', prop('book', 'borrower'), { link: true }),
      f('tags', '[String!]!', prop('book', 'tags')),
      f('version', 'Int!'),
    ],
    entity('book'),
    'One copy of a book.',
  ),
  object('BookPage', [f('items', '[Book!]!'), f('next', 'Cursor')]),
  object('ShelfPage', [f('items', '[Shelf!]!'), f('next', 'Cursor')]),
  object('MemberPage', [f('items', '[Member!]!'), f('next', 'Cursor')]),
  object('ShelfReport', [f('shelf', 'Shelf!', entity('shelf'), { link: true }), f('count', 'Int!'), f('books', '[Book!]!')]),
  {
    kind: 'enum',
    name: 'BookFormat',
    description: 'How a book is made.',
    refersTo: prop('book', 'format'),
    values: ['hardback', 'paperback', 'audiobook'].map((v) => ({
      name: v.toUpperCase(),
      description: v === 'audiobook' ? 'Recorded, on disc.' : null,
      refersTo: value('book', 'format', v),
    })),
  },
  {
    kind: 'enum',
    name: 'LoanState',
    description: null,
    refersTo: loan,
    values: [
      { name: 'ON_SHELF', description: 'Here to be lent.', refersTo: state('on-shelf') },
      { name: 'LENT', description: 'With a member.', refersTo: state('lent') },
      { name: 'LOST', description: 'Nobody knows where.', refersTo: state('lost') },
    ],
  },
  input('PriceInput', [f('amount', 'Decimal!'), f('currency', 'String!')], 'An amount of money.'),
  input('PriceRange', [f('min', 'PriceInput'), f('max', 'PriceInput')]),
  input('BookFilter', [
    f('title', 'String', null, { description: 'Part of the title.' }),
    f('shelfId', 'ID', entity('shelf')),
    f('states', '[LoanState!]'),
    f('price', 'PriceRange'),
  ]),
  input('NewBook', [
    f('title', 'String!', prop('book', 'title')),
    f('shelfId', 'ID!', entity('shelf')),
    f('blurb', 'String', prop('book', 'blurb')),
    f('pages', 'Int', prop('book', 'pages')),
    f('rating', 'Decimal', prop('book', 'rating')),
    f('signed', 'Boolean!', prop('book', 'signed'), { default: false }),
    f('acquiredOn', 'Date', prop('book', 'acquired-on')),
    f('lastSeenAt', 'DateTime', prop('book', 'last-seen')),
    f('format', 'BookFormat!', prop('book', 'format'), { default: 'PAPERBACK' }),
    f('price', 'PriceInput', prop('book', 'price')),
    f('tags', '[String!]', prop('book', 'tags'), { default: [] }),
    f('note', 'String', null, { default: 'new arrival', description: 'For the accession log.' }),
  ]),
  input('BookChanges', [
    f('title', 'String', prop('book', 'title')),
    f('blurb', 'String', prop('book', 'blurb')),
    f('pages', 'Int', prop('book', 'pages')),
    f('rating', 'Decimal', prop('book', 'rating')),
    f('signed', 'Boolean', prop('book', 'signed')),
    f('acquiredOn', 'Date', prop('book', 'acquired-on')),
    f('lastSeenAt', 'DateTime', prop('book', 'last-seen')),
    f('format', 'BookFormat', prop('book', 'format')),
    f('shelfId', 'ID', prop('book', 'shelf')),
    f('price', 'PriceInput', prop('book', 'price')),
    f('tags', '[String!]', prop('book', 'tags')),
  ]),
  input('Loan', [f('id', 'ID!'), f('memberId', 'ID!', entity('member')), f('dueOn', 'Date')]),
  object('NotFound', [message]),
  object('DuplicateTitle', [message, f('existing', 'Book!')]),
  object('BookUnavailable', [message, f('current', 'LoanState!', loan)]),
  object('LimitReached', [message, f('current', 'Int!'), f('limit', 'Int!')]),
  object('ShelfNotEmpty', [message, f('bookCount', 'Int!')]),
  object('CreateBookPayload', [f('book', 'Book'), errors('CreateBookError', ['NotFound', 'DuplicateTitle'])]),
  object('ImportBooksPayload', [f('books', '[Book!]'), errors('ImportBooksError', ['NotFound', 'DuplicateTitle'])]),
  object('UpdateBookPayload', [f('book', 'Book'), errors('UpdateBookError', ['NotFound'])]),
  object('ChargeFinePayload', [f('book', 'Book'), errors('ChargeFineError', ['NotFound'])]),
  object('LendBookPayload', [f('book', 'Book'), errors('LendBookError', ['NotFound', 'BookUnavailable', 'LimitReached'])]),
  object('ReturnBookPayload', [f('book', 'Book'), errors('ReturnBookError', ['NotFound', 'BookUnavailable'])]),
  object('MarkLostPayload', [f('book', 'Book'), errors('MarkLostError', ['NotFound'])]),
  object('DeleteBookPayload', [f('deletedId', 'ID'), errors('DeleteBookError', ['NotFound', 'BookUnavailable'])]),
  object('MergeShelvesPayload', [f('movedCount', 'Int'), errors('MergeShelvesError', ['NotFound'])]),
  object('WithdrawShelfPayload', [f('movedCount', 'Int'), errors('WithdrawShelfError', ['NotFound', 'ShelfNotEmpty'])]),
];

const property = (
  name: string,
  type: PropertyDescription['type'],
  extra: Partial<PropertyDescription> = {},
): PropertyDescription => ({ name, meaning: null, sensitivity: 'none', untrusted: false, ...extra, type });
type BuiltIn = Extract<PropertyDescription['type'], { kind: 'built-in' }>['type'];
const builtIn = (type: BuiltIn) => ({ kind: 'built-in', type }) as const;

const loanLifecycle: LifecycleDescription = {
  name: 'loan',
  starts: 'on-shelf',
  states: [
    { name: 'on-shelf', meaning: 'Here to be lent.', final: false },
    { name: 'lent', meaning: 'With a member.', final: false },
    { name: 'lost', meaning: 'Nobody knows where.', final: true },
  ],
  transitions: [
    { name: 'lend', from: ['on-shelf'], to: 'lent', after: null },
    { name: 'return', from: ['lent'], to: 'on-shelf', after: null },
    { name: 'mark-lost', from: ['on-shelf', 'lent'], to: 'lost', after: null },
    { name: 'give-up', from: ['lent'], to: 'lost', after: 'a year past its due date' },
  ],
};

const entities: EntityDef[] = [
  {
    name: 'shelf',
    description: 'Where books stand.',
    label: {
      parts: [
        { kind: 'property', property: 'code', link: null },
        { kind: 'text', text: ' · ' },
        { kind: 'property', property: 'name', link: null },
      ],
      sensitivity: 'none',
      untrusted: true,
    },
    properties: [property('code', builtIn('short-text')), property('name', builtIn('short-text'), { untrusted: true })],
    lifecycles: [],
  },
  {
    name: 'book',
    description: 'One copy of a book.',
    label: {
      parts: [
        { kind: 'property', property: 'title', link: null },
        { kind: 'text', text: ' (' },
        { kind: 'property', property: 'shelf', link: 'shelf' },
        { kind: 'text', text: ')' },
      ],
      sensitivity: 'none',
      untrusted: true,
    },
    properties: [
      property('title', builtIn('short-text'), { untrusted: true, meaning: 'As printed on the cover.' }),
      property('blurb', builtIn('long-text'), { untrusted: true }),
      property('pages', builtIn('whole-number')),
      property('rating', builtIn('decimal')),
      property('signed', builtIn('yes-no')),
      property('acquired-on', builtIn('date')),
      property('last-seen', builtIn('date-time')),
      property('format', { kind: 'one-of', values: ['hardback', 'paperback', 'audiobook'] }),
      property('shelf', { kind: 'link', entity: 'shelf' }),
      property('price', { kind: 'value-type', type: 'money:value-types.price' }),
      property('fines-owed', { kind: 'value-type', type: 'money:value-types.price' }),
      property('loan', { kind: 'lifecycle', lifecycle: 'loan' }),
      property('borrower', { kind: 'link', entity: 'member' }, { sensitivity: 'personal' }),
      property('tags', builtIn('short-text'), { untrusted: true }),
    ],
    lifecycles: [loanLifecycle],
  },
  {
    name: 'member',
    description: 'Someone who borrows.',
    label: { parts: [{ kind: 'property', property: 'name', link: null }], sensitivity: 'personal', untrusted: true },
    properties: [property('name', builtIn('short-text'), { sensitivity: 'personal', untrusted: true })],
    lifecycles: [],
  },
];

type Partially = Pick<OperationDef, 'name' | 'returns'> & Partial<OperationDef>;
const everyone: Role[] = ['LIBRARIAN', 'READER'];
const librarian: Role[] = ['LIBRARIAN'];
function query(o: Partially): OperationDef {
  return { kind: 'query', description: null, effect: null, idempotent: false, roles: librarian, args: [], actsOn: null, edits: false, performs: [], aliases: [], ...o };
}
function mutation(o: Partially): OperationDef {
  return { ...query(o), kind: 'mutation', effect: 'WRITE', idempotent: true, ...o };
}
const on = (e: string, allowed: string[] = [], idPath: [string, ...string[]] = ['id']): OperationDef['actsOn'] => ({
  entity: e,
  idPath,
  allowedIn: allowed.length === 0 ? [] : [{ lifecycle: 'loan', states: allowed }],
});
const id = f('id', 'ID!');

const operations: OperationDef[] = [
  query({ name: 'shelf', description: 'One shelf.', roles: everyone, args: [id], returns: 'Shelf', actsOn: on('shelf') }),
  query({ name: 'book', description: 'One book.', roles: everyone, args: [id], returns: 'Book', actsOn: on('book') }),
  query({
    name: 'books',
    description: 'The books, a page at a time.',
    roles: everyone,
    args: [
      f('first', 'Int', null, { default: 10, description: 'How many to a page.' }),
      f('after', 'Cursor'),
      f('states', '[LoanState!]'),
      f('format', 'BookFormat'),
      f('titleContains', 'String'),
      f('signed', 'Boolean'),
      f('acquiredAfter', 'Date'),
    ],
    returns: 'BookPage!',
  }),
  query({ name: 'shelves', description: 'Every shelf.', roles: everyone, returns: '[Shelf!]!' }),
  query({
    name: 'findShelves',
    description: 'The shelves, a page at a time.',
    args: [
      f('first', 'Int', null, { default: 10 }),
      f('after', 'Cursor'),
      f('nameContains', 'String', null, { description: 'Part of the name.' }),
    ],
    returns: 'ShelfPage!',
  }),
  // Lists nothing without a value.
  query({
    name: 'members',
    description: 'The members with this in their name.',
    args: [f('nameContains', 'String!', null, { description: 'Part of the name.' }), f('first', 'Int', null, { default: 10 }), f('after', 'Cursor')],
    returns: 'MemberPage!',
  }),
  query({ name: 'searchBooks', description: 'Books that fit a filter.', args: [f('filter', 'BookFilter!')], returns: '[Book!]!' }),
  query({ name: 'shelfReport', description: 'Each shelf with its books.', args: [f('minBooks', 'Int!', null, { default: 0 })], returns: '[ShelfReport!]!' }),
  mutation({ name: 'createBook', description: 'Adds a book.', idempotent: false, args: [f('input', 'NewBook!')], returns: 'CreateBookPayload!' }),
  mutation({
    name: 'updateBook',
    description: 'Changes what is known of a book.',
    args: [id, f('changes', 'BookChanges!')],
    returns: 'UpdateBookPayload!',
    actsOn: on('book'),
    edits: true,
  }),
  mutation({
    name: 'chargeFine',
    description: 'Adds to what is owed on a book.',
    idempotent: false,
    args: [id, f('amount', 'PriceInput!', null, { description: 'What to add.' }), f('note', 'String')],
    returns: 'ChargeFinePayload!',
    actsOn: on('book'),
  }),
  mutation({
    name: 'lendBook',
    description: 'Lends a book to a member.',
    args: [f('input', 'Loan!')],
    returns: 'LendBookPayload!',
    actsOn: on('book', ['on-shelf'], ['input', 'id']),
    performs: ['book.loan.lend'],
    aliases: [{ type: 'LimitReached', field: 'current', responseKey: 'LimitReached_current' }],
  }),
  mutation({ name: 'returnBook', description: 'Takes a book back.', args: [id], returns: 'ReturnBookPayload!', actsOn: on('book', ['lent']), performs: ['book.loan.return'] }),
  mutation({ name: 'markLost', description: 'Writes a book off as lost.', args: [id], returns: 'MarkLostPayload!', actsOn: on('book', ['on-shelf', 'lent']), performs: ['book.loan.mark-lost'] }),
  mutation({ name: 'deleteBook', description: 'Deletes a book for good.', effect: 'DESTRUCTIVE', args: [id], returns: 'DeleteBookPayload!', actsOn: on('book') }),
  mutation({
    name: 'withdrawShelf',
    description: 'Removes a shelf, moving its books elsewhere.',
    effect: 'DESTRUCTIVE',
    args: [id, f('moveBooksTo', 'ID', entity('shelf')), f('reason', 'String!')],
    returns: 'WithdrawShelfPayload!',
    actsOn: on('shelf'),
  }),
  mutation({ name: 'renameShelf', description: 'Renames a shelf.', args: [id, f('name', 'String!', prop('shelf', 'name'))], returns: 'Shelf', actsOn: on('shelf'), edits: true }),
  // Takes two records of one entity, so it acts on neither.
  mutation({
    name: 'mergeShelves',
    description: 'Moves every book of one shelf to another, and removes the first.',
    effect: 'DESTRUCTIVE',
    args: [f('from', 'ID!', entity('shelf')), f('to', 'ID!', entity('shelf'))],
    returns: 'MergeShelvesPayload!',
  }),
  // The one that takes a list of input objects.
  mutation({ name: 'importBooks', description: 'Adds several books at once, or none.', args: [f('books', '[NewBook!]!')], returns: 'ImportBooksPayload!' }),
];

export const LIBRARY: Model = {
  name: 'library',
  description: 'Keeps track of a small library’s books.',
  types,
  entities,
  operations,
};

export type ArgumentChange = { readonly operation: string } & (
  | { readonly renameArgument: { readonly from: string; readonly to: string } }
  | { readonly removeArgument: string }
  | { readonly addArgument: AdminInputField }
);
/** A change to the service between two readings of its description. */
export type ModelChange = { readonly removeOperation: string } | ArgumentChange;

/** The model after `change`. Only top-level arguments can change. */
export function changeModel(model: Model, change: ModelChange): Model {
  const name = 'removeOperation' in change ? change.removeOperation : change.operation;
  if (!model.operations.some((o) => o.name === name)) throw new Error(`No operation ${name}`);
  if ('removeOperation' in change) {
    return { ...model, operations: model.operations.filter((o) => o.name !== name) };
  }
  const operations = model.operations.map((o): OperationDef => {
    if (o.name !== name) return o;
    if ('addArgument' in change) return { ...o, args: [...o.args, change.addArgument] };
    const from = 'removeArgument' in change ? change.removeArgument : change.renameArgument.from;
    if (!o.args.some((a) => a.name === from)) throw new Error(`${name} has no argument ${from}`);
    const args =
      'removeArgument' in change
        ? o.args.filter((a) => a.name !== from)
        : o.args.map((a) => (a.name === from ? { ...a, name: change.renameArgument.to } : a));
    // The record's ID is found by the name `id`: renaming or removing that
    // argument loses it. The input object around it can be renamed.
    let actsOn = o.actsOn;
    if (actsOn && actsOn.idPath[0] === from) {
      actsOn =
        'renameArgument' in change && actsOn.idPath.length > 1
          ? { ...actsOn, idPath: [change.renameArgument.to, ...actsOn.idPath.slice(1)] }
          : null;
    }
    return { ...o, args, actsOn };
  });
  return { ...model, operations };
}
