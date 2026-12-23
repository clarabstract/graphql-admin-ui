import type { SpecItem } from '../service/description.ts';
import type { FormContext, FormPath } from './form-state.ts';
import { typeNamed, type Place } from './places.ts';

export type ControlKind =
  | 'number'
  | 'date'
  | 'date-time'
  | 'boolean'
  | 'enum'
  | 'id'
  | 'text'
  | 'long-text'
  | 'object';

/** The control for a type inside any lists. */
export function controlFor(context: FormContext, typeName: string, refersTo: SpecItem | null): ControlKind {
  switch (typeName) {
    case 'Int':
    case 'Float':
    case 'Decimal':
      return 'number';
    case 'Date':
      return 'date';
    case 'DateTime':
      return 'date-time';
    case 'Boolean':
      return 'boolean';
    case 'ID':
      return 'id';
    case 'String': {
      const type = propertyOf(context, refersTo)?.type;
      return type?.kind === 'built-in' && type.type === 'long-text' ? 'long-text' : 'text';
    }
  }
  const kind = typeNamed(context, typeName)?.kind;
  if (kind === 'enum') return 'enum';
  return kind === 'input' ? 'object' : 'text';
}

/** The entity whose record an ID there names, or null when nothing says. */
export function entityOfId(context: FormContext, place: Place, path: FormPath): string | null {
  const { actsOn } = context.operation;
  if (actsOn && samePath(actsOn.idPath, path)) return actsOn.entity;
  if (place.refersTo?.kind === 'entity') return place.refersTo.entity;
  const type = propertyOf(context, place.refersTo)?.type;
  return type?.kind === 'link' ? type.entity : null;
}

export function samePath(a: FormPath, b: FormPath): boolean {
  return a.length === b.length && a.every((step, index) => step === b[index]);
}

function propertyOf(context: FormContext, refersTo: SpecItem | null) {
  if (refersTo?.kind !== 'property') return undefined;
  return context.description.entities
    .find((entity) => entity.name === refersTo.entity)
    ?.properties.find((property) => property.name === refersTo.property);
}
