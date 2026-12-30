import type {
  AdminDescription,
  AdminInputField,
  AdminOperation,
  AdminType,
  JsonValue,
  SpecItem,
} from '../../../src/service/description.ts';
import { parseTypeRef, type TypeRef } from '../../../src/service/type-ref.ts';
import type { FormContext, FormEntry, FormPath, FormState, FormValue } from '../../../src/forms/form-state.ts';

// A made-up service with one of everything a form can meet. Its argument
// schemas are built the way graphql-input-json-schema builds them.

export const BOOK = '01jf8z3k5m7n9p1q3r5s7t9v1w';
export const OTHER_BOOK = '01jf8z3k5m7n9p1q3r5s7t9v2x';
export const AUTHOR = '01jf8z3k5m7n9p1q3r5s7t9v3y';

export const ofBook = (property: string): SpecItem => ({ kind: 'property', entity: 'book', property });

export function input(name: string, type: string, more: Partial<AdminInputField> = {}): AdminInputField {
  return { name, type, description: null, refersTo: null, ...more };
}

const output = (name: string, type: string, refersTo: SpecItem | null = null) => ({ name, type, description: null, refersTo });

export const TYPES: readonly AdminType[] = [
  {
    kind: 'object',
    name: 'Book',
    description: null,
    refersTo: { kind: 'entity', entity: 'book' },
    fields: [
      output('id', 'ID!'),
      output('title', 'String!', ofBook('title')),
      output('blurb', 'String', ofBook('blurb')),
      output('pages', 'Int', ofBook('pages')),
      output('genre', 'Genre', ofBook('genre')),
      output('author', 'Author', ofBook('author')),
      output('editors', '[Author!]!', ofBook('editors')),
      output('tags', '[String!]', ofBook('tags')),
      output('price', 'Money', ofBook('price')),
      output('publishedAt', 'DateTime', ofBook('published-at')),
      output('dueOn', 'Date', ofBook('due-on')),
      output('lendable', 'Boolean', ofBook('lendable')),
    ],
  },
  { kind: 'object', name: 'Author', description: null, refersTo: { kind: 'entity', entity: 'author' }, fields: [output('id', 'ID!')] },
  { kind: 'object', name: 'Money', description: null, refersTo: null, fields: [output('amount', 'Decimal!'), output('currency', 'String!')] },
  { kind: 'input', name: 'MoneyInput', description: null, refersTo: null, fields: [input('amount', 'Decimal!'), input('currency', 'String!')] },
  {
    kind: 'input',
    name: 'MoneyWithNote',
    description: null,
    refersTo: null,
    fields: [input('amount', 'Decimal!'), input('note', 'String', { default: 'none' })],
  },
  {
    kind: 'input',
    name: 'BookChange',
    description: null,
    refersTo: null,
    fields: [
      input('title', 'String', { refersTo: ofBook('title') }),
      input('reason', 'String'),
      input('price', 'MoneyInput', { refersTo: ofBook('price') }),
    ],
  },
  { kind: 'input', name: 'BookRef', description: null, refersTo: null, fields: [input('id', 'ID!'), input('why', 'String')] },
  { kind: 'input', name: 'Shelf', description: null, refersTo: null, fields: [input('room', 'String'), input('number', 'Int')] },
  {
    kind: 'enum',
    name: 'Genre',
    description: null,
    refersTo: null,
    values: ['NOVEL', 'POETRY'].map((name) => ({ name, description: `A ${name.toLowerCase()}.`, refersTo: null })),
  },
  ...['Decimal', 'Date', 'DateTime', 'Cursor', 'ShelfMark'].map((name) => ({ kind: 'scalar' as const, name, description: null })),
];

const SCALARS: Record<string, Record<string, unknown>> = {
  String: { type: 'string' },
  Int: { type: 'integer', minimum: -2147483648, maximum: 2147483647 },
  Float: { type: 'number' },
  Boolean: { type: 'boolean' },
  ID: { type: 'string', pattern: '^[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}$' },
  Date: { type: 'string', format: 'date' },
  DateTime: { type: 'string', format: 'date-time' },
  Decimal: { type: 'string', pattern: '^[+-]?[0-9]+(\\.[0-9]+)?$' },
};

const EXACTLY_ONE = new Set(['Shelf']);

function membersSchema(types: readonly AdminType[], members: readonly AdminInputField[]): Record<string, unknown> {
  const required = members.filter((one) => one.type.endsWith('!') && one.default === undefined).map((one) => one.name);
  return {
    type: 'object',
    properties: Object.fromEntries(members.map((one) => [one.name, typeSchema(types, parseTypeRef(one.type))])),
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  };
}

function typeSchema(types: readonly AdminType[], ref: TypeRef): Record<string, unknown> {
  const inner = ref.kind === 'list' ? { type: 'array', items: typeSchema(types, ref.item) } : namedSchema(types, ref.name);
  return ref.nullable ? { anyOf: [inner, { type: 'null' }] } : inner;
}

function namedSchema(types: readonly AdminType[], name: string): Record<string, unknown> {
  const type = types.find((one) => one.name === name);
  if (type?.kind === 'enum') return { type: 'string', enum: type.values.map((value) => value.name) };
  if (type?.kind !== 'input') return { ...(SCALARS[name] ?? { type: 'string' }) };
  if (!EXACTLY_ONE.has(name)) return membersSchema(types, type.fields);
  return { type: 'object', oneOf: type.fields.map((field) => membersSchema(types, [{ ...field, type: `${field.type}!` }])) };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

interface Setup {
  readonly kind?: 'query' | 'mutation';
  readonly idPath?: readonly [string, ...string[]] | null;
  readonly timeZone?: string;
  readonly types?: readonly AdminType[];
  /** Beside the book's own. */
  readonly recordIds?: AdminOperation['recordIds'];
}

/** The context of an operation that takes these arguments and acts on a book. */
export function contextOf(args: readonly AdminInputField[], setup: Setup = {}): FormContext {
  const { kind = 'mutation', idPath = ['id'], timeZone = 'America/Vancouver', types = TYPES, recordIds = [] } = setup;
  const operation: AdminOperation = {
    name: 'changeBook',
    kind,
    description: null,
    effect: kind === 'query' ? null : 'WRITE',
    idempotent: kind === 'mutation',
    recordIds: [...(idPath ? [{ entity: 'book', path: idPath, inList: false }] : []), ...recordIds],
    document: '',
    aliases: [],
    arguments: args,
    versionArgument: args.some(({ name }) => name === 'expectedVersion') ? 'expectedVersion' : null,
    argumentsSchema: membersSchema(types, args),
    returns: 'Book',
    responseShape: { nullable: false, kind: 'object', type: 'Book', fields: [] },
    actsOn: idPath && { entity: 'book', idPath, allowedIn: [] },
  };
  const property = (name: string, type: AdminDescription['entities'][number]['properties'][number]['type']) =>
    ({ name, meaning: null, type, sensitivity: 'none', untrusted: false }) as const;
  const description: AdminDescription = {
    name: 'library',
    description: null,
    tenantId: AUTHOR,
    tenants: [AUTHOR],
    operations: [operation],
    types,
    entities: [
      {
        name: 'book',
        description: 'A book.',
        label: { parts: [{ kind: 'property', property: 'title', link: null }], sensitivity: 'none', untrusted: false },
        properties: [
          property('title', { kind: 'built-in', type: 'short-text' }),
          property('blurb', { kind: 'built-in', type: 'long-text' }),
          property('author', { kind: 'link', entity: 'author' }),
        ],
        lifecycles: [],
        findById: null,
        listRecords: null,
      },
    ],
  };
  return deepFreeze({ description, operation, timeZone });
}

export const text = (value: string): FormValue => ({ kind: 'text', text: value });
export const typed = (value: string): FormEntry => ({ is: 'value', by: 'person', value: text(value) });
export const record = (value: { readonly [field: string]: JsonValue }) => ({ typeName: 'Book', value: { id: BOOK, ...value } });

/** The form with an entry put at a path, which has to lead somewhere. */
export function withEntry(form: FormState, [step, ...rest]: FormPath, entry: FormEntry): FormState {
  if (rest.length === 0) return { ...form, [step!]: entry };
  const at = form[step!];
  if (at?.is !== 'value') throw new Error(`nothing at ${step}`);
  if (at.value.kind === 'object') {
    return { ...form, [step!]: { ...at, value: { kind: 'object', fields: withEntry(at.value.fields, rest, entry) } } };
  }
  if (at.value.kind !== 'list') throw new Error(`nothing below ${step}`);
  const [key, ...below] = rest;
  const items = at.value.items.map((item) =>
    item.key !== key ? item : { key, entry: below.length === 0 ? entry : withEntry({ item: item.entry }, ['item', ...below], entry)['item']! },
  );
  return { ...form, [step!]: { ...at, value: { kind: 'list', items } } };
}
