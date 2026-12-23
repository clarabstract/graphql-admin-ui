import type {
  AdminDescription,
  AdminEntity,
  AdminOperation,
  AdminType,
} from '../service/description.ts';
import { namedType, parseTypeRef } from '../service/type-ref.ts';

export type ObjectType = Extract<AdminType, { kind: 'object' }>;
export type EnumType = Extract<AdminType, { kind: 'enum' }>;

interface DescriptionIndex {
  readonly types: ReadonlyMap<string, AdminType>;
  readonly entities: ReadonlyMap<string, AdminEntity>;
}

const indexes = new WeakMap<AdminDescription, DescriptionIndex>();

function indexOf(description: AdminDescription): DescriptionIndex {
  let index = indexes.get(description);
  if (!index) {
    const byName = <T extends { readonly name: string }>(all: readonly T[]) =>
      new Map(all.map((one) => [one.name, one]));
    index = {
      types: byName(description.types),
      entities: byName(description.entities),
    };
    indexes.set(description, index);
  }
  return index;
}

export function objectType(
  description: AdminDescription,
  name: string,
): ObjectType | null {
  const type = indexOf(description).types.get(name);
  return type?.kind === 'object' ? type : null;
}

export function enumType(
  description: AdminDescription,
  name: string,
): EnumType | null {
  const type = indexOf(description).types.get(name);
  return type?.kind === 'enum' ? type : null;
}

export function entityNamed(
  description: AdminDescription,
  name: string,
): AdminEntity | null {
  return indexOf(description).entities.get(name) ?? null;
}

/** A query's name can also be a mutation's, so the kind is asked for. */
export function queryNamed(
  description: AdminDescription,
  name: string,
): AdminOperation | null {
  return (
    description.operations.find(
      (one) => one.kind === 'query' && one.name === name,
    ) ?? null
  );
}

/** The name of the type inside a type as the schema writes it. */
export function typeNameOf(type: string): string {
  return namedType(parseTypeRef(type));
}
