import { useApolloClient } from '@apollo/client/react';
// The browser has no list that a person can filter and that is filled as it opens.
import { Combobox } from '@base-ui/react/combobox';
import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import type { CallFailure } from '../../calls/call-failure.ts';
import type { LabelReader } from '../../records/labels.ts';
import type { AdminDescription, AdminOperation } from '../../service/description.ts';
import { StoredText } from '../answer/stored-text.tsx';
import { readRecordPage, type ListedRecord } from './record-list.ts';

export interface RecordPickerProps {
  readonly entity: string;
  /** What the picked record's ID goes into, for the button's name. */
  readonly fieldName: string;
  /** Lists the records to pick from. */
  readonly query: AdminOperation;
  readonly description: AdminDescription;
  readonly labels: LabelReader;
  readonly disabled: boolean;
  readonly onPick: (id: string) => void;
  /** The service refused the query. */
  readonly onRefused: (refusal: Extract<CallFailure, { readonly is: 'refused' }>) => void;
}

/** Combobox filters by `label`, so an ID can be looked for too. */
interface Item {
  readonly value: string;
  readonly label: string;
  readonly record: ListedRecord;
}

interface Loaded {
  readonly items: readonly Item[];
  readonly next: string | null;
  readonly is: 'loading' | 'there' | 'failed';
}

const NOTHING_YET: Loaded = { items: [], next: null, is: 'loading' };

/** A button that opens the entity's records to pick one from. Nothing is asked of the service before. */
export function RecordPicker({ entity, fieldName, query, description, labels, disabled, onPick, onRefused }: RecordPickerProps) {
  const client = useApolloClient();
  const [isOpen, setIsOpen] = useState(false);
  const [loaded, setLoaded] = useState(NOTHING_YET);
  if (isOpen && disabled) setIsOpen(false);
  // An answer for a list that was closed meanwhile is dropped.
  const opened = useRef(0);

  async function load(before: Loaded): Promise<void> {
    const mine = opened.current;
    setLoaded({ ...before, is: 'loading' });
    const page = await readRecordPage({ client, description, query, labels, after: before.next });
    // Closed or not: their sign-in can have ended.
    if (page.is === 'refused') onRefused(page);
    if (mine !== opened.current) return;
    setLoaded(
      page.is === 'read'
        ? { is: 'there', next: page.next, items: [...before.items, ...page.records.map(itemOf)] }
        : { ...before, is: 'failed' },
    );
  }

  const { items, next, is } = loaded;
  return (
    <Combobox.Root<Item>
      // While it is closed, a letter typed on the button would pick a record unseen.
      items={isOpen ? items : []}
      value={null}
      open={isOpen}
      disabled={disabled}
      autoComplete="off"
      onOpenChange={(opens) => {
        opened.current += 1;
        setIsOpen(opens);
        if (opens) void load(NOTHING_YET);
      }}
      onValueChange={(item) => {
        if (item) onPick(item.value);
      }}
    >
      <Combobox.Trigger className="record-pick" aria-label={`Pick ${entity} for ${fieldName}`}>
        Pick {entity} <ChevronDown className="icon" aria-hidden="true" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner className="popup-place" align="start" sideOffset={4} collisionPadding={8}>
          <Combobox.Popup className="popup record-list" aria-label={`Pick ${entity}`}>
            <Combobox.Input className="record-filter" aria-label={`Filter by label or ID`} placeholder="Filter by label or ID" />
            <Combobox.List className="record-choices">
              {(item: Item) => (
                <Combobox.Item key={item.value} value={item} className="popup-item record-choice">
                  {item.record.label !== null && <StoredText text={item.record.label} />}
                  <code className="record-id">
                    <StoredText text={item.value} />
                  </code>
                </Combobox.Item>
              )}
            </Combobox.List>
            <Combobox.Status className="popup-note">
              {is === 'loading' && 'Loading…'}
              {is === 'failed' && 'It couldn’t be loaded.'}
            </Combobox.Status>
            <Combobox.Empty className="popup-note">{is === 'there' && (items.length === 0 ? 'There are none.' : `None of the ${items.length} loaded matches.`)}</Combobox.Empty>
            <div className="record-list-foot">
              <span>
                From <code>{query.name}</code>
              </span>
              {is === 'failed' || next !== null ? (
                <button type="button" className="button" disabled={is === 'loading'} onClick={() => void load(loaded)}>
                  {is === 'failed' ? 'Try again' : 'Load more'}
                </button>
              ) : null}
            </div>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

function itemOf(record: ListedRecord): Item {
  return { value: record.id, label: `${record.label ?? ''} ${record.id}`.trim(), record };
}
