import { useEffect, useState } from 'react';

/** Puts the focus on the first control that is wrong, each time `refusals` goes up. */
export function useFocusOnFirstProblem(form: { readonly current: HTMLFormElement | null }, refusals: number): void {
  // What was wrong before the screen opened doesn't take the focus again.
  const [before] = useState(refusals);
  useEffect(() => {
    if (refusals === before) return;
    const field = form.current?.querySelector('.field-invalid');
    const control =
      field?.querySelector<HTMLElement>(':is(input, select, textarea)[aria-invalid="true"], [aria-invalid="true"] input') ??
      field?.querySelector<HTMLElement>('input, select, textarea, button');
    control?.focus();
  }, [form, refusals, before]);
}

/** A date or time typed only in part has no value to check: only the browser knows it is there. */
export function tellHalfTyped(form: HTMLFormElement): boolean {
  const halfTyped = [...form.querySelectorAll('input')].find((input) => input.validity.badInput);
  halfTyped?.reportValidity();
  return halfTyped !== undefined;
}
