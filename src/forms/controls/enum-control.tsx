import { namedType } from '../../service/type-ref.ts';
import { emptied } from '../change-entry.ts';
import { typeNamed } from '../places.ts';
import { byPerson } from '../who-gave.ts';
import type { ControlProps } from './control-props.ts';

export function EnumControl({ shared, place, entry, onEntry, id, describedBy, invalid }: ControlProps) {
  const type = typeNamed(shared.context, namedType(place.type));
  const values = type?.kind === 'enum' ? type.values : [];
  const chosen = entry.is === 'value' && entry.value.kind === 'enum' ? entry.value.name : '';
  const value = values.find((one) => one.name === chosen);
  const chosenId = `${id}-chosen`;
  return (
    <div className="enum-control">
      <select
        id={id}
        className="enum-select"
        autoComplete="off"
        value={chosen}
        disabled={shared.disabled}
        aria-describedby={[describedBy, value?.description ? chosenId : ''].filter(Boolean).join(' ') || undefined}
        aria-invalid={invalid}
        onChange={({ target }) => {
          const name = target.value;
          onEntry((before) => (name === '' ? emptied(place, before) : byPerson(before, { is: 'value', value: { kind: 'enum', name } })));
        }}
      >
        <option value="">Nothing chosen</option>
        {chosen !== '' && !value && (
          <option value={chosen} disabled>
            {chosen} (not a choice any more)
          </option>
        )}
        {values.map(({ name, description }) => (
          <option key={name} value={name}>
            {description ? `${name}: ${description}` : name}
          </option>
        ))}
      </select>
      {value?.description && (
        <p id={chosenId} className="enum-description">
          <bdi>{value.description}</bdi>
        </p>
      )}
    </div>
  );
}
