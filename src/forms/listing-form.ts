import type { FormContext, FormEntry, FormState, Variables } from './form-state.ts';
import { needsNoTyping } from './needs-no-typing.ts';
import { argumentPlaces, fieldPlaces, type Place } from './places.ts';
import { startForm } from './start-form.ts';
import { toVariables } from './to-variables.ts';

/** What the page sets itself in a query that lists records to pick from. */
export const PAGE_ARGUMENTS: readonly string[] = ['first', 'after'];
/** Asked for only where the query needs to be told. */
const PAGE_SIZE = '50';

/** The values of such a query as they open. */
export function startListing(context: FormContext): FormState {
  return withPageSize(context, startForm(context));
}

/** The form with the page's own size where the query needs one. */
export function withPageSize(context: FormContext, form: FormState): FormState {
  const first = argumentPlaces(context).find(({ name }) => name === 'first');
  return first && !first.omittable ? { ...form, first: { is: 'value', by: 'nobody', value: { kind: 'text', text: PAGE_SIZE } } } : form;
}

/** Whether there are arguments for a person to fill in. */
export function takesValues(context: FormContext): boolean {
  return argumentPlaces(context).some(({ name }) => !PAGE_ARGUMENTS.includes(name));
}

/** What to list with before anyone gave a value, or null when it needs one. */
export function openingVariables(context: FormContext, form: FormState): Variables | null {
  if (!needsNoTyping(context, form)) return null;
  const sent = toVariables(context, form);
  return 'variables' in sent ? sent.variables : null;
}

/**
 * The form after a change, where a text the person has cleared is no value
 * rather than an empty text: it narrows the list by nothing. An empty text
 * they ask for with its button stays one.
 * @spec(ui.screens.mutation.rules.picks-a-record)
 */
export function withCleared(context: FormContext, before: FormState, after: FormState): FormState {
  return clearedIn(context, argumentPlaces(context), before, after);
}

function clearedIn(context: FormContext, places: readonly Place[], before: FormState, after: FormState): FormState {
  return Object.fromEntries(
    Object.entries(after).map(([name, entry]) => {
      const place = places.find((one) => one.name === name);
      return [name, place ? clearedEntry(context, place, before[name], entry) : entry];
    }),
  );
}

function clearedEntry(context: FormContext, place: Place, before: FormEntry | undefined, after: FormEntry): FormEntry {
  if (before === after || before?.is !== 'value' || after.is !== 'value') return after;
  if (before.value.kind === 'text' && after.value.kind === 'text') {
    const isCleared = before.value.text !== '' && after.value.text === '';
    return isCleared ? { is: place.omittable ? 'left-out' : 'blank', by: 'person' } : after;
  }
  if (before.value.kind !== 'object' || after.value.kind !== 'object') return after;
  const fields = clearedIn(context, fieldPlaces(context, place), before.value.fields, after.value.fields);
  return { ...after, value: { kind: 'object', fields } };
}
