import { controlFor } from './control-kind.ts';
import type { FormContext, FormEntry } from './form-state.ts';
import type { Place } from './places.ts';
import { startedEntry } from './start-form.ts';
import { entryFromInput } from './wire-values.ts';
import { byPerson, type Given } from './who-gave.ts';

/**
 * What a control that isn't text becomes when the person empties it. The
 * record's value becomes null, any other is left out. Where the record's
 * can't be null it is blank, even where it could be left out: a default
 * would then take its place unasked.
 */
export function emptied(place: Place, before: FormEntry): FormEntry {
  const fromRecord = before.by === 'record' || before.wasRecord === true;
  if (fromRecord && place.nullable) return byPerson(before, { is: 'null' });
  if (place.omittable && (!fromRecord || place.default === undefined)) return byPerson(before, { is: 'left-out' });
  return byPerson(before, { is: 'blank' });
}

/** What a place gets when the person asks for a value there: its default, or one to fill in. */
export function withValue(context: FormContext, place: Place, before: FormEntry): FormEntry {
  if (before.is === 'value') return before;
  if (place.default !== undefined && place.default !== null) {
    const entry = entryFromInput(context, place, place.default, 'person');
    if (entry) return byPerson(before, given(entry));
  }
  if (place.type.kind === 'named') {
    const kind = controlFor(context, place.type.name, place.refersTo);
    if (kind === 'text' || kind === 'long-text') return byPerson(before, { is: 'value', value: { kind: 'text', text: '' } });
  }
  return byPerson(before, given(startedEntry(context, place, 'person')));
}

function given(entry: FormEntry): Given {
  return entry.is === 'value' ? { is: 'value', value: entry.value } : { is: entry.is };
}
