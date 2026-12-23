import type { ReactNode } from 'react';
import type { FormContext, FormEntry, FormPath, FormProblem } from '../form-state.ts';
import type { Place } from '../places.ts';

/** Changes one entry, given what it is by then. */
export type ChangeEntry = (update: (entry: FormEntry) => FormEntry) => void;

/** What every field of a form is drawn with. */
export interface SharedProps {
  readonly context: FormContext;
  readonly problems: readonly FormProblem[];
  /** Words beside a value that say nothing is wrong with it, such as that it may be out of date. */
  readonly notes: readonly FormProblem[];
  /** Shown beside an ID that names a record of `entity`. */
  readonly labelFor?: ((entity: string, id: string) => ReactNode) | undefined;
  readonly disabled: boolean;
}

export interface ControlProps {
  readonly shared: SharedProps;
  readonly place: Place;
  readonly path: FormPath;
  readonly entry: FormEntry;
  readonly onEntry: ChangeEntry;
  /** The ID of the element that the field's label is for. */
  readonly id: string;
  /** The IDs of the texts about it. */
  readonly describedBy: string | undefined;
  readonly invalid: boolean;
}

export function textIn(entry: FormEntry): string {
  return entry.is === 'value' && entry.value.kind === 'text' ? entry.value.text : '';
}

/** Keeps the browser from offering to remember, fill in or correct what is typed. */
export const NOT_REMEMBERED = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false } as const;
