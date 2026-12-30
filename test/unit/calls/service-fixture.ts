import type { CallSignIn } from '../../../src/calls/sending-with-sign-in.ts';
import type {
  AdminDescription,
  AdminOperation,
  AdminOutputField,
  AdminType,
  JsonValue,
  ResponseShape,
  SpecItem,
} from '../../../src/service/description.ts';

export const TENANT = '01j00000000000000000000001';
export const OTHER_TENANT = '01j00000000000000000000002';

export const property = (entity: string, name: string): SpecItem => ({
  kind: 'property',
  entity,
  property: name,
});

export const output = (
  name: string,
  type: string,
  refersTo: SpecItem | null = null,
): AdminOutputField => ({ name, type, description: null, refersTo });

export const object = (
  name: string,
  fields: readonly AdminOutputField[],
  refersTo: SpecItem | null = null,
): AdminType => ({ kind: 'object', name, description: null, refersTo, fields });

export const scalar = (type: string, nullable = false): ResponseShape => ({
  kind: 'scalar',
  type,
  nullable,
});

export function operation(
  given: Partial<AdminOperation> & Pick<AdminOperation, 'name' | 'document'>,
): AdminOperation {
  return {
    kind: 'query',
    description: null,
    effect: given.kind === 'mutation' ? 'WRITE' : null,
    idempotent: given.kind === 'mutation',
    recordIds: given.actsOn
      ? [{ entity: given.actsOn.entity, path: given.actsOn.idPath, inList: false }]
      : [],
    aliases: [],
    arguments: [],
    versionArgument: null,
    argumentsSchema: {},
    returns: 'Boolean!',
    responseShape: scalar('Boolean'),
    actsOn: null,
    ...given,
  };
}

export const argument = (
  name: string,
  type: string,
  refersTo: SpecItem | null = null,
) => ({ name, type, description: null, refersTo });

export function describe(
  given: Partial<AdminDescription> = {},
): AdminDescription {
  return {
    name: 'rooms',
    description: null,
    tenantId: TENANT,
    tenants: [TENANT],
    operations: [],
    types: [],
    entities: [],
    ...given,
  };
}

export interface Sent {
  readonly url: string;
  readonly init: RequestInit;
  readonly headers: Headers;
  readonly body: {
    readonly query: string;
    readonly variables: Record<string, JsonValue>;
  };
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const refusal = (code: string, message = 'No.', status = 200) =>
  json({ errors: [{ message, extensions: { code } }] }, status);

/** A `fetch` that notes each call and answers as told. */
export function fakeFetch(
  answer: (sent: Sent, index: number) => Response | Promise<Response>,
) {
  const sent: Sent[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const one: Sent = {
      url,
      init,
      headers: new Headers(init.headers),
      body:
        typeof init.body === 'string'
          ? (JSON.parse(init.body) as Sent['body'])
          : ({} as Sent['body']),
    };
    sent.push(one);
    return answer(one, sent.length - 1);
  }) as typeof globalThis.fetch;
  return { fetch, sent };
}

/** A sign-in with this token, then each of `next` as one is refused. */
export function signedIn(
  token: string,
  next: readonly string[] = [],
  refusals: unknown[] = [],
): CallSignIn {
  const left = [...next];
  const give = (one: string) =>
    ({ is: 'given', header: `Bearer ${one}` }) as const;
  return {
    authorizationFor: async () => give(token),
    async refused(refusal) {
      refusals.push(refusal);
      const one = left.shift();
      return one === undefined ? { is: 'ended' } : give(one);
    },
  };
}
