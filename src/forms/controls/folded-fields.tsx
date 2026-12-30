import { useState, type ReactNode } from 'react';
import type { FormEntry, FormState } from '../form-state.ts';

interface FoldedFieldsProps {
  readonly title: string;
  readonly names: readonly string[];
  readonly form: FormState;
  /** Something in it can't be sent or is to be known of, so it has to be in sight. */
  readonly needsLook: boolean;
  readonly children: ReactNode;
}

/** Arguments few people change, folded into a line that says which they are and what is set. */
export function FoldedFields({ title, names, form, needsLook, children }: FoldedFieldsProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <details
      className="folded-fields"
      open={isOpen || needsLook}
      onToggle={({ currentTarget }) => {
        setIsOpen(currentTarget.open);
        // React has set it already, and wouldn't again.
        if (needsLook) currentTarget.open = true;
      }}
    >
      <summary>
        {title}{' '}
        {names.map((name) => (
          <code key={name} className="folded-field">
            {name}
            {setTo(form[name])}
          </code>
        ))}
      </summary>
      {children}
    </details>
  );
}

function setTo(entry: FormEntry | undefined): string {
  if (entry?.is === 'null') return ': no value';
  return entry?.is === 'value' && entry.value.kind === 'text' ? `: ${entry.value.text}` : '';
}
