import type { Plugin } from 'graphql-yoga';
import type { Caller } from 'graphql-command-runner';
import { type TokenCheck } from 'jwt-tenant-auth';
import { type Logger } from './logging.ts';
/** The most a token check refusal's body may hold, in bytes. */
export declare const MAX_REFUSAL_BODY_BYTES = 1024;
/** What the surface uses of jwt-tenant-auth's `TokenCheck`. */
export type SurfaceTokenCheck = Pick<TokenCheck, 'authenticate'>;
/** The caller the token check put on this request's server context, if any. */
export declare function callerOf(context: unknown): Caller | undefined;
/**
 * The token check, in Yoga's `onRequest`, which runs before anything reads
 * the body. It puts itself first among every plugin's `onRequest` hooks (as
 * Yoga's own config plugin does), so none of Yoga's built-in request hooks,
 * such as the health check, answers a request before the token is checked.
 *
 * A refusal answers at once with `Connection: close` (the surface then
 * destroys the connection once the answer is written); a caller goes on the
 * request's own server context, which Yoga uses as the GraphQL context.
 *
 * `tenantNotNamed` is bad input here, at once: a GraphQL request names its
 * tenant only in the `Tenant-Id` header, so there is nothing further to read.
 * The surface never picks one of the token's tenants for it, even when only
 * one is left, and doesn't send the list.
 */
export declare function useAuthenticateFirst(tokenCheck: SurfaceTokenCheck, logger: Logger): Plugin;
