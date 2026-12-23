import type { FormPath, FormProblem, FormState } from '../../forms/form-state.ts';
import { entryAt } from '../../forms/record-id.ts';
import type { NamedProblem } from './visit.ts';

/** Where a value is, as the form calls it: `changes › tags › item 2`. */
export function pathText(form: FormState, path: FormPath): string {
  return path
    .map((step, index) => {
      const around = index === 0 ? undefined : entryAt(form, path.slice(0, index));
      if (around?.is !== 'value' || around.value.kind !== 'list') return step;
      return `item ${around.value.items.findIndex(({ key }) => key === step) + 1}`;
    })
    .join(' › ');
}

export function named(form: FormState, problems: readonly FormProblem[]): readonly NamedProblem[] {
  return problems.map(({ path, message }) => ({ where: pathText(form, path), message }));
}
