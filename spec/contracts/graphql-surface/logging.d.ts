import type { FailureLogger } from 'jwt-tenant-auth';
import { type Outcome } from 'graphql-command-runner';
/** Where the surface logs: jwt-tenant-auth's `FailureLogger`, `{ error, warn }`. */
export type Logger = FailureLogger;
/** The message of every internal error a caller sees, the same as the runner's. */
export declare const MASKED_MESSAGE = "Unexpected error.";
/** The outcomes that have a GraphQL code: every one an error can carry. */
export type CodedOutcome = Exclude<Outcome, 'ok' | 'notFound' | 'declaredError'>;
/** An outcome's `extensions.code`, from the runner's table. */
export declare function graphqlCode(outcome: CodedOutcome): string;
/** Writes to the console. */
export declare const consoleLogger: Logger;
/** The same logger, but one whose failure is swallowed: a log line never fails a request. */
export declare function neverThrowingLogger(logger: Logger): Logger;
/** An error as plain data for a log line: name, message, stack and up to three causes. */
export declare function errorDetails(error: unknown, depth?: number): Record<string, unknown>;
