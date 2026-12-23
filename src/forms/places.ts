import type { AdminInputField, AdminType, JsonValue, SpecItem } from '../service/description.ts';
import { parseTypeRef, type TypeRef } from '../service/type-ref.ts';
import type { FormContext } from './form-state.ts';

/** A node of an operation's `argumentsSchema`. */
export type SchemaNode = { readonly [keyword: string]: unknown };

/** An argument, an input object's field or a list's item: what may be put there. */
export interface Place {
  readonly name: string;
  readonly type: TypeRef;
  readonly description: string | null;
  readonly refersTo: SpecItem | null;
  /** `undefined` when it has none. `null` is a default of null. */
  readonly default: JsonValue | undefined;
  /** Whether it may be left out. */
  readonly omittable: boolean;
  /** Whether it may be sent as null. */
  readonly nullable: boolean;
  readonly schema: SchemaNode | undefined;
}

type InputType = Extract<AdminType, { kind: 'input' }>;

export function typeNamed(context: FormContext, name: string): AdminType | undefined {
  return context.description.types.find((type) => type.name === name);
}

/** The operation's arguments, without the key the page fills in itself. */
export function argumentPlaces(context: FormContext): readonly Place[] {
  const { operation } = context;
  const properties = nodeIn(operation.argumentsSchema, 'properties');
  return operation.arguments
    .filter((argument) => operation.kind === 'query' || argument.name !== 'idempotencyKey')
    .map((argument) => placeOf(argument, nodeIn(properties, argument.name)));
}

/** The input type a place takes, or `undefined` for a list or a single value. */
export function inputTypeOf(context: FormContext, place: Place): InputType | undefined {
  if (place.type.kind === 'list') return undefined;
  const type = typeNamed(context, place.type.name);
  return type?.kind === 'input' ? type : undefined;
}

/** The fields of the input object a place takes, none for any other place. */
export function fieldPlaces(context: FormContext, place: Place): readonly Place[] {
  const schema = withoutNull(place.schema);
  const branches = branchesOf(schema);
  return (inputTypeOf(context, place)?.fields ?? []).map((field) => {
    if (!branches) return placeOf(field, nodeIn(nodeIn(schema, 'properties'), field.name));
    const branch = branches.find((one) => nodeIn(nodeIn(one, 'properties'), field.name));
    return { ...placeOf(field, nodeIn(nodeIn(branch, 'properties'), field.name)), nullable: false };
  });
}

/** Whether a place takes an input object with exactly one of its fields. Only the schema tells. */
export function takesExactlyOneField(place: Place): boolean {
  return branchesOf(withoutNull(place.schema)) !== undefined;
}

/** What each item of a list may be. It refers to what the list does. */
export function itemPlace(place: Place): Place {
  if (place.type.kind !== 'list') throw new Error(`${place.name} isn't a list`);
  const type = place.type.item;
  return {
    name: place.name,
    type,
    description: null,
    refersTo: place.refersTo,
    default: undefined,
    omittable: false,
    nullable: type.nullable,
    schema: nodeIn(withoutNull(place.schema), 'items'),
  };
}

function placeOf(field: AdminInputField, schema: SchemaNode | undefined): Place {
  const type = parseTypeRef(field.type);
  return {
    name: field.name,
    type,
    description: field.description,
    refersTo: field.refersTo,
    default: field.default,
    omittable: type.nullable || field.default !== undefined,
    nullable: type.nullable,
    schema,
  };
}

function nodeIn(node: SchemaNode | undefined, key: string): SchemaNode | undefined {
  return node && Object.hasOwn(node, key) ? asNode(node[key]) : undefined;
}

function asNode(value: unknown): SchemaNode | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as SchemaNode) : undefined;
}

function withoutNull(node: SchemaNode | undefined): SchemaNode | undefined {
  if (!Array.isArray(node?.['anyOf'])) return node;
  return node['anyOf'].map(asNode).find((one) => one && one['type'] !== 'null');
}

function branchesOf(node: SchemaNode | undefined): readonly (SchemaNode | undefined)[] | undefined {
  return Array.isArray(node?.['oneOf']) ? node['oneOf'].map(asNode) : undefined;
}
