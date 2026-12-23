import type {
  AdminDescription,
  AdminOperation,
  JsonValue,
} from '../service/description.ts';
import { parseTypeRef } from '../service/type-ref.ts';
import { isJsonObject, member } from './json.ts';
import type { OperationData } from './operation-document.ts';

/** Where a list query's pages are, all names of the operation spec format. */
export interface ListPage {
  /** The argument that takes the cursor. */
  readonly after: 'after';
  /** The field of the operation's value that is the list. */
  readonly items: 'items';
  /** The field of the operation's value that is the next page's cursor. */
  readonly next: 'next';
}

const LIST_PAGE: ListPage = { after: 'after', items: 'items', next: 'next' };

/** How the query pages, or null when it isn't a list query. */
export function listPageOf(
  description: AdminDescription,
  operation: AdminOperation,
): ListPage | null {
  if (operation.kind !== 'query') return null;
  const isCursor = (type: string | undefined) => {
    const ref = type === undefined ? null : parseTypeRef(type);
    return ref?.kind === 'named' && ref.name === 'Cursor';
  };
  const returns = parseTypeRef(operation.returns);
  if (returns.kind !== 'named') return null;
  const page = description.types.find(({ name }) => name === returns.name);
  if (page?.kind !== 'object') return null;
  const typeOf = (field: string) =>
    page.fields.find(({ name }) => name === field)?.type;
  const items = typeOf(LIST_PAGE.items);
  return isCursor(
    operation.arguments.find(({ name }) => name === LIST_PAGE.after)?.type,
  ) &&
    items !== undefined &&
    parseTypeRef(items).kind === 'list' &&
    isCursor(typeOf(LIST_PAGE.next))
    ? LIST_PAGE
    : null;
}

/** The cursor to ask the next page with, or null when there is none. */
export function nextCursor(value: JsonValue | undefined): string | null {
  const next = member(value, LIST_PAGE.next);
  return typeof next === 'string' ? next : null;
}

/** An `updateQuery` for `fetchMore`: the new items after the ones there. */
export function appendPage(operation: AdminOperation) {
  return (
    previous: OperationData,
    { fetchMoreResult }: { readonly fetchMoreResult: OperationData },
  ): OperationData => {
    const shown = member(previous, operation.name);
    const more = member(fetchMoreResult, operation.name);
    const items = member(shown, LIST_PAGE.items);
    const added = member(more, LIST_PAGE.items);
    if (!isJsonObject(shown) || !Array.isArray(items) || !Array.isArray(added)) {
      return previous;
    }
    return {
      ...previous,
      [operation.name]: {
        ...shown,
        [LIST_PAGE.items]: [...items, ...added],
        [LIST_PAGE.next]: member(more, LIST_PAGE.next) ?? null,
      },
    };
  };
}
