/**
 * Keep lazy block regexes linear on hostile input.
 *
 * A global lazy `open[\s\S]*?close` regex scans to the end of the text from
 * every `open` that has no `close` after it, so a file of repeated openers
 * (`<!--<!--<!--…`) costs time in the square of its size: minutes for 500 KB.
 * A match needs a `close`, so nothing after the last `close` can match. Run the
 * regex only up to there and pass the rest through: same result, linear time.
 */

/** Split `text` after its last `close`: [the part a block regex can match, the rest]. */
export function upToLast(text: string, close: string, ignoreCase = false): [string, string] {
  const at = ignoreCase ? text.toLowerCase().lastIndexOf(close.toLowerCase()) : text.lastIndexOf(close);
  if (at < 0) {return ['', text];}
  const end = at + close.length;
  return [text.slice(0, end), text.slice(end)];
}

/** Apply `fn` (a replace with a block regex) to the matchable part only; the rest is kept as is. */
export function scanUpToLast(
  text: string,
  close: string,
  fn: (head: string) => string,
  ignoreCase = false,
): string {
  const [head, tail] = upToLast(text, close, ignoreCase);
  return fn(head) + tail;
}
