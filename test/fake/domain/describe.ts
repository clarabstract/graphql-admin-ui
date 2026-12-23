/** The model, as the runner and admin-ui-surface would put it for one caller. */
import type {
  AdminDescription,
  AdminEntity,
  AdminInputField,
  AdminOperation,
  AdminType,
  ObjectShape,
  ResponseShape,
  SpecItem,
} from '../../../src/service/description.ts';
import { namedType, parseTypeRef, type TypeRef } from '../../../src/service/type-ref.ts';
import { READ_SCOPE, WRITE_SCOPE, type Role } from '../users.ts';
import type { FieldDef, Model, OperationDef, TypeDef } from './model.ts';
import { argumentsSchema } from './schema-check.ts';

function typeNamed(model: Model, name: string): TypeDef | undefined {
  return model.types.find((t) => t.name === name);
}

function objectShape(model: Model, name: string, nullable: boolean): ObjectShape & { nullable: boolean } {
  const type = typeNamed(model, name);
  if (type?.kind !== 'object') throw new Error(`${name} is not an object type`);
  return {
    kind: 'object',
    type: name,
    nullable,
    fields: type.fields.map((field) => ({ name: field.name, shape: fieldShape(model, field) })),
  };
}

function fieldShape(model: Model, field: FieldDef): ResponseShape {
  if (field.members) {
    return { kind: 'errors', nullable: false, members: field.members.map((m) => objectShape(model, m, false)) };
  }
  return shapeOf(model, parseTypeRef(field.type), field.link === true);
}

function shapeOf(model: Model, ref: TypeRef, link: boolean): ResponseShape {
  const { nullable } = ref;
  if (ref.kind === 'list') return { kind: 'list', nullable, item: shapeOf(model, ref.item, link) };
  const type = typeNamed(model, ref.name);
  if (type?.kind === 'object') {
    return link ? { kind: 'link', nullable, type: ref.name } : objectShape(model, ref.name, nullable);
  }
  return { kind: type?.kind === 'enum' ? 'enum' : 'scalar', nullable, type: ref.name };
}

export function responseShape(model: Model, operation: OperationDef): ResponseShape {
  const shape = shapeOf(model, parseTypeRef(operation.returns), false);
  // An entity returned directly is never null in the shape: null is "not found".
  const entityItself = shape.kind === 'object' && typeNamed(model, shape.type)?.refersTo?.kind === 'entity';
  return entityItself ? { ...shape, nullable: false } : shape;
}

/** An operation's arguments, `idempotencyKey` last where it takes one. */
export function argumentsOf(operation: OperationDef): readonly FieldDef[] {
  if (operation.kind === 'query' || operation.idempotent) return operation.args;
  return [...operation.args, { name: 'idempotencyKey', type: 'String', description: null, refersTo: null }];
}

export function documentOf(model: Model, operation: OperationDef): string {
  const args = argumentsOf(operation);
  const select = (shape: ResponseShape | ObjectShape): string => {
    switch (shape.kind) {
      case 'scalar':
      case 'enum':
        return '';
      case 'link':
        return ' { id }';
      case 'list':
        return select(shape.item);
      case 'errors':
        return ` { __typename ${shape.members.map((m) => `... on ${m.type}${select(m)}`).join(' ')} }`;
      case 'object': {
        const fields = shape.fields.map(({ name, shape: inner }) => {
          const alias = operation.aliases.find((a) => a.type === shape.type && a.field === name);
          return `${alias ? `${alias.responseKey}: ` : ''}${name}${select(inner)}`;
        });
        return ` { ${fields.join(' ')} }`;
      }
    }
  };
  const variables = args.map((a) => `$${a.name}: ${a.default === undefined ? a.type : a.type.replace(/!$/, '')}`);
  const passed = args.map((a) => `${a.name}: $${a.name}`);
  const head = args.length ? `(${variables.join(', ')})` : '';
  const call = args.length ? `(${passed.join(', ')})` : '';
  return `${operation.kind} ${operation.name}${head} { ${operation.name}${call}${select(responseShape(model, operation))} }`;
}

export const documentId = (operation: string): string => `admin-ui:${operation}`;

export function mayRun(operation: OperationDef, roles: readonly string[], scopes: readonly string[]): boolean {
  const scope = operation.kind === 'query' ? READ_SCOPE : WRITE_SCOPE;
  return scopes.includes(scope) && operation.roles.some((r: Role) => roles.includes(r));
}

const inputField = (field: FieldDef): AdminInputField => ({
  name: field.name,
  type: field.type,
  description: field.description,
  ...(field.default === undefined ? {} : { default: field.default }),
  refersTo: field.refersTo,
});

export interface DescribeFor {
  readonly tenantId: string;
  readonly tenants: readonly string[];
  readonly roles: readonly string[];
  readonly scopes: readonly string[];
}

export function describe(model: Model, caller: DescribeFor): AdminDescription {
  const listed = model.operations.filter((o) => mayRun(o, caller.roles, caller.scopes));

  // Which types come in, and which fields of each object come back.
  const used = new Map<string, Set<string>>();
  const take = (name: string): Set<string> => {
    let fields = used.get(name);
    if (!fields) used.set(name, (fields = new Set()));
    return fields;
  };
  const walkShape = (shape: ResponseShape | ObjectShape): void => {
    if (shape.kind === 'scalar' || shape.kind === 'enum') take(shape.type);
    else if (shape.kind === 'link') take(shape.type).add('id');
    else if (shape.kind === 'list') walkShape(shape.item);
    else if (shape.kind === 'errors') shape.members.forEach(walkShape);
    else if (shape.kind === 'object') {
      const fields = take(shape.type);
      for (const field of shape.fields) {
        fields.add(field.name);
        walkShape(field.shape);
      }
    }
  };
  const walkInput = (field: FieldDef): void => {
    const name = namedType(parseTypeRef(field.type));
    const seen = used.has(name);
    take(name);
    const type = typeNamed(model, name);
    if (!seen && type?.kind === 'input') type.fields.forEach(walkInput);
  };
  for (const operation of listed) {
    argumentsOf(operation).forEach(walkInput);
    walkShape(responseShape(model, operation));
  }

  const types: AdminType[] = model.types
    .filter((t) => used.has(t.name))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((t): AdminType => {
      const { name, description, refersTo } = t;
      if (t.kind === 'scalar') return { kind: 'scalar', name, description };
      if (t.kind === 'enum') return { kind: 'enum', name, description, refersTo, values: t.values };
      if (t.kind === 'input') return { kind: 'input', name, description, refersTo, fields: t.fields.map(inputField) };
      const fields = t.fields
        .filter((field) => used.get(name)?.has(field.name))
        .map((field) => ({ name: field.name, type: field.type, description: field.description, refersTo: field.refersTo }));
      return { kind: 'object', name, description, refersTo, fields };
    });

  // Everything a refersTo here names.
  const named: SpecItem[] = [];
  for (const t of types) {
    if (t.kind === 'scalar') continue;
    if (t.refersTo) named.push(t.refersTo);
    for (const member of t.kind === 'enum' ? t.values : t.fields) if (member.refersTo) named.push(member.refersTo);
  }
  for (const operation of listed) for (const a of operation.args) if (a.refersTo) named.push(a.refersTo);

  const entityNames = new Set<string>([
    ...named.map((item) => item.entity),
    ...listed.flatMap((o) => (o.actsOn ? [o.actsOn.entity] : [])),
  ]);
  // Labels pull in what they link to; a Set visits what is added while iterating.
  for (const name of entityNames) {
    for (const part of model.entities.find((e) => e.name === name)?.label.parts ?? []) {
      if (part.kind === 'property' && part.link) entityNames.add(part.link);
    }
  }

  const performed = new Set(listed.flatMap((o) => o.performs));
  const entities: AdminEntity[] = model.entities
    .filter((e) => entityNames.has(e.name))
    .map((e) => {
      const mine = named.filter((item) => item.entity === e.name);
      const lifecycleNames = new Set<string>([
        ...mine.flatMap((item) => ('lifecycle' in item ? [item.lifecycle] : [])),
        ...listed.flatMap((o) => (o.actsOn?.entity === e.name ? o.actsOn.allowedIn.map((a) => a.lifecycle) : [])),
      ]);
      const propertyNames = new Set<string>([
        ...mine.flatMap((item) => ('property' in item ? [item.property] : [])),
        ...e.label.parts.flatMap((p) => (p.kind === 'property' ? [p.property] : [])),
      ]);
      const properties = e.properties.filter((p) => {
        if (p.type.kind === 'lifecycle' && lifecycleNames.has(p.type.lifecycle)) return true;
        if (!propertyNames.has(p.name)) return false;
        if (p.type.kind === 'lifecycle') lifecycleNames.add(p.type.lifecycle);
        return true;
      });
      const lifecycles = e.lifecycles
        .filter((l) => lifecycleNames.has(l.name))
        .map((l) => ({
          ...l,
          transitions: l.transitions.filter((t) => performed.has(`${e.name}.${l.name}.${t.name}`)),
        }));
      return { ...e, properties, lifecycles, findById: findById(model, listed, e) };
    });

  return {
    name: model.name,
    description: model.description,
    tenantId: caller.tenantId,
    tenants: caller.tenants,
    operations: listed.map((o): AdminOperation => ({
      name: o.name,
      kind: o.kind,
      description: o.description,
      effect: o.effect,
      documentId: documentId(o.name),
      document: documentOf(model, o),
      aliases: o.aliases,
      arguments: argumentsOf(o).map(inputField),
      argumentsSchema: argumentsSchema(model, argumentsOf(o)),
      returns: o.returns,
      responseShape: responseShape(model, o),
      actsOn: o.actsOn,
    })),
    types,
    entities,
  };
}

function findById(model: Model, listed: readonly OperationDef[], e: Model['entities'][number]): AdminEntity['findById'] {
  for (const o of listed) {
    const { actsOn } = o;
    if (o.kind !== 'query' || actsOn?.entity !== e.name) continue;
    const needsMore = o.args.some((a) => a.name !== actsOn.idPath[0] && a.type.endsWith('!') && a.default === undefined);
    const shape = responseShape(model, o);
    if (needsMore || !('fields' in shape)) continue;
    const type = typeNamed(model, shape.type);
    if (type?.kind !== 'object' || !type.fields.some((field) => field.name === 'id')) continue;
    const hasLabel = e.label.parts.every(
      (part) =>
        part.kind === 'text' ||
        type.fields.some((field) => field.refersTo?.kind === 'property' && field.refersTo.property === part.property),
    );
    if (hasLabel) return { operation: o.name, idPath: actsOn.idPath };
  }
  return null;
}
