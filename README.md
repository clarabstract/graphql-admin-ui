# graphql-admin-ui

![AI-DECLARATION: auto](https://img.shields.io/badge/䷼%20AI--DECLARATION-auto-ede9fe?labelColor=ede9fe)

> **Status: vibecoded, not reviewed.** Written by Claude, an AI coding agent,
> in unattended sessions from a brief; no human has read the code. Its tests
> drive a real Chrome, but against a fake service and a stand-in for Auth0, so
> treat it as unaudited: whoever signs in here can run every mutation their
> account may. Details in [AI-DECLARATION.md](AI-DECLARATION.md).

The admin page of a GraphQL service. It draws a form and an answer for every
query and mutation the signed-in person may run, from the description the
service gives of itself, so one build serves every service and nothing is
written per operation. What it does is in [spec/ui.yaml](spec/ui.yaml); how
it is put together is in [docs/architecture.md](docs/architecture.md).

## Usage

The page is a set of static files that
[admin-ui-surface](../admin-ui-surface) serves under `/admin/`, beside the
description they are drawn from:

```ts
import { readPageFiles } from 'graphql-admin-ui';

const files = readPageFiles(); // admin-ui-surface's `files` option
```

`readPageFiles()` gives `{ 'index.html': { contentType, body }, … }` and reads
the disk on each call. The files are also at `graphql-admin-ui/page/*`.

The page has no settings of its own. It gets everything from the service:

| Address | What the page takes from it |
| --- | --- |
| `/admin/sign-in.json` | how to sign in |
| `/admin/description.json` | the operations, their arguments and answers |
| `/graphql` | runs them |

It works under the Content Security Policy admin-ui-surface sends: no inline
script or style, no `eval`, no frame, and no origin but the service's and
the issuer's.

## Signing in

Through Auth0, with [its own library for single-page
apps](https://github.com/auth0/auth0-spa-js). The app at Auth0 has to be a
single-page application whose tokens are signed with RS256, and has to allow
the page's `/admin/` address for coming back from signing in and, with a
`state` in it, from signing out. For a sign-in to outlast its token, Auth0
also has to give the app refresh tokens. Without one the sign-in ends with
its token. The issuer has to be `https`, or `http` on
the same machine, with nothing in its path.

The token and the refresh token are held in memory only. The page renews
the token when less than a minute of it is left, and says so when it can't.
Signing out ends the refresh token. A reload or a new tab gets its own from
Auth0, without asking the person as long as Auth0 still knows them. A
service can also let people paste a token (`tokenByHand`).

## Development

```
npm test           # types, lint, unit tests, build, browser tests
npm run fake       # the built page with a fake service, to look at by hand
npx playwright test -c test/answer-page
```

The browser tests use the Chrome that is installed. Each starts a fake
service and issuer on free ports. `ADMIN_PAGE_DIR` points them at a build in
another folder. `npm run fake` takes `-- --token-by-hand` and `-- --no-app`.

## Choices the spec leaves open

- Query answers aren't merged in Apollo's cache, and nothing is shown before
  the service has said so: an answer stays what the service said at that time.
- Forms are submitted from `onSubmit`, not through a form's `action`, since
  React empties a form after its action.
- When an argument that is tied to a record has a default, and the record's
  current value isn't known, it starts left out. The service would then use
  the default, over what is stored. The form says so beside it.
- A code that Auth0 refuses to trade fails the sign-in, and so does a computer
  clock that is far off.
- Editing a text whose line ends are mixed makes them all `\n`.
- After a refused account, Sign in asks Auth0 to have the person sign in
  afresh. If they press Back there instead of signing in, the page signs in by
  itself again with the account Auth0 remembers. The next Sign in after the
  refusal asks afresh once more.
- If a list was changed before a sign-in in the middle of a form, its items are
  put back by position, marked to be checked.

- Where a query that lists records to pick from needs a page size, it is
  asked for 50 at a time. Else the service decides.
- A mutation given any record's ID counts as on that record: when it is
  refused, a query gone back to runs again.
- A label beside an ID in the list to pick from doesn't open its record,
  since that would lose the list.

## Not verified

- A real Auth0 tenant, or a real service: only the fakes in `test/fake`.
- Any browser but Chrome.
- A screen reader. The tests check names, roles, focus and the keyboard.
- Coming back to a page the browser kept whole (its back/forward cache).
- Lists of objects that are tied to records.

The script is one file of about 1 MB (300 kB compressed). Nothing is split
off or loaded later.
