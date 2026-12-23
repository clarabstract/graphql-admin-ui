import { memberShape } from '../calls/call-operation.ts';
import { isJsonObject, member, type JsonObject } from '../calls/json.ts';
import type {
  AdminDescription,
  JsonValue,
  ResponseShape,
} from '../service/description.ts';
import { objectType } from './description-index.ts';

/** Which record it is. `id` is as the service or the person wrote it. */
export interface RecordRef {
  readonly entity: string;
  readonly id: string;
}

/** A record as an answer has it. A link holds nothing but its `id`. */
export interface RecordInHand extends RecordRef {
  /** The name of its GraphQL type. */
  readonly typeName: string;
  readonly value: JsonObject;
}

/** An ID is the same whatever the case of its letters. */
export function sameId(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

export function sameRecord(one: RecordRef, other: RecordRef): boolean {
  return one.entity === other.entity && sameId(one.id, other.id);
}

/** The record a value is, or null when it is no record. */
export function recordOf(
  description: AdminDescription,
  typeName: string,
  value: JsonValue | undefined,
): RecordInHand | null {
  const refersTo = objectType(description, typeName)?.refersTo;
  const id = member(value, 'id');
  return refersTo?.kind === 'entity' &&
    typeof id === 'string' &&
    isJsonObject(value)
    ? { entity: refersTo.entity, id, typeName, value }
    : null;
}

export function isRecord(
  description: AdminDescription,
  typeName: string,
  value: JsonValue | undefined,
): boolean {
  return recordOf(description, typeName, value) !== null;
}

/**
 * Every record in an answer, links included, from the outside in and in
 * the schema's order. One that is there twice is given twice. `value` is
 * as `answerValue` gives it, with no alias left.
 */
export function recordsIn(
  description: AdminDescription,
  shape: ResponseShape,
  value: JsonValue | undefined,
): RecordInHand[] {
  const found: RecordInHand[] = [];
  const walk = (at: ResponseShape, here: JsonValue | undefined) => {
    if (here === null || here === undefined) return;
    switch (at.kind) {
      case 'scalar':
      case 'enum':
        return;
      case 'list':
        if (Array.isArray(here)) {
          for (const item of here as readonly JsonValue[]) walk(at.item, item);
        }
        return;
      case 'errors':
        if (Array.isArray(here)) {
          for (const item of here as readonly JsonValue[]) {
            const shape = memberShape(at, item);
            if (shape) walk({ nullable: false, ...shape }, item);
          }
        }
        return;
      case 'link':
      case 'object': {
        const record = recordOf(description, at.type, here);
        if (record) found.push(record);
        if (at.kind === 'object' && isJsonObject(here)) {
          for (const field of at.fields) {
            walk(field.shape, member(here, field.name));
          }
        }
      }
    }
  };
  walk(shape, value);
  return found;
}
