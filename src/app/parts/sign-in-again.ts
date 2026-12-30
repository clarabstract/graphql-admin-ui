import { createContext } from 'react';

/**
 * Takes the person to sign in again once the sign-in has ended. For what covers the page's own button.
 * @spec(ui.everywhere.sign-in-ends-midway)
 */
export const SignInAgain = createContext<(() => void) | null>(null);
