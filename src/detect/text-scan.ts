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

const OPEN_PG = '<PropertyGroup';
const CLOSE_PG = '</PropertyGroup>';
const CONDITION = /\bCondition\s*=/g;

/**
 * Remove each conditional `<PropertyGroup …>…</PropertyGroup>` block. Gives the
 * same result as `t.replace(/<PropertyGroup\b(?=[^>]*\bCondition\s*=)[^>]*[^/]>[\s\S]*?<\/PropertyGroup>/g, '')`,
 * in linear time: the regex searches the text up to the next `>` again from
 * every opener, so openers with no `>` after them cost time in the square of
 * their number. Here each `>`-free stretch is searched for `Condition=` once.
 */
export function stripConditionalPropertyGroups(t: string): string {
  let out = '';
  let from = 0;
  let segEnd = -1; // the `>` that ends the current stretch, or t.length
  let lastCond = -1; // where the stretch's last `Condition=` starts
  let at = t.indexOf(OPEN_PG);
  while (at >= 0) {
    const p = at + OPEN_PG.length;
    if (p < t.length && /\w/.test(t[p])) {
      at = t.indexOf(OPEN_PG, at + 1);
      continue;
    }
    if (p > segEnd) {
      const gt = t.indexOf('>', p);
      segEnd = gt < 0 ? t.length : gt;
      lastCond = -1;
      for (const m of t.slice(p - 1, segEnd).matchAll(CONDITION)) {lastCond = p - 1 + m.index;}
    }
    if (lastCond > p && segEnd < t.length) {
      // `[^>]*[^/]>`: the tag ends at this `>` unless a `/` comes just before it; then only `>>` can end it
      const end = t[segEnd - 1] !== '/' ? segEnd : t[segEnd + 1] === '>' ? segEnd + 1 : -1;
      if (end >= 0) {
        const close = t.indexOf(CLOSE_PG, end + 1);
        if (close < 0) {break;} // no later opener has a closer either
        out += t.slice(from, at);
        from = close + CLOSE_PG.length;
        at = t.indexOf(OPEN_PG, from);
        continue;
      }
    }
    at = t.indexOf(OPEN_PG, at + 1);
  }
  return out + t.slice(from);
}
