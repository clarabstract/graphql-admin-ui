/**
 * Text of the service or its author, as the plain text it is. The element
 * and its style in answer.css keep line breaks, and keep characters that
 * turn the writing direction from changing anything outside.
 */
export function StoredText({ text }: { readonly text: string }) {
  return <bdi className="stored-text">{text}</bdi>;
}
