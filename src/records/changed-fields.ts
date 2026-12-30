import type { AdminDescription, JsonValue } from '../service/description.ts';
import { objectType, typeNameOf } from './description-index.ts';
import type { RecordInHand } from './records-in-answer.ts';
import { sameJson } from '../forms/same-json.ts';

/** A field of a record that another read of it had otherwise. */
export interface ChangedField {
  readonly name: string;
  /** Without lists. */
  readonly typeName: string;
  /** Missing when it isn't known any more. */
  readonly was?: JsonValue;
  readonly now: JsonValue;
}

/** Every field that both reads hold and that differs, its version aside, in the schema's order. All there are without a read before. */
export function changedFields(description: AdminDescription, before: RecordInHand | null, after: RecordInHand): readonly ChangedField[] {
  return (objectType(description, after.typeName)?.fields ?? []).flatMap(({ name, type }) => {
    const now = after.value[name];
    if (name === 'version' || now === undefined) return [];
    if (!before) return name === 'id' ? [] : [{ name, typeName: typeNameOf(type), now }];
    const was = before.value[name];
    if (was === undefined || sameJson(was, now)) return [];
    return [{ name, typeName: typeNameOf(type), was, now }];
  });
}
