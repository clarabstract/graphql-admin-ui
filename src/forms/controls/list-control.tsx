import { useRef } from 'react';
import type { FormEntry } from '../form-state.ts';
import { listItems, withItemAdded, withItemMoved, withItemRemoved } from '../list-items.ts';
import { itemPlace } from '../places.ts';
import type { ControlProps } from './control-props.ts';
import { PlaceField } from './place-field.tsx';

export function ListControl({ shared, place, path, entry, onEntry }: ControlProps) {
  const addButton = useRef<HTMLButtonElement>(null);
  const items = listItems(entry);
  const item = itemPlace(place);
  const { disabled } = shared;
  // Not `disabled` where there is nowhere to go: the button pressed would lose the focus.
  const move = (key: string, by: 1 | -1, label: string, canMove: boolean) => (
    <button
      type="button"
      className="list-move"
      disabled={disabled}
      aria-disabled={!canMove}
      aria-label={label}
      onClick={() => onEntry((before) => withItemMoved(before, key, by))}
    >
      {by === -1 ? '↑' : '↓'}
    </button>
  );
  return (
    <div className="list-control">
      {items.length > 0 && (
        <ol className="list-items">
          {items.map(({ key, entry: itemEntry }, index) => {
            const name = `item ${index + 1}`;
            return (
              <li key={key} className="list-item">
                <PlaceField
                  shared={shared}
                  place={item}
                  label={`Item ${index + 1}`}
                  path={[...path, key]}
                  entry={itemEntry}
                  onEntry={(update) => onEntry((before) => withItem(before, key, update))}
                />
                <span className="list-item-actions">
                  {move(key, -1, `Move ${name} of ${place.name} up`, index > 0)}
                  {move(key, 1, `Move ${name} of ${place.name} down`, index < items.length - 1)}
                  <button
                    type="button"
                    className="list-remove"
                    disabled={disabled}
                    aria-label={`Remove ${name} of ${place.name}`}
                    onClick={() => {
                      onEntry((before) => withItemRemoved(before, key));
                      addButton.current?.focus();
                    }}
                  >
                    Remove
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <button
        ref={addButton}
        type="button"
        className="list-add"
        disabled={disabled}
        aria-label={`Add an item to ${place.name}`}
        onClick={() => onEntry((before) => withItemAdded(shared.context, place, before))}
      >
        Add an item
      </button>
    </div>
  );
}

function withItem(list: FormEntry, key: string, update: (entry: FormEntry) => FormEntry): FormEntry {
  if (list.is !== 'value' || list.value.kind !== 'list') return list;
  const items = list.value.items.map((item) => (item.key === key ? { key, entry: update(item.entry) } : item));
  return { ...list, value: { kind: 'list', items } };
}
