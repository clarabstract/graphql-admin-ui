import { matchPath } from 'react-router';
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

export function operationAddress({ kind, name }: Pick<AdminOperation, 'kind' | 'name'>, tenantId: string, recordId?: string): string {
  const query = new URLSearchParams({ tenant: tenantId, ...(recordId === undefined ? {} : { record: recordId }) });
  return `/admin/${FOLDERS[kind]}/${name}?${query}`;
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
