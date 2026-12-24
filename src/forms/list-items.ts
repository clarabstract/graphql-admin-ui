import type { FormContext, FormEntry, FormValue } from './form-state.ts';
import { itemPlace, type Place } from './places.ts';
import { startEntry } from './start-form.ts';
import { byPerson } from './who-gave.ts';

export type ListItem = Extract<FormValue, { kind: 'list' }>['items'][number];

export function listItems(entry: FormEntry): readonly ListItem[] {
  return entry.is === 'value' && entry.value.kind === 'list' ? entry.value.items : [];
}

/** A key that no item in the list has. */
export function freshKey(items: readonly ListItem[], letter: 'n' | 'x'): string {
  const used = items.filter((item) => item.key.startsWith(letter)).map((item) => Number(item.key.slice(1)));
  return `${letter}${Math.max(-1, ...used) + 1}`;
}

export function withItemAdded(context: FormContext, place: Place, list: FormEntry): FormEntry {
  const items = listItems(list);
  return withItems(list, [...items, { key: freshKey(items, 'n'), entry: startEntry(context, itemPlace(place)) }]);
}

export function withItemRemoved(list: FormEntry, key: string): FormEntry {
  return withItems(list, listItems(list).filter((item) => item.key !== key));
}

/** The item at another place in the list, and the others in the order they had. */
export function withItemPlaced(list: FormEntry, key: string, to: number): FormEntry {
  const items = [...listItems(list)];
  const from = items.findIndex((item) => item.key === key);
  if (from < 0 || to === from || to < 0 || to >= items.length) return list;
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved!);
  return withItems(list, items);
}

function withItems(list: FormEntry, items: readonly ListItem[]): FormEntry {
  return byPerson(list, { is: 'value', value: { kind: 'list', items } });
}
