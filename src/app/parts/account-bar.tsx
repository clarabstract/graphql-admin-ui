import { useId, useState } from 'react';
import { Link } from 'react-router';
import { startAddress } from '../addresses.ts';
import { StoredText } from '../answer/index.ts';

interface AccountBarProps {
  /** The service's, once it is known. */
  readonly serviceName: string | null;
  readonly tenantId: string | null;
  /** Every tenant there is to change to, the one it is in included. */
  readonly tenants: readonly string[];
  readonly onSignOut: () => void;
}

/** Where the person is and as whom, on every screen. */
export function AccountBar({ serviceName, tenantId, tenants, onSignOut }: AccountBarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const listId = useId();
  const others = tenants.filter((tenant) => tenant !== tenantId);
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
          Tenant <code>{tenantId}</code>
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
                  <code>
                    <StoredText text={tenant} />
                  </code>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
