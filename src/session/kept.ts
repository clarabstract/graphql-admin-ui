/**
 * Every key the page keeps in the browser's storage. Nothing else may
 * be stored, and the token is in none of them.
 *
 * | Key | Storage | Holds | Until |
 * | --- | --- | --- | --- |
 * | `trip` | session | `Trip`: what finishes a trip to the issuer | the page next opens in the tab, or a sign-out is heard |
 * | `a0.spajs.txs.<client ID>` | session | what Auth0's library finishes a sign-in with: the code verifier, the nonce and `state` | as `trip` |
 * | `ask-afresh` | session | that the last sign-in here failed or its token was refused at once | the service accepts a token from the issuer |
 * | `why-here` | session | a reason code and a sign-out's ID | they ask to sign in, a sign-in works, or a sign-out |
 * | `sign-out` | local | the ID of the last sign-out, random | the next sign-out replaces it |
 * | `signed-in-after` | local | the sign-out ID someone has signed in since | replaced |
 * | `issuer-done-after` | local | the sign-out ID the issuer no longer knows them from | replaced |
 * | `room` | local | padding, given up so that a sign-out fits a full storage | never |
 * | `brought-back:<id>` | local | a `KeptEntry`: encrypted values, whether an outcome is unknown | the tab is back, a sign-out in any tab, or 15 minutes, by any open page |
 * | `list-view` | local | blocks or table, written by the app | sign-out |
 *
 * The three sign-out keys are apart so that each has one meaning to
 * write: a sign-in that finishes while another tab signs out can then
 * never overwrite the sign-out.
 */
export const KEPT = {
  trip: 'graphql-admin-ui:trip',
  libraryTripPrefix: 'a0.spajs.txs.',
  askAfresh: 'graphql-admin-ui:ask-afresh',
  whyHere: 'graphql-admin-ui:why-here',
  signOut: 'graphql-admin-ui:sign-out',
  signedInAfter: 'graphql-admin-ui:signed-in-after',
  issuerDoneAfter: 'graphql-admin-ui:issuer-done-after',
  room: 'graphql-admin-ui:room',
  broughtBackPrefix: 'graphql-admin-ui:brought-back:',
  listView: 'graphql-admin-ui:list-view',
} as const;

export const BROUGHT_BACK_FOR_MS = 15 * 60 * 1000;
