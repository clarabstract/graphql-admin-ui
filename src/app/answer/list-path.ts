import type { AdminOperation, ResponseShape } from '../../service/description.ts';

/**
 * Which list of an operation's answer it is, whatever item of another list
 * it is in: `query:shelfReport[].books`. No two operations share one.
 */
export type ListPath = string;

export type ListView = 'blocks' | 'table';

/** How each list is shown. A new object whenever a view has changed. */
export interface ListViews {
  readonly viewOf: (list: ListPath) => ListView;
  readonly choose: (list: ListPath, view: ListView) => void;
}

export const rootPath = (operation: Pick<AdminOperation, 'kind' | 'name'>): ListPath => `${operation.kind}:${operation.name}`;
export const fieldPath = (path: ListPath, field: string): ListPath => `${path}.${field}`;
export const itemPath = (path: ListPath): ListPath => `${path}[]`;
/** Two declared errors can have a field of the same name. */
export const errorPath = (path: ListPath, typeName: string): ListPath => `${path}<${typeName}>`;

/** Whether a list that isn't empty can be a table: its items are of a type with fields. */
export function canBeTable(shape: Extract<ResponseShape, { kind: 'list' }>): boolean {
  return shape.item.kind === 'object' || shape.item.kind === 'link';
}
