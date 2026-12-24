import type { JsonValue } from '../service/description.ts';
import { namedType } from '../service/type-ref.ts';
import { checkSchema } from './check-schema.ts';
import { controlFor } from './control-kind.ts';
import { NOT_A_DATE, dateTimeToWire, readDate } from './date-time.ts';
import type { FormContext, FormEntry, FormPath, FormProblem, FormState, FormValue, Variables } from './form-state.ts';
import { argumentPlaces, fieldPlaces, inputTypeOf, itemPlace, takesExactlyOneField, type Place } from './places.ts';
import { startEntry } from './start-form.ts';

interface Walk {
  readonly context: FormContext;
  readonly problems: FormProblem[];
  readonly locations: Map<string, { readonly path: FormPath; readonly typeName: string }>;
  /** The JSON places that have a problem of their own already. */
  readonly wrong: Set<string>;
}

/** What is sent, or everything that keeps it from being sent. */
export function toVariables(
  context: FormContext,
  form: FormState,
): { readonly variables: Variables } | { readonly problems: readonly FormProblem[] } {
  const walk: Walk = { context, problems: [], locations: new Map(), wrong: new Set() };
  const variables = membersOf(walk, argumentPlaces(context), form, [], '#');
  const problems = [...walk.problems, ...checkSchema(context.operation, variables, walk.locations, walk.wrong)];
  if (problems.length === 0) return { variables };
  const seen = new Set<string>();
  return {
    problems: problems.filter(({ path }) => {
      const key = JSON.stringify(path);
      return !seen.has(key) && seen.add(key);
    }),
  };
}

function membersOf(
  walk: Walk,
  places: readonly Place[],
  entries: { readonly [name: string]: FormEntry },
  path: FormPath,
  location: string,
): { readonly [name: string]: JsonValue } {
  const members: [string, JsonValue][] = [];
  for (const place of places) {
    const entry = entries[place.name] ?? startEntry(walk.context, place);
    if (entry.is === 'left-out' && place.omittable) continue;
    members.push([place.name, sent(walk, place, entry, [...path, place.name], `${location}/${place.name}`)]);
  }
  return Object.fromEntries(members);
}

function sent(walk: Walk, place: Place, entry: FormEntry, path: FormPath, location: string): JsonValue {
  walk.locations.set(location, { path, typeName: namedType(place.type) });
  const wrong = (message: string): null => {
    walk.wrong.add(location);
    walk.problems.push({ path, message });
    return null;
  };
  if (entry.is === 'null') return place.nullable ? null : wrong('This needs a value.');
  if (entry.is !== 'value') return wrong(missing(place));
  const { value } = entry;

  if (place.type.kind === 'list') {
    if (value.kind !== 'list') return wrong(MISPLACED);
    return value.items.map((item, index) => sent(walk, itemPlace(place), item.entry, [...path, item.key], `${location}/${index}`));
  }
  if (inputTypeOf(walk.context, place)) {
    if (value.kind !== 'object') return wrong(MISPLACED);
    const fields = fieldPlaces(walk.context, place);
    if (takesExactlyOneField(place) && fields.filter((field) => (value.fields[field.name]?.is ?? 'left-out') !== 'left-out').length !== 1) {
      return wrong(`Give exactly one of these: ${fields.map((field) => field.name).join(', ')}.`);
    }
    return membersOf(walk, fields, value.fields, path, location);
  }
  const single = singleToWire(walk.context, place.type.name, value);
  if ('wire' in single) return single.wire;
  return wrong(single.problem === EMPTY ? missing(place) : single.problem);
}

const MISPLACED = 'This doesn’t fit here any more. Take it out and enter it again.';
const EMPTY = Symbol('empty');

function missing(place: Place): string {
  if (place.omittable) return 'Fill this in, or leave it out.';
  return place.nullable ? 'Fill this in, or set it to no value.' : 'This is required.';
}

function singleToWire(
  context: FormContext,
  typeName: string,
  value: FormValue,
): { readonly wire: JsonValue } | { readonly problem: string | typeof EMPTY } {
  const kind = controlFor(context, typeName, null);
  if (kind === 'boolean') return value.kind === 'boolean' ? { wire: value.value } : { problem: MISPLACED };
  if (kind === 'enum') return value.kind === 'enum' ? { wire: value.name } : { problem: MISPLACED };
  if (kind === 'date-time') {
    if (value.kind !== 'date-time') return { problem: MISPLACED };
    return value.asRead === null && value.date === '' && value.time === '' ? { problem: EMPTY } : dateTimeToWire(value, context.timeZone);
  }
  if (value.kind !== 'text') return { problem: MISPLACED };
  const { text } = value;
  if (text.includes('\u0000')) return { problem: 'This has a character in it that can’t be stored (U+0000). Take it out.' };
  switch (kind) {
    case 'number':
      return text === '' ? { problem: EMPTY } : numberToWire(typeName, text);
    case 'date':
      if (text === '') return { problem: EMPTY };
      return readDate(text) ? { wire: text } : { problem: NOT_A_DATE };
    case 'id':
      return text.trim() === '' ? { problem: EMPTY } : { wire: text.trim() };
    default:
      return { wire: text };
  }
}

function numberToWire(typeName: string, text: string): { readonly wire: JsonValue } | { readonly problem: string } {
  if (typeName === 'Int') {
    return /^[+-]?[0-9]+$/.test(text) ? { wire: Number(text) } : { problem: 'This isn’t a whole number. Write one such as 12 or -3.' };
  }
  if (typeName === 'Decimal') {
    return /^[+-]?[0-9]+(\.[0-9]+)?$/.test(text)
      ? { wire: text }
      : { problem: 'This isn’t a number the service takes. Write it with digits and a point, such as 12.50.' };
  }
  if (!/^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$/.test(text)) {
    return { problem: 'This isn’t a number. Write one such as 12, -3.5 or 1e6.' };
  }
  const number = Number(text);
  return Number.isFinite(number) ? { wire: number } : { problem: 'This number is too large.' };
}
