// The browser has no menu of its own that opens from a button.
import { Menu } from '@base-ui/react/menu';
import { EllipsisVertical } from 'lucide-react';
import { isDestructive } from '../../records/id-only.ts';
import { offersFor, type Offers, type ShownQuery } from '../../records/offers.ts';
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
  /** Behind one button, where the record is one of many or only linked to. */
  readonly asMenu: boolean;
}

/** The operations offered on a record, and those held back because its state can't be read. */
export function RecordOffers({ description, record, shown, onAct, asMenu }: RecordOffersProps) {
  const offers = offersFor(description, record.typeName, record.value, shown);
  if (offers.offered.length + offers.heldBack.length === 0) return null;
  const Shown = asMenu ? OffersMenu : OffersInSight;
  return <Shown offers={offers} name={`Operations on ${record.entity} ${record.id}`} onPick={(operation) => onAct(operation, record)} />;
}

interface ShownOffersProps {
  readonly offers: Offers;
  readonly name: string;
  readonly onPick: (operation: AdminOperation) => void;
}

const HELD_BACK = 'State unknown, so not offered:';

const classOf = (operation: AdminOperation, base: string) => (isDestructive(operation) ? `${base} ${base}-destructive` : base);
const keyOf = ({ kind, name }: AdminOperation) => `${kind} ${name}`;

function OfferWords({ operation }: { readonly operation: AdminOperation }) {
  return (
    <>
      <KindIcon kind={operation.kind} />
      {operation.name} <OperationMarks operation={operation} />
    </>
  );
}

function OffersInSight({ offers: { offered, heldBack }, name, onPick }: ShownOffersProps) {
  return (
    <>
      {offered.length > 0 && (
        <span className="record-offers" role="group" aria-label={name}>
          {offered.map((operation) => (
            <button key={keyOf(operation)} type="button" className={classOf(operation, 'record-offer')} title={kindWords(operation)} onClick={() => onPick(operation)}>
              <OfferWords operation={operation} />
            </button>
          ))}
        </span>
      )}
      {heldBack.length > 0 && (
        <span className="record-held-back">
          {HELD_BACK}{' '}
          {heldBack.map((operation, index) => (
            <span key={keyOf(operation)}>
              {index > 0 && ', '}
              <code>{operation.name}</code>
            </span>
          ))}
        </span>
      )}
    </>
  );
}

function OffersMenu({ offers: { offered, heldBack }, name, onPick }: ShownOffersProps) {
  return (
    // Modal it would put a `<style>` in the page, which the page's policy stops.
    <Menu.Root modal={false}>
      <Menu.Trigger className="record-menu-button" aria-label={name}>
        <EllipsisVertical className="icon" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="popup-place" align="start" sideOffset={4} collisionPadding={8}>
          <Menu.Popup className="popup">
            {offered.map((operation) => (
              <Menu.Item key={keyOf(operation)} className={classOf(operation, 'popup-item')} title={kindWords(operation)} onClick={() => onPick(operation)}>
                <OfferWords operation={operation} />
              </Menu.Item>
            ))}
            {heldBack.length > 0 && (
              <Menu.Group>
                <Menu.GroupLabel className="popup-note">{HELD_BACK}</Menu.GroupLabel>
                {heldBack.map((operation) => (
                  <Menu.Item key={keyOf(operation)} className="popup-item" disabled>
                    <OfferWords operation={operation} />
                  </Menu.Item>
                ))}
              </Menu.Group>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
