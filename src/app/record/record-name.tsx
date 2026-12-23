import { Suspense, use } from 'react';
import type { LabelReader } from '../../records/labels.ts';
import type { RecordInHand } from '../../records/records-in-answer.ts';
import { StoredText } from '../answer/stored-text.tsx';

export interface RecordNameProps {
  readonly entity: string;
  readonly id: string;
  readonly labels: LabelReader;
  /** The record as an answer has it, when there is one. */
  readonly holding?: RecordInHand | undefined;
  /** Where the ID is there to read already, such as in the box it is typed in. */
  readonly idIsBeside?: boolean;
}

/** A record's label, once it is there, and its ID. */
export function RecordName({ entity, id, labels, holding, idIsBeside = false }: RecordNameProps) {
  return (
    <span className="record-name">
      <Suspense>
        <Label label={labels.labelOf(entity, id, holding)} />
      </Suspense>
      {!idIsBeside && (
        <code className="record-id">
          <StoredText text={id} />
        </code>
      )}
    </span>
  );
}

function Label({ label }: { readonly label: Promise<string | null> }) {
  const text = use(label);
  return (
    text !== null && (
      <>
        <span className="record-label">
          <StoredText text={text} />
        </span>{' '}
      </>
    )
  );
}
