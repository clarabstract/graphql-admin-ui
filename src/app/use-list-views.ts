import { useMemo } from 'react';
import useLocalStorageState from 'use-local-storage-state';
import { KEPT } from '../session/kept.ts';
import type { ListPath, ListView, ListViews } from './answer/index.ts';

/** How lists show: as the person set each, or as they last set any. */
export function useListViews(
  chosen: ReadonlyMap<ListPath, ListView>,
  onChoose: (list: ListPath, view: ListView) => void,
): ListViews {
  // Without a default value, which it would write down before anyone chose.
  const [last, setLast] = useLocalStorageState<ListView>(KEPT.listView);
  return useMemo(
    () => ({
      viewOf: (list) => chosen.get(list) ?? (last === 'table' ? 'table' : 'blocks'),
      choose(list, view) {
        onChoose(list, view);
        setLast(view);
      },
    }),
    [chosen, last, onChoose, setLast],
  );
}
