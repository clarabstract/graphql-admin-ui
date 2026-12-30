import { member } from '../calls/json.ts';
import {
  isActsOnPath,
  samePath,
  singleRecordIds,
} from '../forms/control-kind.ts';
import type { PlacedId } from '../forms/record-id.ts';
import type {
  AdminDescription,
  AdminOperation,
  JsonValue,
  SpecItem,
} from '../service/description.ts';
import { parseTypeRef } from '../service/type-ref.ts';
import {
  entityNamed,
  enumType,
  objectType,
} from './description-index.ts';
import { recordOf, sameId } from './records-in-answer.ts';

/** Whether a field that refers to `item` holds the entity's lifecycle. */
export function refersToLifecycle(
  description: AdminDescription,
  item: SpecItem | null,
  entity: string,
  lifecycle: string,
): boolean {
  if (item?.kind === 'lifecycle') {
    return item.entity === entity && item.lifecycle === lifecycle;
  }
  if (item?.kind !== 'property' || item.entity !== entity) return false;
  const type = entityNamed(description, entity)?.properties.find(
    ({ name }) => name === item.property,
  )?.type;
  return type?.kind === 'lifecycle' && type.lifecycle === lifecycle;
}

/** The record's state by the entity spec's name, or null if unreadable. */
export function stateOf(
  description: AdminDescription,
  typeName: string,
  value: JsonValue | undefined,
  lifecycle: string,
): string | null {
  const type = objectType(description, typeName);
  if (type?.refersTo?.kind !== 'entity') return null;
  const { entity } = type.refersTo;
  for (const field of type.fields) {
    const ref = parseTypeRef(field.type);
    if (
      ref.kind !== 'named' ||
      !refersToLifecycle(description, field.refersTo, entity, lifecycle)
    ) {
      continue;
    }
    const states = enumType(description, ref.name);
    if (
      states?.refersTo?.kind !== 'lifecycle' ||
      states.refersTo.entity !== entity ||
      states.refersTo.lifecycle !== lifecycle
    ) {
      continue;
    }
    // This is the field that has it, whether or not it can be read here.
    const sent = member(value, field.name);
    const state = states.values.find(({ name }) => name === sent)?.refersTo;
    return state?.kind === 'state' &&
      state.entity === entity &&
      state.lifecycle === lifecycle
      ? state.state
      : null;
  }
  return null;
}

/** The query on the screen and the records it was asked for, each in its place. */
export interface ShownQuery {
  readonly query: string;
  readonly records: readonly PlacedId[];
}

/** An operation that takes the record's ID, in one place. */
export interface Offer {
  readonly operation: AdminOperation;
  /** Where the ID goes. */
  readonly path: readonly string[];
  /** The place in the schema's names, when the record can go in several. */
  readonly placeName: string | null;
}

export interface Offers {
  /** In the schema's order. */
  readonly offered: readonly Offer[];
  /** Not offered only because the record's state can't be read. */
  readonly heldBack: readonly Offer[];
}

/**
 * What a record in an answer offers. Nothing for a value that is none.
 * @spec(ui.everywhere.offers-on-records)
 */
export function offersFor(
  description: AdminDescription,
  typeName: string,
  value: JsonValue | undefined,
  shown: ShownQuery | null,
): Offers {
  const offered: Offer[] = [];
  const heldBack: Offer[] = [];
  const record = recordOf(description, typeName, value);
  if (!record) return { offered, heldBack };
  for (const operation of description.operations) {
    const isShown = operation.kind === 'query' && operation.name === shown?.query;
    const places = singleRecordIds(operation).flatMap(({ entity, path }) => {
      if (entity !== record.entity) return [];
      if (
        isShown &&
        shown.records.some(
          (one) => samePath(one.path, path) && sameId(one.id, record.id),
        )
      ) {
        return [];
      }
      const allowed = isActsOnPath(operation, path)
        ? isAllowed(description, operation, typeName, value)
        : 'yes';
      return allowed === 'no' ? [] : [{ path, allowed }];
    });
    for (const { path, allowed } of places) {
      (allowed === 'yes' ? offered : heldBack).push({
        operation,
        path,
        placeName: places.length > 1 ? path.join('.') : null,
      });
    }
  }
  return { offered, heldBack };
}

/** Whether the record's states allow what the operation does to it. */
function isAllowed(
  description: AdminDescription,
  { actsOn }: AdminOperation,
  typeName: string,
  value: JsonValue | undefined,
): 'yes' | 'no' | 'unknown' {
  const states = (actsOn?.allowedIn ?? []).map((one) => ({
    allowed: one.states,
    state: stateOf(description, typeName, value, one.lifecycle),
  }));
  if (states.some(({ allowed, state }) => state !== null && !allowed.includes(state))) {
    return 'no';
  }
  return states.some(({ state }) => state === null) ? 'unknown' : 'yes';
}
