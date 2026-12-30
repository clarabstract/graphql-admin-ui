import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { AdminDescription, TenantNames } from '../../service/description.ts';
import { operationAddress, startAddress } from '../addresses.ts';
import { StoredText } from '../answer/index.ts';
import { KindIcon, OperationMarks } from '../parts/operation-marks.tsx';
import { ScreenHeading } from '../parts/screen-heading.tsx';
import { TenantName } from '../parts/tenant-name.tsx';

export function LoadingScreen({ children = 'Loading the service…' }: { readonly children?: ReactNode }) {
  return (
    <p className="loading" role="status">
      {children}
    </p>
  );
}

interface UnavailableScreenProps {
  /** Nothing was asked of the service, as the sign-in couldn't be renewed. */
  readonly isNotRenewed: boolean;
  readonly onTryAgain: () => void;
}

export function UnavailableScreen({ isNotRenewed, onTryAgain }: UnavailableScreenProps) {
  return (
    <>
      <ScreenHeading>The service couldn’t be loaded</ScreenHeading>
      <p role="alert">
        {isNotRenewed ? 'Your sign-in couldn’t be renewed just now, so nothing was sent.' : 'It can’t be reached, or it failed.'} You are still signed in.
      </p>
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

/**
 * Signing out is in the bar above it, as on every screen.
 * @spec(ui.everywhere.description-refused)
 */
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
  readonly names: TenantNames;
  readonly chosen: string | null;
  readonly failed: boolean;
  readonly isNotRenewed: boolean;
  readonly onChoose: (tenantId: string) => void;
  readonly onTryAgain: () => void;
}

/**
 * @spec(ui.screens.choose-tenant.shows.tenants)
 * @spec(ui.screens.choose-tenant.actions.choose)
 */
export function ChooseTenantScreen({ tenants, names, chosen, failed, isNotRenewed, onChoose, onTryAgain }: ChooseTenantScreenProps) {
  const isLoading = chosen !== null && !failed;
  const chosenName = chosen !== null && <TenantName tenantId={chosen} names={names} withId />;
  return (
    <>
      <ScreenHeading>Choose a tenant</ScreenHeading>
      <p>Everything you see and run is in one tenant.</p>
      <ul className="tenants">
        {tenants.map((tenant) => (
          <li key={tenant}>
            <button type="button" className="button" disabled={isLoading} aria-pressed={tenant === chosen} onClick={() => onChoose(tenant)}>
              <TenantName tenantId={tenant} names={names} withId />
            </button>
          </li>
        ))}
      </ul>
      <div role="status">
        {isLoading && (
          <p>
            Loading tenant {chosenName}…
          </p>
        )}
        {failed && (
          <p className="is-bad">
            Tenant {chosenName} couldn’t be loaded.{' '}
            {isNotRenewed ? 'Your sign-in couldn’t be renewed just now, so nothing was sent.' : 'The service can’t be reached, or it failed.'}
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
              <h2 id={`operations-${kind}`}>
                <KindIcon kind={kind} />
                {title}
              </h2>
              <ul>
                {listed.map((operation) => (
                  <li key={operation.name}>
                    <Link to={operationAddress(operation, tenantId)}>{operation.name}</Link>
                    <span>
                      <OperationMarks operation={operation} words />{' '}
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
