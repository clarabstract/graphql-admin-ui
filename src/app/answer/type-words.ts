import { parseTypeRef, typeInWords } from '../../service/type-ref.ts';

/** A type without GraphQL's punctuation: `[Book!]!` is `list of Book`. */
export function typeWords(type: string): string {
  return typeInWords(parseTypeRef(type));
}
