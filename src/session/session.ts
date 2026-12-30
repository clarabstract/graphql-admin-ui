import type { SignInDetails } from '../service/description.ts';
import {
  DESCRIPTION_PATH,
  TENANT_HEADER,
  readId,
} from '../service/addresses.ts';
import {
  safeReturnAddress,
  takeIssuerAnswer,
  type IssuerAnswer,
} from './address.ts';
import type { Browser } from './browser.ts';
import { asObject, randomText, readObject } from './encoding.ts';
import { fetchJson } from './fetch-json.ts';
import {
  createHandOverStore,
  isExpired,
  openHandOver,
  sealHandOver,
  type HandOver,
  type HandOverFor,
  type SealedHandOver,
} from './hand-over.ts';
import type { ConnectIssuer } from './issuer.ts';
import { BROUGHT_BACK_FOR_MS, KEPT } from './kept.ts';
import { endRefreshToken, renewTokens, type Tokens } from './refresh-token.ts';
import { fetchSignInDetails, type SignInApp } from './sign-in-details.ts';
import { createSignOutMark } from './sign-out-mark.ts';
import { isBearerToken, readPerson, type Person } from './token.ts';
import { createUnsettled } from './unsettled.ts';

/** The ways to sign in that the service offers. */
export interface WaysIn {
  readonly issuer: boolean;
  readonly pasteToken: boolean;
}

export type SignInReason =
  /** Nothing to explain: they opened the page. */
  | { readonly why: 'opened' }
  | { readonly why: 'ended' }
  | { readonly why: 'failed' }
  | { readonly why: 'signed-out'; readonly issuerMayKnowThem: boolean }
  /** `message` is the service's, null when it isn't known (any more). */
  | { readonly why: 'token-refused'; readonly message: string | null }
  /** `tryTokenAgain` checks the same pasted token again. */
  | { readonly why: 'token-not-checked' };

/** Only to show: nothing goes by it. */
export type Who =
  | { readonly is: 'email'; readonly email: string }
  /** The issuer's name for the account, where no address is known. */
  | { readonly is: 'account'; readonly subject: string };

/** An immutable picture of the session. It never holds the token. */
export type SessionView =
  | { readonly is: 'loading' }
  | { readonly is: 'details-failed' }
  /** Going to the issuer, just back, or checking a pasted token. */
  | { readonly is: 'signing-in' }
  | ({ readonly is: 'sign-in'; readonly ways: WaysIn } & SignInReason)
  | {
      readonly is: 'signed-in';
      /** Random, and new for each sign-in. */
      readonly sessionId: string;
      /** Fires when the page has to let go of all it has of this sign-in. */
      readonly signal: AbortSignal;
      /** Fires when nothing more can be sent, `signal` included. */
      readonly sending: AbortSignal;
      /** It is over, and the screen stays until they ask to sign in. */
      readonly hasEnded: boolean;
      /** How often it was renewed. */
      readonly renewals: number;
      /** Null when the token doesn't say. */
      readonly who: Who | null;
    };

/** What a call to the service may be sent with. */
export type Authorization =
  /** The value of its `Authorization` header. */
  | { readonly is: 'given'; readonly header: string }
  /** The sign-in couldn't be renewed just now. The next call tries again. */
  | { readonly is: 'not-renewed' }
  | { readonly is: 'ended' };

/**
 * Calls that name a `sessionId` do nothing for a sign-in that has
 * ended, so a late answer can't touch the next person's.
 */
export interface Session {
  readonly subscribe: (changed: () => void) => () => void;
  readonly getView: () => SessionView;
  retryDetails(): void;
  /** The person asks to go to the issuer. */
  signIn(): void;
  usePastedToken(text: string): void;
  tryTokenAgain(): void;
  /** Ask first when `anyUnsettled` says so. */
  signOut(): void;
  /**
   * For a call to this origin, renewing the sign-in first when it needs
   * it. `ended` for any other origin. Never rejects.
   */
  authorizationFor(sessionId: string, url: string): Promise<Authorization>;
  /** The service answered with the description of this tenant. */
  serviceAccepted(accepted: {
    readonly sessionId: string;
    readonly tenantId: string;
  }): void;
  /**
   * The service answered UNAUTHENTICATED or 401. What it gives is for
   * sending that call once more.
   */
  serviceRefusedToken(refused: {
    readonly sessionId: string;
    /** What the call was sent with. */
    readonly header: string;
    /** The service's. */
    readonly message: string | null;
    /** The call has been sent once more already. */
    readonly isLast: boolean;
  }): Promise<Authorization>;
  /** The person asks to, on the screen of a sign-in that has ended. */
  signInAgain(from: {
    readonly sessionId: string;
    readonly handOver: HandOver | null;
  }): void;
  /** There is no screen to keep, so the sign-in screen shows. */
  leaveEnded(sessionId: string): void;
  /** Once, after `serviceAccepted` for the same tenant. */
  takeHandOver(from: {
    readonly sessionId: string;
    readonly tenantId: string;
  }): HandOver | null;
  /** For a submission while it is sent or its outcome is unknown. */
  trackUnsettled(): () => void;
  /** In any open tab, or one that is at the issuer to sign in again. */
  anyUnsettled(): Promise<boolean>;
}

/** What this tab keeps while it is at the issuer. */
interface Trip {
  readonly purpose: 'sign-in' | 'sign-out';
  readonly state: string;
  /** The last sign-out when it left. */
  readonly signOutId: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly returnTo: string;
  /**
   * It asks the issuer to sign them in afresh because of the sign-out
   * `signOutId`, so that one is done there once this is.
   */
  readonly settlesSignOut: boolean;
  readonly handOver: { readonly id: string; readonly key: string } | null;
}

/** The tab is back with the answer it asked for. */
interface Returned {
  readonly answer: IssuerAnswer;
  readonly trip: Trip;
  readonly sealed: SealedHandOver | null;
}

interface SignedIn {
  readonly sessionId: string;
  readonly ender: AbortController;
  readonly sendingEnder: AbortController;
  /** Null for a pasted token. */
  readonly app: SignInApp | null;
  readonly who: Who | null;
  /** Null once the sign-in has ended. */
  held: HeldTokens | null;
  /** The one renewal under way. */
  renewing: Promise<Authorization> | null;
  renewals: number;
  accepted: { readonly person: Person | null; readonly tenantId: string } | null;
}

interface HeldTokens extends Tokens {
  readonly gotAt: { readonly now: number; readonly ticks: number };
}

/** What they entered, for once they are signed in again. */
interface Held {
  readonly expires: number;
  readonly unsettled: boolean;
  /** Where they were. On the sign-in screen they can go back from it. */
  readonly address: string;
  /** Null when it can't be tied to a person. */
  content: HandOverFor | null;
  readonly release: () => void;
}

type WhyHere =
  | 'failed'
  | 'token-refused'
  | 'ended'
  | 'signed-out'
  | 'issuer-signed-out';

const REFUSED_AT_ONCE_MS = 60_000;
const RENEW_WITH_LESS_THAN_MS = 60_000;
/** How long signing out waits for the refresh token to be ended. */
const END_TOKEN_WAIT_MS = 2_000;

/** Call it before anything renders: it first cleans the address. */
export function createSession(
  browser: Browser,
  connect: ConnectIssuer,
): Session {
  const answer = takeIssuerAnswer(browser);

  const mark = createSignOutMark(browser);
  const handOvers = createHandOverStore(browser, mark.id);
  const unsettled = createUnsettled(browser);
  const listeners = new Set<() => void>();

  let view: SessionView = Object.freeze({ is: 'loading' });
  let details: SignInDetails | null = null;
  /** The sign-out this tab last acted on. */
  let knownSignOut = mark.id();
  let signedIn: SignedIn | null = null;
  let pastedToken: string | null = null;
  let held: Held | null = null;
  /** Whatever is under way: a trip, a code or a pasted token. */
  let work = new AbortController();
  let returned = comeBack();

  browser.onSharedChange((key) => {
    if (key === null || key === KEPT.signOut) noticeSignOut();
    if (key === null || key.startsWith(KEPT.broughtBackPrefix)) {
      handOvers.sweep();
    }
  });
  browser.channel.listen((message) => {
    // It can be here before the storage of the other tab is.
    const id = asObject(message)?.['signedOut'];
    if (typeof id === 'string' && id !== knownSignOut) hearSignOut();
  });
  browser.onShownAgain(noticeSignOut);
  void loadDetails();

  function comeBack(): Returned | null {
    const trip = readTrip(browser.tabStore.get(KEPT.trip));
    browser.tabStore.remove(KEPT.trip);
    const isAsked =
      answer !== null &&
      trip !== null &&
      answer.state === trip.state &&
      trip.signOutId === knownSignOut;
    if (!isAsked || trip.purpose === 'sign-out') dropTrip();
    handOvers.sweep();
    const entry = trip?.handOver ? handOvers.take(trip.handOver.id) : null;
    if (mark.isSignedOut()) browser.sharedStore.remove(KEPT.listView);
    if (!isAsked) return null;
    if (trip.purpose === 'sign-out') {
      if (!answer.isError && answer.code === null) {
        mark.issuerDoneAfter(trip.signOutId);
        noteWhyHere('issuer-signed-out');
      }
      return null;
    }
    // Now rather than when signed in, so that the router starts there.
    browser.replaceAddress(
      safeReturnAddress(trip.returnTo, browser.location.origin),
    );
    if (entry) hold(null, entry.unsettled, entry.expires);
    return {
      answer,
      trip,
      sealed:
        trip.handOver && entry?.sealed
          ? { ...trip.handOver, sealed: entry.sealed }
          : null,
    };
  }

  function show(next: SessionView): void {
    view = Object.freeze(next);
    for (const changed of [...listeners]) changed();
  }

  function showSignIn(reason: SignInReason): void {
    if (!details) return;
    const ways = Object.freeze({
      issuer: details.app !== null,
      pasteToken: details.tokenByHand,
    });
    show({ is: 'sign-in', ways, ...reason });
  }

  function showSignedOut(issuerMayKnowThem: boolean): void {
    showSignIn({
      why: 'signed-out',
      issuerMayKnowThem: issuerMayKnowThem && details?.app !== null,
    });
  }

  async function loadDetails(): Promise<void> {
    show({ is: returned ? 'signing-in' : 'loading' });
    try {
      details = await fetchSignInDetails(browser, new AbortController().signal);
    } catch {
      show({ is: 'details-failed' });
      return;
    }
    if (noticeSignOut()) return;
    const { app } = details;
    if (returned && app) {
      const back = returned;
      returned = null;
      await finishSignIn(app, back);
    } else {
      returned = null;
      dropTrip();
      dropHeld();
      decideWithoutSignIn();
    }
  }

  function decideWithoutSignIn(): void {
    const why = readWhyHere();
    if (why === 'failed' || why === 'ended') showSignIn({ why });
    else if (why === 'token-refused') showSignIn({ why, message: null });
    else if (why !== null || mark.isSignedOut()) {
      showSignedOut(why !== 'issuer-signed-out');
    } else if (!signInByItself()) showSignIn({ why: 'opened' });
  }

  /** False, and nothing done, where the person has to ask for it. */
  function signInByItself(): boolean {
    if (
      !details?.app ||
      details.tokenByHand ||
      readWhyHere() !== null ||
      mark.isSignedOut() ||
      !mark.canBeKept()
    ) {
      return false;
    }
    void leaveToSignIn(details.app, { isAskedFor: false });
    return true;
  }

  function startWork(): AbortSignal {
    work.abort();
    work = new AbortController();
    return work.signal;
  }

  /** Whether what `signal` was for is over, a sign-out just now included. */
  function isOver(signal: AbortSignal): boolean {
    return noticeSignOut() || signal.aborted;
  }

  /** @spec(ui.screens.sign-in.actions.sign-in) */
  async function leaveToSignIn(
    app: SignInApp,
    { isAskedFor }: { readonly isAskedFor: boolean },
  ): Promise<void> {
    const signal = startWork();
    const signOutId = knownSignOut;
    const settlesSignOut = isAskedFor && mark.issuerMayKnowThem();
    const afresh =
      settlesSignOut ||
      (isAskedFor && browser.tabStore.get(KEPT.askAfresh) !== null);
    show({ is: 'signing-in' });
    try {
      const issuer = connect(app);
      if (held && !isStillFor(held)) dropHeld();
      const id = handOvers.newId();
      const sealed = held?.content
        ? await sealHandOver(browser, id, held.content)
        : null;
      await issuer.startSignIn({ afresh }, (url, state) => {
        if (isOver(signal)) {
          dropTrip();
          return;
        }
        // From here to the end nothing else can run in this tab.
        const isKept =
          held !== null &&
          (sealed !== null || held.unsettled) &&
          handOvers.keep(id, {
            expires: held.expires,
            signOutId,
            unsettled: held.unsettled,
            sealed: sealed?.sealed ?? null,
          });
        const isTripKept = keepTrip({
          purpose: 'sign-in',
          state,
          settlesSignOut,
          signOutId,
          issuer: app.issuer,
          clientId: app.clientId,
          returnTo: addressNow(),
          handOver: isKept ? { id, key: sealed?.key ?? '' } : null,
        });
        if (!isTripKept) {
          handOvers.take(id);
          throw new Error('The browser keeps nothing for this tab.');
        }
        browser.location.replace(url);
      });
    } catch {
      if (!isOver(signal)) failSignIn();
    }
  }

  async function finishSignIn(app: SignInApp, back: Returned): Promise<void> {
    const signal = startWork();
    const { trip, sealed } = back;
    show({ is: 'signing-in' });
    try {
      // Also when the rest fails: they may ask to sign in once more.
      const content = sealed ? await openHandOver(browser, sealed) : null;
      if (isOver(signal)) return;
      if (held) held.content = content;
      const { code, state, isError, issuer } = back.answer;
      if (
        isError ||
        code === null ||
        state === null ||
        (issuer !== null && issuer !== app.issuer) ||
        trip.issuer !== app.issuer ||
        trip.clientId !== app.clientId
      ) {
        throw new Error('The issuer gave no code.');
      }
      const tokens = await connect(app).finishSignIn({ code, state });
      const isGood = isBearerToken(tokens.accessToken);
      if (isOver(signal) || !isGood) {
        if (tokens.refreshToken !== null) {
          void endRefreshToken(browser, app, tokens.refreshToken);
        }
        if (isGood) return;
        throw new Error('That is no bearer token.');
      }
      mark.signedInAfter(trip.signOutId);
      if (trip.settlesSignOut) mark.issuerDoneAfter(trip.signOutId);
      startSignedIn(tokens, app, tokens.email);
    } catch {
      if (!isOver(signal)) failSignIn();
    }
  }

  function failSignIn(): void {
    dropTrip();
    browser.tabStore.set(KEPT.askAfresh, 'yes');
    noteWhyHere('failed');
    showSignIn({ why: 'failed' });
  }

  function startSignedIn(
    { accessToken, refreshToken, expiresIn }: Tokens,
    app: SignInApp | null,
    email: string | null,
  ): void {
    browser.tabStore.remove(KEPT.whyHere);
    signedIn = {
      sessionId: randomText(browser),
      ender: new AbortController(),
      sendingEnder: new AbortController(),
      app,
      who: whoIs(email, accessToken),
      held: heldNow({ accessToken, refreshToken, expiresIn }),
      renewing: null,
      renewals: 0,
      accepted: null,
    };
    showSignedIn(signedIn);
  }

  function showSignedIn(now: SignedIn): void {
    show({
      is: 'signed-in',
      sessionId: now.sessionId,
      signal: now.ender.signal,
      sending: now.sendingEnder.signal,
      hasEnded: now.held === null,
      renewals: now.renewals,
      who: now.who,
    });
  }

  /** @spec(ui.everywhere.token-in-memory-only) */
  function heldNow(tokens: Tokens): HeldTokens {
    const { clock } = browser;
    return { ...tokens, gotAt: { now: clock.now(), ticks: clock.ticks() } };
  }

  /**
   * Settles when the issuer was asked, or at once with nothing to end.
   * @spec(ui.everywhere.leaves-nothing-behind)
   */
  function letGoOfTokens(now: SignedIn): Promise<void> {
    const { app, held: tokens } = now;
    now.held = null;
    return app && tokens?.refreshToken
      ? endRefreshToken(browser, app, tokens.refreshToken)
      : Promise.resolve();
  }

  /** The screen goes. The promise is that of `letGoOfTokens`. */
  function endSignedIn(): Promise<void> {
    const ended = signedIn;
    if (!ended) return Promise.resolve();
    signedIn = null;
    const isAsked = letGoOfTokens(ended);
    ended.sendingEnder.abort();
    ended.ender.abort();
    return isAsked;
  }

  /**
   * The sign-in ended by itself, so the screen stays if there is one.
   * @spec(ui.everywhere.sign-in-ends-midway)
   */
  function endMidway(now: SignedIn, reason: EndReason): Authorization {
    const isFirst = now.accepted === null;
    const isRefusedAtOnce =
      reason.is === 'refused' && now.app !== null && isJustGot(now.held);
    const isTokenRefused =
      isFirst &&
      reason.is === 'refused' &&
      (isRefusedAtOnce || now.app === null);
    if (isRefusedAtOnce) {
      browser.tabStore.set(KEPT.askAfresh, 'yes');
      noteWhyHere(isFirst ? 'token-refused' : 'ended');
    }
    if (reason.is === 'token-dead') now.held = null;
    if (isFirst) {
      void endSignedIn();
      showSignIn(
        isTokenRefused
          ? { why: 'token-refused', message: reason.message }
          : { why: 'ended' },
      );
    } else {
      void letGoOfTokens(now);
      now.sendingEnder.abort();
      showSignedIn(now);
    }
    return { is: 'ended' };
  }

  /**
   * One at a time: whoever needs it waits for the one under way.
   * @spec(ui.everywhere.renews-by-itself)
   */
  function renew(now: SignedIn): Promise<Authorization> {
    now.renewing ??= renewOnce(now).finally(() => {
      now.renewing = null;
    });
    return now.renewing;
  }

  /** @spec(ui.everywhere.renewal-fails) */
  async function renewOnce(now: SignedIn): Promise<Authorization> {
    const { app, held: before } = now;
    if (!app || !before?.refreshToken) return { is: 'ended' };
    const renewal = await renewTokens(browser, app, before.refreshToken);
    const next =
      renewal.is === 'renewed'
        ? renewal.tokens.refreshToken
        : renewal.is === 'no-answer'
          ? renewal.refreshToken
          : null;
    if (current(now.sessionId)?.held !== before) {
      if (next !== null) void endRefreshToken(browser, app, next);
      return { is: 'ended' };
    }
    if (next !== null) now.held = { ...before, refreshToken: next };
    if (renewal.is === 'no-answer') return { is: 'not-renewed' };
    if (renewal.is === 'refused') {
      return endMidway(now, {
        is: renewal.isTokenDead ? 'token-dead' : 'not-renewable',
      });
    }
    const { accessToken, expiresIn } = renewal.tokens;
    const person = readPerson(accessToken);
    const personBefore = readPerson(before.accessToken);
    if (
      !person ||
      person.issuer !== personBefore?.issuer ||
      person.subject !== personBefore.subject
    ) {
      return endMidway(now, { is: 'not-renewable' });
    }
    const refreshToken = next ?? before.refreshToken;
    now.held = heldNow({ accessToken, refreshToken, expiresIn });
    now.renewals += 1;
    showSignedIn(now);
    return given(now.held);
  }

  /** Below zero when it has run out, null when it isn't known. */
  function msLeft({ expiresIn, gotAt }: HeldTokens): number | null {
    return expiresIn === null ? null : expiresIn * 1000 - msSince(gotAt);
  }

  /** By both clocks: the ticks may stop while the computer sleeps. */
  function msSince(at: HeldTokens['gotAt']): number {
    const { clock } = browser;
    return Math.max(clock.ticks() - at.ticks, clock.now() - at.now);
  }

  function isJustGot(tokens: HeldTokens | null): boolean {
    return tokens !== null && msSince(tokens.gotAt) < REFUSED_AT_ONCE_MS;
  }

  async function checkPastedToken(token: string): Promise<void> {
    const signal = startWork();
    show({ is: 'signing-in' });
    const query = new URLSearchParams(browser.location.search);
    const tenantId = readId(query.get('tenant'));
    try {
      const { status, body } = await fetchJson(
        browser,
        browser.location.origin + DESCRIPTION_PATH,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            ...(tenantId === null ? {} : { [TENANT_HEADER]: tenantId }),
          },
        },
        signal,
      );
      if (isOver(signal)) return;
      const answered = asObject(body);
      const message = answered?.['message'];
      const isRefusal = typeof message === 'string';
      if (status === 401) {
        pastedToken = null;
        showSignIn({
          why: 'token-refused',
          message: isRefusal ? message : null,
        });
        return;
      }
      // A 400 or 403 of the token check's is about a good token. The
      // app reads the description itself and shows what it says.
      const isGood =
        (status === 200 && answered !== null) ||
        ((status === 400 || status === 403) && isRefusal);
      if (!isGood) throw new Error('The service did not check the token.');
      pastedToken = null;
      mark.signedInAfter(knownSignOut);
      startSignedIn(
        { accessToken: token, refreshToken: null, expiresIn: null },
        null,
        null,
      );
    } catch {
      if (!isOver(signal)) showSignIn({ why: 'token-not-checked' });
    }
  }

  /**
   * Lets go of everything this tab has of the person. The promise is that
   * of `letGoOfTokens`.
   */
  function letGo(): Promise<void> {
    work.abort();
    pastedToken = null;
    returned = null;
    dropHeld();
    dropTrip();
    browser.tabStore.remove(KEPT.whyHere);
    return endSignedIn();
  }

  function noticeSignOut(): boolean {
    if (mark.id() === knownSignOut) return false;
    hearSignOut();
    return true;
  }

  /** @spec(ui.everywhere.signed-out-stays-out) */
  function hearSignOut(): void {
    knownSignOut = mark.id();
    void letGo();
    handOvers.sweep();
    if (details) showSignedOut(true);
    else if (view.is === 'signing-in') show({ is: 'loading' });
  }

  /** @spec(ui.screens.start.actions.sign-out) */
  async function leaveToSignOut(
    app: SignInApp,
    isTokenEnded: Promise<void>,
  ): Promise<void> {
    const signal = startWork();
    try {
      await inTime(isTokenEnded, END_TOKEN_WAIT_MS);
      if (signal.aborted) return;
      const issuer = connect(app);
      const state = randomText(browser);
      const isTripKept = keepTrip({
        purpose: 'sign-out',
        state,
        signOutId: knownSignOut,
        issuer: app.issuer,
        clientId: app.clientId,
        returnTo: '',
        settlesSignOut: false,
        handOver: null,
      });
      if (isTripKept) await issuer.leaveToSignOut(state);
    } catch {
      // The screen already says that the issuer may still know them.
    }
  }

  /** Settles with `done`, or after `ms` without it. */
  function inTime(done: Promise<void>, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const cancel = browser.clock.after(ms, resolve);
      void done.then(() => {
        cancel();
        resolve();
      });
    });
  }

  function keepTrip(trip: Trip): boolean {
    return browser.tabStore.set(KEPT.trip, JSON.stringify(trip));
  }

  /** Also what Auth0's library keeps of it. */
  function dropTrip(): void {
    browser.tabStore.remove(KEPT.trip);
    for (const key of browser.tabStore.keys()) {
      if (key.startsWith(KEPT.libraryTripPrefix)) browser.tabStore.remove(key);
    }
  }

  function noteWhyHere(why: WhyHere): void {
    browser.tabStore.set(KEPT.whyHere, `${why}:${knownSignOut}`);
  }

  /** What was noted before another sign-out no longer counts. */
  function readWhyHere(): WhyHere | null {
    const [why, signOutId] =
      browser.tabStore.get(KEPT.whyHere)?.split(':') ?? [];
    return signOutId === knownSignOut &&
      (why === 'failed' ||
        why === 'token-refused' ||
        why === 'ended' ||
        why === 'signed-out' ||
        why === 'issuer-signed-out')
      ? why
      : null;
  }

  function hold(
    content: HandOverFor | null,
    isUnsettled: boolean,
    expires: number,
  ): void {
    dropHeld();
    held = {
      content,
      unsettled: isUnsettled,
      address: addressNow(),
      expires,
      release: isUnsettled ? unsettled.track() : () => {},
    };
  }

  function addressNow(): string {
    const { pathname, search } = browser.location;
    return pathname + search;
  }

  /** It is in time, and they are where they were. */
  function isStillFor({ expires, address }: Held): boolean {
    return (
      !isExpired(expires, browser.clock.now()) && address === addressNow()
    );
  }

  function dropHeld(): void {
    held?.release();
    held = null;
  }

  function current(sessionId: string): SignedIn | null {
    if (noticeSignOut()) return null;
    return signedIn?.sessionId === sessionId ? signedIn : null;
  }

  /** What they entered on the screen that is about to go. */
  function holdFor(now: SignedIn, handOver: HandOver | null): void {
    const person = now.accepted?.person;
    const isUnsettled =
      handOver?.outcomeUnknown === true || unsettled.anyHere();
    dropHeld();
    if (!handOver && !isUnsettled) return;
    hold(
      handOver && person ? { ...handOver, person } : null,
      isUnsettled,
      browser.clock.now() + BROUGHT_BACK_FOR_MS,
    );
  }

  return {
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    getView: () => view,

    retryDetails() {
      if (view.is === 'details-failed') void loadDetails();
    },

    signIn() {
      noticeSignOut();
      if (!details?.app || view.is !== 'sign-in') return;
      pastedToken = null;
      browser.tabStore.remove(KEPT.whyHere);
      void leaveToSignIn(details.app, { isAskedFor: true });
    },

    usePastedToken(text) {
      noticeSignOut();
      if (!details?.tokenByHand || view.is !== 'sign-in') return;
      const token = text.trim();
      if (!isBearerToken(token)) {
        pastedToken = null;
        showSignIn({ why: 'token-refused', message: null });
        return;
      }
      pastedToken = token;
      void checkPastedToken(token);
    },

    tryTokenAgain() {
      if (noticeSignOut() || view.is !== 'sign-in') return;
      if (pastedToken !== null) void checkPastedToken(pastedToken);
    },

    signOut() {
      if (!signedIn) return;
      const { id, kept } = mark.signOut();
      knownSignOut = mark.id();
      browser.channel.post({ signedOut: id });
      const isTokenEnded = letGo();
      if (!kept) noteWhyHere('signed-out');
      showSignedOut(true);
      if (details?.app) void leaveToSignOut(details.app, isTokenEnded);
    },

    async authorizationFor(sessionId, url) {
      const { origin } = browser.location;
      if (!URL.canParse(url, origin) || new URL(url, origin).origin !== origin) {
        return { is: 'ended' };
      }
      const now = current(sessionId);
      if (!now?.held) return { is: 'ended' };
      if (now.renewing) return now.renewing;
      const left = msLeft(now.held);
      if (left === null) return given(now.held);
      if (now.held.refreshToken !== null) {
        return left < RENEW_WITH_LESS_THAN_MS ? renew(now) : given(now.held);
      }
      return left > 0 ? given(now.held) : endMidway(now, { is: 'run-out' });
    },

    serviceAccepted({ sessionId, tenantId }) {
      const now = current(sessionId);
      if (!now?.held) return;
      if (now.app) browser.tabStore.remove(KEPT.askAfresh);
      const person = readPerson(now.held.accessToken);
      now.accepted = { person, tenantId };
      const content = held?.content;
      if (
        !held ||
        !content ||
        content.person.issuer !== person?.issuer ||
        content.person.subject !== person.subject ||
        !isSameTenant(content.tenantId, tenantId) ||
        !isStillFor(held)
      ) {
        dropHeld();
      }
    },

    async serviceRefusedToken({ sessionId, header, message, isLast }) {
      const now = current(sessionId);
      if (!now?.held) return { is: 'ended' };
      if (now.renewing) return now.renewing;
      const { held: tokens } = now;
      // Renewed since that call was sent.
      if (headerOf(tokens) !== header) return given(tokens);
      return isLast || tokens.refreshToken === null || isJustGot(tokens)
        ? endMidway(now, { is: 'refused', message })
        : renew(now);
    },

    signInAgain({ sessionId, handOver }) {
      const now = current(sessionId);
      if (!now || now.held || !details) return;
      holdFor(now, handOver);
      void endSignedIn();
      browser.tabStore.remove(KEPT.whyHere);
      if (details.app && !details.tokenByHand) {
        void leaveToSignIn(details.app, { isAskedFor: true });
      } else {
        showSignIn({ why: 'ended' });
      }
    },

    leaveEnded(sessionId) {
      const now = current(sessionId);
      if (!now || now.held) return;
      holdFor(now, null);
      void endSignedIn();
      showSignIn({ why: 'ended' });
    },

    takeHandOver({ sessionId, tenantId }) {
      const accepted = current(sessionId)?.accepted;
      if (
        !held?.content ||
        !accepted ||
        !isSameTenant(accepted.tenantId, tenantId) ||
        !isSameTenant(held.content.tenantId, tenantId)
      ) {
        return null;
      }
      const { value, outcomeUnknown } = held.content;
      const isTooOld = isExpired(held.expires, browser.clock.now());
      const taken = { value, tenantId: held.content.tenantId, outcomeUnknown };
      dropHeld();
      return isTooOld ? null : taken;
    },

    trackUnsettled: () => unsettled.track(),
    anyUnsettled: async () =>
      handOvers.anyUnsettled() || (await unsettled.anyInOpenTabs()),
  };
}

type EndReason =
  | { readonly is: 'refused'; readonly message: string | null }
  /** The issuer said so of the refresh token, which needs no ending. */
  | { readonly is: 'token-dead' }
  | { readonly is: 'not-renewable' }
  | { readonly is: 'run-out' };

/** @spec(ui.everywhere.who-is-signed-in) */
function whoIs(email: string | null, accessToken: string): Who | null {
  if (email !== null) return { is: 'email', email };
  const person = readPerson(accessToken);
  return person && { is: 'account', subject: person.subject };
}

const headerOf = ({ accessToken }: Tokens): string => `Bearer ${accessToken}`;

const given = (tokens: Tokens): Authorization => ({
  is: 'given',
  header: headerOf(tokens),
});

function isSameTenant(one: string, other: string): boolean {
  const id = readId(one);
  return id !== null && id === readId(other);
}

function readTrip(text: string | null): Trip | null {
  const trip = readObject(text);
  const isWhole =
    trip !== null &&
    ['state', 'signOutId', 'issuer', 'clientId'].every(
      (name) => typeof trip[name] === 'string',
    );
  return isWhole ? (trip as unknown as Trip) : null;
}
