import type { FormEntry, FormState, FormValue } from './form-state.ts';

export type Given =
  | { readonly is: 'left-out' | 'null' | 'blank' }
  | { readonly is: 'value'; readonly value: FormValue };

/** What the person put in the place of `before`. */
export function byPerson(before: FormEntry | undefined, given: Given): FormEntry {
  const wasRecord = before?.by === 'record' || before?.wasRecord;
  return { ...given, by: 'person', ...(wasRecord ? { wasRecord: true as const } : {}) };
}

/** Whether the person entered or changed it or anything in it. */
export function isTouched(entry: FormEntry): boolean {
  if (entry.by === 'person') return true;
  if (entry.is !== 'value') return false;
  if (entry.value.kind === 'object') return Object.values(entry.value.fields).some(isTouched);
  return entry.value.kind === 'list' && entry.value.items.some((item) => isTouched(item.entry));
}

export function hasUnsentEntries(form: FormState): boolean {
  return Object.values(form).some(isTouched);
}
