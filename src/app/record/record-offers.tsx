// The browser has no menu of its own that opens from a button.
import { Menu } from '@base-ui/react/menu';
import { EllipsisVertical } from 'lucide-react';
import { isDestructive } from '../../records/id-only.ts';
import { offersFor, type Offer, type Offers, type ShownQuery } from '../../records/offers.ts';
import type { RecordInHand } from '../../records/records-in-answer.ts';
import type { AdminDescription, AdminOperation } from '../../service/description.ts';
import { KindIcon, kindWords, OperationMarks } from '../parts/operation-marks.tsx';

/** `path` is where in the arguments the record's ID goes. */
export type ActOnRecord = (operation: AdminOperation, record: RecordInHand, path: readonly string[]) => void;

export interface RecordOffersProps {
  readonly description: AdminDescription;
  readonly record: RecordInHand;
  /** The query on the screen and the record it was asked for, which isn't offered again. */
  readonly shown: ShownQuery | null;
  readonly onAct: ActOnRecord;
  /** Behind one button, where the record is one of many or only linked to. */
  readonly asMenu: boolean;
}

/**
 * The operations offered on a record, and those held back because its state can't be read.
 * @spec(ui.everywhere.offers-on-records)
 */
export function RecordOffers({ description, record, shown, onAct, asMenu }: RecordOffersProps) {
  const offers = offersFor(description, record.typeName, record.value, shown);
  if (offers.offered.length + offers.heldBack.length === 0) return null;
  const Shown = asMenu ? OffersMenu : OffersInSight;
  return <Shown offers={offers} name={`Operations on ${record.entity} ${record.id}`} onPick={({ operation, path }) => onAct(operation, record, path)} />;
}

interface ShownOffersProps {
  readonly offers: Offers;
  readonly name: string;
  readonly onPick: (offer: Offer) => void;
}

const HELD_BACK = 'State unknown, so not offered:';

const classOf = (operation: AdminOperation, base: string) => (isDestructive(operation) ? `${base} ${base}-destructive` : base);
const keyOf = ({ operation: { kind, name }, path }: Offer) => `${kind} ${name} ${path.join('.')}`;

function OfferWords({ offer: { operation, placeName } }: { readonly offer: Offer }) {
  return (
    <>
      <KindIcon kind={operation.kind} />
      {placeName === null ? operation.name : `${operation.name} as ${placeName}`} <OperationMarks operation={operation} />
    </>
  );
}

function OffersInSight({ offers: { offered, heldBack }, name, onPick }: ShownOffersProps) {
  return (
    <>
      {offered.length > 0 && (
        <span className="record-offers" role="group" aria-label={name}>
          {offered.map((offer) => (
            <button key={keyOf(offer)} type="button" className={classOf(offer.operation, 'record-offer')} title={kindWords(offer.operation)} onClick={() => onPick(offer)}>
              <OfferWords offer={offer} />
            </button>
          ))}
        </span>
      )}
      {heldBack.length > 0 && (
        <span className="record-held-back">
          {HELD_BACK}{' '}
          {heldBack.map((offer, index) => (
            <span key={keyOf(offer)}>
              {index > 0 && ', '}
              <code>{offer.operation.name}</code>
              {offer.placeName !== null && ` as ${offer.placeName}`}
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
            {offered.map((offer) => (
              <Menu.Item key={keyOf(offer)} className={classOf(offer.operation, 'popup-item')} title={kindWords(offer.operation)} onClick={() => onPick(offer)}>
                <OfferWords offer={offer} />
              </Menu.Item>
            ))}
            {heldBack.length > 0 && (
              <Menu.Group>
                <Menu.GroupLabel className="popup-note">{HELD_BACK}</Menu.GroupLabel>
                {heldBack.map((offer) => (
                  <Menu.Item key={keyOf(offer)} className="popup-item" disabled>
                    <OfferWords offer={offer} />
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
