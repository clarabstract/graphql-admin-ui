/** A type as the schema writes it, such as `[ItemKind!]!`, taken apart. */
export type TypeRef =
  | { readonly kind: 'named'; readonly name: string; readonly nullable: boolean }
  | { readonly kind: 'list'; readonly item: TypeRef; readonly nullable: boolean };

export function parseTypeRef(text: string): TypeRef {
  const nullable = !text.endsWith('!');
  const bare = nullable ? text : text.slice(0, -1);
  return bare.startsWith('[')
    ? { kind: 'list', item: parseTypeRef(bare.slice(1, -1)), nullable }
    : { kind: 'named', name: bare, nullable };
}

/** The name of the type inside any lists. */
export function namedType(ref: TypeRef): string {
  return ref.kind === 'named' ? ref.name : namedType(ref.item);
}

/** A type without GraphQL's punctuation: `[Book!]!` is `list of Book`. */
export function typeInWords(ref: TypeRef): string {
  return ref.kind === 'named' ? ref.name : `list of ${typeInWords(ref.item)}`;
}
