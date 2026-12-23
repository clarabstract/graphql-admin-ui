import type { JsonValue } from '../service/description.ts';
import { controlFor } from './control-kind.ts';
import { dateTimeFromWire } from './date-time.ts';
import type { FormContext } from './form-state.ts';
import { fieldPlaces, inputTypeOf, itemPlace, type Place } from './places.ts';

/** A place's default in words, or null when it has none. */
export function defaultText(context: FormContext, place: Place): string | null {
  return place.default === undefined ? null : inWords(context, place, place.default);
}

function inWords(context: FormContext, place: Place, json: JsonValue): string {
  if (json === null) return 'no value';
  if (json === '') return 'an empty text';
  if (place.type.kind === 'list') {
    const items = Array.isArray(json) ? (json as readonly JsonValue[]) : [json];
    return items.length === 0 ? 'an empty list' : items.map((item) => inWords(context, itemPlace(place), item)).join(', ');
  }
  if (inputTypeOf(context, place) && typeof json === 'object') {
    const given = json as { readonly [name: string]: JsonValue };
    const fields = fieldPlaces(context, place).flatMap((field) => {
      const value = given[field.name];
      return value === undefined ? [] : [`${field.name} ${inWords(context, field, value)}`];
    });
    return fields.length === 0 ? 'nothing filled in' : `(${fields.join(', ')})`;
  }
  if (typeof json === 'boolean') return json ? 'yes' : 'no';
  if (typeof json === 'string' && controlFor(context, place.type.name, null) === 'date-time') {
    const value = dateTimeFromWire(json, context.timeZone);
    if (value) return `${value.date} ${value.time} ${value.offset}`;
  }
  return String(json);
}
