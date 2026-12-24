import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { isDestructive } from '../../records/id-only.ts';
import { operationsByEntity } from '../../records/operations-by-entity.ts';
import type { AdminDescription } from '../../service/description.ts';
import { operationAddress, startAddress, type Place } from '../addresses.ts';

interface OperationMenuProps {
  readonly description: AdminDescription;
  readonly place: Place;
}

/** The way to every operation, beside every screen. */
export function OperationMenu({ description, place }: OperationMenuProps) {
  const id = useId();
  // Only in a narrow window, where it is folded away until asked for.
  const [isOpen, setIsOpen] = useState(false);
  const groups = useMemo(() => operationsByEntity(description), [description]);
  const { tenantId } = description;
  const close = () => setIsOpen(false);
  return (
    <nav
      className="operation-menu"
      aria-label="Menu"
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <button type="button" className="button menu-button" aria-expanded={isOpen} aria-controls={id} onClick={() => setIsOpen(!isOpen)}>
        Menu
      </button>
      <div id={id} className={isOpen ? 'menu-groups is-open' : 'menu-groups'}>
        <Link className="menu-link" to={startAddress(tenantId)} aria-current={place.is === 'start' ? 'page' : undefined} onClick={close}>
          Overview
        </Link>
        {groups.map(({ entity, operations }) => (
          <section key={entity ?? ''} aria-labelledby={`${id}-${entity ?? ''}`}>
            <h2 id={`${id}-${entity ?? ''}`}>{entity ?? 'Other'}</h2>
            <ul>
              {operations.map((operation) => {
                const isHere = place.is === 'operation' && place.kind === operation.kind && place.name === operation.name;
                return (
                  <li key={`${operation.kind} ${operation.name}`}>
                    {/* Never `replace`, so that going back leads to the form they were filling in, also of the same operation. */}
                    <Link className="menu-link" to={operationAddress(operation, tenantId)} replace={false} aria-current={isHere ? 'page' : undefined} onClick={close}>
                      {operation.name}
                      {isDestructive(operation) && (
                        <>
                          {' '}
                          <span className="destroys">destroys</span>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}
