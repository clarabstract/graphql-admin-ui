import { PenLine, Repeat, Search, TriangleAlert, type LucideIcon } from 'lucide-react';
import { isDeclaredIdempotent } from '../../calls/idempotency-key.ts';
import { isDestructive } from '../../records/id-only.ts';
import type { AdminOperation } from '../../service/description.ts';

interface Mark {
  readonly word: 'idempotent' | 'destructive';
  readonly icon: LucideIcon;
  readonly means: string;
}

const IDEMPOTENT: Mark = { word: 'idempotent', icon: Repeat, means: 'Idempotent: sending it twice does the same as once' };
const DESTRUCTIVE: Mark = { word: 'destructive', icon: TriangleAlert, means: 'Destructive: it can’t be undone from this page' };

/** A query changes nothing anyway, so only a mutation is marked. */
function marksOf(operation: AdminOperation): readonly Mark[] {
  if (operation.kind === 'query') return [];
  return [...(isDeclaredIdempotent(operation) ? [IDEMPOTENT] : []), ...(isDestructive(operation) ? [DESTRUCTIVE] : [])];
}

/** Tells a query from a mutation at a glance. Beside words that say it, or a `title` from `kindWords`. */
export function KindIcon({ kind }: { readonly kind: AdminOperation['kind'] }) {
  const Icon = kind === 'query' ? Search : PenLine;
  return <Icon className={`icon kind-icon kind-${kind}`} aria-hidden="true" />;
}

export const kindWords = (operation: AdminOperation): string => (operation.kind === 'query' ? 'Query: reads only' : 'Mutation: makes a change');

/** Whether it is idempotent and whether it is destructive. Without `words`, only icons show, and they still have names. */
export function OperationMarks({ operation, words = false }: { readonly operation: AdminOperation; readonly words?: boolean }) {
  return marksOf(operation).map(({ word, icon: Icon, means }) => (
    <span key={word} className={`mark mark-${word}`} title={means} {...(!words && { role: 'img', 'aria-label': word })}>
      <Icon className="icon" aria-hidden="true" />
      {words && word}
    </span>
  ));
}
