import { useEffect, useSyncExternalStore } from 'react';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { Session } from '../session/session.ts';
import { watchPresses } from './parts/same-press.ts';
import { ScreenHeading } from './parts/screen-heading.tsx';
import { SignInScreen } from './sign-in/sign-in-screen.tsx';
import { SignedIn } from './signed-in.tsx';

/** One route: which screen an address shows depends on the description. */
export function createPageRouter(session: Session) {
  return createBrowserRouter([{ path: '*', element: <Page session={session} />, errorElement: <Broken /> }]);
}

interface AppProps {
  readonly router: ReturnType<typeof createPageRouter>;
}

export function App({ router }: AppProps) {
  useEffect(watchPresses, []);
  // Without `onError` an error goes to the console, and it can hold a value.
  return <RouterProvider router={router} onError={() => {}} />;
}

function Page({ session }: { readonly session: Session }) {
  const view = useSyncExternalStore(session.subscribe, session.getView);
  return view.is === 'signed-in' ? (
    <SignedIn key={view.sessionId} session={session} sessionId={view.sessionId} signal={view.signal} />
  ) : (
    <SignInScreen session={session} view={view} />
  );
}

function Broken() {
  return (
    <main>
      <ScreenHeading>This page broke</ScreenHeading>
      <p role="alert">It hit a fault of its own and can’t go on. If you were sending something, check whether it was done.</p>
      <button type="button" className="button button-main" onClick={() => window.location.reload()}>
        Load it again
      </button>
    </main>
  );
}
