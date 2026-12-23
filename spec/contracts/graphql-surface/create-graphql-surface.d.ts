import type { IncomingMessage, ServerResponse } from 'node:http';
import { type SurfaceTokenCheck } from './authenticate-plugin.ts';
import { type Logger } from './logging.ts';
import { type Runner } from './run-with-runner-plugin.ts';
export declare const GRAPHQL_PATH = "/graphql";
export interface GraphqlSurfaceOptions {
    /** The command runner: the schema it serves (`service.schema`), and its `execute`, which runs every document. */
    runner: Runner;
    /** The one token check, from jwt-tenant-auth's `createTokenCheck`. The surface verifies no tokens itself. */
    tokenCheck: SurfaceTokenCheck;
    /**
     * The service's mode. Exactly `'development'` runs any document; anything
     * else (`'test'`, `'production'`, another string, or nothing) runs only
     * registered documents and refuses introspection.
     */
    mode?: string;
    /**
     * Registered documents, by ID. Give the runner the same texts as the
     * service's `documents`, so that it checks them fully before it starts.
     */
    registeredDocuments?: Readonly<Record<string, string>>;
    /** The largest request body accepted, in bytes. 1 MiB by default. */
    maxRequestBodySize?: number;
    /** Where failures are logged. Console by default; one that throws is ignored. */
    logger?: Logger;
}
export interface GraphqlSurface {
    readonly path: '/graphql';
    /** The request listener for `path`, for both `request` and `checkContinue`. It serves any request it is given: mount it at `path` exactly. */
    handle(req: IncomingMessage, res: ServerResponse): void | Promise<void>;
}
/**
 * The GraphQL endpoint, for the host's router to send `/graphql` to. Throws a
 * TypeError naming every problem with the options, including any registered
 * document that doesn't parse, isn't valid against the schema, isn't one
 * operation selecting one root field, or uses introspection.
 */
export declare function createGraphqlSurface(options: GraphqlSurfaceOptions): GraphqlSurface;
