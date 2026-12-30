/**
 * What the library service answers, drawn by ReturnedFields with nothing of
 * the rest of the page around it. `?operation=` picks the operation,
 * `&variables=` its arguments as JSON, and `&structure` leaves the answer out.
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { answerValue } from '../../src/calls/call-operation.ts';
import { createServiceClient } from '../../src/calls/service-client.ts';
import { ReturnedFields, StoredText, type ListView } from '../../src/app/answer/index.ts';
import type { ActOnRecord } from '../../src/app/record/index.ts';
import { createLabelReader } from '../../src/records/labels.ts';
import type { AdminDescription, JsonValue } from '../../src/service/description.ts';
import { describe as describeModel } from '../fake/domain/describe.ts';
import { HANDLERS } from '../fake/domain/handlers.ts';
import { LIBRARY } from '../fake/domain/model.ts';
import { seed } from '../fake/domain/store.ts';
import { READ_SCOPE, TENANTS, WRITE_SCOPE } from '../fake/users.ts';
import './page.css';

const asked = new URLSearchParams(location.search);
const name = asked.get('operation') ?? 'books';
const variables = JSON.parse(asked.get('variables') ?? '{}') as Record<string, JsonValue>;

const data = seed().get(TENANTS.main)!;
const copies = Number(asked.get('books') ?? 0);
while (data.books.length < copies) {
  const n = data.books.length + 1;
  data.books.push({ ...structuredClone(data.books[n % 11]!), id: `01jdq8m2k4t9v6x3c5b8bk${String(n).padStart(4, '0')}` });
}

const description: AdminDescription = describeModel(LIBRARY, {
  tenantId: TENANTS.main,
  tenants: [TENANTS.main],
  roles: ['LIBRARIAN'],
  scopes: [READ_SCOPE, WRITE_SCOPE],
});
const operation = description.operations.find((one) => one.name === name)!;

/** The operation's data as the service would send it, aliases and all. */
function sent(operationName: string, args: Record<string, JsonValue>): Record<string, unknown> {
  const { aliases } = description.operations.find((one) => one.name === operationName)!;
  const value = JSON.parse(JSON.stringify(HANDLERS[operationName]!(data, args)), (_, one: unknown) => {
    const alias = aliases.find(({ type }) => type === (one as { __typename?: string } | null)?.__typename);
    if (!alias) return one;
    const { [alias.field]: aliased, ...rest } = one as Record<string, unknown>;
    return { ...rest, [alias.responseKey]: aliased };
  }) as unknown;
  return { [operationName]: value };
}

const looksUp = asked.get('labels') !== 'never';
const client = createServiceClient({
  signIn: {
    authorizationFor: async () => ({ is: 'given', header: 'Bearer none' }),
    refused: async () => ({ is: 'ended' }),
  },
  fetch: async (_url, init) => {
    if (!looksUp) return new Promise<Response>(() => {});
    const { query, variables: args } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, JsonValue> };
    const called = description.operations.find(({ document }) => document === query)!;
    return Response.json({ data: sent(called.name, args) });
  },
});
const labels = createLabelReader({ client, description, tenantId: description.tenantId, timeZone: 'America/Vancouver', locale: 'en-CA' });
const answer = asked.has('structure') ? undefined : answerValue(operation, sent(name, variables));
const shown = operation.actsOn && typeof variables.id === 'string' ? { query: name, records: [{ id: variables.id, path: operation.actsOn.idPath }] } : null;

function Answer() {
  const [views, setViews] = useState<Readonly<Record<string, ListView>>>({});
  const [acted, setActed] = useState('');
  const [act] = useState(() => (...[one, record]: Parameters<ActOnRecord>) => setActed(`${one.name} ${record.entity} ${record.id}`));
  const [choose] = useState(() => (list: string, view: ListView) => setViews((now) => ({ ...now, [list]: view })));
  const [listViews, setListViews] = useState({ views, choose, viewOf: (list: string): ListView => views[list] ?? 'blocks' });
  if (listViews.views !== views) setListViews({ views, choose, viewOf: (list) => views[list] ?? 'blocks' });
  return (
    <>
      <p data-testid="isolation">
        <span>before</span> <StoredText text={asked.get('stored') ?? ''} /> <span>after 123</span>
      </p>
      <output>{acted}</output>
      <ReturnedFields
        operation={operation}
        description={description}
        answer={answer}
        labels={labels}
        listViews={listViews}
        onAct={act}
        shown={shown}
        timeZone="America/Vancouver"
        locale="en-CA"
      />
    </>
  );
}

createRoot(document.getElementById('page')!).render(
  <MemoryRouter>
    <Answer />
  </MemoryRouter>,
);
