import type { ApolloClient } from '@apollo/client';
import type { CallFailure } from '../../calls/call-failure.ts';
import { callOperation } from '../../calls/call-operation.ts';
import { member } from '../../calls/json.ts';
import { listPageOf, nextCursor } from '../../calls/list-page.ts';
import type { Variables } from '../../forms/form-state.ts';
import type { LabelReader } from '../../records/labels.ts';
import { entityNamed, queryNamed } from '../../records/description-index.ts';
import { recordOf } from '../../records/records-in-answer.ts';
import type { AdminDescription, AdminOperation, JsonValue } from '../../service/description.ts';

export interface ListedRecord {
  readonly id: string;
  /** Null when its ID is all there is to show. */
  readonly label: string | null;
}

export interface RecordPage {
  readonly is: 'read';
  readonly records: readonly ListedRecord[];
  /** What to ask the next page with, or null when this is the last. */
  readonly next: string | null;
}

/** The query to pick the entity's records from, or null when the description names none. */
export function listingQuery(description: AdminDescription, entity: string): AdminOperation | null {
  const listRecords = entityNamed(description, entity)?.listRecords;
  return listRecords ? queryNamed(description, listRecords.operation) : null;
}

/** One page of what the query lists, with the labels filled in. It never rejects. */
export async function readRecordPage(options: {
  readonly client: ApolloClient;
  readonly description: AdminDescription;
  readonly query: AdminOperation;
  readonly labels: LabelReader;
  /** The same for each page of one list. */
  readonly variables: Variables;
  /** From the page before. */
  readonly after: string | null;
}): Promise<RecordPage | CallFailure> {
  const { client, description, query, labels, after } = options;
  const type = listedType(description, query);
  if (type === null) return { is: 'unknown' };
  const page = listPageOf(description, query);
  const variables = page && after !== null ? { ...options.variables, [page.after]: after } : options.variables;
  const result = await callOperation(client, query, variables, description.tenantId);
  if (result.is !== 'answered') return result;
  const items = page ? member(result.value, page.items) : result.value;
  if (!Array.isArray(items)) return { is: 'unknown' };
  const records = (items as readonly JsonValue[]).map((item) => recordOf(description, type, item)).filter((record) => record !== null);
  labels.hold(records);
  return {
    is: 'read',
    records: await Promise.all(records.map(async (record) => ({ id: record.id, label: await labels.labelOf(record.entity, record.id, record) }))),
    next: page ? nextCursor(result.value) : null,
  };
}

/** The type of the items when the query answers with a list, or with pages of one. */
function listedType(description: AdminDescription, operation: AdminOperation): string | null {
  if (operation.kind !== 'query') return null;
  const { responseShape } = operation;
  const page = listPageOf(description, operation);
  const list = page && responseShape.kind === 'object' ? responseShape.fields.find(({ name }) => name === page.items)?.shape : responseShape;
  return list?.kind === 'list' && (list.item.kind === 'object' || list.item.kind === 'link') ? list.item.type : null;
}
