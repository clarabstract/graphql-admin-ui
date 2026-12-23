import type { FormContext, FormEntry } from '../form-state.ts';
import { fieldPlaces, takesExactlyOneField, type Place } from '../places.ts';
import { startEntry } from '../start-form.ts';
import type { ControlProps } from './control-props.ts';
import { PlaceField } from './place-field.tsx';

/** The fields of an input object, once it is there. */
export function ObjectControl({ shared, place, path, entry, onEntry }: ControlProps) {
  if (entry.is !== 'value' || entry.value.kind !== 'object') return null;
  const { fields } = entry.value;
  return (
    <div className="object-control">
      {takesExactlyOneField(place) && <p className="object-one-of">Give exactly one of these.</p>}
      {fieldPlaces(shared.context, place).map((field) => (
        <PlaceField
          key={field.name}
          shared={shared}
          place={field}
          label={field.name}
          path={[...path, field.name]}
          entry={fields[field.name] ?? startEntry(shared.context, field)}
          onEntry={(update) => onEntry((before) => withField(shared.context, before, field, update))}
        />
      ))}
    </div>
  );
}

/** Changes only the field: that the person touched something inside doesn't make the object theirs. */
function withField(context: FormContext, object: FormEntry, field: Place, update: (entry: FormEntry) => FormEntry): FormEntry {
  if (object.is !== 'value' || object.value.kind !== 'object') return object;
  const { fields } = object.value;
  const changed = update(fields[field.name] ?? startEntry(context, field));
  return { ...object, value: { kind: 'object', fields: { ...fields, [field.name]: changed } } };
}
