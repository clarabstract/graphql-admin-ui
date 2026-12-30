import type { PickerFor } from './control-props.ts';
import type { ReactNode } from 'react';
import type { FormContext, FormProblem, FormState } from '../form-state.ts';
import { argumentPlaces, type Place } from '../places.ts';
import { startEntry } from '../start-form.ts';
import { FoldedFields } from './folded-fields.tsx';
import { PlaceField } from './place-field.tsx';

export interface OperationFormFieldsProps {
  readonly context: FormContext;
  readonly form: FormState;
  readonly onChange: (update: (form: FormState) => FormState) => void;
  readonly problems: readonly FormProblem[];
  /** What to know of a value before sending it, beside its control. It isn't marked as wrong. */
  readonly notes?: readonly FormProblem[];
  /** Shown beside an ID that names a record of `entity`, such as its label. */
  readonly pickerFor?: PickerFor;
  readonly labelFor?: (entity: string, id: string) => ReactNode;
  readonly disabled?: boolean;
  /** Arguments that the page sets itself, which aren't shown. */
  readonly without?: readonly string[];
  /** Arguments to fold away below the others. */
  readonly folded?: { readonly title: string; readonly names: readonly string[] } | undefined;
}

/** The arguments of an operation, nested as its schema has them. */
export function OperationFormFields({ context, form, onChange, problems, notes = [], labelFor, pickerFor, disabled = false, without = [], folded }: OperationFormFieldsProps) {
  const shared = { context, problems, notes, labelFor, pickerFor, disabled };
  const ofTheForm = problems.filter((problem) => problem.path.length === 0);
  const places = argumentPlaces(context).filter(({ name }) => !without.includes(name));
  const isFolded = ({ name }: Place) => folded?.names.includes(name) === true;
  const foldedPlaces = places.filter(isFolded);
  const fieldOf = (place: Place) => (
    <PlaceField
      key={place.name}
      shared={shared}
      place={place}
      label={place.name}
      path={[place.name]}
      entry={form[place.name] ?? startEntry(context, place)}
      onEntry={(update) => onChange((current) => ({ ...current, [place.name]: update(current[place.name] ?? startEntry(context, place)) }))}
    />
  );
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
      {places.filter((place) => !isFolded(place)).map(fieldOf)}
      {folded && foldedPlaces.length > 0 && (
        <FoldedFields
          title={folded.title}
          names={foldedPlaces.map(({ name }) => name)}
          form={form}
          needsLook={[...problems, ...notes].some(({ path }) => folded.names.includes(path[0] ?? ''))}
        >
          {foldedPlaces.map(fieldOf)}
        </FoldedFields>
      )}
    </div>
  );
}
