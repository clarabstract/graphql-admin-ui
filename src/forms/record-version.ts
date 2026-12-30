import type { FormContext, FormEntry, FormState } from './form-state.ts';
import { recordIdIn } from './record-id.ts';
import { sameJson } from './same-json.ts';

/** The argument that takes the version of the one record an edit acts on, which the page fills in. Null for any other operation. */
export function versionOfRecord({ operation }: FormContext): string | null {
  const { actsOn, versionArgument } = operation;
  const type = operation.arguments.find(({ name }) => name === versionArgument)?.type;
  return actsOn !== null && type === 'Int!' ? versionArgument : null;
}

/** The form without the version in it, for the next read of the record to fill in. */
export function withoutVersion(context: FormContext, form: FormState): FormState {
  const name = versionOfRecord(context);
  return name === null ? form : { ...form, [name]: { is: 'blank', by: 'nobody' } };
}

/** Whether both forms would send an edit of the same version of the same record. */
export function sameVersion(context: FormContext, a: FormState, b: FormState): boolean {
  const { versionArgument } = context.operation;
  if (versionArgument === null) return false;
  const given = (entry: FormEntry | undefined) => (entry?.is === 'value' ? entry.value : null);
  return recordIdIn(context, a) === recordIdIn(context, b) && sameJson(given(a[versionArgument]), given(b[versionArgument]));
}
