import { createContext, use } from 'react';
import { useLocation } from 'react-router';
import { entityNamed, queryNamed } from '../../records/description-index.ts';
import type { AdminDescription } from '../../service/description.ts';
import { operationAddress } from '../addresses.ts';

/** The description that records on the screen can be opened with. */
export const RecordLinks = createContext<AdminDescription | null>(null);

/** Where a record shows on its own, or null when no query finds it by its ID or it is on that screen already. */
export function useRecordAddress(entity: string, id: string): string | null {
  const description = use(RecordLinks);
  const { pathname, search } = useLocation();
  const findById = description && entityNamed(description, entity)?.findById;
  const query = findById && queryNamed(description, findById.operation);
  if (!query) return null;
  const address = operationAddress(query, description.tenantId, id);
  return address === pathname + search ? null : address;
}
