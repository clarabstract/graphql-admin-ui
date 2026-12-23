/**
 * What a text box gives back has every line end as `\n`. A text that came
 * with `\r\n` throughout keeps them when the person changes something else.
 */
export function keepLineEnds(before: string, typed: string): string {
  const onlyPairs = before.includes('\r\n') && !/\r(?!\n)|(?<!\r)\n/.test(before);
  return onlyPairs ? typed.replace(/\r?\n/g, '\r\n') : typed;
}
