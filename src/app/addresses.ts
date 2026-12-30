import { matchPath } from 'react-router';
import { isActsOnPath, singleRecordIds } from '../forms/control-kind.ts';
import type { PlacedId } from '../forms/record-id.ts';
import { readId } from '../service/addresses.ts';
import type { AdminOperation } from '../service/description.ts';

/** What an address of the page is for, whoever may see it. */
export type Place =
  | { readonly is: 'start' }
  | { readonly is: 'operation'; readonly kind: AdminOperation['kind']; readonly name: string }
  | { readonly is: 'nowhere' };

const FOLDERS = { query: 'queries', mutation: 'mutations' } as const;

export function placeOf(pathname: string): Place {
  if (pathname === '/admin' || pathname === '/admin/') return { is: 'start' };
  for (const kind of ['query', 'mutation'] as const) {
    const match = matchPath({ path: `/admin/${FOLDERS[kind]}/:name`, caseSensitive: true }, pathname);
    if (match?.params.name) return { is: 'operation', kind, name: match.params.name };
  }
  return { is: 'nowhere' };
}

export function startAddress(tenantId: string | null): string {
  return tenantId === null ? '/admin/' : `/admin/?${new URLSearchParams({ tenant: tenantId })}`;
}

export function operationAddress(operation: AdminOperation, tenantId: string, record?: PlacedId): string {
  const query = new URLSearchParams({ tenant: tenantId });
  if (record) {
    query.set('record', record.id);
    if (!isActsOnPath(operation, record.path)) query.set('place', record.path.join('.'));
  }
  return `/admin/${FOLDERS[operation.kind]}/${operation.name}?${query}`;
}

/**
 * The record an address of the operation opens it on, or null without one that it can go in.
 * @spec(ui.screens.query.rules.filling-in)
 * @spec(ui.screens.mutation.rules.filling-in)
 */
export function recordInAddress(operation: AdminOperation, search: string): PlacedId | null {
  const query = new URLSearchParams(search);
  const id = readId(query.get('record'));
  const place = query.get('place');
  const path = place === null ? operation.actsOn?.idPath : singleRecordIds(operation).find((taken) => taken.path.join('.') === place)?.path;
  return id === null || path === undefined ? null : { id, path };
}

/** The same address, in this tenant. */
export function inTenant(location: { readonly pathname: string; readonly search: string }, tenantId: string): string {
  const query = new URLSearchParams(location.search);
  query.set('tenant', tenantId);
  return `${location.pathname === '/admin' ? '/admin/' : location.pathname}?${query}`;
}

/**
 * All that the page puts in a history entry: IDs it made up. Without the
 * memory they lead to, as after a reload, they say nothing.
 */
export interface EntryState {
  /** The visit it shows, when that isn't the entry's own. */
  readonly visit?: string;
  /** The question whether to send that it asks. */
  readonly confirm?: string;
}

export function entryState(state: unknown): EntryState {
  if (typeof state !== 'object' || state === null) return {};
  const { visit, confirm } = state as Record<string, unknown>;
  return {
    ...(typeof visit === 'string' ? { visit } : {}),
    ...(typeof confirm === 'string' ? { confirm } : {}),
  };
}

/** Which visit a history entry shows. */
export function visitKeyOf(location: { readonly key: string; readonly state: unknown }): string {
  return entryState(location.state).visit ?? location.key;
}
