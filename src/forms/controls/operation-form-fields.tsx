import type { ReactNode } from 'react';
import type { FormContext, FormProblem, FormState } from '../form-state.ts';
import { argumentPlaces } from '../places.ts';
import { startEntry } from '../start-form.ts';
import { PlaceField } from './place-field.tsx';

export interface OperationFormFieldsProps {
  readonly context: FormContext;
  readonly form: FormState;
  readonly onChange: (update: (form: FormState) => FormState) => void;
  readonly problems: readonly FormProblem[];
  /** What to know of a value before sending it, beside its control. It isn't marked as wrong. */
  readonly notes?: readonly FormProblem[];
  /** Shown beside an ID that names a record of `entity`, such as its label. */
  readonly labelFor?: (entity: string, id: string) => ReactNode;
  readonly disabled?: boolean;
}

/** The arguments of an operation, nested as its schema has them. */
export function OperationFormFields({ context, form, onChange, problems, notes = [], labelFor, disabled = false }: OperationFormFieldsProps) {
  const shared = { context, problems, notes, labelFor, disabled };
  const ofTheForm = problems.filter((problem) => problem.path.length === 0);
  return (
    <div className="operation-form">
      {ofTheForm.length > 0 && (
        <ul className="form-problems" role="alert">
          {ofTheForm.map((problem, index) => (
            <li key={index}>
              <bdi>{problem.message}</bdi>
            </li>
          ))}
        </ul>
      )}
      {argumentPlaces(context).map((place) => (
        <PlaceField
          key={place.name}
          shared={shared}
          place={place}
          label={place.name}
          path={[place.name]}
          entry={form[place.name] ?? startEntry(context, place)}
          onEntry={(update) =>
            onChange((current) => ({ ...current, [place.name]: update(current[place.name] ?? startEntry(context, place)) }))
          }
        />
      ))}
    </div>
  );
}
