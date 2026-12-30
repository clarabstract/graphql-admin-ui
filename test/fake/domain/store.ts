/** The library's records, in memory, one set per tenant. */
import { TENANTS } from '../users.ts';

export interface Price {
  amount: string;
  currency: string;
}
export interface Shelf {
  id: string;
  code: string;
  name: string;
  version: number;
}
export interface Member {
  id: string;
  name: string;
}
export interface Book {
  id: string;
  title: string;
  blurb: string | null;
  pages: number | null;
  rating: string | null;
  signed: boolean;
  acquiredOn: string | null;
  lastSeenAt: string | null;
  format: 'HARDBACK' | 'PAPERBACK' | 'AUDIOBOOK';
  shelf: { id: string };
  price: Price | null;
  finesOwed: Price | null;
  state: 'ON_SHELF' | 'LENT' | 'LOST';
  borrower: { id: string } | null;
  tags: string[];
  version: number;
}
export interface TenantData {
  shelves: Shelf[];
  books: Book[];
  members: Member[];
}

/** A fixed ID: `kind` is two letters of the ID alphabet. */
export const recordId = (kind: string, n: number): string => `01jdq8m2k4t9v6x3c5b7${kind}${String(n).padStart(4, '0')}`;

/** The IDs tests reach for in `main`. */
export const IDS = {
  shelfFiction: recordId('sh', 1),
  shelfMarkup: recordId('sh', 2),
  shelfUnnamed: recordId('sh', 3),
  memberAda: recordId('mm', 1),
  /** Already has the most books a member may. */
  memberFull: recordId('mm', 2),
  memberHostile: recordId('mm', 3),
  /** On the shelf, with every property. */
  bookFull: recordId('bk', 1),
  /** Lent to `memberFull`, as the next two are. */
  bookLent: recordId('bk', 2),
  bookLost: recordId('bk', 5),
  /** A title of markup. */
  bookMarkup: recordId('bk', 6),
  /** A title that is a URL. */
  bookUrl: recordId('bk', 7),
  /** A title with right-to-left override characters. */
  bookBidi: recordId('bk', 8),
  /** A title and blurb with line breaks. */
  bookLines: recordId('bk', 9),
  /** A title of white space only. */
  bookBlank: recordId('bk', 10),
  /** An empty title and blurb, and every optional property null. */
  bookEmpty: recordId('bk', 11),
} as const;

function book(n: number, title: string, extra: Partial<Book> = {}): Book {
  return {
    id: recordId('bk', n),
    title,
    blurb: null,
    pages: 100 + n,
    rating: '3.50',
    signed: false,
    acquiredOn: `2026-01-${String((n % 28) + 1).padStart(2, '0')}`,
    lastSeenAt: '2026-11-01T09:30:00Z',
    format: 'PAPERBACK',
    shelf: { id: IDS.shelfFiction },
    price: { amount: '12.00', currency: 'CAD' },
    finesOwed: null,
    state: 'ON_SHELF',
    borrower: null,
    tags: [],
    version: 1,
    ...extra,
  };
}

function mainData(): TenantData {
  const lentToFull: Partial<Book> = { state: 'LENT', borrower: { id: IDS.memberFull } };
  const books = [
    book(1, 'A Wizard of Earthsea', {
      blurb: 'A boy learns the names of things.',
      pages: 183,
      rating: '4.90',
      signed: true,
      format: 'HARDBACK',
      price: { amount: '24.50', currency: 'CAD' },
      finesOwed: { amount: '0.00', currency: 'CAD' },
      lastSeenAt: '2026-11-01T01:30:00.250Z',
      tags: ['fantasy', 'classic'],
    }),
    book(2, 'Kindred', lentToFull),
    book(3, 'Solaris', lentToFull),
    book(4, 'Piranesi', lentToFull),
    book(5, 'The Missing Atlas', { state: 'LOST' }),
    book(6, '<img src=x onerror="alert(1)"><script>alert(2)</script>', { blurb: '<b>not bold</b> &amp;', shelf: { id: IDS.shelfMarkup }, tags: ['<i>tag</i>'] }),
    book(7, 'https://evil.example/claim?you=won', { blurb: 'javascript:alert(1)' }),
    book(8, 'Invoice \u202Egpj.exe\u202C receipt', { blurb: '\u202Eright to left, never closed' }),
    book(9, 'First line\nSecond line', { blurb: 'One.\r\nTwo.\n\n\tThree, indented.' }),
    book(10, '   ', { blurb: ' \n ' }),
    book(11, '', {
      blurb: '',
      pages: null,
      rating: null,
      acquiredOn: null,
      lastSeenAt: null,
      price: null,
      shelf: { id: IDS.shelfUnnamed },
    }),
  ];
  for (let n = 12; n <= 25; n++) {
    books.push(book(n, `Volume ${n}`, { format: n % 3 === 0 ? 'AUDIOBOOK' : 'PAPERBACK' }));
  }
  return {
    shelves: [
      { id: IDS.shelfFiction, code: 'A1', name: 'Fiction', version: 1 },
      { id: IDS.shelfMarkup, code: 'B2', name: '<a href="https://evil.example">Click me</a>', version: 1 },
      { id: IDS.shelfUnnamed, code: 'C3', name: '', version: 1 },
      { id: recordId('sh', 4), code: 'D4', name: 'Empty shelf', version: 1 },
    ],
    books,
    members: [
      { id: IDS.memberAda, name: 'Ada' },
      { id: IDS.memberFull, name: 'Borrows-a-lot Bo' },
      { id: IDS.memberHostile, name: '<svg onload=alert(3)>' },
    ],
  };
}

function annexData(): TenantData {
  const shelf = { id: recordId('sh', 101), code: 'Z9', name: 'Annex shelf', version: 1 };
  return {
    shelves: [shelf],
    books: [book(101, 'Only in the annex', { shelf: { id: shelf.id } }), book(102, 'Also in the annex', { shelf: { id: shelf.id } })],
    members: [{ id: recordId('mm', 101), name: 'Annie' }],
  };
}

export function seed(): Map<string, TenantData> {
  return new Map([
    [TENANTS.main, mainData()],
    [TENANTS.annex, annexData()],
  ]);
}
