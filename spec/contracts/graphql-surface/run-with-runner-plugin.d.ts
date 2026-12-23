import type { Plugin } from 'graphql-yoga';
import type { CommandRunner } from 'graphql-command-runner';
import { type Logger } from './logging.ts';
/** What the surface uses of the command runner: its schema, through `service`, and `execute`. */
export type Runner = Pick<CommandRunner, 'service' | 'execute'>;
/**
 * Every document Yoga has parsed and validated runs through `runner.execute`,
 * with the caller the token check put on this request, never through Yoga's
 * own executor. The runner's `response` is what is answered. Subscriptions
 * aren't served.
 */
export declare function useRunnerExecute(runner: Runner, logger: Logger): Plugin;
