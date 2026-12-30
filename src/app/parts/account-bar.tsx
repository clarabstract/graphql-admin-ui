import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { TenantNames } from '../../service/description.ts';
import { startAddress } from '../addresses.ts';
import type { Who } from '../../session/session.ts';
import { StoredText } from '../answer/index.ts';
import { TenantName } from './tenant-name.tsx';

interface AccountBarProps {
  /** The service's, once it is known. */
  readonly serviceName: string | null;
  readonly tenantId: string | null;
  /** Every tenant there is, the one it is in included. */
  readonly tenants: readonly string[];
  readonly names: TenantNames;
  readonly who: Who | null;
  readonly canChange: boolean;
  readonly onSignOut: () => void;
}

/**
 * Where the person is and as whom, on every screen.
 * @spec(ui.everywhere.who-is-signed-in)
 * @spec(ui.screens.start.actions.change-tenant)
 */
export function AccountBar({ serviceName, tenantId, tenants, names, who, canChange, onSignOut }: AccountBarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const listId = useId();
  const others = canChange ? tenants.filter((tenant) => tenant !== tenantId) : [];
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- only hears keys pressed on the controls inside it
    <header
      className="account-bar"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return;
        event.preventDefault();
        setIsOpen(false);
      }}
    >
      {serviceName !== null && (
        <Link className="service-name" to={startAddress(tenantId)}>
          <StoredText text={serviceName} />
        </Link>
      )}
      {tenantId !== null && (
        <span className="tenant">
          Tenant <TenantName tenantId={tenantId} names={names} withId={tenants.length > 1} />
        </span>
      )}
      {who !== null && (
        <span className="who">
          {who.is === 'email' ? (
            <>
              Signed in as{' '}
              <span className="who-name">
                <StoredText text={who.email} />
              </span>
            </>
          ) : (
            <>
              Signed in with account ID{' '}
              <code>
                <StoredText text={who.subject} />
              </code>
            </>
          )}
        </span>
      )}
      <span className="account-actions">
        {others.length > 0 && (
          <button type="button" className="button" aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} onClick={() => setIsOpen(!isOpen)}>
            Change tenant
          </button>
        )}
        <button type="button" className="button" onClick={onSignOut}>
          Sign out
        </button>
      </span>
      {isOpen && others.length > 0 && (
        <nav id={listId} className="tenant-list" aria-label="Other tenants">
          <ul>
            {others.map((tenant) => (
              <li key={tenant}>
                <Link to={startAddress(tenant)} onClick={() => setIsOpen(false)}>
                  <TenantName tenantId={tenant} names={names} withId />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
