/** Who can sign in to the fakes, and the constants both of them share. */

export const TENANTS = {
  main: '01jdq8m2k4t9v6x3c5b7n0mn01',
  annex: '01jdq8m2k4t9v6x3c5b7n0an02',
} as const;

export const AUDIENCE = 'https://library.example/api';
export const CLIENT_ID = 'library-admin';
export const READ_SCOPE = 'library:read';
export const WRITE_SCOPE = 'library:write';
export const ADMIN_SCOPE = 'library:admin';
/** What the page asks the issuer for, and an access token's own scopes without the last. */
export const SIGN_IN_SCOPES = [READ_SCOPE, WRITE_SCOPE, ADMIN_SCOPE, 'offline_access'] as const;

const NAMESPACE = 'https://library.example/claims/';
export const CLAIMS = {
  userId: `${NAMESPACE}user_id`,
  tenants: `${NAMESPACE}tenants`,
  defaultTenant: `${NAMESPACE}default_tenant`,
  tenantNames: `${NAMESPACE}tenant_names`,
} as const;

export type Role = 'LIBRARIAN' | 'READER';

export interface FakeUser {
  /** The internal user ID. */
  readonly id: string;
  /** The issuer's subject. */
  readonly sub: string;
  readonly tenants: Readonly<Record<string, readonly Role[]>>;
  readonly defaultTenant?: string;
  /** By tenant. One left out has no name in the token. */
  readonly tenantNames?: Readonly<Record<string, string>>;
}

function user(
  name: string,
  id: string,
  tenants: Record<string, Role[]>,
  defaultTenant?: string,
  tenantNames?: Record<string, string>,
): FakeUser {
  return {
    id,
    sub: `auth0|${name}`,
    tenants,
    ...(defaultTenant === undefined ? {} : { defaultTenant }),
    ...(tenantNames === undefined ? {} : { tenantNames }),
  };
}

const { main, annex } = TENANTS;
export const TENANT_NAMES = { [main]: 'Main Street', [annex]: 'The <b>Annex</b>' } as const;

export const USERS = {
  /** Every operation, in two tenants, `main` by default. */
  librarian: user('librarian', '01jdq8m2k4t9v6x3c5b7n0vs01', { [main]: ['LIBRARIAN'], [annex]: ['LIBRARIAN'] }, main, TENANT_NAMES),
  /** Only the queries `shelf`, `book`, `books` and `shelves`, in `main`. */
  reader: user('reader', '01jdq8m2k4t9v6x3c5b7n0vs02', { [main]: ['READER'] }, main),
  /** Two tenants, one of them without a name, and no default: has to choose. */
  roamer: user('roamer', '01jdq8m2k4t9v6x3c5b7n0vs03', { [main]: ['LIBRARIAN'], [annex]: ['READER'] }, undefined, { [main]: TENANT_NAMES[main] }),
  /** A member of `main` with no role: nothing to run. */
  idle: user('idle', '01jdq8m2k4t9v6x3c5b7n0vs04', { [main]: [] }, main),
  /** In no tenant: the description is refused with 403. */
  outsider: user('outsider', '01jdq8m2k4t9v6x3c5b7n0vs05', {}),
} satisfies Record<string, FakeUser>;

export type UserName = keyof typeof USERS;

/** As an ID token gives it. */
export const emailOf = (name: UserName): string => `${name}@library.example`;

/** The claims of an access token for `name`, but for `iss`, `exp` and `iat`. */
export function claimsFor(name: UserName, scopes: string = `${READ_SCOPE} ${WRITE_SCOPE} ${ADMIN_SCOPE}`): Record<string, unknown> {
  const u: FakeUser = USERS[name];
  return {
    sub: u.sub,
    aud: AUDIENCE,
    scope: scopes,
    [CLAIMS.userId]: u.id,
    [CLAIMS.tenants]: u.tenants,
    ...(u.defaultTenant === undefined ? {} : { [CLAIMS.defaultTenant]: u.defaultTenant }),
    ...(u.tenantNames === undefined ? {} : { [CLAIMS.tenantNames]: u.tenantNames }),
  };
}
