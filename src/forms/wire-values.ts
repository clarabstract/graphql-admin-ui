import type { JsonValue } from '../service/description.ts';
import { controlFor } from './control-kind.ts';
import { dateTimeFromWire, readDate } from './date-time.ts';
import type { FormContext, FormEntry, FormValue, GivenBy } from './form-state.ts';
import { fieldPlaces, inputTypeOf, itemPlace, typeNamed, type Place } from './places.ts';
import { startEntry } from './start-form.ts';

/** A single value as its control holds it, or null when that type can't hold it. */
export function singleValue(context: FormContext, typeName: string, json: JsonValue): FormValue | null {
  const kind = controlFor(context, typeName, null);
  if (kind === 'boolean') return typeof json === 'boolean' ? { kind: 'boolean', value: json } : null;
  if (kind === 'number' && typeof json === 'number') {
    const fits = typeName === 'Float' || (typeName === 'Int' ? Number.isInteger(json) : /^-?\d+(\.\d+)?$/.test(String(json)));
    return fits ? { kind: 'text', text: String(json) } : null;
  }
  if (typeof json !== 'string') return null;
  switch (kind) {
    case 'number':
      return typeName === 'Decimal' && /^[+-]?\d+(\.\d+)?$/.test(json) ? { kind: 'text', text: json } : null;
    case 'date':
      return readDate(json) ? { kind: 'text', text: json } : null;
    case 'date-time':
      return dateTimeFromWire(json, context.timeZone);
    case 'enum': {
      const type = typeNamed(context, typeName);
      return type?.kind === 'enum' && type.values.some((value) => value.name === json) ? { kind: 'enum', name: json } : null;
    }
    case 'object':
      return null;
    default:
      return { kind: 'text', text: json };
  }
}

/** A value in the form it is sent in, such as a default, or null when it doesn't fit. */
export function entryFromInput(context: FormContext, place: Place, json: JsonValue, by: GivenBy): FormEntry | null {
  if (json === null) return place.nullable ? { is: 'null', by } : null;
  const value = valueFromInput(context, place, json, by);
  return value && { is: 'value', by, value };
}

function valueFromInput(context: FormContext, place: Place, json: JsonValue, by: GivenBy): FormValue | null {
  if (place.type.kind === 'list') {
    // GraphQL takes a single value for a list of one.
    const entries = (Array.isArray(json) ? json : [json]).map((item) => entryFromInput(context, itemPlace(place), item, by));
    if (!entries.every((entry) => entry !== null)) return null;
    return { kind: 'list', items: entries.map((entry, index) => ({ key: `n${index}`, entry })) };
  }
  if (!inputTypeOf(context, place)) return singleValue(context, place.type.name, json);
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const given = json as { readonly [name: string]: JsonValue };
  const fields: [string, FormEntry][] = [];
  for (const field of fieldPlaces(context, place)) {
    const value = given[field.name];
    const entry = value === undefined ? startEntry(context, field) : entryFromInput(context, field, value, by);
    if (!entry) return null;
    fields.push([field.name, entry]);
  }
  return { kind: 'object', fields: Object.fromEntries(fields) };
}
