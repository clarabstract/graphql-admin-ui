import { fillFromRecord } from '../../forms/fill-from-record.ts';
import { putBackEntered } from '../../forms/entered-values.ts';
import { followDescription } from '../../forms/follow-description.ts';
import type { FormContext, FormProblem, FormState } from '../../forms/form-state.ts';
import { isActsOnPath } from '../../forms/control-kind.ts';
import { entryAt, fillId, recordIdIn, type PlacedId } from '../../forms/record-id.ts';
import { startForm } from '../../forms/start-form.ts';
import { changedFields } from '../../records/changed-fields.ts';
import type { CurrentRecord } from '../../records/read-record.ts';
import { sameId, sameRecord, type RecordInHand } from '../../records/records-in-answer.ts';
import type { AdminDescription } from '../../service/description.ts';
import type { HandedOver } from './hand-over-value.ts';
import { named } from './path-text.ts';
import { wasRefusedAsChanged, type MutationVisit, type Visit } from './visit.ts';

export interface StartOptions {
  /** The record in the address. */
  readonly openedOn: PlacedId | null;
  readonly startedFrom?: RecordInHand;
  readonly opensConfirm?: boolean;
  readonly handedOver?: { readonly value: HandedOver; readonly outcomeUnknown: boolean } | undefined;
}

/** A visit as it opens. Nothing has been asked of the service for it yet. */
export function startVisit(context: FormContext, options: StartOptions): Visit {
  const { openedOn, startedFrom = null, opensConfirm = false, handedOver } = options;
  const empty = openedForm(context, openedOn);
  const back = handedOver ? putBackEntered(context, empty, handedOver.value.entered) : null;
  const form = back?.form ?? empty;
  const visit = {
    context,
    form,
    problems: [],
    refusals: 0,
    openedOn,
    startedFrom,
    followed: null,
    gone: false,
    broughtBack:
      back && handedOver
        ? {
            was: handedOver.value.was,
            outcomeUnknown: handedOver.outcomeUnknown,
            toCheck: back.toCheck,
            misfits: named(form, back.misfits),
          }
        : null,
  };
  if (context.operation.kind === 'query') return { ...visit, kind: 'query', opened: false, run: null, notRun: null };
  const id = recordIdIn(context, form);
  const version = handedOver?.value.version ?? null;
  return {
    ...visit,
    kind: 'mutation',
    reading: null,
    filledFrom: [],
    versionBefore: id !== null && version !== null ? { id, version } : null,
    // With a record to read, all of it is put back again over its values.
    toPutBack: handedOver && id !== null ? handedOver.value.entered : null,
    confirming: null,
    opensConfirm,
    submission: null,
    lastSent: null,
    earlier: [],
    turn: 0,
  };
}

/**
 * The form before anyone touched it. An ID for another place than the
 * record's own is what the person chose, which no read of that record may
 * replace.
 * @spec(ui.screens.mutation.rules.as-it-was-on-return)
 */
export function openedForm(context: FormContext, openedOn: PlacedId | null): FormState {
  const form = startForm(context);
  return openedOn ? fillId(context, form, openedOn.path, openedOn.id, isActsOnPath(context.operation, openedOn.path) ? 'record' : 'person') : form;
}

/** That form, with the ID of the record acted on. */
function formOn({ context, openedOn }: Visit, id: string): FormState {
  const form = openedForm(context, openedOn);
  const { actsOn } = context.operation;
  return actsOn ? fillId(context, form, actsOn.idPath, id, 'record') : form;
}

/** The visit once the read of its record has come to something. */
export function withRecordRead(visit: MutationVisit, token: string, current: CurrentRecord): MutationVisit {
  const { context, reading, toPutBack, filledFrom, versionBefore } = visit;
  if (reading?.token !== token) return visit;
  // The ID was changed meanwhile: should it come back, its record is read then.
  if (!toPutBack && recordIdIn(context, visit.form) !== reading.id) return { ...visit, reading: null };
  const sources = {
    read: current.is === 'read' ? current.record : null,
    startedFrom: current.is === 'not-found' ? null : visit.startedFrom,
  };
  const filled = fillFromRecord(context, toPutBack ? formOn(visit, reading.id) : visit.form, sources);
  const back = toPutBack && putBackEntered(context, filled.form, toPutBack);
  const { read } = sources;
  const basis = read ?? (sources.startedFrom && sameId(sources.startedFrom.id, reading.id) ? sources.startedFrom : null);
  const before = basis && filledFrom.find((one) => sameRecord(one, basis));
  const kept = versionBefore && sameId(versionBefore.id, reading.id) ? versionBefore.version : null;
  const known = before ? before.value['version'] : kept;
  const isAnother = typeof known === 'number' ? read?.value['version'] !== known : wasRefusedAsChanged(visit, reading.id);
  const changed = read && isAnother ? changedFields(context.description, before ?? null, read) : null;
  return {
    ...withForm(visit, () => back?.form ?? filled.form),
    // A read that failed doesn't make what changed before it known.
    filledFrom: basis && (read || !before) ? [...filledFrom.filter((one) => one !== before), basis] : filledFrom,
    versionBefore: read ? null : versionBefore,
    toPutBack: null,
    broughtBack:
      back && visit.broughtBack
        ? { ...visit.broughtBack, toCheck: back.toCheck, misfits: named(back.form, back.misfits) }
        : visit.broughtBack,
    reading: {
      ...reading,
      is: current.is === 'read' || current.is === 'not-found' ? current.is : 'not-read',
      notSent: (current.is === 'failed' && current.notSent) || null,
      unknown: filled.unknown,
      outOfDate: filled.outOfDate,
      changed,
    },
  };
}

/** The visit with its form carried over to the service as it is described now. */
export function followedTo<V extends Visit>(visit: V, description: AdminDescription): V {
  const { context, form } = visit;
  if (context.description === description) return visit;
  const operation = description.operations.find(({ kind, name }) => kind === context.operation.kind && name === context.operation.name);
  if (!operation) return visit.gone ? visit : { ...visit, gone: true };
  const next = { ...context, description, operation };
  const { form: carried, changed, misfits } = followDescription(context, next, form);
  return {
    ...visit,
    context: next,
    form: carried,
    gone: false,
    ...(changed ? { problems: [], followed: { misfits: named(carried, misfits) } } : {}),
  };
}

/** The visit with a changed form. A value that was changed is no longer said to be wrong. */
export function withForm<V extends Visit>(visit: V, change: (form: FormState) => FormState): V {
  const form = change(visit.form);
  const isAsItWas = ({ path }: FormProblem) => path.length > 0 && entryAt(visit.form, path) === entryAt(form, path);
  return { ...visit, form, problems: visit.problems.filter(isAsItWas) };
}
