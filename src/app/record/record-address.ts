import { createContext, use } from 'react';
import { useLocation } from 'react-router';
import { entityNamed, queryNamed } from '../../records/description-index.ts';
import type { AdminDescription } from '../../service/description.ts';
import { samePath } from '../../forms/control-kind.ts';
import { readId } from '../../service/addresses.ts';
import { operationAddress, placeOf, recordInAddress } from '../addresses.ts';

/** The description that records on the screen can be opened with. */
export const RecordLinks = createContext<AdminDescription | null>(null);

/** Where a record shows on its own, or null when no query finds it by its ID or it is on that screen already. */
export function useRecordAddress(entity: string, id: string): string | null {
  const description = use(RecordLinks);
  const { pathname, search } = useLocation();
  const findById = description && entityNamed(description, entity)?.findById;
  const query = findById && queryNamed(description, findById.operation);
  if (!query) return null;
  const record = { id, path: findById.idPath };
  const place = placeOf(pathname);
  const here = place.is === 'operation' && place.kind === 'query' && place.name === query.name ? recordInAddress(query, search) : null;
  const isHere =
    here !== null &&
    here.id === readId(id) &&
    samePath(here.path, record.path) &&
    readId(new URLSearchParams(search).get('tenant')) === readId(description.tenantId);
  return isHere ? null : operationAddress(query, description.tenantId, record);
}
