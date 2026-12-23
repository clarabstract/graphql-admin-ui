import type { FormContext, FormEntry, FormState, FormValue, GivenBy } from './form-state.ts';
import { argumentPlaces, fieldPlaces, inputTypeOf, type Place } from './places.ts';

/** How the form opens when no record is behind it. */
export function startForm(context: FormContext): FormState {
  return Object.fromEntries(argumentPlaces(context).map((place) => [place.name, startEntry(context, place)]));
}

export function startEntry(context: FormContext, place: Place): FormEntry {
  return place.omittable ? { is: 'left-out', by: 'nobody' } : startedEntry(context, place, 'nobody');
}

/** A value there with nothing in it yet: a list without items, an object with its fields started. */
export function startedEntry(context: FormContext, place: Place, by: GivenBy): FormEntry {
  if (place.type.kind === 'list') return { is: 'value', by, value: { kind: 'list', items: [] } };
  if (inputTypeOf(context, place)) return { is: 'value', by, value: startedObject(context, place) };
  return { is: 'blank', by };
}

export function startedObject(context: FormContext, place: Place): FormValue {
  return {
    kind: 'object',
    fields: Object.fromEntries(fieldPlaces(context, place).map((field) => [field.name, startEntry(context, field)])),
  };
}

/**
 * Where a record's current value isn't known. A needed list is blank
 * rather than empty: sent as empty it would clear the record's.
 */
export function unknownEntry(context: FormContext, place: Place, by: GivenBy = 'nobody'): FormEntry {
  if (place.omittable) return { is: 'left-out', by };
  if (!inputTypeOf(context, place)) return { is: 'blank', by };
  const fields = fieldPlaces(context, place).map((field) => [field.name, unknownEntry(context, field, by)]);
  return { is: 'value', by, value: { kind: 'object', fields: Object.fromEntries(fields) } };
}
