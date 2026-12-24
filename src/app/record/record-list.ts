import type { ApolloClient } from '@apollo/client';
import type { CallFailure } from '../../calls/call-failure.ts';
import { callOperation } from '../../calls/call-operation.ts';
import { member } from '../../calls/json.ts';
import { listPageOf, nextCursor } from '../../calls/list-page.ts';
import type { FormContext } from '../../forms/form-state.ts';
import { needsNoTyping } from '../../forms/needs-no-typing.ts';
import { startForm } from '../../forms/start-form.ts';
import { toVariables } from '../../forms/to-variables.ts';
import type { LabelReader } from '../../records/labels.ts';
import { objectType } from '../../records/description-index.ts';
import { recordOf } from '../../records/records-in-answer.ts';
import type { AdminDescription, AdminOperation, JsonValue } from '../../service/description.ts';
import { browserTimeZone } from '../answer/value-text.tsx';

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

/** The first query in the description that lists the entity's records and needs no value, or null. */
export function listingQuery(description: AdminDescription, entity: string): AdminOperation | null {
  return (
    description.operations.find((operation) => {
      const type = listedType(description, operation);
      const refersTo = type === null ? null : objectType(description, type)?.refersTo;
      if (refersTo?.kind !== 'entity' || refersTo.entity !== entity) return false;
      const context = contextOf(description, operation);
      return needsNoTyping(context, startForm(context));
    }) ?? null
  );
}

/** One page of what the query lists, with the labels filled in. It never rejects. */
export async function readRecordPage(options: {
  readonly client: ApolloClient;
  readonly description: AdminDescription;
  readonly query: AdminOperation;
  readonly labels: LabelReader;
  /** From the page before. */
  readonly after: string | null;
}): Promise<RecordPage | CallFailure> {
  const { client, description, query, labels, after } = options;
  const context = contextOf(description, query);
  const filled = toVariables(context, startForm(context));
  const type = listedType(description, query);
  if (!('variables' in filled) || type === null) return { is: 'unknown' };
  const page = listPageOf(description, query);
  const variables = page && after !== null ? { ...filled.variables, [page.after]: after } : filled.variables;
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

const contextOf = (description: AdminDescription, operation: AdminOperation): FormContext => ({ description, operation, timeZone: browserTimeZone() });
