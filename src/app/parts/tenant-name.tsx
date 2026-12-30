import type { TenantNames } from '../../service/description.ts';
import { StoredText } from '../answer/index.ts';

interface TenantNameProps {
  readonly tenantId: string;
  readonly names: TenantNames;
  /** Two tenants can have one name, and a name can look like an ID. */
  readonly withId: boolean;
}

/**
 * What a person calls the tenant, or its ID when it has no name.
 * @spec(ui.everywhere.one-tenant-at-a-time)
 * @spec(ui.everywhere.stored-text-is-text)
 */
export function TenantName({ tenantId, names, withId }: TenantNameProps) {
  const name = (Object.hasOwn(names, tenantId) && names[tenantId]) || '';
  const id = (
    <code>
      <StoredText text={tenantId} />
    </code>
  );
  if (name.trim() === '') return id;
  return (
    <>
      <span className="tenant-name">
        <StoredText text={name} />
      </span>
      {withId && (
        <>
          {' '}
          <span className="tenant-id">ID {id}</span>
        </>
      )}
    </>
  );
}
