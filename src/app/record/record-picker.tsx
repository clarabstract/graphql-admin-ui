import { useApolloClient } from '@apollo/client/react';
import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import type { CallFailure } from '../../calls/call-failure.ts';
import { followDescription } from '../../forms/follow-description.ts';
import type { FormContext, FormProblem, FormState, Variables } from '../../forms/form-state.ts';
import { openingVariables, startListing, withCleared, withPageSize } from '../../forms/listing-form.ts';
import { toVariables } from '../../forms/to-variables.ts';
import type { LabelReader } from '../../records/labels.ts';
import type { AdminDescription, AdminOperation } from '../../service/description.ts';
import { browserTimeZone } from '../answer/value-text.tsx';
import { PickDialog } from './pick-dialog.tsx';
import { listingQuery, readRecordPage, type ListedRecord } from './record-list.ts';

export interface RecordPickerProps {
  readonly entity: string;
  /** What the picked record's ID goes into, for the button's name. */
  readonly fieldName: string;
  readonly description: AdminDescription;
  readonly labels: LabelReader;
  readonly disabled: boolean;
  /** The queries being picked from already, when this is for one of their values. */
  readonly within?: readonly string[];
  readonly onPick: (id: string) => void;
  /** The service refused the query. */
  readonly onRefused: () => void;
}

/**
 * A button that opens the entity's records to pick one from. Nothing is asked of the service before.
 * @spec(ui.screens.mutation.rules.picks-a-record)
 */
export function RecordPicker(props: RecordPickerProps) {
  const query = listingQuery(props.description, props.entity);
  return query && !props.within?.includes(query.name) ? <Picker key={query.name} {...props} query={query} /> : null;
}

/** What is entered beside the list. */
interface Entered {
  readonly context: FormContext;
  readonly form: FormState;
  readonly problems: readonly FormProblem[];
  readonly refusals: number;
  /** What it was last listed with, null before that. */
  readonly submitted: Variables | null;
}

/** One page asked for. */
interface Asked {
  readonly variables: Variables;
  readonly after: string | null;
}

export interface Listed {
  /** Null while nothing was ever listed. */
  readonly records: readonly ListedRecord[] | null;
  /** The page after those, which has the values they were got with. */
  readonly next: Asked | null;
  readonly asking: Asked | null;
  readonly failed: { readonly asked: Asked; readonly failure: CallFailure } | null;
}

const NOTHING_YET: Listed = { records: null, next: null, asking: null, failed: null };

function Picker({ entity, fieldName, query, description, labels, disabled, within = [], onPick, onRefused }: RecordPickerProps & { readonly query: AdminOperation }) {
  const client = useApolloClient();
  const [isOpen, setIsOpen] = useState(false);
  const [entered, setEntered] = useState<Entered | null>(null);
  const [listed, setListed] = useState(NOTHING_YET);
  // An answer for a list that was closed or asked for anew meanwhile is dropped.
  const latest = useRef(0);
  if (isOpen && disabled) setIsOpen(false);
  if (entered && entered.context.description !== description) setEntered(followed(entered, description, query));

  async function load(asked: Asked): Promise<void> {
    const mine = ++latest.current;
    setListed((before) => ({ ...before, asking: asked, failed: null }));
    const page = await readRecordPage({ client, description, query, labels, ...asked });
    // Closed or not: the service can have changed.
    if (page.is === 'refused') onRefused();
    if (mine !== latest.current) return;
    setListed((before) => {
      if (page.is !== 'read') return { ...before, asking: null, failed: { asked, failure: page } };
      return {
        records: asked.after === null ? page.records : withMore(before.records ?? [], page.records),
        next: page.next === null ? null : { ...asked, after: page.next },
        asking: null,
        failed: null,
      };
    });
  }

  function open(): void {
    const now = entered ?? started({ description, operation: query, timeZone: browserTimeZone() });
    setEntered(now);
    setIsOpen(true);
    setListed(NOTHING_YET);
    const variables = now.submitted ?? openingVariables(now.context, now.form);
    if (variables) void load({ variables, after: null });
  }

  function close(): void {
    latest.current += 1;
    setIsOpen(false);
  }

  function submit({ context, form }: Entered): void {
    const sent = toVariables(context, form);
    if ('problems' in sent) {
      setEntered((now) => now && { ...now, problems: sent.problems, refusals: now.refusals + 1 });
      return;
    }
    setEntered((now) => now && { ...now, problems: [], submitted: sent.variables });
    void load({ variables: sent.variables, after: null });
  }

  return (
    <>
      <button type="button" className="record-pick" aria-haspopup="dialog" aria-label={`Pick ${entity} for ${fieldName}`} disabled={disabled} onClick={open}>
        Pick {entity} <ChevronDown className="icon" aria-hidden="true" />
      </button>
      {isOpen && entered && (
        <PickDialog
          entity={entity}
          context={entered.context}
          form={entered.form}
          problems={entered.problems}
          refusals={entered.refusals}
          listed={listed}
          labels={labels}
          pickerFor={(asked) => (
            <RecordPicker description={description} labels={labels} onRefused={onRefused} within={[...within, query.name]} {...asked} />
          )}
          onChange={(change) =>
            // A value that was changed is no longer said to be wrong.
            setEntered((now) => now && { ...now, form: withCleared(now.context, now.form, change(now.form)), problems: [] })
          }
          onSubmit={() => submit(entered)}
          onLoad={(asked) => void load(asked)}
          onPick={(id) => {
            close();
            setEntered(null);
            onPick(id);
          }}
          onClose={close}
        />
      )}
    </>
  );
}

const started = (context: FormContext): Entered => ({ context, form: startListing(context), problems: [], refusals: 0, submitted: null });

/** What was entered, carried over to the query as the service describes it now. */
function followed(entered: Entered, description: AdminDescription, operation: AdminOperation): Entered {
  const context = { ...entered.context, description, operation };
  const { form, changed } = followDescription(entered.context, context, entered.form);
  return changed ? { ...entered, context, form: withPageSize(context, form), problems: [], submitted: null } : { ...entered, context };
}

/** A record that has moved to the next page meanwhile is there once. */
function withMore(before: readonly ListedRecord[], more: readonly ListedRecord[]): readonly ListedRecord[] {
  const known = new Set(before.map(({ id }) => id));
  return [...before, ...more.filter(({ id }) => !known.has(id))];
}
