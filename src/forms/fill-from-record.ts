import type { AdminType, JsonValue, SpecItem } from '../service/description.ts';
import { parseTypeRef, type TypeRef } from '../service/type-ref.ts';
import { samePath } from './control-kind.ts';
import type { FormContext, FormEntry, FormPath, FormState } from './form-state.ts';
import { freshKey, listItems, type ListItem } from './list-items.ts';
import { argumentPlaces, fieldPlaces, inputTypeOf, itemPlace, typeNamed, type Place } from './places.ts';
import { entryAt, recordIdIn } from './record-id.ts';
import { versionOfRecord } from './record-version.ts';
import { sameJson } from './same-json.ts';
import { startEntry, startedObject, unknownEntry } from './start-form.ts';
import { isTouched } from './who-gave.ts';
import { singleValue } from './wire-values.ts';

/** A record as the GraphQL answer has it, links as `{ id }`. */
export interface RecordSource {
  readonly typeName: string;
  readonly value: { readonly [field: string]: JsonValue };
}

export interface RecordSources {
  /** What the read of the record answered. */
  readonly read: RecordSource | null;
  /** The record in the answer the person came from. */
  readonly startedFrom: RecordSource | null;
}

export interface FilledForm {
  readonly form: FormState;
  /** Tied values whose current value isn't known. */
  readonly unknown: readonly FormPath[];
  /** Values taken from the record the person started from. */
  readonly outOfDate: readonly FormPath[];
}

/** A place's current value, `unknown` being paths below the place. */
interface Current {
  readonly entry: FormEntry;
  readonly unknown: readonly FormPath[];
}

interface Run {
  readonly context: FormContext;
  readonly entity: string;
  readonly idPath: FormPath;
  readonly sources: RecordSources;
  readonly unknown: FormPath[];
  readonly outOfDate: FormPath[];
}

/**
 * Starts every tied value a person hasn't touched as the record has it. A
 * source is used only when it is the record whose ID the form holds.
 */
export function fillFromRecord(context: FormContext, form: FormState, sources: RecordSources): FilledForm {
  const { actsOn, kind } = context.operation;
  const id = recordIdIn(context, form);
  if (kind !== 'mutation' || !actsOn || id === null) return { form, unknown: [], outOfDate: [] };
  const isOfRecord = (source: RecordSource | null) => {
    const given = source?.value['id'];
    return typeof given === 'string' && given.toLowerCase() === id ? source : null;
  };
  const run: Run = {
    context,
    entity: actsOn.entity,
    idPath: actsOn.idPath,
    sources: { read: isOfRecord(sources.read), startedFrom: isOfRecord(sources.startedFrom) },
    unknown: [],
    outOfDate: [],
  };
  const filled = fillPlaces(run, argumentPlaces(context), form, []);
  const unknown = run.unknown.flatMap((path) => untouchedAt(filled, path));
  const outOfDate = run.outOfDate
    .flatMap((path) => untouchedAt(filled, path))
    .filter((path) => !unknown.some((other) => samePath(other, path)));
  return withVersion(run, { form: filled, unknown, outOfDate });
}

/**
 * The version that the values in the form are of. Where one of them is from
 * the record the person started from, that is the older of the two, so that
 * the service refuses to put an old value over a newer one.
 */
function withVersion({ context, sources: { read, startedFrom } }: Run, filled: FilledForm): FilledForm {
  const name = versionOfRecord(context);
  const before = name === null ? undefined : filled.form[name];
  if (name === null || (before && isTouched(before))) return filled;
  const [version] = (filled.outOfDate.length > 0 ? [startedFrom, read] : [read, startedFrom]).flatMap((source) => {
    const held = source?.value['version'];
    return typeof held === 'number' ? [held] : [];
  });
  if (version === undefined) {
    return { ...filled, form: { ...filled.form, [name]: { is: 'blank', by: 'nobody' } }, unknown: [...filled.unknown, [name]] };
  }
  return { ...filled, form: { ...filled.form, [name]: { is: 'value', by: 'record', value: { kind: 'text', text: String(version) } } } };
}

function fillPlaces(
  run: Run,
  places: readonly Place[],
  entries: { readonly [name: string]: FormEntry },
  path: FormPath,
): { readonly [name: string]: FormEntry } {
  return Object.fromEntries(
    places.map((place) => [
      place.name,
      fillPlace(run, place, entries[place.name] ?? startEntry(run.context, place), [...path, place.name]),
    ]),
  );
}

function fillPlace(run: Run, place: Place, before: FormEntry, path: FormPath): FormEntry {
  if (samePath(path, run.idPath)) return before;
  if (isTied(run, place)) {
    const found = currentValue(run, place);
    run.unknown.push(...found.unknown.map((below) => [...path, ...below]));
    if (found.outOfDate) run.outOfDate.push(path);
    return keepTouched(run.context, place, before, found.entry);
  }
  if (!inputTypeOf(run.context, place)) return before;
  const added = before.is === 'left-out' && before.by !== 'person' && holdsTied(run, place);
  const object = added ? startedObject(run.context, place) : before.is === 'value' ? before.value : null;
  if (object?.kind !== 'object') return before;
  const fields = fillPlaces(run, fieldPlaces(run.context, place), object.fields, path);
  const value = { kind: 'object', fields } as const;
  return added ? { is: 'value', by: 'record', value } : { ...before, is: 'value', value };
}

function isTied(run: Run, place: Place): boolean {
  return place.refersTo?.kind === 'property' && place.refersTo.entity === run.entity;
}

function holdsTied(run: Run, place: Place): boolean {
  return fieldPlaces(run.context, place).some((field) => isTied(run, field) || holdsTied(run, field));
}

function currentValue(run: Run, place: Place): Current & { readonly outOfDate: boolean } {
  for (const from of ['read', 'startedFrom'] as const) {
    const held = run.sources[from] && propertyIn(run.context, run.sources[from], place.refersTo);
    if (held) return { ...entryFromRecord(run.context, place, held.type, held.value), outOfDate: from === 'startedFrom' };
  }
  return { ...notKnown(run.context, place), outOfDate: false };
}

/** The first field of the record that refers to the property. */
function propertyIn(
  context: FormContext,
  source: RecordSource,
  refersTo: SpecItem | null,
): { readonly type: TypeRef; readonly value: JsonValue } | null {
  const type = typeNamed(context, source.typeName);
  if (type?.kind !== 'object') return null;
  for (const field of type.fields) {
    const value = source.value[field.name];
    if (value !== undefined && field.refersTo && sameJson(field.refersTo, refersTo)) return { type: parseTypeRef(field.type), value };
  }
  return null;
}

function notKnown(context: FormContext, place: Place): Current {
  return { entry: unknownEntry(context, place), unknown: [[]] };
}

function entryFromRecord(context: FormContext, place: Place, type: TypeRef, value: JsonValue): Current {
  if (value === null) return { entry: noValue(context, place), unknown: [] };
  if (type.kind === 'list' || place.type.kind === 'list') {
    if (type.kind !== 'list' || place.type.kind !== 'list' || !Array.isArray(value)) return notKnown(context, place);
    const items = value.map((item: JsonValue) => entryFromRecord(context, itemPlace(place), type.item, item));
    if (items.some((item) => item.unknown.some((path) => path.length === 0))) return notKnown(context, place);
    return {
      entry: { is: 'value', by: 'record', value: { kind: 'list', items: items.map(({ entry }, index) => ({ key: `r${index}`, entry })) } },
      unknown: items.flatMap((item, index) => item.unknown.map((path) => [`r${index}`, ...path])),
    };
  }
  const from = typeNamed(context, type.name);
  if (from?.kind === 'object') return entryFromObject(context, place, from, value);
  const isEnum = typeNamed(context, place.type.name)?.kind === 'enum';
  if ((from?.kind === 'enum') !== isEnum) return notKnown(context, place);
  const single = singleValue(context, place.type.name, value);
  return single ? { entry: { is: 'value', by: 'record', value: single }, unknown: [] } : notKnown(context, place);
}

function entryFromObject(
  context: FormContext,
  place: Place,
  from: Extract<AdminType, { kind: 'object' }>,
  value: JsonValue,
): Current {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return notKnown(context, place);
  const object = value as { readonly [field: string]: JsonValue };
  if (from.refersTo?.kind === 'entity') {
    const id = object['id'];
    const takesId = place.type.kind === 'named' && place.type.name === 'ID';
    if (!takesId || typeof id !== 'string') return notKnown(context, place);
    return { entry: { is: 'value', by: 'record', value: { kind: 'text', text: id } }, unknown: [] };
  }
  if (!inputTypeOf(context, place)) return notKnown(context, place);
  const unknown: FormPath[] = [];
  const fields = fieldPlaces(context, place).map((field) => {
    const type = from.fields.find((one) => one.name === field.name)?.type;
    const held = object[field.name];
    const current = type === undefined || held === undefined ? notKnown(context, field) : entryFromRecord(context, field, parseTypeRef(type), held);
    unknown.push(...current.unknown.map((path) => [field.name, ...path]));
    return [field.name, current.entry] as const;
  });
  return { entry: { is: 'value', by: 'record', value: { kind: 'object', fields: Object.fromEntries(fields) } }, unknown };
}

/** The record has no value where the place may not take null: left for the person, not for a default. */
function noValue(context: FormContext, place: Place): FormEntry {
  if (place.nullable) return { is: 'null', by: 'record' };
  if (place.default !== undefined) return { is: 'blank', by: 'record' };
  return unknownEntry(context, place, 'record');
}

/**
 * The fresh value with everything the person entered or changed left in
 * place. A list with anything of theirs in it is kept whole, since nothing
 * says which of the fresh items its own ones are.
 */
function keepTouched(context: FormContext, place: Place, before: FormEntry, fresh: FormEntry): FormEntry {
  if (!isTouched(before)) return fresh;
  if (before.is !== 'value') return before;
  if (before.value.kind === 'list') {
    return { ...before, value: { kind: 'list', items: markLeftOver(context, place, before.value.items, listItems(fresh)) } };
  }
  if (before.value.kind !== 'object') return before;
  const kept = before.value.fields;
  const current = fresh.is === 'value' && fresh.value.kind === 'object' ? fresh.value.fields : {};
  const fields = fieldPlaces(context, place).map((field) => {
    const start = startEntry(context, field);
    return [field.name, keepTouched(context, field, kept[field.name] ?? start, current[field.name] ?? start)];
  });
  return { ...before, value: { kind: 'object', fields: Object.fromEntries(fields) } };
}

/** Gives an item that isn't the record's at that index any more a key that no longer says it is. */
function markLeftOver(context: FormContext, place: Place, items: readonly ListItem[], fresh: readonly ListItem[]): readonly ListItem[] {
  const marked = [...items];
  items.forEach((item, index) => {
    if (!item.key.startsWith('r')) return;
    const now = fresh.find((one) => one.key === item.key);
    const same = now && sameJson(keepTouched(context, itemPlace(place), item.entry, now.entry), item.entry);
    if (!same) marked[index] = { key: freshKey(marked, 'x'), entry: item.entry };
  });
  return marked;
}

/** The path if the person left it alone, otherwise those of the fields in it that they did. */
function untouchedAt(form: FormState, path: FormPath): readonly FormPath[] {
  const entry = entryAt(form, path);
  if (!entry) return [];
  if (!isTouched(entry)) return [path];
  if (entry.is !== 'value' || entry.value.kind !== 'object') return [];
  return Object.keys(entry.value.fields).flatMap((name) => untouchedAt(form, [...path, name]));
}
