import { createRoot } from 'react-dom/client';
import { realBrowser } from '../session/browser.ts';
import { connectAuth0 } from '../session/issuer.ts';
import { createSession } from '../session/session.ts';
import { App, createPageRouter } from './app.tsx';
import './styles.css';

// The session first: it cleans the address before the router reads it.
const session = createSession(realBrowser(), connectAuth0);
const router = createPageRouter(session);

// React would put what is thrown in the console, and it can hold a value.
const keepQuiet = { onCaughtError: () => {}, onUncaughtError: () => {}, onRecoverableError: () => {} };
createRoot(document.getElementById('page')!, keepQuiet).render(<App router={router} />);
