import { controlFor } from './control-kind.ts';
import { dateTimeFromWire, dateTimeToWire } from './date-time.ts';
import type { FormContext, FormEntry, FormPath, FormProblem, FormState, FormValue } from './form-state.ts';
import { argumentPlaces, fieldPlaces, inputTypeOf, itemPlace, typeNamed, type Place } from './places.ts';
import { entryAt } from './record-id.ts';
import { sameJson } from './same-json.ts';
import { startEntry, startedEntry } from './start-form.ts';
import { toVariables } from './to-variables.ts';
import { namedType } from '../service/type-ref.ts';

export interface FollowedForm {
  readonly form: FormState;
  /** Whether the operation, or a type it takes, is another than before. */
  readonly changed: boolean;
  /** Each value that no longer fits, at the nearest control there is for it. */
  readonly misfits: readonly FormProblem[];
}

/** Carries what is in the form over to the operation as it is now. */
export function followDescription(old: FormContext, next: FormContext, form: FormState): FollowedForm {
  if (sameJson(old.operation, next.operation) && sameJson(typesTaken(old), typesTaken(next))) {
    return { form, changed: false, misfits: [] };
  }
  const misfits: FormProblem[] = [];
  const carried = carryAll({ old, next, misfits }, argumentPlaces(old), argumentPlaces(next), form, []);
  return { form: carried, changed: true, misfits: [...misfits, ...newProblems(old, next, form, carried, misfits)] };
}

function typesTaken({ description, operation }: FormContext) {
  const names = new Set<string>();
  const add = (places: readonly { readonly type: string }[]) => {
    for (const { type } of places) {
      const name = type.replace(/[[\]!]/g, '');
      if (names.has(name)) continue;
      names.add(name);
      const known = description.types.find((one) => one.name === name);
      if (known?.kind === 'input') add(known.fields);
    }
  };
  add(operation.arguments);
  return Object.fromEntries(description.types.filter((type) => names.has(type.name)).map((type) => [type.name, type]));
}

interface Run {
  readonly old: FormContext;
  readonly next: FormContext;
  readonly misfits: FormProblem[];
}

function carryAll(
  run: Run,
  before: readonly Place[],
  now: readonly Place[],
  entries: { readonly [name: string]: FormEntry },
  path: FormPath,
): { readonly [name: string]: FormEntry } {
  for (const place of before) {
    const entry = entries[place.name];
    if (!entry || entry.is === 'left-out' || entry.is === 'blank' || now.some((one) => one.name === place.name)) continue;
    run.misfits.push({ path, message: `The service doesn’t take ${place.name} any more, so it is gone from here.${was(run, entry)}` });
  }
  return Object.fromEntries(
    now.map((place) => {
      const entry = entries[place.name];
      return [place.name, entry ? carry(run, place, entry, [...path, place.name]) : startEntry(run.next, place)];
    }),
  );
}

function carry(run: Run, place: Place, entry: FormEntry, path: FormPath): FormEntry {
  const refuse = (message: string): FormEntry => {
    run.misfits.push({ path, message });
    return startEntry(run.next, place);
  };
  if (entry.is === 'left-out') return place.omittable ? entry : refuse('This can’t be left out any more.');
  if (entry.is === 'null') return place.nullable ? entry : refuse('This can’t be sent as no value any more.');
  if (entry.is === 'blank') {
    if (entry.by === 'nobody' && place.omittable) return startEntry(run.next, place);
    // A blank list stays blank: started empty, it could be sent.
    return inputTypeOf(run.next, place) ? startedEntry(run.next, place, entry.by) : entry;
  }
  const value = carryValue(run, place, entry.value, path);
  return value ? { ...entry, value } : refuse(`What was here doesn’t fit any more.${was(run, entry)}`);
}

function carryValue(run: Run, place: Place, value: FormValue, path: FormPath): FormValue | null {
  if (place.type.kind === 'list') {
    if (value.kind !== 'list') return null;
    return { kind: 'list', items: value.items.map(({ key, entry }) => ({ key, entry: carry(run, itemPlace(place), entry, [...path, key]) })) };
  }
  const kind = controlFor(run.next, place.type.name, null);
  if (kind === 'object') {
    if (value.kind !== 'object') return null;
    // Only the names matter for what was there before.
    const before = Object.keys(value.fields).map((name) => ({ ...place, name }));
    return { kind: 'object', fields: carryAll(run, before, fieldPlaces(run.next, place), value.fields, path) };
  }
  if (value.kind === kind) return value;
  const text = asText(run.old, value);
  if (text === null) return null;
  switch (kind) {
    case 'boolean':
      return null;
    case 'enum': {
      const type = typeNamed(run.next, namedType(place.type));
      return type?.kind === 'enum' && type.values.some((one) => one.name === text) ? { kind: 'enum', name: text } : null;
    }
    case 'date-time':
      return dateTimeFromWire(text, run.next.timeZone);
    default:
      return { kind: 'text', text };
  }
}

/** A single value as text, or null for one that isn't single. */
function asText(context: FormContext, value: FormValue): string | null {
  switch (value.kind) {
    case 'text':
      return value.text;
    case 'enum':
      return value.name;
    case 'boolean':
      return value.value ? 'yes' : 'no';
    case 'date-time': {
      const sent = dateTimeToWire(value, context.timeZone);
      return 'wire' in sent ? sent.wire : `${value.date} ${value.time}`.trim();
    }
    default:
      return null;
  }
}

function was(run: Run, entry: FormEntry): string {
  const text = entry.is === 'value' ? asText(run.old, entry.value) : null;
  return text === null ? '' : text === '' ? ' It was an empty text.' : ` It was: ${text}`;
}

/** Values that were carried over and that the service's new rules refuse, where the old ones didn't. */
function newProblems(old: FormContext, next: FormContext, form: FormState, carried: FormState, named: readonly FormProblem[]) {
  const problems = (context: FormContext, of: FormState) => {
    const sent = toVariables(context, of);
    return 'problems' in sent ? sent.problems : [];
  };
  const at = (path: FormPath) => JSON.stringify(path);
  const known = new Set([...problems(old, form), ...named].map(({ path }) => at(path)));
  return problems(next, carried).filter(({ path }) => {
    const is = entryAt(carried, path)?.is;
    return !known.has(at(path)) && is !== undefined && is !== 'blank';
  });
}
