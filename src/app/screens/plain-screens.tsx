import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { AdminDescription } from '../../service/description.ts';
import { operationAddress, startAddress } from '../addresses.ts';
import { StoredText } from '../answer/index.ts';
import { ScreenHeading } from '../parts/screen-heading.tsx';

export function LoadingScreen({ children = 'Loading the service…' }: { readonly children?: ReactNode }) {
  return (
    <p className="loading" role="status">
      {children}
    </p>
  );
}

export function UnavailableScreen({ onTryAgain }: { readonly onTryAgain: () => void }) {
  return (
    <>
      <ScreenHeading>The service couldn’t be loaded</ScreenHeading>
      <p role="alert">It can’t be reached, or it failed. You are still signed in.</p>
      <div className="buttons">
        <button type="button" className="button button-main" onClick={onTryAgain}>
          Try again
        </button>
      </div>
    </>
  );
}

interface RefusedScreenProps {
  readonly message: string;
  /** Whether the address names a tenant. */
  readonly namesTenant: boolean;
}

/** Signing out is in the bar above it, as on every screen. */
export function RefusedScreen({ message, namesTenant }: RefusedScreenProps) {
  return (
    <>
      <ScreenHeading>The service refused</ScreenHeading>
      <p role="alert">
        It said: <StoredText text={message} />
      </p>
      {namesTenant && (
        <p>
          <Link to={startAddress(null)}>Go to the start screen without this tenant</Link>
        </p>
      )}
    </>
  );
}

export function NothingHereScreen({ tenantId }: { readonly tenantId: string }) {
  return (
    <>
      <ScreenHeading>Nothing here for you</ScreenHeading>
      <p>This address leads to nothing that you can run in this tenant.</p>
      <p>
        <Link to={startAddress(tenantId)}>Go to the start screen</Link>
      </p>
    </>
  );
}

interface ChooseTenantScreenProps {
  readonly tenants: readonly string[];
  readonly chosen: string | null;
  readonly failed: boolean;
  readonly onChoose: (tenantId: string) => void;
  readonly onTryAgain: () => void;
}

export function ChooseTenantScreen({ tenants, chosen, failed, onChoose, onTryAgain }: ChooseTenantScreenProps) {
  const isLoading = chosen !== null && !failed;
  return (
    <>
      <ScreenHeading>Choose a tenant</ScreenHeading>
      <p>Everything you see and run is in one tenant.</p>
      <ul className="tenants">
        {tenants.map((tenant) => (
          <li key={tenant}>
            <button type="button" className="button" disabled={isLoading} aria-pressed={tenant === chosen} onClick={() => onChoose(tenant)}>
              <code>
                <StoredText text={tenant} />
              </code>
            </button>
          </li>
        ))}
      </ul>
      <div role="status">
        {isLoading && (
          <p>
            Loading tenant <code>{chosen}</code>…
          </p>
        )}
        {failed && (
          <p className="is-bad">
            Tenant <code>{chosen}</code> couldn’t be loaded. The service can’t be reached, or it failed.
          </p>
        )}
      </div>
      {failed && (
        <div className="buttons">
          <button type="button" className="button button-main" onClick={onTryAgain}>
            Try again
          </button>
        </div>
      )}
    </>
  );
}

export function StartScreen({ description }: { readonly description: AdminDescription }) {
  const { name, operations, tenantId } = description;
  const groups = [
    { title: 'Queries', kind: 'query' },
    { title: 'Mutations', kind: 'mutation' },
  ] as const;
  return (
    <>
      <ScreenHeading>
        <StoredText text={name} />
      </ScreenHeading>
      {description.description !== null && (
        <p className="lead">
          <StoredText text={description.description} />
        </p>
      )}
      {operations.length === 0 && <p>There is nothing you can run in this tenant.</p>}
      {groups.map(({ title, kind }) => {
        const listed = operations.filter((operation) => operation.kind === kind);
        return (
          listed.length > 0 && (
            <section key={kind} className="operations" aria-labelledby={`operations-${kind}`}>
              <h2 id={`operations-${kind}`}>{title}</h2>
              <ul>
                {listed.map((operation) => (
                  <li key={operation.name}>
                    <Link to={operationAddress(operation, tenantId)}>{operation.name}</Link>
                    <span>
                      {operation.effect === 'DESTRUCTIVE' && (
                        <>
                          <strong className="tag-destroys">Destroys</strong>{' '}
                        </>
                      )}
                      {operation.description !== null && <StoredText text={operation.description} />}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </>
  );
}
