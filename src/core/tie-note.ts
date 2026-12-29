/**
 * The tie note: when two values had an equal claim on a slot, faf writes the
 * one it picked and notes the others on that slot's line:
 *
 *     hosting: Fly.io # picked by faf; also found: Docker Compose (faf go asks)
 *
 * `faf go` asks the person; the answer (Enter keeps the pick) is written and
 * the note goes, so the question is asked once. The note in the file is the
 * only state: there is no session or saved answer.
 */
import { isMap, isScalar, parseDocument, stringify, type Document } from 'yaml';

const PREFIX = 'picked by faf; also found: ';
const SUFFIX = ' (faf go asks)';
const JOIN = ' | ';

/** The comment text faf writes (yaml adds the `#`). */
export function tieNote(others: string[]): string {
  return ` ${PREFIX}${others.join(JOIN)}${SUFFIX}`;
}

/** The other values a comment names, or null when it is not faf's tie note. */
export function tieOthers(comment: string | null | undefined): string[] | null {
  const c = (comment ?? '').trim();
  if (!c.startsWith(PREFIX) || !c.endsWith(SUFFIX)) {return null;}
  return c.slice(PREFIX.length, c.length - SUFFIX.length).split(JOIN).filter(Boolean);
}

/** A slot whose value carries a tie note. */
export interface PendingTie {
  path: string;
  value: string;
  others: string[];
}

/** Every tie note in a .faf's text, in file order. */
export function pendingTies(text: string): PendingTie[] {
  let doc: Document;
  try { doc = parseDocument(text); } catch { return []; }
  const out: PendingTie[] = [];
  const walk = (node: unknown, path: string[]): void => {
    if (!isMap(node)) {return;}
    for (const pair of node.items) {
      if (!isScalar(pair.key)) {continue;}
      const at = [...path, String(pair.key.value)];
      if (isScalar(pair.value)) {
        const others = tieOthers(pair.value.comment);
        if (others && typeof pair.value.value === 'string') {out.push({ path: at.join('.'), value: pair.value.value, others });}
      } else {
        walk(pair.value, at);
      }
    }
  };
  walk(doc.contents, []);
  return out;
}

/** faf's tie-noted values in `doc`, by path. */
export function notedValues(doc: Document): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const walk = (node: unknown, path: string[]): void => {
    if (!isMap(node)) {return;}
    for (const pair of node.items) {
      if (!isScalar(pair.key)) {continue;}
      const at = [...path, String(pair.key.value)];
      if (isScalar(pair.value)) {
        if (tieOthers(pair.value.comment)) {out.set(at.join('.'), pair.value.value);}
      } else {
        walk(pair.value, at);
      }
    }
  };
  walk(doc.contents, []);
  return out;
}

/** A write changed a noted value (`faf edit`): the person decided, so the
 *  note goes. `before` is {@link notedValues} from before the write. */
export function dropDecidedNotes(doc: Document, before: Map<string, unknown>): void {
  for (const [path, value] of before) {
    const node = doc.getIn(path.split('.'), true);
    if (isScalar(node) && node.value !== value && tieOthers(node.comment)) {node.comment = null;}
  }
}

/** Note each tie on its slot's line in `doc`: only where the value is the
 *  pick and the line has no comment (a comment of the person's is kept). */
export function noteTies(doc: Document, ties: Array<{ path: string; picked: string; others: string[] }>): void {
  for (const t of ties) {
    const node = doc.getIn(t.path.split('.'), true);
    if (!isScalar(node) || node.value !== t.picked) {continue;}
    if (node.comment !== null && node.comment !== undefined && node.comment !== '') {continue;}
    node.comment = tieNote(t.others);
  }
}

/**
 * The person's answer to a tie, as the file's new text: `answer` (null = keep
 * the pick) is written on that line and the note removed. Only that line
 * changes. Returns null when the slot no longer carries faf's note (the file
 * changed since it was read).
 */
export function resolveTie(text: string, path: string, answer: string | null): string | null {
  const doc = parseDocument(text);
  const node = doc.getIn(path.split('.'), true);
  if (!isScalar(node) || !tieOthers(node.comment) || !node.range) {return null;}
  const start = node.range[0];
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nl = text.indexOf('\n', start);
  const lineEnd = nl === -1 ? text.length : nl;
  const cr = text[lineEnd - 1] === '\r' ? '\r' : '';
  const line = text.slice(lineStart, lineEnd - cr.length);
  const head = line.slice(0, start - lineStart);
  const value = answer === null || answer === node.value
    ? text.slice(start, node.range[1])
    : stringify(answer, { lineWidth: 0 }).trimEnd();
  return `${text.slice(0, lineStart)}${head}${value.trimEnd()}${cr}${text.slice(lineEnd)}`;
}
