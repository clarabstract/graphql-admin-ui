/** The arguments' JSON Schema, as graphql-input-json-schema writes it, and a check of values against it. */
import { parseTypeRef, type TypeRef } from '../../../src/service/type-ref.ts';
import type { FieldDef, Model } from './model.ts';

export type Schema = { readonly [keyword: string]: unknown };

export const ID_PATTERN = '^[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}$';
export const DECIMAL_PATTERN = '^[+-]?[0-9]+(\\.[0-9]+)?$';

const SCALARS: Record<string, Schema> = {
  String: { type: 'string' },
  Int: { type: 'integer', minimum: -2147483648, maximum: 2147483647 },
  Float: { type: 'number' },
  Boolean: { type: 'boolean' },
  ID: { type: 'string', pattern: ID_PATTERN },
  Date: { type: 'string', format: 'date' },
  DateTime: { type: 'string', format: 'date-time' },
  Decimal: { type: 'string', pattern: DECIMAL_PATTERN },
  Cursor: { type: 'string' },
};

export function argumentsSchema(model: Model, args: readonly FieldDef[]): Schema {
  const properties: Record<string, Schema> = {};
  const required: string[] = [];
  for (const arg of args) {
    properties[arg.name] = {
      ...typeSchema(model, parseTypeRef(arg.type)),
      ...(arg.description === null ? {} : { description: arg.description }),
      ...(arg.default === undefined ? {} : { default: arg.default }),
    };
    if (arg.type.endsWith('!') && arg.default === undefined) required.push(arg.name);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

function typeSchema(model: Model, ref: TypeRef): Schema {
  let inner: Schema;
  if (ref.kind === 'list') {
    inner = { type: 'array', items: typeSchema(model, ref.item) };
  } else if (SCALARS[ref.name]) {
    const described = model.types.find((t) => t.name === ref.name)?.description;
    inner = { ...SCALARS[ref.name], ...(described ? { description: described } : {}) };
  } else {
    const type = model.types.find((t) => t.name === ref.name);
    if (type?.kind === 'enum') inner = { type: 'string', enum: type.values.map((v) => v.name) };
    else if (type?.kind === 'input') inner = argumentsSchema(model, type.fields);
    else throw new Error(`${ref.name} is not an input type`);
    if (type.description) inner = { ...inner, description: type.description };
  }
  return ref.nullable ? { anyOf: [inner, { type: 'null' }] } : inner;
}

function isDate(text: string): boolean {
  const at = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
}
function isDateTime(text: string): boolean {
  const match = /^(\d{4}-\d{2}-\d{2})[Tt]([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?([Zz]|[+-]([01]\d|2[0-3]):[0-5]\d)$/.exec(text);
  return match !== null && isDate(match[1] ?? '');
}

/** What is wrong with `value`, one line each, for the keywords `argumentsSchema` writes. */
export function schemaProblems(schema: Schema, value: unknown, at = 'arguments'): string[] {
  const anyOf = schema['anyOf'] as Schema[] | undefined;
  if (anyOf) {
    if (value === null) return [];
    return schemaProblems(anyOf[0] ?? {}, value, at);
  }
  const type = schema['type'];
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const fits = type === 'integer' ? Number.isInteger(value) : actual === type;
  if (!fits) return [`${at} must be of type ${String(type)}`];
  const problems: string[] = [];
  if (typeof value === 'string') {
    const values = schema['enum'] as string[] | undefined;
    if (values && !values.includes(value)) problems.push(`${at} is not one of the values`);
    const pattern = schema['pattern'] as string | undefined;
    if (pattern && !new RegExp(pattern).test(value)) problems.push(`${at} doesn't have the right form`);
    if (schema['format'] === 'date' && !isDate(value)) problems.push(`${at} is not a date`);
    if (schema['format'] === 'date-time' && !isDateTime(value)) problems.push(`${at} is not a date and time`);
  } else if (typeof value === 'number') {
    if (value < ((schema['minimum'] as number) ?? -Infinity) || value > ((schema['maximum'] as number) ?? Infinity)) {
      problems.push(`${at} is out of range`);
    }
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => problems.push(...schemaProblems(schema['items'] as Schema, item, `${at}[${i}]`)));
  } else if (type === 'object') {
    const properties = schema['properties'] as Record<string, Schema>;
    const given = value as Record<string, unknown>;
    for (const name of (schema['required'] as string[] | undefined) ?? []) {
      if (given[name] === undefined) problems.push(`${at}.${name} is required`);
    }
    for (const [name, item] of Object.entries(given)) {
      const property = properties[name];
      if (property) problems.push(...schemaProblems(property, item, `${at}.${name}`));
      else problems.push(`${at}.${name} is not expected`);
    }
  }
  return problems;
}

/** An accepted argument as a handler gets it: IDs in lower case, instants in UTC, decimals without extra zeros. */
export function wireForm(model: Model, ref: TypeRef, value: unknown): unknown {
  if (value === null || value === undefined) return value;
  // GraphQL takes one value where a list is wanted.
  if (ref.kind === 'list') return (Array.isArray(value) ? value : [value]).map((v) => wireForm(model, ref.item, v));
  if (typeof value === 'string') {
    if (ref.name === 'ID') return value.toLowerCase();
    if (ref.name === 'Decimal') {
      const plain = value.replace(/^\+/, '').replace(/^(-?)0+(?=\d)/, '$1');
      return /^-[0.]+$/.test(plain) ? plain.slice(1) : plain;
    }
    if (ref.name === 'DateTime') {
      // `Date` keeps milliseconds only, so the fraction is carried as text.
      const fraction = (/\.(\d+)/.exec(value)?.[1] ?? '').replace(/0+$/, '');
      const whole = new Date(value.replace(/\.\d+/, '').toUpperCase()).toISOString().slice(0, 19);
      return `${whole}${fraction ? `.${fraction}` : ''}Z`;
    }
    return value;
  }
  const type = model.types.find((t) => t.name === ref.name);
  if (type?.kind !== 'input') return value;
  return wireFields(model, type.fields, value as Record<string, unknown>);
}

export function wireFields(model: Model, fields: readonly FieldDef[], values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([name, v]) => {
      const field = fields.find((f) => f.name === name);
      return [name, field ? wireForm(model, parseTypeRef(field.type), v) : v];
    }),
  );
}
