import { controlFor } from './control-kind.ts';
import type { FormContext, FormEntry, FormPath, FormProblem, FormState, FormValue } from './form-state.ts';
import { freshKey, listItems, type ListItem } from './list-items.ts';
import { argumentPlaces, fieldPlaces, inputTypeOf, itemPlace, type Place } from './places.ts';
import { startEntry, startedObject } from './start-form.ts';
import { byPerson, isTouched } from './who-gave.ts';

/**
 * What the person entered or changed, as plain data. Nothing in it came
 * from the service: an item they left alone in a list they changed is there
 * only as its index in the record's list.
 */
export type EnteredValues = { readonly [argument: string]: EnteredEntry };

export type EnteredEntry =
  | { readonly is: 'left-out' | 'null' | 'blank' }
  | { readonly is: 'value'; readonly value: Exclude<FormValue, { kind: 'object' | 'list' }> }
  /** `added` when the person put the object there, and not only something in it. */
  | { readonly is: 'object'; readonly added: boolean; readonly fields: EnteredValues }
  /** All items when the person added, removed or moved any, otherwise those they changed something in. */
  | { readonly is: 'list'; readonly reshaped: boolean; readonly items: readonly EnteredItem[] };

export interface EnteredItem {
  /**
   * `record`: the one at `index` in the record's list. `lost`: one of the
   * record as it was read earlier, which can't be found again.
   */
  readonly from: 'record' | 'person' | 'lost';
  readonly index?: number;
  /** What the person entered or changed in it. */
  readonly entered?: EnteredEntry;
}

export function enteredValues(form: FormState): EnteredValues {
  return Object.fromEntries(
    Object.entries(form).flatMap(([name, entry]) => {
      const entered = enteredEntry(entry);
      return entered ? [[name, entered]] : [];
    }),
  );
}

function enteredEntry(entry: FormEntry): EnteredEntry | undefined {
  if (!isTouched(entry)) return undefined;
  if (entry.is !== 'value') return { is: entry.is };
  const byThem = entry.by === 'person';
  if (entry.value.kind === 'object') return { is: 'object', added: byThem, fields: enteredValues(entry.value.fields) };
  if (entry.value.kind !== 'list') return { is: 'value', value: entry.value };
  const items = entry.value.items.filter((item) => byThem || isTouched(item.entry)).map(enteredItem);
  return { is: 'list', reshaped: byThem, items };
}

function enteredItem({ key, entry }: ListItem): EnteredItem {
  const entered = enteredEntry(entry);
  const rest = entered ? { entered } : {};
  if (key.startsWith('r')) return { from: 'record', index: Number(key.slice(1)), ...rest };
  return { from: key.startsWith('n') ? 'person' : 'lost', ...rest };
}

export interface PutBack {
  readonly form: FormState;
  /**
   * Lists put together again from the record's items by their index. If the
   * record's list changed since, they hold other items than they did, and
   * only the person can tell.
   */
  readonly toCheck: readonly FormPath[];
  /** What couldn't be put back. */
  readonly misfits: readonly FormProblem[];
}

interface Run {
  readonly context: FormContext;
  readonly toCheck: FormPath[];
  readonly misfits: FormProblem[];
}

/**
 * Lays what was entered over a form that already holds the record's values,
 * read again. The ID to read it by can be had by putting back once before.
 */
export function putBackEntered(context: FormContext, form: FormState, entered: EnteredValues): PutBack {
  const run: Run = { context, toCheck: [], misfits: [] };
  return { form: putInto(run, argumentPlaces(context), form, entered, []), toCheck: run.toCheck, misfits: run.misfits };
}

function putInto(
  run: Run,
  places: readonly Place[],
  entries: { readonly [name: string]: FormEntry },
  entered: EnteredValues,
  path: FormPath,
): { readonly [name: string]: FormEntry } {
  const result = { ...entries };
  for (const [name, one] of Object.entries(entered)) {
    const place = places.find((candidate) => candidate.name === name);
    if (place) result[name] = put(run, place, entries[name] ?? startEntry(run.context, place), one, [...path, name]);
    else run.misfits.push({ path, message: `The service doesn’t take ${name} any more. What you entered there is gone.` });
  }
  return result;
}

function put(run: Run, place: Place, base: FormEntry, entered: EnteredEntry, path: FormPath): FormEntry {
  const misfit = (): FormEntry => {
    run.misfits.push({ path, message: 'What you entered here doesn’t fit any more. Enter it again.' });
    return base;
  };
  switch (entered.is) {
    case 'left-out':
      return place.omittable ? byPerson(base, { is: 'left-out' }) : misfit();
    case 'null':
      return place.nullable ? byPerson(base, { is: 'null' }) : misfit();
    case 'blank':
      return byPerson(base, { is: 'blank' });
    case 'value':
      return holds(run.context, place, entered.value) ? byPerson(base, { is: 'value', value: entered.value }) : misfit();
    case 'object': {
      if (!inputTypeOf(run.context, place)) return misfit();
      const has = base.is === 'value' && base.value.kind === 'object';
      const object = has ? base.value : startedObject(run.context, place);
      if (object.kind !== 'object') return misfit();
      const fields = putInto(run, fieldPlaces(run.context, place), object.fields, entered.fields, path);
      const value = { kind: 'object', fields } as const;
      return has && !entered.added ? { ...base, value } : byPerson(base, { is: 'value', value });
    }
    case 'list':
      return place.type.kind === 'list' ? putList(run, place, base, entered, path) : misfit();
  }
}

function putList(run: Run, place: Place, base: FormEntry, entered: Extract<EnteredEntry, { is: 'list' }>, path: FormPath): FormEntry {
  const current = listItems(base);
  const items: ListItem[] = entered.reshaped ? [] : [...current];
  let lost = 0;
  for (const item of entered.items) {
    const start = { key: freshKey(items, 'n'), entry: startEntry(run.context, itemPlace(place)) };
    const found = item.from === 'record' ? current.find((one) => one.key === `r${item.index}`) : undefined;
    if (item.from !== 'person' && !found) {
      lost += 1;
      if (!item.entered) continue;
    }
    const { key, entry } = found ?? start;
    const filled = { key, entry: item.entered ? put(run, itemPlace(place), entry, item.entered, [...path, key]) : entry };
    const index = items.findIndex((one) => one.key === key);
    if (index < 0) items.push(filled);
    else items[index] = filled;
  }
  if (entered.items.some((item) => item.from !== 'person')) run.toCheck.push(path);
  if (lost > 0) {
    const what = lost === 1 ? 'An item of this list isn’t' : `${lost} items of this list aren’t`;
    run.misfits.push({ path, message: `${what} as before, because the record’s values couldn’t be found again. Check the list.` });
  }
  const value = { kind: 'list', items } as const;
  return entered.reshaped || base.is !== 'value' ? byPerson(base, { is: 'value', value }) : { ...base, value };
}

function holds(context: FormContext, place: Place, value: FormValue): boolean {
  if (place.type.kind === 'list') return false;
  const kind = controlFor(context, place.type.name, place.refersTo);
  if (kind === 'object') return false;
  return value.kind === (kind === 'boolean' || kind === 'enum' || kind === 'date-time' ? kind : 'text');
}
