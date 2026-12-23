/** A GraphQL schema made from what a description (or the whole model) says, for running and checking documents. */
import { buildSchema, type GraphQLSchema } from 'graphql';
import type { AdminDescription, AdminInputField, ResponseShape } from '../../../src/service/description.ts';

/** `value` as a literal of the type written `type`: enums are bare names. */
function literal(value: unknown, type: string, description: Pick<AdminDescription, 'types'>): string {
  if (value === null) return 'null';
  const bare = type.replace(/!$/, '');
  if (Array.isArray(value)) return `[${value.map((v) => literal(v, bare.slice(1, -1), description)).join(', ')}]`;
  const named = description.types.find((t) => t.name === bare);
  return named?.kind === 'enum' ? String(value) : JSON.stringify(value);
}

export function sdlOf(description: Pick<AdminDescription, 'types' | 'operations'>): string {
  const member = (f: AdminInputField) =>
    `${f.name}: ${f.type}${f.default === undefined ? '' : ` = ${literal(f.default, f.type, description)}`}`;

  // The unions of errors aren't listed: their members are in the shapes.
  const unions = new Map<string, string[]>();
  const walk = (shape: ResponseShape): void => {
    if (shape.kind === 'list') walk(shape.item);
    if (shape.kind !== 'object') return;
    const type = description.types.find((t) => t.name === shape.type);
    for (const field of shape.fields) {
      if (field.shape.kind === 'errors') {
        const written = type?.kind === 'object' ? type.fields.find((f) => f.name === field.name)?.type : undefined;
        const union = written?.replace(/[[\]!]/g, '');
        if (union) unions.set(union, field.shape.members.map((m) => m.type));
        for (const m of field.shape.members) walk({ ...m, nullable: false });
      } else walk(field.shape);
    }
  };
  for (const o of description.operations) walk(o.responseShape);

  const parts = [...unions].map(([name, members]) => `union ${name} = ${members.join(' | ')}`);
  for (const t of description.types) {
    if (t.kind === 'scalar') parts.push(`scalar ${t.name}`);
    else if (t.kind === 'enum') parts.push(`enum ${t.name} { ${t.values.map((v) => v.name).join(' ')} }`);
    else if (t.kind === 'input') parts.push(`input ${t.name} { ${t.fields.map(member).join(' ')} }`);
    else parts.push(`type ${t.name} { ${t.fields.map((f) => `${f.name}: ${f.type}`).join(' ')} }`);
  }
  for (const [root, kind] of [['Query', 'query'], ['Mutation', 'mutation']] as const) {
    const fields = description.operations
      .filter((o) => o.kind === kind)
      .map((o) => `${o.name}${o.arguments.length ? `(${o.arguments.map(member).join(', ')})` : ''}: ${o.returns}`);
    if (fields.length) parts.push(`type ${root} { ${fields.join(' ')} }`);
  }
  return parts.join('\n');
}

export function schemaOf(description: Pick<AdminDescription, 'types' | 'operations'>): GraphQLSchema {
  return buildSchema(sdlOf(description));
}
