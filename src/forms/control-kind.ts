import type { AdminOperation, SpecItem } from '../service/description.ts';
import type { FormContext, FormPath } from './form-state.ts';
import { argumentPlaces, fieldPlaces, itemPlace, typeNamed, type Place } from './places.ts';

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
export function entityOfId(context: FormContext, path: FormPath): string | null {
  const names = withoutItems(context, path);
  return context.operation.recordIds.find((taken) => samePath(taken.path, names))?.entity ?? null;
}

/** The path as `recordIds` has it, with nothing for the item of a list. */
function withoutItems(context: FormContext, path: FormPath): FormPath {
  const names: string[] = [];
  let within = argumentPlaces(context);
  let list: Place | null = null;
  for (const step of path) {
    const place: Place | undefined = list ? itemPlace(list) : within.find(({ name }) => name === step);
    if (!place) return path;
    if (!list) names.push(step);
    list = place.type.kind === 'list' ? place : null;
    within = fieldPlaces(context, place);
  }
  return names;
}

/** Where the operation takes the ID of one record, not of several. */
export function singleRecordIds(operation: AdminOperation): AdminOperation['recordIds'] {
  return operation.recordIds.filter(({ inList }) => !inList);
}

export function isActsOnPath({ actsOn }: AdminOperation, path: FormPath): boolean {
  return actsOn !== null && samePath(actsOn.idPath, path);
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
