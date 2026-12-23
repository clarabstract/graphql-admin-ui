import { objectType } from '../../records/description-index.ts';
import type { AdminDescription, ObjectShape, ResponseShape } from '../../service/description.ts';

/** A field that comes back, with what the schema says of it. */
export interface ShapeField {
  readonly name: string;
  readonly shape: ResponseShape;
  /** As the schema writes it, or null when the description hasn't got it. */
  readonly type: string | null;
  readonly description: string | null;
}

type WithFields = ObjectShape | Extract<ResponseShape, { kind: 'link' }>;

const ID_SHAPE: ResponseShape = { kind: 'scalar', type: 'ID', nullable: false };
const known = new WeakMap<AdminDescription, WeakMap<WithFields, readonly ShapeField[]>>();

/** The fields of an object in the schema's order. A link has just its `id`. */
export function shapeFields(description: AdminDescription, shape: WithFields): readonly ShapeField[] {
  let ofDescription = known.get(description);
  if (!ofDescription) known.set(description, (ofDescription = new WeakMap()));
  let fields = ofDescription.get(shape);
  if (!fields) {
    const said = objectType(description, shape.type)?.fields ?? [];
    fields = (shape.kind === 'link' ? [{ name: 'id', shape: ID_SHAPE }] : shape.fields).map((field) => {
      const { type = null, description: words = null } = said.find(({ name }) => name === field.name) ?? {};
      return { name: field.name, shape: field.shape, type, description: words };
    });
    ofDescription.set(shape, fields);
  }
  return fields;
}

/** Whether a value of the shape is a record: its type is an entity and its ID comes back. */
export function holdsRecord(description: AdminDescription, shape: WithFields): boolean {
  return (
    objectType(description, shape.type)?.refersTo?.kind === 'entity' &&
    shapeFields(description, shape).some(({ name }) => name === 'id')
  );
}
