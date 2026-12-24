import type { ReactNode } from 'react';

/** The fields that would come back, folded away while there is no answer in them. */
export function FoldedStructure({ headingId, children }: { readonly headingId: string; readonly children: ReactNode }) {
  return (
    <details className="folded-structure">
      <summary>
        <h2 id={headingId}>What comes back</h2>
      </summary>
      {children}
    </details>
  );
}
