import type { NavigationType } from 'react-router';
import type { SubmissionState } from '../../calls/call-result.ts';
import { enteredValues } from '../../forms/entered-values.ts';
import { sameJson } from '../../forms/same-json.ts';
import type { ListPath, ListView } from '../answer/index.ts';
import { hasUnsettled, isUnsettled, type MutationVisit, type Run, type Visit } from './visit.ts';

/**
 * Everything the page remembers of one sign-in, lost with it and with a
 * reload. Kept above the screens, so that an answer that comes when the
 * person has moved on still lands.
 */
export interface Memory {
  readonly visits: ReadonlyMap<string, Visit>;
  /** The history entries of this page load, as far as they are known. */
  readonly entries: readonly { readonly key: string; readonly visit: string }[];
  readonly currentEntry: string | null;
  /** How often something happened that could have changed a record. */
  readonly changeCount: number;
  readonly changes: ReadonlyMap<string, Change>;
  /** The view the person gave each list. */
  readonly listViews: ReadonlyMap<ListPath, ListView>;
}

interface Change {
  readonly tenantId: string;
  /** `changeCount` when it was sent or last worked. */
  readonly at: number;
  /** False once the service has said that nothing was changed. */
  readonly possible: boolean;
}

export const EMPTY_MEMORY: Memory = {
  visits: new Map(),
  entries: [],
  currentEntry: null,
  changeCount: 0,
  changes: new Map(),
  listViews: new Map(),
};

export function withVisit(memory: Memory, key: string, visit: Visit): Memory {
  return memory.visits.get(key) === visit ? memory : { ...memory, visits: new Map(memory.visits).set(key, visit) };
}

/** Another entry of the browser's history shows. */
export function arrivedAt(
  memory: Memory,
  entry: { readonly key: string; readonly visit: string },
  type: `${NavigationType}`,
  /** The question whether to send that this entry asks, if it does. */
  confirmId: string | null,
): Memory {
  const from = memory.entries.findIndex(({ key }) => key === memory.currentEntry);
  let entries = memory.entries;
  if (!entries.some(({ key }) => key === entry.key)) {
    if (type === 'PUSH') entries = [...entries.slice(0, from + 1), entry];
    else if (type === 'REPLACE' && from >= 0) entries = entries.with(from, entry);
    else entries = [...entries, entry];
  }
  // Going back from the question whether to send is a no. Coming back to it isn't.
  const visit = memory.visits.get(entry.visit);
  const visits = new Map(memory.visits);
  if (type === 'POP' && visit?.kind === 'mutation' && visit.confirming && visit.confirming.id !== confirmId) {
    visits.set(entry.visit, { ...visit, confirming: null, turn: visit.turn + 1 });
  }
  if (type === 'PUSH' && from >= 0) {
    // What was ahead can't be reached any more.
    for (const [key, one] of visits) {
      if (!hasUnsettled(one) && !entries.some((known) => known.visit === key)) visits.delete(key);
    }
  }
  return { ...memory, entries, visits, currentEntry: entry.key };
}

/** What is now known of a submission: whether it could have changed something. */
export function withChange(memory: Memory, token: string, tenantId: string, state: SubmissionState): Memory {
  const before = memory.changes.get(token);
  const worked = state.is === 'settled' && state.outcome.is === 'worked';
  const isNews = !before || worked;
  const changeCount = memory.changeCount + (isNews ? 1 : 0);
  const change = { tenantId, possible: worked || isUnsettled(state), at: isNews ? changeCount : before.at };
  return { ...memory, changeCount, changes: new Map(memory.changes).set(token, change) };
}

/** Whether something was sent since the run that could have changed its answer. */
export function isOutdated(memory: Memory, run: Run): boolean {
  const { tenantId } = run.context.description;
  return [...memory.changes.values()].some((change) => change.possible && change.tenantId === tenantId && change.at > run.at);
}

/** Whether closing the page loses something: a submission's outcome, or what was entered and not sent. */
export function wouldLose(memory: Memory): boolean {
  return [...memory.visits.values()].some((visit) => hasUnsettled(visit) || (visit.kind === 'mutation' && holdsUnsent(visit)));
}

/** By what was entered: a form carried over to a changed service is another object. */
function holdsUnsent({ form, lastSent }: MutationVisit): boolean {
  if (form === lastSent) return false;
  return !sameJson(enteredValues(form), lastSent ? enteredValues(lastSent) : {});
}
