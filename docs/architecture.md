# How the page is put together

`spec/ui.yaml` says what the page does. This says where each part of it
lives. A single React app, built by Vite into files a host serves under
`/admin/` with a strict Content Security Policy: no inline script or
style, no `eval` or `new Function`, no `data:` URL, no other origin but
the issuer's.

| Folder | Holds | React? |
| --- | --- | --- |
| `src/service` | The description's types, addresses, type references | no |
| `src/session` | Signing in and out, the token, what's kept for the trip to the issuer, what tabs tell each other | no |
| `src/calls` | Apollo Client, its one link, submissions with their tries | no |
| `src/forms` | A form's value, how it starts, what it sends, what's wrong with it | model no, `controls/` yes |
| `src/records` | Which values are records, their labels, states and offers, how a value reads | no |
| `src/app` | The router, the screens and what is kept per visit | yes |

Everything outside `src/app` and `src/forms/controls` is plain
TypeScript with no DOM rendering, and takes its clock, storage, fetch
and random source as arguments where a test needs to replace them.

## State

- **What comes from the service** goes through Apollo Client. The
  description is a query too (`calls/description-query.ts`): the link
  answers it from `/admin/description.json`. Query answers live in the
  Apollo cache with normalising off, since an answer shows what the
  service said then. A mutation's outcome is kept with its visit.
- **A visit** is one history entry, by React Router's `location.key`. Its
  form, last run or submission are kept in `useState` in the component
  above the screens, never in `history.state`: the spec keeps values out
  of the browser's history. A reload forgets them.
  `app/visits/memory.ts` counts what may have made an answer out of date:
  a mutation that ran or may have, and any operation on a record that was
  refused or found none. Coming back to a query from before the last of
  those runs it again.
- **The token** is in the session object's closure and nowhere else.
- **Browser storage** holds only what `session/kept.ts` lists, and the
  last list view chosen (`use-local-storage-state`).

## Signing in

`session/issuer.ts` is the only file that knows Auth0. It wraps
`@auth0/auth0-spa-js` behind three calls: leave to sign in, trade the
code, leave to sign out. The library does the PKCE, `state` and `nonce`
work and checks the ID token. The rest of `src/session` decides when to
leave, what a tab keeps for the trip and what the other tabs hear, and
its unit tests pass their own `ConnectIssuer`.

The library is held to the spec in four ways:

- Its caches are in memory, and it is told to forget after each code is
  traded, so the token stays in the session object only.
- What it keeps in `sessionStorage` for a trip (`a0.spajs.txs.*`) is
  removed when the trip is over or dropped.
- Its silent renewal is never used: it needs a frame or a refresh
  token, and the spec has neither. When a token runs out, the page goes
  to the issuer again.
- It writes the cookie `auth0.<client ID>.is.authenticated`, which holds
  only `true`, and removes it in the same turn. Only a page closed in
  between leaves it, for a day.
- It sends the code again, up to three times, when the issuer gives no
  answer.
- It sends its own name and version to the issuer with each trip.

## Forms

A `FormState` is a tree with the shape of the arguments. Each place in it
is left out, null, blank (needed and not given yet) or has a value, and
knows who gave it: nobody, the record or the person. Text is kept exactly
as typed; turning it into what is sent happens in `toVariables`.

## Submissions

`calls/submission.ts` runs one submission: its tries, the waits, the 60
seconds, late answers. It knows nothing of React and reports each change
as a new `SubmissionState`.

Once something is sent, Send stays where it is and does nothing, and what
can be done next has buttons beside it. So however often Send is pressed,
it sends once. A refused form can be sent again at once, and Confirm can
appear under the pointer, so for those two `app/parts/same-press.ts` takes
a press in about the same place within 700 ms of the last one as part of
it, unless a value was changed in between. A held Enter is one press.
