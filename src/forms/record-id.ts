import { readId } from '../service/addresses.ts';
import { singleRecordIds } from './control-kind.ts';
import type { FormContext, FormEntry, FormPath, FormState, GivenBy } from './form-state.ts';
import { argumentPlaces, fieldPlaces, inputTypeOf, type Place } from './places.ts';
import { startedObject } from './start-form.ts';

/** Puts an ID at `idPath`, adding the input objects on the way. An `idPath` that leads nowhere changes nothing. */
export function fillId(context: FormContext, form: FormState, idPath: FormPath, id: string, by: GivenBy): FormState {
  return fillIn(context, argumentPlaces(context), form, idPath, id, by) ?? form;
}

function fillIn(
  context: FormContext,
  places: readonly Place[],
  entries: { readonly [name: string]: FormEntry },
  [name, ...rest]: FormPath,
  id: string,
  by: GivenBy,
): { readonly [name: string]: FormEntry } | null {
  const place = places.find((one) => one.name === name);
  if (!place) return null;
  const before = entries[place.name];
  if (rest.length === 0) {
    if (place.type.kind !== 'named' || place.type.name !== 'ID') return null;
    return { ...entries, [place.name]: { is: 'value', by, value: { kind: 'text', text: id } } };
  }
  if (!inputTypeOf(context, place)) return null;
  const has = before?.is === 'value' && before.value.kind === 'object';
  const object = has ? before.value : startedObject(context, place);
  if (object.kind !== 'object') return null;
  const fields = fillIn(context, fieldPlaces(context, place), object.fields, rest, id, by);
  return fields && { ...entries, [place.name]: { ...(has ? before : { by }), is: 'value', value: { kind: 'object', fields } } };
}

/** The ID of the record the operation acts on, or null while the form holds none. */
export function recordIdIn(context: FormContext, form: FormState): string | null {
  const path = context.operation.actsOn?.idPath;
  return path ? idAt(form, path) : null;
}

/** A record's ID, and where in the arguments it goes. */
export interface PlacedId {
  readonly id: string;
  readonly path: FormPath;
}

/** Every record the form names, but for those in a list. */
export function placedIdsIn({ operation }: FormContext, form: FormState): readonly PlacedId[] {
  return singleRecordIds(operation).flatMap(({ path }) => {
    const id = idAt(form, path);
    return id === null ? [] : [{ id, path }];
  });
}

function idAt(form: FormState, path: FormPath): string | null {
  const entry = entryAt(form, path);
  return entry?.is === 'value' && entry.value.kind === 'text' ? readId(entry.value.text.trim()) : null;
}

export function entryAt(form: FormState, path: FormPath): FormEntry | undefined {
  let entries: { readonly [name: string]: FormEntry } = form;
  let entry: FormEntry | undefined;
  for (const step of path) {
    entry = Object.hasOwn(entries, step) ? entries[step] : undefined;
    if (entry?.is !== 'value') entries = {};
    else if (entry.value.kind === 'object') entries = entry.value.fields;
    else if (entry.value.kind === 'list') entries = Object.fromEntries(entry.value.items.map((item) => [item.key, item.entry]));
    else entries = {};
  }
  return entry;
}
