/** What each operation does to one tenant's records. */
import { isEdit } from './describe.ts';
import type { OperationDef } from './model.ts';
import { recordId, type Book, type Price, type TenantData } from './store.ts';

type Args = Record<string, unknown>;
export class RefusedInput extends Error {}
export class OutdatedEdit extends Error {
  constructor() {
    super('The record has changed since it was read. Read it again, then decide whether to repeat the change.');
  }
}

/** Runs a handler as the runner does: an edit only of the version it was based on, each changed record's version counted up. */
export function runCounted(operation: OperationDef, data: TenantData, args: Args, expectedVersion: unknown, handler: (data: TenantData, args: Args) => unknown): unknown {
  const records = () => [...data.shelves, ...data.books];
  if (isEdit(operation)) {
    const id = operation.actsOn!.idPath.reduce<unknown>((at, name) => (at as Args)[name], args);
    const record = byId(records(), id);
    if (record && record.version !== expectedVersion) throw new OutdatedEdit();
  }
  const before = new Map(records().map((record) => [record.id, JSON.stringify(record)]));
  const result = handler(data, args);
  for (const record of records()) if (before.has(record.id) && before.get(record.id) !== JSON.stringify(record)) record.version += 1;
  const recount = (at: unknown): void => {
    if (typeof at !== 'object' || at === null) return;
    if ('version' in at) Object.assign(at, { version: byId(records(), (at as { id?: unknown }).id)?.version ?? at.version });
    Object.values(at).forEach(recount);
  };
  recount(result);
  return result;
}

const notFound = (what: string) => ({ __typename: 'NotFound', message: `No such ${what}.` });
const unavailable = (book: Book, message: string) => ({ __typename: 'BookUnavailable', message, current: book.state });
const failed = (...errors: object[]) => ({ book: null, errors });
const done = (book: Book) => ({ book: structuredClone(book), errors: [] });

const sameId = (a: string, b: unknown) => typeof b === 'string' && a === b.toLowerCase();
const byId = <T extends { id: string }>(list: T[], id: unknown): T | undefined => list.find((r) => sameId(r.id, id));
const link = (id: unknown) => ({ id: String(id).toLowerCase() });

function withBook(data: TenantData, id: unknown, then: (book: Book) => object): object {
  const book = byId(data.books, id);
  return book ? then(book) : failed(notFound('book'));
}

/** `a + b` on plain decimal strings, keeping the longer scale. */
function add(a: string, b: string): string {
  const scale = (s: string) => s.split('.')[1]?.length ?? 0;
  const places = Math.max(scale(a), scale(b));
  const whole = (s: string) => BigInt(s.replace('+', '').replace('.', '') + '0'.repeat(places - scale(s)));
  const sum = whole(a) + whole(b);
  const digits = (sum < 0n ? -sum : sum).toString().padStart(places + 1, '0');
  const cut = digits.length - places;
  return `${sum < 0n ? '-' : ''}${digits.slice(0, cut)}${places ? `.${digits.slice(cut)}` : ''}`;
}

const named = (record: { name: string }, part: unknown) =>
  typeof part !== 'string' || record.name.toLowerCase().includes(part.toLowerCase());

let made = 0;

function createBook(data: TenantData, { input }: Args): object {
  const given = input as Args;
  if (!byId(data.shelves, given['shelfId'])) return failed(notFound('shelf'));
  const title = String(given['title']);
  const existing = data.books.find((b) => b.title === title);
  if (existing) {
    return failed({ __typename: 'DuplicateTitle', message: 'There is a book of that title.', existing: structuredClone(existing) });
  }
  const book: Book = {
    id: recordId('nw', ++made),
    title,
    blurb: (given['blurb'] as string) ?? null,
    pages: (given['pages'] as number) ?? null,
    rating: (given['rating'] as string) ?? null,
    signed: given['signed'] === true,
    acquiredOn: (given['acquiredOn'] as string) ?? null,
    lastSeenAt: (given['lastSeenAt'] as string) ?? null,
    format: (given['format'] as Book['format']) ?? 'PAPERBACK',
    shelf: link(given['shelfId']),
    price: (given['price'] as Price) ?? null,
    finesOwed: null,
    state: 'ON_SHELF',
    borrower: null,
    tags: (given['tags'] as string[]) ?? [],
    version: 1,
  };
  data.books.push(book);
  return done(book);
}

function importBooks(data: TenantData, { books }: Args): object {
  const held = data.books.length;
  const added: Book[] = [];
  for (const input of books as Args[]) {
    const { book, errors } = createBook(data, { input }) as { book: Book | null; errors: object[] };
    if (!book) {
      data.books.length = held;
      return { books: null, errors };
    }
    added.push(book);
  }
  return { books: added, errors: [] };
}

function updateBook(data: TenantData, { id, changes }: Args): object {
  return withBook(data, id, (book) => {
    const { shelfId, ...rest } = (changes ?? {}) as Args;
    if (typeof shelfId === 'string') {
      if (!byId(data.shelves, shelfId)) return failed(notFound('shelf'));
      book.shelf = link(shelfId);
    }
    for (const [name, value] of Object.entries(rest)) {
      // Null leaves what can't be null as it was.
      if (value === null && ['title', 'signed', 'format', 'tags'].includes(name)) continue;
      Object.assign(book, { [name]: value });
    }
    return done(book);
  });
}

function books(data: TenantData, args: Args): object {
  const { first, after, states, format, titleContains, signed, acquiredAfter } = args;
  const found = data.books.filter(
    (b) =>
      (!Array.isArray(states) || states.includes(b.state)) &&
      (!format || b.format === format) &&
      (typeof titleContains !== 'string' || b.title.toLowerCase().includes(titleContains.toLowerCase())) &&
      (typeof signed !== 'boolean' || b.signed === signed) &&
      (typeof acquiredAfter !== 'string' || (b.acquiredOn ?? '') > acquiredAfter),
  );
  return pageOf(found, first, after);
}

function pageOf<T>(found: readonly T[], first: unknown, after: unknown): { items: T[]; next: string | null } {
  let from = 0;
  if (typeof after === 'string') {
    const match = /^at-(\d+)$/.exec(after);
    if (!match) throw new RefusedInput('The cursor is not one of this list.');
    from = Number(match[1]);
  }
  const size = typeof first === 'number' ? first : 10;
  if (size < 1 || size > 100) throw new RefusedInput('first must be from 1 to 100.');
  const to = from + size;
  return { items: structuredClone(found.slice(from, to)) as T[], next: to < found.length ? `at-${to}` : null };
}

function searchBooks(data: TenantData, { filter }: Args): object {
  const { title, shelfId, states, price } = filter as Args;
  const range = (price ?? {}) as { min?: Price | null; max?: Price | null };
  return structuredClone(
    data.books.filter(
      (b) =>
        (typeof title !== 'string' || b.title.toLowerCase().includes(title.toLowerCase())) &&
        (typeof shelfId !== 'string' || sameId(b.shelf.id, shelfId)) &&
        (!Array.isArray(states) || states.includes(b.state)) &&
        (!range.min || (b.price !== null && Number(b.price.amount) >= Number(range.min.amount))) &&
        (!range.max || (b.price !== null && Number(b.price.amount) <= Number(range.max.amount))),
    ),
  );
}

export const HANDLERS: Record<string, (data: TenantData, args: Args) => unknown> = {
  shelf: (data, { id }) => structuredClone(byId(data.shelves, id) ?? null),
  book: (data, { id }) => structuredClone(byId(data.books, id) ?? null),
  books,
  shelves: (data) => structuredClone(data.shelves),
  findShelves: (data, { first, after, nameContains }) =>
    pageOf(data.shelves.filter((s) => named(s, nameContains)), first, after),
  members: (data, { first, after, nameContains }) =>
    pageOf(data.members.filter((m) => named(m, nameContains)), first, after),
  searchBooks,
  shelfReport: (data, { minBooks }) =>
    data.shelves
      .map((shelf) => {
        const held = structuredClone(data.books.filter((b) => b.shelf.id === shelf.id));
        return { shelf: { id: shelf.id }, count: held.length, books: held };
      })
      .filter((report) => report.count >= Number(minBooks ?? 0)),
  createBook,
  importBooks,
  updateBook,
  chargeFine: (data, { id, amount }) =>
    withBook(data, id, (book) => {
      const more = amount as Price;
      book.finesOwed = { amount: add(book.finesOwed?.amount ?? '0', more.amount), currency: more.currency };
      return done(book);
    }),
  lendBook: (data, { input }) => {
    const { id, memberId } = input as Args;
    return withBook(data, id, (book) => {
      const member = byId(data.members, memberId);
      if (!member) return failed(notFound('member'));
      if (book.state === 'LENT' && book.borrower?.id === member.id) return done(book);
      if (book.state !== 'ON_SHELF') return failed(unavailable(book, 'The book is not on the shelf.'));
      const current = data.books.filter((b) => b.borrower?.id === member.id && b.state === 'LENT').length;
      if (current >= 3) return failed({ __typename: 'LimitReached', message: 'They have as many as they may.', current, limit: 3 });
      book.state = 'LENT';
      book.borrower = { id: member.id };
      return done(book);
    });
  },
  returnBook: (data, { id }) =>
    withBook(data, id, (book) => {
      if (book.state === 'LOST') return failed(unavailable(book, 'The book is lost.'));
      book.state = 'ON_SHELF';
      book.borrower = null;
      return done(book);
    }),
  markLost: (data, { id }) =>
    withBook(data, id, (book) => {
      book.state = 'LOST';
      return done(book);
    }),
  deleteBook: (data, { id }) => {
    const book = byId(data.books, id);
    if (!book) return { deletedId: null, errors: [notFound('book')] };
    if (book.state === 'LENT') return { deletedId: null, errors: [unavailable(book, 'A lent book can’t be deleted.')] };
    data.books.splice(data.books.indexOf(book), 1);
    return { deletedId: book.id, errors: [] };
  },
  withdrawShelf: (data, { id, moveBooksTo }) => {
    const shelf = byId(data.shelves, id);
    const target = typeof moveBooksTo === 'string' ? byId(data.shelves, moveBooksTo) : undefined;
    if (!shelf || (typeof moveBooksTo === 'string' && !target)) return { movedCount: null, errors: [notFound('shelf')] };
    const held = data.books.filter((b) => b.shelf.id === shelf.id);
    if (held.length && (!target || target === shelf)) {
      const error = { __typename: 'ShelfNotEmpty', message: 'Say where its books go.', bookCount: held.length };
      return { movedCount: null, errors: [error] };
    }
    for (const book of held) book.shelf = { id: target!.id };
    data.shelves.splice(data.shelves.indexOf(shelf), 1);
    return { movedCount: held.length, errors: [] };
  },
  mergeShelves: (data, { from, to }) => {
    const shelf = byId(data.shelves, from);
    const target = byId(data.shelves, to);
    if (!shelf || !target || shelf === target) return { movedCount: null, errors: [notFound('shelf')] };
    const held = data.books.filter((b) => b.shelf.id === shelf.id);
    for (const book of held) book.shelf = { id: target.id };
    data.shelves.splice(data.shelves.indexOf(shelf), 1);
    return { movedCount: held.length, errors: [] };
  },
  renameShelf: (data, { id, name }) => {
    const shelf = byId(data.shelves, id);
    if (!shelf) return null;
    shelf.name = String(name);
    return { ...shelf };
  },
};
