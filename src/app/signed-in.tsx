import { ApolloProvider } from '@apollo/client/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useLocation, useNavigate, useNavigationType, type Location, type NavigationType } from 'react-router';
import { systemClock } from '../calls/clock.ts';
import { createServiceClient } from '../calls/service-client.ts';
import { goesStraightToConfirm } from '../records/id-only.ts';
import { readId } from '../service/addresses.ts';
import type { AdminDescription } from '../service/description.ts';
import type { Session, SessionView } from '../session/session.ts';
import { entryState, inTenant, operationAddress, placeOf, recordInAddress, visitKeyOf, type Place } from './addresses.ts';
import type { ListPath, ListView } from './answer/index.ts';
import { browserTimeZone } from './answer/value-text.tsx';
import { AccountBar } from './parts/account-bar.tsx';
import { OperationMenu } from './parts/operation-menu.tsx';
import { SignInAgain } from './parts/sign-in-again.ts';
import { AskDialog } from './parts/ask-dialog.tsx';
import { RecordLinks, type ActOnRecord } from './record/index.ts';
import { MutationScreen } from './screens/mutation-screen.tsx';
import { ChooseTenantScreen, LoadingScreen, NothingHereScreen, RefusedScreen, StartScreen, UnavailableScreen } from './screens/plain-screens.tsx';
import { QueryScreen } from './screens/query-screen.tsx';
import { useDescription } from './use-description.ts';
import { useListViews } from './use-list-views.ts';
import { freshId } from './visits/fresh-id.ts';
import { handOverOf, readHandedOver, type HandedOver } from './visits/hand-over-value.ts';
import { arrivedAt, EMPTY_MEMORY, isOutdated, withVisit, wouldLose, type Memory } from './visits/memory.ts';
import { followedTo, startVisit } from './visits/start-visit.ts';
import { createVisitActions } from './visits/visit-actions.ts';
import { hasUnsettled, type Visit } from './visits/visit.ts';

interface SignedInProps {
  readonly session: Session;
  readonly view: Extract<SessionView, { is: 'signed-in' }>;
}

interface BroughtBackTo {
  readonly visitKey: string;
  readonly value: HandedOver;
  readonly outcomeUnknown: boolean;
}

/**
 * The page of one sign-in, with all that is kept of it: a client of its
 * own, and the visits. Another sign-in gets another one.
 */
export function SignedIn({ session, view }: SignedInProps) {
  const { sessionId, signal, sending, hasEnded, renewals, who } = view;
  const [client] = useState(() =>
    createServiceClient({
      fetch: (input, init) => window.fetch(input, init),
      signIn: {
        authorizationFor: (url) => session.authorizationFor(sessionId, url),
        refused: (refusal) => session.serviceRefusedToken({ sessionId, ...refusal }),
      },
    }),
  );
  useEffect(() => {
    const forget = () => void client.clearStore().catch(() => {});
    if (signal.aborted) forget();
    else signal.addEventListener('abort', forget, { once: true });
  }, [client, signal]);

  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const address = useMemo(() => readAddress(location), [location]);
  const { visitKey, place, namedTenant } = address;

  const [memory, setMemory] = useState<Memory>(EMPTY_MEMORY);
  const [broughtBack, setBroughtBack] = useState<BroughtBackTo | null>(null);

  const { now, toChooseFrom, tenants, tenantNames, tryAgain, readAgain } = useDescription({
    client,
    tenantId: namedTenant,
    renewals,
    onDescribed({ tenantId }) {
      session.serviceAccepted({ sessionId, tenantId });
      const taken = session.takeHandOver({ sessionId, tenantId });
      const value = taken && readHandedOver(taken.value);
      if (taken?.outcomeUnknown) {
        // It stays unknown, so signing out still asks.
        signal.addEventListener('abort', session.trackUnsettled(), { once: true });
      }
      if (taken && value) setBroughtBack({ visitKey, value, outcomeUnknown: taken.outcomeUnknown });
    },
  });
  const description = now.is === 'described' ? now.description : null;
  const tenantId = description?.tenantId ?? namedTenant;

  const signInAgain = useRef<HTMLButtonElement>(null);
  const [askedInVain, setAskedInVain] = useState(0);
  useEffect(() => {
    if (askedInVain > 0) signInAgain.current?.focus();
  }, [askedInVain]);
  const [actions] = useState(() =>
    createVisitActions({
      client,
      clock: systemClock,
      signal,
      sending,
      trackUnsettled: () => session.trackUnsettled(),
      update: setMemory,
      onNothingSent: () => setAskedInVain((times) => times + 1),
      onDescriptionInDoubt: readAgain,
    }),
  );

  // Adjusted while drawing, so that no screen shows what is no longer so
  // and a visit is there to change by the time its screen is.
  const isAddressWhole = description !== null && address.tenantAsWritten === description.tenantId;
  const fresh = useMemo(() => startedAt(description, address, broughtBack), [description, address, broughtBack]);
  const upToDate = broughtUpToDate(memory, { entry: location.key, visitKey, confirmId: entryState(location.state).confirm ?? null, navigationType, description, fresh: isAddressWhole ? fresh : null });
  if (upToDate !== memory) setMemory(upToDate);
  const visit = upToDate.visits.get(visitKey) ?? null;

  // The address gets the tenant that was described, written the usual way.
  useEffect(() => {
    if (description && !isAddressWhole) {
      void navigate(inTenant(location, description.tenantId), { replace: true, state: location.state });
    }
  }, [description, isAddressWhole, location, navigate]);

  useEffect(() => {
    if (navigationType === 'PUSH') window.scrollTo(0, 0);
  }, [location.key, navigationType]);

  const hasNothingToKeep = hasEnded && !description;
  useEffect(() => {
    if (hasNothingToKeep) session.leaveEnded(sessionId);
  }, [hasNothingToKeep, session, sessionId]);

  const isLosing = wouldLose(memory);
  useEffect(() => {
    if (!isLosing) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [isLosing]);

  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        visitKeyOf(currentLocation) !== visitKeyOf(nextLocation) && hasUnsettled(memory.visits.get(visitKeyOf(currentLocation))),
      [memory.visits],
    ),
  );

  const serviceName = description?.name ?? null;
  const operationName = visit?.context.operation.name ?? null;
  useEffect(() => {
    if (serviceName === null) return;
    document.title = operationName === null ? serviceName : `${operationName} · ${serviceName}`;
    return () => {
      document.title = 'Admin';
    };
  }, [serviceName, operationName]);

  const [isAskingToSignOut, setIsAskingToSignOut] = useState(false);
  const signOut = () =>
    void session.anyUnsettled().then((isAny) => {
      if (isAny) setIsAskingToSignOut(true);
      else session.signOut();
    });

  const chooseView = useCallback(
    (list: ListPath, view: ListView) =>
      setMemory((before) => ({ ...before, listViews: new Map(before.listViews).set(list, view) })),
    [setMemory],
  );
  const listViews = useListViews(memory.listViews, chooseView);

  /** @spec(ui.screens.query.actions.act-on-record) */
  const act = useCallback<ActOnRecord>(
    (operation, record, path) => {
      if (!description) return;
      const id = freshId();
      const context = { description, operation, timeZone: browserTimeZone() };
      const opensConfirm = goesStraightToConfirm(description, operation, path);
      const openedOn = { id: record.id, path };
      const opened = startVisit(context, { openedOn, startedFrom: record, opensConfirm });
      setMemory((before) => withVisit(before, id, opened));
      void navigate(operationAddress(operation, description.tenantId, openedOn), { state: { visit: id } });
    },
    [description, navigate, setMemory],
  );

  const signInOnceMore = () => session.signInAgain({ sessionId, handOver: visit ? handOverOf(visit) : null });

  function screen() {
    if (toChooseFrom) {
      return (
        <ChooseTenantScreen
          tenants={toChooseFrom}
          names={tenantNames}
          chosen={namedTenant}
          failed={now.is === 'unavailable' && namedTenant !== null}
          isNotRenewed={now.is === 'unavailable' && now.isNotRenewed}
          onChoose={(chosen) =>
            chosen === namedTenant ? tryAgain() : void navigate(inTenant(location, chosen), { replace: true, state: location.state })
          }
          onTryAgain={tryAgain}
        />
      );
    }
    if (now.is === 'unavailable') return <UnavailableScreen isNotRenewed={now.isNotRenewed} onTryAgain={tryAgain} />;
    if (now.is === 'refused') return <RefusedScreen message={now.message} namesTenant={namedTenant !== null} />;
    if (!description || !isAddressWhole) return <LoadingScreen />;
    if (place.is === 'start') return <StartScreen key={location.key} description={description} />;
    if (!visit) return <NothingHereScreen key={location.key} tenantId={description.tenantId} />;
    if (visit.kind === 'query') {
      return (
        <QueryScreen
          key={visitKey}
          visitKey={visitKey}
          visit={visit}
          actions={actions}
          outdated={visit.run !== null && isOutdated(memory, visit.run)}
          listViews={listViews}
          onAct={act}
        />
      );
    }
    return (
      <MutationScreen
        key={visitKey}
        visitKey={visitKey}
        visit={visit}
        actions={actions}
        listViews={listViews}
        onAct={act}
        confirmId={entryState(location.state).confirm ?? null}
        onAsk={(confirm) => void navigate(location.pathname + location.search, { state: { visit: visitKey, confirm } })}
        onAnswered={() => void navigate(-1)}
      />
    );
  }

  return (
    <ApolloProvider client={client}>
      <AccountBar
        serviceName={serviceName}
        tenantId={tenantId}
        tenants={toChooseFrom ?? tenants}
        names={tenantNames}
        who={who}
        canChange={toChooseFrom === null}
        onSignOut={signOut}
      />
      {hasEnded && (
        <div className="sign-in-ended" role="alert">
          <p>
            Your sign-in has ended. What is on this screen is still here, but nothing is sent until you sign in again. What you typed in it comes back when you do.
          </p>
          <button
            ref={signInAgain}
            type="button"
            className="button button-main"
            onClick={signInOnceMore}
          >
            Sign in again
          </button>
        </div>
      )}
      <div className="menu-and-screen">
        {description && isAddressWhole && <OperationMenu description={description} place={place} />}
        <RecordLinks value={description}>
          <SignInAgain value={signInOnceMore}>
            <main>{screen()}</main>
          </SignInAgain>
        </RecordLinks>
      </div>
      {blocker.state === 'blocked' && (
        <AskDialog title="Leave this screen?" yes="Leave" no="Stay" onYes={() => blocker.proceed()} onNo={() => blocker.reset()}>
          A change is still being sent, or it isn’t known whether it was made. If you leave, the page stops trying.
        </AskDialog>
      )}
      {isAskingToSignOut && (
        <AskDialog title="Sign out?" yes="Sign out" no="Stay signed in" onYes={() => session.signOut()} onNo={() => setIsAskingToSignOut(false)}>
          A change is still being sent, or it isn’t known whether it was made, here or in another tab. Once you sign out, the page can’t tell you what came
          of it.
        </AskDialog>
      )}
    </ApolloProvider>
  );
}

interface Arrival {
  readonly entry: string;
  readonly visitKey: string;
  readonly confirmId: string | null;
  readonly navigationType: `${NavigationType}`;
  readonly description: AdminDescription | null;
  /** The visit to start when there is none. */
  readonly fresh: Visit | null;
}

/** The memory with this history entry's visit in it, as the service is described now. The same object when it was. */
function broughtUpToDate(before: Memory, { entry, visitKey, confirmId, navigationType, description, fresh }: Arrival): Memory {
  const memory = before.currentEntry === entry ? before : arrivedAt(before, { key: entry, visit: visitKey }, navigationType, confirmId);
  const kept = memory.visits.get(visitKey);
  if (!kept) return fresh ? withVisit(memory, visitKey, fresh) : memory;
  return description && kept.context.description.tenantId === description.tenantId
    ? withVisit(memory, visitKey, followedTo(kept, description))
    : memory;
}

interface Address {
  readonly visitKey: string;
  readonly place: Place;
  /** What isn't a tenant's ID counts as none. */
  readonly namedTenant: string | null;
  readonly tenantAsWritten: string | null;
  readonly search: string;
}

function readAddress(location: Location): Address {
  const query = new URLSearchParams(location.search);
  const tenantAsWritten = query.get('tenant');
  return {
    visitKey: visitKeyOf(location),
    place: placeOf(location.pathname),
    namedTenant: readId(tenantAsWritten),
    tenantAsWritten,
    search: location.search,
  };
}

/** A visit of the operation the address names, or null when it isn't offered. */
function startedAt(description: AdminDescription | null, { place, search, visitKey }: Address, broughtBack: BroughtBackTo | null): Visit | null {
  if (!description || place.is !== 'operation') return null;
  const operation = description.operations.find(({ kind, name }) => kind === place.kind && name === place.name);
  if (!operation) return null;
  const isForIt =
    broughtBack?.visitKey === visitKey && broughtBack.value.kind === operation.kind && broughtBack.value.name === operation.name;
  return startVisit(
    { description, operation, timeZone: browserTimeZone() },
    { openedOn: recordInAddress(operation, search), handedOver: isForIt ? broughtBack : undefined },
  );
}
