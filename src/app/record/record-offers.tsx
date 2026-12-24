import { isDestructive } from '../../records/id-only.ts';
import { offersFor, type ShownQuery } from '../../records/offers.ts';
import type { RecordInHand } from '../../records/records-in-answer.ts';
import type { AdminDescription, AdminOperation } from '../../service/description.ts';
import { KindIcon, kindWords, OperationMarks } from '../parts/operation-marks.tsx';

export type ActOnRecord = (operation: AdminOperation, record: RecordInHand) => void;

export interface RecordOffersProps {
  readonly description: AdminDescription;
  readonly record: RecordInHand;
  /** The query on the screen and the record it was asked for, which isn't offered again. */
  readonly shown: ShownQuery | null;
  readonly onAct: ActOnRecord;
}

/** The operations offered on a record, and those held back because its state can't be read. */
export function RecordOffers({ description, record, shown, onAct }: RecordOffersProps) {
  const { offered, heldBack } = offersFor(description, record.typeName, record.value, shown);
  return (
    <>
      {offered.length > 0 && (
        <span className="record-offers" role="group" aria-label={`Operations on ${record.entity} ${record.id}`}>
          {offered.map((operation) => (
            <button
              key={`${operation.kind} ${operation.name}`}
              type="button"
              className={isDestructive(operation) ? 'record-offer record-offer-destructive' : 'record-offer'}
              title={kindWords(operation)}
              onClick={() => onAct(operation, record)}
            >
              <KindIcon kind={operation.kind} />
              {operation.name} <OperationMarks operation={operation} />
            </button>
          ))}
        </span>
      )}
      {heldBack.length > 0 && (
        <span className="record-held-back">
          State unknown, so not offered:{' '}
          {heldBack.map(({ kind, name }, index) => (
            <span key={`${kind} ${name}`}>
              {index > 0 && ', '}
              <code>{name}</code>
            </span>
          ))}
        </span>
      )}
    </>
  );
}
