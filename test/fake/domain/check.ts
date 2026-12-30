/** Whether a description agrees with itself, as far as it can be told from the description alone. */
import { parse, validate } from 'graphql';
import type {
  AdminDescription,
  AdminInputField,
  ResponseShape,
  SpecItem,
} from '../../../src/service/description.ts';
import { namedType, parseTypeRef, type TypeRef } from '../../../src/service/type-ref.ts';
import { schemaProblems, type Schema } from './schema-check.ts';
import { schemaOf } from './sdl.ts';

/** What the contract says the schema of each of these is, but for its own description. */
const FORMS: Record<string, Record<string, string>> = {
  ID: { type: 'string', pattern: '^[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}$' },
  Date: { type: 'string', format: 'date' },
  DateTime: { type: 'string', format: 'date-time' },
  Decimal: { type: 'string', pattern: '^[+-]?[0-9]+(\\.[0-9]+)?$' },
  Cursor: { type: 'string' },
};

const BUILT_IN = new Set(['ID', 'String', 'Int', 'Float', 'Boolean']);

const SAMPLES: Record<string, unknown> = {
  ID: '01jdq8m2k4t9v6x3c5b7n0p2r4',
  String: 'text',
  Int: 7,
  Float: 1.5,
  Boolean: true,
  Date: '2026-02-28',
  DateTime: '2026-02-28T23:59:59.123456+05:30',
  Decimal: '-0012.3400',
  Cursor: 'abc',
};

/** A value of every part of a type, in the form it is sent in. */
function sample(description: AdminDescription, ref: TypeRef): unknown {
  if (ref.kind === 'list') return [sample(description, ref.item)];
  if (ref.name in SAMPLES) return SAMPLES[ref.name];
  const type = description.types.find((t) => t.name === ref.name);
  if (type?.kind === 'enum') return type.values[0]?.name;
  if (type?.kind !== 'input') return undefined;
  return sampleMembers(description, type.fields);
}
function sampleMembers(description: AdminDescription, fields: readonly AdminInputField[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((f) => [f.name, sample(description, parseTypeRef(f.type))]));
}

export function descriptionProblems(description: AdminDescription): string[] {
  const problems: string[] = [];
  const types = new Map(description.types.map((t) => [t.name, t]));
  const entities = new Map(description.entities.map((e) => [e.name, e]));
  const known = (name: string) => BUILT_IN.has(name) || types.has(name);

  const names = description.types.map((t) => t.name);
  if (names.join() !== [...names].sort().join()) problems.push('types are not sorted by name');
  const kinds = description.operations.map((o) => o.kind).join();
  if (kinds !== [...description.operations.map((o) => o.kind)].sort((a, b) => (a === b ? 0 : a === 'query' ? -1 : 1)).join()) {
    problems.push('queries do not come before mutations');
  }

  const refersTo = (item: SpecItem | null, at: string): void => {
    if (!item) return;
    const e = entities.get(item.entity);
    if (!e) return void problems.push(`${at}: entity ${item.entity} is not listed`);
    if ('property' in item && !e.properties.some((p) => p.name === item.property)) {
      problems.push(`${at}: property ${item.entity}.${item.property} is not listed`);
    }
    if ('lifecycle' in item) {
      const lifecycle = e.lifecycles.find((l) => l.name === item.lifecycle);
      if (!lifecycle) problems.push(`${at}: lifecycle ${item.lifecycle} is not listed`);
      else if (item.kind === 'state' && !lifecycle.states.some((s) => s.name === item.state)) {
        problems.push(`${at}: no state ${item.state}`);
      }
    }
  };
  for (const t of description.types) {
    if (t.kind === 'scalar') continue;
    refersTo(t.refersTo, t.name);
    for (const m of t.kind === 'enum' ? t.values : t.fields) {
      refersTo(m.refersTo, `${t.name}.${m.name}`);
      if (t.kind === 'input' && !known(namedType(parseTypeRef((m as AdminInputField).type)))) {
        problems.push(`${t.name}.${m.name}: unknown type`);
      }
    }
  }

  let schema;
  try {
    schema = schemaOf(description);
  } catch (error) {
    if (description.operations.length === 0) return problems;
    return [...problems, `no schema can be made: ${String(error)}`];
  }

  const shapeFits = (shape: ResponseShape, ref: TypeRef, at: string): void => {
    if (shape.kind === 'errors') {
      if (ref.kind !== 'list') problems.push(`${at}: errors must be a list`);
      for (const m of shape.members) shapeFits({ ...m, nullable: false }, { kind: 'named', name: m.type, nullable: false }, at);
      return;
    }
    if (shape.nullable !== ref.nullable) {
      // An entity returned directly is the one place they differ.
      const direct = !at.includes('.') && shape.kind === 'object' && !shape.nullable;
      if (!direct) problems.push(`${at}: nullability differs`);
    }
    if (shape.kind === 'list') {
      if (ref.kind !== 'list') problems.push(`${at}: not a list`);
      else shapeFits(shape.item, ref.item, at);
      return;
    }
    if (ref.kind === 'list' || !('type' in shape) || ref.name !== shape.type) return void problems.push(`${at}: type differs`);
    if (!known(shape.type)) return void problems.push(`${at}: ${shape.type} is not listed`);
    if (shape.kind !== 'object') return;
    const type = types.get(shape.type);
    if (type?.kind !== 'object') return void problems.push(`${at}: ${shape.type} is not an object`);
    for (const field of shape.fields) {
      const written = type.fields.find((f) => f.name === field.name);
      if (!written) problems.push(`${at}.${field.name}: not a field of ${type.name}`);
      else shapeFits(field.shape, parseTypeRef(written.type), `${at}.${field.name}`);
    }
  };

  /** Where the schema of a value of these types isn't what the contract says. */
  const formsFit = (ref: TypeRef, written: Schema | undefined, at: string): void => {
    const s = (ref.nullable ? (written?.['anyOf'] as Schema[] | undefined)?.[0] : written) ?? {};
    if (ref.kind === 'list') return formsFit(ref.item, s['items'] as Schema, at);
    for (const [keyword, expected] of Object.entries(FORMS[ref.name] ?? {})) {
      if (s[keyword] !== expected) problems.push(`${at}: ${keyword} of ${ref.name} is not the contract's`);
    }
    const type = types.get(ref.name);
    if (type?.kind !== 'input') return;
    for (const f of type.fields) formsFit(parseTypeRef(f.type), (s['properties'] as Record<string, Schema>)?.[f.name], `${at}.${f.name}`);
  };

  for (const o of description.operations) {
    for (const a of o.arguments) {
      const written = (o.argumentsSchema as { properties?: Record<string, Schema> }).properties?.[a.name];
      formsFit(parseTypeRef(a.type), written, `${o.name}(${a.name})`);
    }
    try {
      for (const error of validate(schema, parse(o.document))) problems.push(`${o.name}: ${error.message}`);
    } catch (error) {
      problems.push(`${o.name}: ${String(error)}`);
    }
    for (const a of o.arguments) {
      refersTo(a.refersTo, `${o.name}(${a.name})`);
      if (!o.document.includes(`$${a.name}:`)) problems.push(`${o.name}: no variable for ${a.name}`);
    }
    shapeFits(o.responseShape, parseTypeRef(o.returns), o.name);

    const argumentSchema = o.argumentsSchema as Schema;
    const full = sampleMembers(description, o.arguments);
    for (const p of schemaProblems(argumentSchema, full)) problems.push(`${o.name}: refuses a documented form: ${p}`);
    const needed = o.arguments.filter((a) => a.type.endsWith('!') && a.default === undefined);
    const least = Object.fromEntries(needed.map((a) => [a.name, full[a.name]]));
    for (const p of schemaProblems(argumentSchema, least)) problems.push(`${o.name}: refuses the needed alone: ${p}`);

    for (const alias of o.aliases) {
      if (!o.document.includes(`${alias.responseKey}: ${alias.field}`)) problems.push(`${o.name}: alias not in document`);
    }
    const { actsOn } = o;
    if (actsOn) {
      const e = entities.get(actsOn.entity);
      if (!e) problems.push(`${o.name}: actsOn entity not listed`);
      let fields: readonly AdminInputField[] = o.arguments;
      let found: AdminInputField | undefined;
      for (const step of actsOn.idPath) {
        found = fields.find((f) => f.name === step);
        const type = found && types.get(namedType(parseTypeRef(found.type)));
        fields = type?.kind === 'input' ? type.fields : [];
      }
      if (found?.type !== 'ID!') problems.push(`${o.name}: idPath does not lead to an ID!`);
      for (const allowed of actsOn.allowedIn) {
        const lifecycle = e?.lifecycles.find((l) => l.name === allowed.lifecycle);
        if (!lifecycle) problems.push(`${o.name}: allowedIn lifecycle not listed`);
        for (const s of allowed.states) {
          if (!lifecycle?.states.some((x) => x.name === s)) problems.push(`${o.name}: allowedIn state ${s} unknown`);
        }
      }
    }
  }

  for (const o of description.operations) {
    for (const taken of o.recordIds) if (!entities.has(taken.entity)) problems.push(`${o.name}: recordIds entity not listed`);
  }
  for (const e of description.entities) {
    if (e.listRecords && !description.operations.some((o) => o.kind === 'query' && o.name === e.listRecords?.operation)) {
      problems.push(`${e.name}: listRecords is not a listed query`);
    }
    for (const part of e.label.parts) {
      if (part.kind !== 'property') continue;
      if (!e.properties.some((p) => p.name === part.property)) problems.push(`${e.name}: label property ${part.property} missing`);
      if (part.link && !entities.has(part.link)) problems.push(`${e.name}: label links to unlisted ${part.link}`);
    }
    if (e.findById) {
      const o = description.operations.find((x) => x.name === e.findById?.operation);
      if (o?.kind !== 'query' || o.actsOn?.entity !== e.name) problems.push(`${e.name}: findById is not its query`);
    }
  }
  return problems;
}
