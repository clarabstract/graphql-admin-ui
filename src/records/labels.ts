import type { ApolloClient } from '@apollo/client';
import { isJsonObject, member } from '../calls/json.ts';
import type {
  AdminDescription,
  AdminEntity,
  AdminOutputField,
  JsonValue,
  LabelPart,
} from '../service/description.ts';
import {
  entityNamed,
  objectType,
  queryNamed,
  typeNameOf,
} from './description-index.ts';
import { formattedValue } from './formatted-value.ts';
import { refersToLifecycle } from './offers.ts';
import { lookUp } from './read-record.ts';
import { recordOf, type RecordInHand } from './records-in-answer.ts';
import { valueText } from './value-text.ts';

export interface LabelReaderOptions {
  readonly client: ApolloClient;
  readonly description: AdminDescription;
  readonly tenantId: string;
  readonly timeZone: string;
  readonly locale?: string;
  /** How many records are looked up at once. Default: 6. */
  readonly atOnce?: number;
  /** Told when a look-up was refused, as the service can have changed. */
  readonly onRefused?: () => void;
}

/** Fills the labels of the records in one answer. */
export interface LabelReader {
  /**
   * Records the answer holds, from `recordsIn`, so that one that is a link
   * in one place and there in full in another isn't looked up. Labels
   * already asked for stay as they are.
   */
  hold(records: readonly RecordInHand[]): void;
  /**
   * The record's label, or null when its ID is all there is to show. The
   * same promise each time for the same record, and it never rejects.
   */
  labelOf(
    entity: string,
    id: string,
    holding?: RecordInHand,
  ): Promise<string | null>;
}

type PropertyPart = Extract<LabelPart, { kind: 'property' }>;

export function createLabelReader(options: LabelReaderOptions): LabelReader {
  const { client, description, tenantId, timeZone, locale, onRefused } =
    options;
  const labels = new Map<string, Promise<string | null>>();
  const held = new Map<string, RecordInHand>();
  const inTurn = limited(options.atOnce ?? 6);
  const keyOf = (entity: string, id: string) =>
    `${id.toLowerCase()} ${entity}`;

  function hold(records: readonly RecordInHand[]) {
    for (const record of records) {
      const key = keyOf(record.entity, record.id);
      const entity = entityNamed(description, record.entity);
      if (!held.has(key) && entity && holdsLabel(entity, record)) {
        held.set(key, record);
      }
    }
  }

  function labelOf(
    entity: string,
    id: string,
    holding?: RecordInHand,
  ): Promise<string | null> {
    const key = keyOf(entity, id);
    let label = labels.get(key);
    if (!label) {
      if (holding) hold([holding]);
      label = read(entity, id, held.get(key)).catch(() => null);
      labels.set(key, label);
    }
    return label;
  }

  async function read(
    entityName: string,
    id: string,
    inHand: RecordInHand | undefined,
  ): Promise<string | null> {
    const entity = entityNamed(description, entityName);
    if (!entity) return null;
    if (inHand) return fill(entity, inHand);
    const query =
      entity.findById && queryNamed(description, entity.findById.operation);
    if (!query) return null;
    const lookup = await inTurn(() =>
      lookUp(client, description, tenantId, query, { entity: entityName, id }),
    );
    if (lookup.is === 'refused') onRefused?.();
    return lookup.is === 'read' && holdsLabel(entity, lookup.record)
      ? fill(entity, lookup.record)
      : null;
  }

  function holdsLabel(entity: AdminEntity, record: RecordInHand): boolean {
    return entity.label.parts.every(
      (part) =>
        part.kind === 'text' || fieldFor(entity, part, record) !== null,
    );
  }

  /** The first field of the record that has the property. */
  function fieldFor(
    entity: AdminEntity,
    part: PropertyPart,
    record: RecordInHand,
  ): { field: AdminOutputField; value: JsonValue } | null {
    const type = entity.properties.find(
      ({ name }) => name === part.property,
    )?.type;
    for (const field of objectType(description, record.typeName)?.fields ??
      []) {
      const { refersTo } = field;
      const hasIt =
        (refersTo?.kind === 'property' &&
          refersTo.entity === entity.name &&
          refersTo.property === part.property) ||
        (type?.kind === 'lifecycle' &&
          refersToLifecycle(
            description,
            refersTo,
            entity.name,
            type.lifecycle,
          ));
      const value = hasIt ? member(record.value, field.name) : undefined;
      if (value !== undefined) return { field, value };
    }
    return null;
  }

  async function fill(
    entity: AdminEntity,
    record: RecordInHand,
  ): Promise<string | null> {
    const texts = await Promise.all(
      entity.label.parts.map(async (part) => {
        if (part.kind === 'text') return { filled: false, text: part.text };
        const found = fieldFor(entity, part, record);
        const text = found
          ? await propertyText(entity, part, found.field, found.value)
          : '';
        return { filled: text.trim() !== '', text };
      }),
    );
    if (!texts.some(({ filled }) => filled)) return null;
    return texts
      .map(({ text }) => text)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function propertyText(
    entity: AdminEntity,
    part: PropertyPart,
    field: AdminOutputField,
    value: JsonValue,
  ): Promise<string> {
    const typeName = typeNameOf(field.type);
    if (part.link === null) {
      const formatted =
        part.format && formattedValue(value, part.format, timeZone, locale);
      if (typeof formatted === 'string') return formatted;
      const read = valueText(value, typeName, description, timeZone, locale);
      return read.is === 'text' ? read.text : '';
    }
    const { link } = part;
    const linked = Array.isArray(value)
      ? (value as readonly JsonValue[])
      : [value];
    const names = await Promise.all(
      linked.map(async (one) => {
        // A link is `{ id }`, or an ID when the schema has it as one.
        const id = isJsonObject(one) ? member(one, 'id') : one;
        if (typeof id !== 'string') return '';
        if (leadsTo(description, link, entity.name)) return id;
        const holding = recordOf(description, typeName, one) ?? undefined;
        return (await labelOf(link, id, holding)) ?? id;
      }),
    );
    return names.filter((name) => name !== '').join(', ');
  }

  return { hold, labelOf };
}

/**
 * Whether the label of `from`, its links followed through, needs one of
 * `to`. The format rules such circles out. If one is there all the same,
 * two labels would wait for each other for ever.
 */
function leadsTo(
  description: AdminDescription,
  from: string,
  to: string,
): boolean {
  const seen = new Set<string>();
  const next = [from];
  for (let name = next.pop(); name !== undefined; name = next.pop()) {
    if (name === to) return true;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const part of entityNamed(description, name)?.label.parts ?? []) {
      if (part.kind === 'property' && part.link !== null) next.push(part.link);
    }
  }
  return false;
}

/** Runs what it is given, at most `atOnce` at a time, in the order given. */
function limited(atOnce: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (running < atOnce) running += 1;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
