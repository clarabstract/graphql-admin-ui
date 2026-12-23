import { member } from '../calls/json.ts';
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

/** The query on the screen and the record it was asked for. */
export interface ShownQuery {
  readonly query: string;
  readonly recordId: string;
}

export interface Offers {
  /** In the schema's order. */
  readonly offered: readonly AdminOperation[];
  /** Not offered only because the record's state can't be read. */
  readonly heldBack: readonly AdminOperation[];
}

/** What a record in an answer offers. Nothing for a value that is none. */
export function offersFor(
  description: AdminDescription,
  typeName: string,
  value: JsonValue | undefined,
  shown: ShownQuery | null,
): Offers {
  const offered: AdminOperation[] = [];
  const heldBack: AdminOperation[] = [];
  const record = recordOf(description, typeName, value);
  if (!record) return { offered, heldBack };
  for (const operation of description.operations) {
    if (operation.actsOn?.entity !== record.entity) continue;
    if (
      shown &&
      operation.kind === 'query' &&
      operation.name === shown.query &&
      sameId(record.id, shown.recordId)
    ) {
      continue;
    }
    let ruledOut = false;
    let unreadable = false;
    for (const { lifecycle, states } of operation.actsOn.allowedIn) {
      const state = stateOf(description, typeName, value, lifecycle);
      if (state === null) unreadable = true;
      else if (!states.includes(state)) ruledOut = true;
    }
    if (ruledOut) continue;
    (unreadable ? heldBack : offered).push(operation);
  }
  return { offered, heldBack };
}
