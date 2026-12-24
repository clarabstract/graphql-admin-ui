import type { AdminDescription, JsonValue } from '../../service/description.ts';
import { valueText, type ValueText as Reading } from '../../records/value-text.ts';
import { ClampedText } from './clamped-text.tsx';
import { StoredText } from './stored-text.tsx';

const WORDS: { readonly [is in Exclude<Reading['is'], 'text'>]: string } = {
  'no-value': 'no value',
  'empty-text': 'empty text',
  'empty-list': 'empty list',
};

export interface ValueTextProps {
  readonly value: JsonValue | undefined;
  /** The name of its type, without lists. */
  readonly typeName: string;
  readonly description: AdminDescription;
  /** Default: the browser's. */
  readonly timeZone?: string | undefined;
  readonly locale?: string | undefined;
  /** Shows only the first lines of a long one until asked for the rest. The words are what it is called. */
  readonly clampAs?: string | undefined;
}

/** One value as it reads everywhere on the page. */
export function ValueText({ value, typeName, description, timeZone, locale, clampAs }: ValueTextProps) {
  const read = valueText(value, typeName, description, timeZone ?? browserTimeZone(), locale);
  if (read.is !== 'text') return <Nothing words={WORDS[read.is]} />;
  return typeName === 'ID' ? (
    <code className="record-id">
      <StoredText text={read.text} />
    </code>
  ) : clampAs !== undefined ? (
    <ClampedText text={read.text} name={clampAs} />
  ) : (
    <StoredText text={read.text} />
  );
}

/** The page's own words where there is nothing to show. */
export function Nothing({ words }: { readonly words: string }) {
  return <em className="no-value">{words}</em>;
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
