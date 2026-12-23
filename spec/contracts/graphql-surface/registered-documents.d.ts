import { type GraphQLSchema } from 'graphql';
import type { Plugin } from 'graphql-yoga';
/** The modes a service runs in. Only `development` runs documents that aren't registered. */
export type Mode = 'development' | 'test' | 'production';
/**
 * True only for exactly `'development'`. Anything else, `'test'` and
 * unknown values or none included, runs registered documents only, so a typo
 * or a missing setting fails closed.
 */
export declare function runsAnyDocument(mode: unknown): boolean;
/**
 * Checks every registered document once, up front, in every mode: it parses
 * within the runner's token limit, is valid against the schema the runner
 * serves, holds exactly one operation selecting exactly one root field, and
 * uses no introspection (`__schema`, `__type`), since production refuses
 * introspection and a registered document runs in production. Returns the
 * problems, one line each, naming the document.
 *
 * The runner's other rules (such as reading past a link, or one field under
 * two response keys) are checked when it runs the document, and up front by
 * `createCommandRunner` for the documents the service registers with it
 * (`ServiceDefinition.documents`): give it the same ones.
 */
export declare function registeredDocumentProblems(schema: GraphQLSchema, documents: ReadonlyMap<string, string>): string[];
/**
 * Which documents run. A request names a registered document with
 * `extensions.persistedQuery` = `{ version: 1, sha256Hash: "<id>" }` (the
 * persisted-operations plugin's format; the ID is the registered key, whatever
 * its form). A request carrying both an ID and a `query` is refused in both
 * modes. Unless `anyDocument` (development), nothing else runs and
 * introspection is refused; in development a `query` runs too.
 */
export declare function useRegisteredDocuments(anyDocument: boolean, documents: ReadonlyMap<string, string>): Plugin[];
