import { useRef } from 'react';
import type { FormEntry } from '../form-state.ts';
import { listItems, withItemAdded, withItemPlaced, withItemRemoved } from '../list-items.ts';
import { itemPlace } from '../places.ts';
import type { ControlProps } from './control-props.ts';
import { PlaceField } from './place-field.tsx';
import { ReorderableItem, ReorderableList } from './reorderable-list.tsx';

export function ListControl({ shared, place, path, entry, onEntry }: ControlProps) {
  const addButton = useRef<HTMLButtonElement>(null);
  const items = listItems(entry);
  const item = itemPlace(place);
  const { disabled } = shared;
  return (
    <div className="list-control">
      {items.length > 0 && (
        <ReorderableList keys={items.map(({ key }) => key)} name={place.name} disabled={disabled} onMove={(key, to) => onEntry((before) => withItemPlaced(before, key, to))}>
          {items.map(({ key, entry: itemEntry }, index) => {
            const name = `item ${index + 1}`;
            return (
              <ReorderableItem key={key} itemKey={key} handleLabel={`Move ${name} of ${place.name}`} disabled={disabled}>
                <PlaceField
                  shared={shared}
                  place={item}
                  label={`Item ${index + 1}`}
                  path={[...path, key]}
                  entry={itemEntry}
                  onEntry={(update) => onEntry((before) => withItem(before, key, update))}
                />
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
              </ReorderableItem>
            );
          })}
        </ReorderableList>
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
