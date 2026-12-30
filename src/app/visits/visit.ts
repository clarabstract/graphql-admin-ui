import type { SubmissionState } from '../../calls/call-result.ts';
import type { OperationVariables } from '../../calls/operation-document.ts';
import type { NotSentReason } from '../../calls/sending-with-sign-in.ts';
import type { Submission } from '../../calls/submission.ts';
import type { EnteredValues } from '../../forms/entered-values.ts';
import type { FormContext, FormPath, FormProblem, FormState } from '../../forms/form-state.ts';
import type { PlacedId } from '../../forms/record-id.ts';
import type { LabelReader } from '../../records/labels.ts';
import type { ShownQuery } from '../../records/offers.ts';
import type { RecordInHand } from '../../records/records-in-answer.ts';

/** What is kept of one history entry while the page is open. */
export type Visit = QueryVisit | MutationVisit;

interface OperationVisit {
  /** The operation as the form was last drawn for it. */
  readonly context: FormContext;
  readonly form: FormState;
  /** What the last press of the button found wrong. */
  readonly problems: readonly FormProblem[];
  /** Goes up with each press that found something wrong. */
  readonly refusals: number;
  /** The record in the address, and where its ID went. */
  readonly openedOn: PlacedId | null;
  /** The record it was opened on, as the answer it was picked from had it. */
  readonly startedFrom: RecordInHand | null;
  /** The service described the operation differently since the form was opened. */
  readonly followed: { readonly misfits: readonly NamedProblem[] } | null;
  /** The description has no such operation any more. */
  readonly gone: boolean;
  /** What to say after a sign-in in the middle of it, or null. */
  readonly broughtBack: BroughtBack | null;
}

/** A problem whose place in the form may be gone, so it is named in words. */
export interface NamedProblem {
  readonly where: string;
  readonly message: string;
}

export interface BroughtBack {
  /** How far a mutation had come. A query runs again. */
  readonly was: 'filled-in' | 'worked';
  readonly outcomeUnknown: boolean;
  readonly toCheck: readonly FormPath[];
  readonly misfits: readonly NamedProblem[];
}

export interface QueryVisit extends OperationVisit {
  readonly kind: 'query';
  /** It had its chance to run by itself. */
  readonly opened: boolean;
  readonly run: Run | null;
  /** What was asked for after `run` and never sent, so that the answer from before still shows. */
  readonly notRun: { readonly run: Run; readonly because: NotSentReason } | null;
}

/** One run of a query. Its answer is in Apollo's cache, by the run's ID. */
export interface Run {
  readonly id: string;
  readonly context: FormContext;
  readonly variables: OperationVariables;
  /** Set when it was asked for a record. */
  readonly shown: ShownQuery | null;
  readonly labels: LabelReader;
  /** What the pages after the first were asked with. */
  readonly cursors: readonly string[];
  /** How many pages to go on to by itself. */
  readonly pagesWanted: number;
  /** How many changes there had been when it was sent. */
  readonly at: number;
  /** The run whose answer shows again should this one not be sent. */
  readonly before: Run | null;
}

export interface MutationVisit extends OperationVisit {
  readonly kind: 'mutation';
  readonly reading: Reading | null;
  /** What they had entered before signing in again, until the record is read. */
  readonly toPutBack: EnteredValues | null;
  /** What the confirm screen asks about. */
  readonly confirming: Confirming | null;
  /** Opened on a record with nothing to fill in, so it asks at once. */
  readonly opensConfirm: boolean;
  /** The submission on the screen. */
  readonly submission: Sent | null;
  /** The form as it was last sent, also once its submission is off the screen. */
  readonly lastSent: FormState | null;
  /** Earlier ones that the person moved on from without knowing what came of them. */
  readonly earlier: readonly Sent[];
  /** Goes up whenever sending means something new, so that a second press counts for nothing. */
  readonly turn: number;
}

/** The current values of the record the form is about. */
export interface Reading {
  /** One read, so that a late one is dropped. */
  readonly token: string;
  readonly id: string;
  /** `not-needed`: it was sent before anyone looked at the form. */
  readonly is: 'reading' | 'read' | 'not-read' | 'not-found' | 'not-needed';
  /** Why reading it wasn't even asked for. */
  readonly notSent?: NotSentReason | null;
  readonly unknown: readonly FormPath[];
  readonly outOfDate: readonly FormPath[];
}

export interface Confirming {
  readonly id: string;
  readonly context: FormContext;
  readonly form: FormState;
  readonly variables: OperationVariables;
}

export interface Sent {
  readonly token: string;
  readonly context: FormContext;
  readonly form: FormState;
  readonly state: SubmissionState;
  /** Null for the moment in which it starts. */
  readonly handle: Submission | null;
  readonly labels: LabelReader;
}

/** Whether it is being sent, or it isn't known what came of it or of an earlier try. */
export function isUnsettled(state: SubmissionState): boolean {
  if (state.is !== 'settled') return true;
  return state.earlierMayHaveRun && state.outcome.is !== 'worked';
}

/** Whether leaving the visit loses track of a submission. */
export function hasUnsettled(visit: Visit | undefined): boolean {
  if (visit?.kind !== 'mutation') return false;
  if (visit.broughtBack?.outcomeUnknown) return true;
  return [...(visit.submission ? [visit.submission] : []), ...visit.earlier].some(({ state }) => isUnsettled(state));
}

/** Whether the form can't be changed: it shows what is being sent, may have been, or was. */
export function isLocked(visit: MutationVisit): boolean {
  const state = visit.submission?.state;
  return state !== undefined && (state.is !== 'settled' || state.outcome.is === 'worked');
}
