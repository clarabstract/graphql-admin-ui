import { Suspense, use } from 'react';
import { Link } from 'react-router';
import type { LabelReader } from '../../records/labels.ts';
import type { RecordInHand } from '../../records/records-in-answer.ts';
import { StoredText } from '../answer/stored-text.tsx';
import { useRecordAddress } from './record-address.ts';

export interface RecordNameProps {
  readonly entity: string;
  readonly id: string;
  readonly labels: LabelReader;
  /** The record as an answer has it, when there is one. */
  readonly holding?: RecordInHand | undefined;
  /** Where the ID is there to read already, such as in the box it is typed in. */
  readonly idIsBeside?: boolean;
}

/**
 * A record's label, once it is there, which opens the record, and its ID.
 * @spec(ui.everywhere.records-by-label)
 */
export function RecordName({ entity, id, labels, holding, idIsBeside = false }: RecordNameProps) {
  const address = useRecordAddress(entity, id);
  return (
    <span className="record-name">
      <Suspense>
        <Label label={labels.labelOf(entity, id, holding)} address={address} />
      </Suspense>
      {!idIsBeside && (
        <code className="record-id">
          <StoredText text={id} />
        </code>
      )}
    </span>
  );
}

function Label({ label, address }: { readonly label: Promise<string | null>; readonly address: string | null }) {
  const text = use(label);
  return (
    text !== null && (
      <>
        {address === null ? (
          <span className="record-label">
            <StoredText text={text} />
          </span>
        ) : (
          // Never `replace`, so that going back leads to the form as they left it.
          <Link className="record-label" to={address} replace={false}>
            <StoredText text={text} />
          </Link>
        )}{' '}
      </>
    )
  );
}
