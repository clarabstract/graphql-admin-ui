import type { ReactNode } from 'react';
import type { Session, SessionView } from '../../session/session.ts';
import { StoredText } from '../answer/index.ts';
import { ScreenHeading } from '../parts/screen-heading.tsx';

type NotSignedIn = Exclude<SessionView, { is: 'signed-in' }>;

interface SignInScreenProps {
  readonly session: Session;
  readonly view: NotSignedIn;
}

export function SignInScreen({ session, view }: SignInScreenProps) {
  return <main className="sign-in">{contentFor(session, view)}</main>;
}

function contentFor(session: Session, view: NotSignedIn): ReactNode {
  switch (view.is) {
    case 'loading':
      return <p role="status">Loading…</p>;
    case 'signing-in':
      return <p role="status">Signing you in…</p>;
    case 'details-failed':
      return (
        <>
          <ScreenHeading>Sign in</ScreenHeading>
          <p role="alert">How to sign in here couldn’t be loaded.</p>
          <button type="button" className="button button-main" onClick={() => session.retryDetails()}>
            Try again
          </button>
        </>
      );
    case 'sign-in':
      return (
        <>
          <ScreenHeading>Sign in</ScreenHeading>
          <Why view={view} />
          {view.why === 'token-not-checked' && (
            <button type="button" className="button button-main" onClick={() => session.tryTokenAgain()}>
              Try the same token again
            </button>
          )}
          {view.ways.issuer && (
            <button type="button" className="button button-main" onClick={() => session.signIn()}>
              Sign in
            </button>
          )}
          {view.ways.pasteToken && <PasteToken onToken={(text) => session.usePastedToken(text)} />}
        </>
      );
  }
}

/**
 * @spec(ui.screens.sign-in.states.ended)
 * @spec(ui.screens.sign-in.states.failed)
 * @spec(ui.screens.sign-in.states.token-refused)
 */
function Why({ view }: { readonly view: Extract<NotSignedIn, { is: 'sign-in' }> }) {
  switch (view.why) {
    case 'opened':
      return null;
    case 'ended':
      return <p role="status">Your sign-in has ended. Sign in again to go on.</p>;
    case 'failed':
      return <p role="alert">Signing in didn’t work.</p>;
    case 'signed-out':
      return (
        <p role="status">
          You are signed out.
          {view.issuerMayKnowThem && ' The place you sign in with may still know you in this browser.'}
        </p>
      );
    case 'token-refused':
      return (
        <p role="alert">
          The service didn’t accept your token.
          {view.message !== null && (
            <>
              {' '}
              It said: <StoredText text={view.message} />
            </>
          )}
        </p>
      );
    case 'token-not-checked':
      return <p role="alert">The service couldn’t check the token.</p>;
  }
}

/**
 * Not a password box, which the browser would offer to remember. The
 * stylesheet hides what is in it. React empties it once it is used.
 */
function PasteToken({ onToken }: { readonly onToken: (text: string) => void }) {
  return (
    <form
      className="paste-token"
      autoComplete="off"
      action={(data) => {
        const token = data.get('token');
        if (typeof token === 'string' && token.trim() !== '') onToken(token);
      }}
    >
      <label htmlFor="pasted-token">Token</label>
      <input
        id="pasted-token"
        name="token"
        className="hidden-text"
        type="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        required
      />
      <button type="submit" className="button">
        Use this token
      </button>
    </form>
  );
}
