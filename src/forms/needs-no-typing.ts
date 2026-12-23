import type { FormContext, FormEntry, FormState } from './form-state.ts';
import { argumentPlaces, fieldPlaces, type Place } from './places.ts';
import { startEntry } from './start-form.ts';
import { toVariables } from './to-variables.ts';

/** Whether a query can run by itself: it needs no value, or the ones it needs are there and fit. */
export function needsNoTyping(context: FormContext, form: FormState): boolean {
  return (
    context.operation.kind === 'query' &&
    argumentPlaces(context).every((place) => isGiven(context, place, form[place.name] ?? startEntry(context, place))) &&
    'variables' in toVariables(context, form)
  );
}

/** A needed list opens empty, which nobody has asked to send yet. */
function isGiven(context: FormContext, place: Place, entry: FormEntry): boolean {
  if (entry.is !== 'value') return entry.is !== 'blank';
  if (entry.value.kind === 'list') return entry.by !== 'nobody' || entry.value.items.length > 0;
  if (entry.value.kind !== 'object') return true;
  const { fields } = entry.value;
  return fieldPlaces(context, place).every((field) => isGiven(context, field, fields[field.name] ?? startEntry(context, field)));
}
