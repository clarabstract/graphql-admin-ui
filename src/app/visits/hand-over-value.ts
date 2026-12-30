import { isJsonObject } from '../../calls/json.ts';
import { enteredValues, type EnteredEntry, type EnteredItem, type EnteredValues } from '../../forms/entered-values.ts';
import type { AdminOperation, JsonValue } from '../../service/description.ts';
import type { HandOver } from '../../session/hand-over.ts';
import { recordIdIn } from '../../forms/record-id.ts';
import { versionOfRecord } from '../../forms/record-version.ts';
import { sameId } from '../../records/records-in-answer.ts';
import { hasUnsettled, type BroughtBack, type MutationVisit, type Visit } from './visit.ts';

/** What the page wants back after a sign-in in the middle of a visit. */
export interface HandedOver {
  readonly kind: AdminOperation['kind'];
  readonly name: string;
  readonly was: BroughtBack['was'];
  readonly entered: EnteredValues;
  /** Of the record the rest of an edit's form was from, to tell whether it has changed since. */
  readonly version: number | null;
}

export function handOverOf(visit: Visit): HandOver {
  const { operation, description } = visit.context;
  const state = visit.kind === 'mutation' ? visit.submission?.state : undefined;
  const hasWorked = state?.is === 'settled' && state.outcome.is === 'worked';
  const value: HandedOver = {
    kind: operation.kind,
    name: operation.name,
    was: hasWorked ? 'worked' : 'filled-in',
    // Until the record is read, what they entered isn't all in the form.
    // What worked gave the record another version.
    version: visit.kind === 'mutation' && !hasWorked ? versionFilledIn(visit) : null,
    entered: (visit.kind === 'mutation' ? visit.toPutBack : null) ?? enteredValues(visit.form),
  };
  return {
    value: value as unknown as JsonValue,
    tenantId: description.tenantId,
    outcomeUnknown: hasUnsettled(visit),
  };
}

function versionFilledIn({ context, form, filledFrom, versionBefore }: MutationVisit): number | null {
  const id = versionOfRecord(context) === null ? null : recordIdIn(context, form);
  const version = filledFrom.find((one) => id !== null && sameId(one.id, id))?.value['version'];
  if (typeof version === 'number') return version;
  return versionBefore && id !== null && sameId(versionBefore.id, id) ? versionBefore.version : null;
}

/** Null for anything but what `handOverOf` makes, such as an older page's. */
export function readHandedOver(value: JsonValue): HandedOver | null {
  if (!isJsonObject(value)) return null;
  const { kind, name, was, entered, version } = value;
  return (kind === 'query' || kind === 'mutation') &&
    typeof name === 'string' &&
    (was === 'filled-in' || was === 'worked') &&
    isEntered(entered)
    ? { kind, name, was, entered, version: typeof version === 'number' ? version : null }
    : null;
}

function isEntered(value: unknown): value is EnteredValues {
  return isObject(value) && Object.values(value).every(isEntry);
}

function isEntry(entry: unknown): entry is EnteredEntry {
  if (!isObject(entry)) return false;
  switch (entry.is) {
    case 'left-out':
    case 'null':
    case 'blank':
      return true;
    case 'object':
      return typeof entry.added === 'boolean' && isEntered(entry.fields);
    case 'list':
      return typeof entry.reshaped === 'boolean' && Array.isArray(entry.items) && entry.items.every(isItem);
    case 'value':
      return isObject(entry.value) && isSingle(entry.value);
    default:
      return false;
  }
}

function isItem(item: unknown): item is EnteredItem {
  return (
    isObject(item) &&
    (item.from === 'person' || item.from === 'lost' || (item.from === 'record' && typeof item.index === 'number')) &&
    (item.entered === undefined || isEntry(item.entered))
  );
}

function isSingle(value: Record<string, unknown>): boolean {
  const isTextOrNull = (one: unknown) => one === null || typeof one === 'string';
  switch (value.kind) {
    case 'text':
      return typeof value.text === 'string';
    case 'enum':
      return typeof value.name === 'string';
    case 'boolean':
      return typeof value.value === 'boolean';
    case 'date-time':
      return typeof value.date === 'string' && typeof value.time === 'string' && isTextOrNull(value.offset) && isTextOrNull(value.asRead);
    default:
      return false;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
