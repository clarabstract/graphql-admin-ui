import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { operationsByEntity } from '../../records/operations-by-entity.ts';
import type { AdminDescription } from '../../service/description.ts';
import { operationAddress, startAddress, type Place } from '../addresses.ts';
import { KindIcon, kindWords, OperationMarks } from './operation-marks.tsx';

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
  const element = useRef<HTMLElement>(null);
  const here = place.is === 'operation' ? `${place.kind} ${place.name}` : place.is;
  useEffect(() => {
    // Only the menu is scrolled, never the page.
    const menu = element.current;
    const link = menu?.querySelector('[aria-current="page"]');
    if (!menu || !link || menu.scrollHeight <= menu.clientHeight) return;
    const [box, at] = [menu.getBoundingClientRect(), link.getBoundingClientRect()];
    if (at.top < box.top || at.bottom > box.bottom) menu.scrollTop += at.top - box.top - box.height / 3;
  }, [here, groups, isOpen]);
  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- only hears keys pressed on the controls inside it
    <nav
      ref={element}
      className="operation-menu"
      aria-label="Menu"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return;
        event.preventDefault();
        close();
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
                    <Link className="menu-link" to={operationAddress(operation, tenantId)} replace={false} aria-current={isHere ? 'page' : undefined} title={kindWords(operation)} onClick={close}>
                      <KindIcon kind={operation.kind} />
                      <span className="menu-name">{operation.name}</span> <OperationMarks operation={operation} />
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
