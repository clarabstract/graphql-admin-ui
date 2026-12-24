import { Validator, type OutputUnit, type Schema } from '@cfworker/json-schema';
import type { AdminOperation } from '../service/description.ts';
import type { FormPath, FormProblem, Variables } from './form-state.ts';
import type { SchemaNode } from './places.ts';

/** Where each value of the variables is in the form, by its place in the JSON, such as `#/input/tags/0`. */
export type Locations = ReadonlyMap<string, { readonly path: FormPath; readonly typeName: string }>;

/** Says only that something below it is wrong, which has its own error. */
const WRAPPERS = new Set(['properties', 'items', 'anyOf', 'oneOf', 'false']);

interface Check {
  readonly schema: SchemaNode;
  readonly validator: Validator;
}

const checks = new WeakMap<object, Check>();

function checkFor(operation: AdminOperation): Check {
  const known = checks.get(operation.argumentsSchema);
  if (known) return known;
  // The validator writes to its schema.
  const schema = structuredClone(operation.argumentsSchema) as Record<string, unknown>;
  if (operation.kind === 'mutation' && Array.isArray(schema['required'])) {
    schema['required'] = schema['required'].filter((name) => name !== 'idempotencyKey');
  }
  const check = { schema, validator: new Validator(schema as Schema, '2020-12', false) };
  checks.set(operation.argumentsSchema, check);
  return check;
}

/**
 * What the operation's schema says is wrong, at the nearest control. The
 * places in `known` have their own problem already, and what they hold here
 * is only a stand-in.
 */
export function checkSchema(
  operation: AdminOperation,
  variables: Variables,
  locations: Locations,
  known: ReadonlySet<string>,
): readonly FormProblem[] {
  const { schema, validator } = checkFor(operation);
  const { valid, errors } = validator.validate(variables);
  if (valid) return [];
  const problems = errors
    .filter((error) => !WRAPPERS.has(error.keyword) && !isKnown(error.instanceLocation, known))
    .filter((error) => isOfBranchMeant(error, schema, variables))
    .flatMap((error) => problemsOf(error, schema, variables, locations));
  if (problems.length > 0 || known.size > 0) return problems;
  return [{ path: [], message: 'The service doesn’t take these values together.' }];
}

function isKnown(location: string, known: ReadonlySet<string>): boolean {
  return [...known].some((one) => location === one || location.startsWith(`${one}/`));
}

/**
 * A union reports the errors of every branch. Of "this or null" the null
 * branch's say nothing about a value, and of "exactly one field" only the
 * branch of the field given counts.
 */
function isOfBranchMeant(error: OutputUnit, schema: SchemaNode, variables: Variables): boolean {
  const steps = error.keywordLocation.split('/').slice(1);
  const below = error.instanceLocation.split('/').slice(1);
  let node: unknown = schema;
  let value: unknown = variables;
  while (steps.length > 0) {
    const step = steps.shift()!;
    node = member(node, step);
    if (step === 'properties') node = member(node, steps.shift()!);
    if (step === 'properties' || step === 'items') value = member(value, below.shift()!);
    if (step === 'anyOf') {
      node = member(node, steps.shift()!);
      if (member(node, 'type') === 'null' && value !== null) return false;
    }
    if (step === 'oneOf') {
      node = member(node, steps.shift()!);
      const needed = member(node, 'required');
      if (Array.isArray(needed) && !needed.every((name) => member(value, String(name)) !== undefined)) return false;
    }
  }
  return true;
}

function member(of: unknown, name: string): unknown {
  return typeof of === 'object' && of !== null && Object.hasOwn(of, name) ? (of as Record<string, unknown>)[name] : undefined;
}

function at(root: unknown, location: string): unknown {
  return location.split('/').slice(1).reduce(member, root);
}

function problemsOf(error: OutputUnit, schema: SchemaNode, variables: Variables, locations: Locations): readonly FormProblem[] {
  const { path, typeName } = nearest(locations, error.instanceLocation);
  const limit = at(schema, error.keywordLocation);
  if (error.keyword === 'required' && Array.isArray(limit)) {
    const value = at(variables, error.instanceLocation);
    return limit
      .filter((name) => member(value, String(name)) === undefined)
      .map((name) => ({ path: [...path, String(name)], message: 'This is required.' }));
  }
  if (error.keyword === 'additionalProperties') {
    const taken = at(schema, error.keywordLocation.replace(/additionalProperties$/, 'properties'));
    const given = Object.keys((at(variables, error.instanceLocation) ?? {}) as object);
    return given
      .filter((name) => member(taken, name) === undefined)
      .map((name) => ({ path: [...path, name], message: 'The service doesn’t take this.' }));
  }
  return [{ path, message: messageFor(error.keyword, limit, typeName) }];
}

function nearest(locations: Locations, location: string): { readonly path: FormPath; readonly typeName: string } {
  for (let at = location; at.includes('/'); at = at.slice(0, at.lastIndexOf('/'))) {
    const found = locations.get(at);
    if (found) return found;
  }
  return { path: [], typeName: '' };
}

function messageFor(keyword: string, limit: unknown, typeName: string): string {
  const some = (count: unknown, one: string, many: string) => `${String(count)} ${count === 1 ? one : many}`;
  switch (keyword) {
    case 'minimum':
      return `This can’t be lower than ${String(limit)}.`;
    case 'maximum':
      return `This can’t be higher than ${String(limit)}.`;
    case 'exclusiveMinimum':
      return `This has to be higher than ${String(limit)}.`;
    case 'exclusiveMaximum':
      return `This has to be lower than ${String(limit)}.`;
    case 'multipleOf':
      return `This has to be a multiple of ${String(limit)}.`;
    case 'minLength':
      return `This needs at least ${some(limit, 'character', 'characters')}.`;
    case 'maxLength':
      return `This can have at most ${some(limit, 'character', 'characters')}.`;
    case 'minItems':
      return `This needs at least ${some(limit, 'item', 'items')}.`;
    case 'maxItems':
      return `This can have at most ${some(limit, 'item', 'items')}.`;
    case 'uniqueItems':
      return 'No two items here can be the same.';
    case 'enum':
      return 'This isn’t one of the choices.';
    case 'pattern':
      if (typeName === 'ID') return 'This isn’t an ID. One is 26 letters and digits, such as 01jf8z3k5m7n9p1q3r5s7t9v1w.';
      break;
  }
  return 'This isn’t in the form the service takes.';
}
