import { lstatSync, realpathSync } from 'fs';
import { join, dirname, basename, resolve, relative, isAbsolute, sep } from 'path';
import { execFileSync } from '../core/run-sync.js';
import { YAMLParseError, isMap, isScalar, parse, parseDocument, stringify, type Document } from 'yaml';
import { dropDecidedNotes, notedValues, noteTies } from '../core/tie-note.js';
import type { TiePick } from '../detect/turbo-cat.js';
import type { FafData } from '../core/types.js';
import { asFafMapping, describeShape } from '../core/shape.js';
import { isPlaceholder } from '../core/slots.js';
import { SafePathError, readBytesIfPresent, readUtf8, resolveInside, safeWriteFile } from '../core/safe-write.js';
import { editYaml, keptAliases, mergeData, restoreAliases, restoreAnchors, type KeptAlias } from '../core/yaml-edit.js';
import { fafSourceOf, isFill, setFafSource, type FafSource } from '../core/faf-source.js';

/** The real path to read for the .faf at `path`. A link must stay inside the
 *  folder the .faf sits in and end at a .faf/.fafm file — `project.faf →
 *  ~/.aws/credentials` or `project.faf → .env` throws a SafePathError, and
 *  nothing is read. */
function fafToRead(path: string): string {
  const full = resolve(path);
  return resolveInside(dirname(full), full, { read: true });
}

/** What yaml refuses a .faf with: a YAMLParseError, or the ReferenceError its
 *  alias limit throws from `toJS()` when aliases expand too far (a "billion
 *  laughs" file). */
type YamlRefusal = { message: string; linePos?: YAMLParseError['linePos'] };

/** yaml's alias limit: "Excessive alias count indicates a resource exhaustion
 *  attack", thrown while the data is built, after the parse succeeded. */
function isAliasLimit(e: unknown): e is ReferenceError {
  return e instanceof ReferenceError && /Excessive alias count/.test(e.message);
}

/** yaml's refusal behind `e` (thrown by yaml, or the cause of parseForEdit's
 *  refusal), or null. */
function yamlParseError(e: unknown): YamlRefusal | null {
  if (e instanceof YAMLParseError || isAliasLimit(e)) {return e;}
  const cause = (e as { cause?: unknown } | null)?.cause;
  return cause instanceof YAMLParseError || isAliasLimit(cause) ? cause : null;
}

/** A .faf that is not valid YAML, as one line (SafePathError `not-yaml`):
 *  "<file> is not valid YAML (<reason>, line N) — faf left it unchanged". */
function notValidYaml(path: string, err: YamlRefusal): SafePathError {
  const reason = isAliasLimit(err)
    ? 'its aliases expand too far'
    : err.message.split('\n')[0].replace(/ at line \d+, column \d+:?\s*$/, '').replace(/:\s*$/, '');
  const line = err.linePos?.[0]?.line;
  const full = resolve(path);
  return new SafePathError('not-yaml', full, `${full} is not valid YAML (${reason}${line === undefined ? '' : `, line ${line}`}) — faf left it unchanged`, { cause: err });
}

/** Run `call` — a call into faf's scoring kernel with the text of the .faf
 *  at `path` (or the bytes of the .fafb there) — and turn a rejection by the
 *  kernel into the one-line refusal. The kernel throws a bare string (or an
 *  Error) for text it cannot read, some of which yaml reads (a 30-digit
 *  integer, nesting past the kernel's depth limit); that becomes a
 *  SafePathError (`not-yaml`): "<file>: faf's scoring kernel could not read
 *  it (<reason>) — faf left it unchanged". A SafePathError from `call` passes
 *  through as it is. Every command that hands project.faf (or a .fafb) to
 *  the kernel calls it through here, after it has read the file as a .faf
 *  ({@link readFaf}, or {@link readFafFromString} with the path); one that
 *  edits project.faf (`faf auto`, `faf go`)
 *  asks the kernel before it writes, so the line is true. `faf diff` and
 *  `faf log` score a version the kernel cannot read as 0 instead. */
export function withKernel<T>(path: string, call: () => T): T {
  try {
    return call();
  } catch (e) {
    if (e instanceof SafePathError) {throw e;}
    const why = (e instanceof Error ? e.message : String(e)).split('\n')[0].trim();
    const full = resolve(path);
    throw new SafePathError('not-yaml', full, `${full}: faf's scoring kernel could not read it (${why}) — faf left it unchanged`, { cause: e });
  }
}

/** Read and parse a .faf file. Always a mapping: an empty file reads as `{}`;
 *  a file that parses to a scalar or a list throws a SafePathError
 *  (`not-yaml`, one line) instead of handing callers a value they would
 *  spread into character keys. A file
 *  that is not valid YAML throws a SafePathError (`not-yaml`): "<file> is not
 *  valid YAML (<reason>, line N) — faf left it unchanged". A link that
 *  leaves the folder, or does not end at a .faf/.fafm file, is refused, and so
 *  is a file that is not UTF-8. The data remembers the text it was read from:
 *  writeFaf refuses to write it back over a file that changed since. */
export function readFaf(path: string): FafData {
  const real = fafToRead(path);
  const text = readUtf8(real);
  let parsed: unknown;
  try {
    parsed = parse(text);
  } catch (e) {
    const yamlError = yamlParseError(e);
    if (yamlError) {throw notValidYaml(path, yamlError);}
    throw e;
  }
  const data = asFafMapping(parsed, path) as FafData;
  setFafSource(data, { real, text });
  return data;
}

/** Serialize .faf data to YAML text — the exact bytes writeFaf writes for a
 *  new file (an existing file is updated in place instead).
 *
 *  If `data._meta.found` is present, it's stripped before serialization and
 *  rendered as a `# found: <list>` YAML comment next to the `type:` field —
 *  Glass Hood doctrine: the user sees WHY the cli classified the project as
 *  it did. `_meta` is a runtime hint, never a serialized .faf field. Used by
 *  writeFaf and by `faf git --stdout`. */
export function serializeFaf(data: FafData): string {
  const meta = (data as FafData & { _meta?: { found?: string[]; closest?: string; language?: string; ties?: TiePick[] } })._meta;
  // Strip _meta before serialization — it's never part of the .faf schema.
  const cleanData: FafData = { ...data };
  delete (cleanData as Record<string, unknown>)._meta;

  let text = stringify(cleanData, { lineWidth: 0 });

  // A slot faf picked from a tie gets the tie note on its line (core/tie-note.ts).
  if (meta?.ties && meta.ties.length > 0) {
    const doc = parseDocument(text);
    noteTies(doc, meta.ties);
    text = doc.toString({ lineWidth: 0 });
  }

  // Inject `# closest: ...` (custom) or `# found: ...` next to `type:`.
  const typeNote = typeNoteOf(meta);
  if (typeNote) {
    const comment = typeNote;
    // Match `  type: <value>` — only inject if there isn't already a comment.
    text = text.replace(
      /^(\s+type:\s+\S+)(\s*)$/m,
      (match, prefix: string, trailing: string) => {
        if (trailing.includes('#')) {return match;}
        return `${prefix}  # ${comment}`;
      },
    );
  }

  // And next to `main_language:` when bytes, not a manifest, decided it.
  if (meta?.language) {
    const why = meta.language;
    text = text.replace(/^(\s+main_language:\s+\S.*?)(\s*)$/m, (match, prefix: string, trailing: string) =>
      trailing.includes('#') || /\s#/.test(prefix) ? match : `${prefix}  # found: ${why}`,
    );
  }

  return text;
}

/** What {@link updateFafFile} did. */
export interface UpdateFafResult {
  /** True when the file changed on disk; false when the change was a no-op and
   *  nothing was written. */
  written: boolean;
  /** The file's text after the update (its original text when nothing changed). */
  text: string;
  /** Aliases the change would have replaced, left as written: `path` is where
   *  (`stack`), `alias` what the file says there (`*base`). faf never replaces
   *  or expands an alias; the change at that path is not written. */
  keptAliases?: KeptAlias[];
}

export type { KeptAlias };

/**
 * Update an existing .faf in place, keeping every byte the change does not
 * touch. The file is parsed with yaml's `parseDocument`; `mutate` changes the
 * Document through its node APIs (`doc.setIn(['stack', 'database'], 'Postgres')`,
 * `doc.deleteIn([...])`, `doc.getIn([...], true)`); only the text of the nodes
 * that changed is rewritten. Comments, blank lines, key order, quoting, scalar
 * source text (`version: 1.10`, `0x1F90`, a 20-digit integer), anchors, unknown
 * keys (a user's own `_meta` included), CRLF, a BOM and the `%YAML` / `---` /
 * `...` framing survive — nothing folds at 80 columns. When the change leaves
 * the data as it was, nothing is written (`written: false`), even if faf's own
 * layout of the file would differ.
 *
 * An alias the change replaces (`doc.set('stack', …)` over `stack: *base`)
 * is put back: faf never replaces or expands an alias, so that path stays as
 * written and is listed in `keptAliases`; the rest of the change is written.
 *
 * The file must exist. The same link rules as {@link readFaf} (a link must
 * stay in the folder and end at a .faf/.fafm file) and the atomic write of
 * `safeWriteFile` apply; the write itself goes only through a link to a file
 * of the same name. A file that is not valid YAML (SafePathError `not-yaml`,
 * one line), or not UTF-8, is refused (nothing written); so is a file that
 * parses to a scalar or a list — the same `not-yaml` refusal readFaf gives,
 * before `mutate` is called — anything `mutate` throws, and a file that
 * changed on disk while faf was writing.
 */
export function updateFafFile(path: string, mutate: (doc: Document) => void): UpdateFafResult {
  return updateFaf(path, mutate, undefined);
}

/** updateFafFile, checked against `base` — the read the caller's data came
 *  from — when it is a read of this same file. `after` runs on the changed
 *  Document once its aliases are back (with the file's data before the
 *  change), and may list more of them. `keepAnchors` (a fill): a node with an
 *  anchor that an alias reads is put back as written too. */
function updateFaf(
  path: string,
  mutate: (doc: Document) => void,
  base: FafSource | undefined,
  after?: (doc: Document, before: unknown) => KeptAlias[],
  keepAnchors = false,
): UpdateFafResult {
  const real = fafToRead(path);
  const text = readUtf8(real);
  let kept: KeptAlias[] = [];
  let result: ReturnType<typeof editYaml>;
  try {
    result = editYaml(text, doc => {
      // A scalar or a list is refused before `mutate` sees it.
      refuseNotMapping(doc, path);
      const before = doc.clone();
      mutate(doc);
      kept = restoreAliases(before, doc);
      if (keepAnchors) {kept = [...kept, ...restoreAnchors(before, doc)];}
      if (after) {kept = [...kept, ...after(doc, before.toJS()).filter(k => !kept.some(x => x.path === k.path))];}
    }, path);
  } catch (e) {
    const yamlError = yamlParseError(e);
    if (yamlError) {throw notValidYaml(path, yamlError);}
    throw e;
  }
  if (!result.changed) {return { written: false, text, keptAliases: kept };}
  // The file must still be what the caller's data was read from (else a stale
  // read would write over a newer edit), and what faf read here.
  safeWriteFile(path, result.text, { expect: base && base.real === real ? base.text : text });
  return { written: true, text: result.text, keptAliases: kept };
}

/** Filename-safe ISO timestamp for a replace-time backup (`project.faf.bak-…`). */
function fafReplaceBackupStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/** Copy the file at `path` to `path.bak-<stamp>` before an explicit replace. */
function backupFafBeforeReplace(path: string): string | null {
  if (!exists(path)) {return null;}
  const full = resolve(path);
  const bytes = readBytesIfPresent(resolveInside(dirname(full), full));
  if (!bytes) {return null;}
  const backup = `${full}.bak-${fafReplaceBackupStamp()}`;
  safeWriteFile(backup, bytes);
  return backup;
}

/** Options for {@link writeFaf}. */
export interface WriteFafOptions {
  /** Write a fresh file from `data` even when one exists — the explicit
   *  overwrite (`faf init --new` / `--force`, `faf git --force`). Default: an existing
   *  file is updated in place with {@link updateFafFile}. */
  replace?: boolean;
  /** Called when `replace` overwrote an existing file after keeping
   *  `path.bak-<timestamp>`. */
  onReplacedBackup?: (backupPath: string) => void;
  /** Called for each alias of an existing file that `data` would change
   *  (`stack: *base` while `data.stack` has more keys): faf leaves it as
   *  written — it never replaces or expands an alias — and that path is not
   *  written. For a fill (data from updateExistingFaf) it is also called for
   *  each node with an anchor an alias reads that the fill would change
   *  (`kind: 'anchor'`). `faf auto` prints one line for each. */
  onAliasKept?: (kept: KeptAlias) => void;
}

/** The one line faf prints for an alias (or an anchor an alias reads) it left as written. */
export function aliasKeptNote(kept: KeptAlias): string {
  if (kept.kind === 'anchor') {return `${kept.path} holds an anchor (${kept.alias}) that an alias reads — faf left it as written`;}
  return `${kept.path} is an alias (${kept.alias}) — faf left it as written`;
}

/** True when something is already at `path` (a file or a link). */
function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** `project.type` as the file has it, before a write. */
function projectType(doc: Document): unknown {
  const node = doc.getIn(['project', 'type'], true);
  return isScalar(node) ? node.value : node;
}

/** A .faf Document whose root is a scalar or a list is refused — the same
 *  SafePathError (`not-yaml`) {@link readFaf} throws: "<file>: a .faf must be
 *  a YAML mapping (key: value pairs), but this one is a string ("…"). faf left
 *  it unchanged — fix it by hand." An empty document passes. */
function refuseNotMapping(doc: Document, path: string): void {
  const root = doc.contents;
  if (root !== null && root !== undefined && !isMap(root)) {
    throw new SafePathError('not-yaml', resolve(path), `${path}: a .faf must be a YAML mapping (key: value pairs), but this one is ${describeShape(doc.toJS())}. faf left it unchanged — fix it by hand.`);
  }
}

/** Make the .faf Document hold `data`, changing only what `data` changes:
 *  the file's own data is read first and only the paths where `data` differs
 *  from it are written ({@link mergeData}) — a value `data` merely repeats
 *  (the text an alias read as, say) is never written over the node the file
 *  has. faf's runtime `_meta` (detection rationale) is never written: a
 *  `_meta` in `data` is faf's own unless the file already carries a `_meta`
 *  key — then it is the user's, kept like any other key. The `# found:`
 *  rationale is written only next to a `type:` this write fills; a type
 *  already in the file is left exactly as it is. */
function applyFafData(doc: Document, data: FafData, path: string): void {
  refuseNotMapping(doc, path);
  const root = doc.contents;
  const fileHasMeta = isMap(root) && root.items.some(p => isScalar(p.key) && p.key.value === '_meta');
  const { _meta: meta, ...rest } = data as FafData & { _meta?: { found?: string[]; closest?: string; ties?: TiePick[] } };
  const typeBefore = projectType(doc);
  const before: unknown = isMap(root) ? doc.toJS() : {};
  const noted = notedValues(doc);
  const map = isMap(root) ? root : doc.createNode({});
  doc.contents = map;
  mergeData(doc, map, before, fileHasMeta ? { ...data } : rest);
  // With a `_meta` of the file's own, faf writes no reason, but still drops
  // its own stale `# found:` when this write changed the type.
  addFoundRationale(doc, fileHasMeta ? undefined : typeNoteOf(meta), typeBefore);
  dropDecidedNotes(doc, noted);
  // A tie note goes only on a slot this write filled: it was empty before.
  if (!fileHasMeta && meta?.ties) {
    noteTies(doc, meta.ties.filter(t => isPlaceholder(valueAt(before, t.path))));
  }
}

function valueAt(obj: unknown, path: string): unknown {
  let cur = obj;
  for (const k of path.split('.')) {
    if (cur === null || typeof cur !== 'object') {return undefined;}
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** `data` as applyFafData writes it: faf's runtime `_meta` left out unless
 *  the file has a `_meta` of its own. */
function withoutRuntimeMeta(doc: Document, data: FafData): unknown {
  const root = doc.contents;
  if (isMap(root) && root.items.some(p => isScalar(p.key) && p.key.value === '_meta')) {return data;}
  const { _meta: _ignored, ...rest } = data as FafData & { _meta?: unknown };
  return rest;
}

/** The note for the type line: `closest: <type>` for custom (the named
 *  type nearest the repo), else `found: <reasons>`, else none. */
function typeNoteOf(meta: { found?: string[]; closest?: string } | undefined): string | undefined {
  if (meta?.closest) {return `closest: ${meta.closest}`;}
  return meta?.found && meta.found.length > 0 ? `found: ${meta.found.join(' + ')}` : undefined;
}

/** `# found: …` or `# closest: …` next to `project.type`: written when this write filled the
 *  type. When this write changed a type the file had (`faf auto` narrowing
 *  `mcp`, `faf edit project.type`), faf's own `# found:` note there no longer
 *  says why: it is replaced with this write's reason, or dropped when there is
 *  none. A comment of the user's own is never touched. */
function addFoundRationale(doc: Document, note: string | undefined, typeBefore: unknown): void {
  const node = doc.getIn(['project', 'type'], true);
  if (!isScalar(node) || isPlaceholder(node.value)) {return;}
  const reason = note ? ` ${note}` : undefined;
  const noComment = node.comment === null || node.comment === undefined;
  if (isPlaceholder(typeBefore)) {
    if (reason && noComment) {node.comment = reason;}
    return;
  }
  if (node.value === typeBefore) {return;}
  if (noComment) {
    if (reason) {node.comment = reason;}
  } else if (/^\s*(found|closest):/.test(node.comment as string)) {
    node.comment = reason;
  }
}

/** Write a .faf file from data — atomically (temp file, fsync, rename; a
 *  failure leaves the original as it was), and never through a link that
 *  leaves the folder or dangles (SafePathError). An in-project link is written
 *  through and stays a link.
 *
 *  An existing file is updated in place ({@link updateFafFile}): `data` is
 *  compared with what the file holds, and only the values that changed are
 *  rewritten — so comments, formatting, source text and key order survive, a
 *  value `data` merely repeats (the text an alias `*g` read as, say) never
 *  replaces the node the file has, and a write that changes nothing writes
 *  nothing. A key the file has and `data` leaves out is kept (faf removes
 *  nothing it did not write). Pass `{ replace: true }` to overwrite the file
 *  with a fresh render instead. Returns false when nothing was written.
 *
 *  An alias in the file (`stack: *base`) is never replaced or expanded: it
 *  stays as written, and a change `data` makes under it is not written —
 *  `opts.onAliasKept` hears of each such path. When `data` is a fill (from
 *  updateExistingFaf), a node with an anchor that an alias reads is left as
 *  written as well (filling it would change every alias), and reported the
 *  same way with `kind: 'anchor'`.
 *
 *  When `data` came from readFaf of this file (directly, or through
 *  updateExistingFaf), the write is refused if the file changed on disk since
 *  that read (SafePathError `changed`: "not written; original kept"), so an
 *  edit made meanwhile is never written over. A new file is not written over
 *  one that appeared meanwhile. */
export function writeFaf(path: string, data: FafData, opts: WriteFafOptions = {}): boolean {
  if (!opts.replace && exists(path)) {
    const result = updateFaf(path, doc => applyFafData(doc, data, path), fafSourceOf(data), (doc, before) => keptAliases(doc, withoutRuntimeMeta(doc, data), before), isFill(data));
    setFafSource(data, { real: fafToRead(path), text: result.text });
    for (const kept of result.keptAliases ?? []) {opts.onAliasKept?.(kept);}
    return result.written;
  }
  const full = resolve(path);
  const backup = backupFafBeforeReplace(path);
  if (backup) {opts.onReplacedBackup?.(backup);}
  const text = serializeFaf(data);
  const expect = backup && exists(path) ? readBytesIfPresent(resolveInside(dirname(full), full)) : null;
  const real = safeWriteFile(path, text, { expect });
  setFafSource(data, { real, text });
  return true;
}

/** Read raw YAML text from a .faf file (the same link rules as readFaf; a
 *  file that is not UTF-8 is refused). */
export function readFafRaw(path: string): string {
  return readUtf8(fafToRead(path));
}

/** Parse .faf data from a YAML string — e.g. the output of `git show <ref>:project.faf`.
 *  The readers above are path-only; `faf diff` needs to parse a version that
 *  lives in git history, never on disk. With `path` (the file the text was
 *  read from) the text is read as {@link readFaf} reads a file: text that is
 *  not valid YAML throws a SafePathError (`not-yaml`) naming it, and so does
 *  text that parses to a scalar or a list (faf's shape check,
 *  `asFafMapping`); empty text reads as `{}`. Without `path`, the parsed
 *  value as it is, or yaml's own error. */
export function readFafFromString(text: string, path?: string): FafData {
  let parsed: unknown;
  try {
    parsed = parse(text);
  } catch (e) {
    const yamlError = yamlParseError(e);
    if (path !== undefined && yamlError) {throw notValidYaml(path, yamlError);}
    throw e;
  }
  return (path === undefined ? parsed : asFafMapping(parsed, path)) as FafData;
}

/** True when `full` is a .faf faf may read: a regular file, or a link that
 *  stays inside `folder` and ends at a .faf/.fafm file. Nothing there, or a
 *  folder that happens to be named `.faf`, is not a candidate. A link that
 *  leaves `folder`, dangles or ends anywhere else throws a SafePathError —
 *  refused out loud, never skipped (skipping would let `faf init` create a
 *  file through it). */
function isFafCandidate(folder: string, full: string): boolean {
  let st;
  try {
    st = lstatSync(full);
  } catch {
    return false;
  }
  if (!st.isSymbolicLink() && !st.isFile()) {return false;}
  resolveInside(folder, resolve(full), { read: true });
  return true;
}

/** Find the .faf file in a directory (walks up one level). The path is
 *  returned as spelled; a symlinked candidate must pass the readFaf link rules
 *  or this throws a SafePathError. */
export function findFafFile(dir: string = process.cwd()): string | null {
  const candidates = ['project.faf', '.faf'];
  // Use path.join for cross-platform separator handling — earlier
  // template-literal `${dir}/${name}` produced forward-slash paths
  // even on Windows, breaking strict path equality and any consumer
  // that path-compared the result.
  for (const name of candidates) {
    const full = join(dir, name);
    if (isFafCandidate(dir, full)) {return full;}
  }
  // Walk up one level — use path.dirname for cross-platform parent
  // resolution. The earlier regex `dir.replace(/\/[^/]+$/, '')`
  // only matched POSIX separators and silently no-op'd on Windows.
  const parent = dirname(dir);
  if (parent !== dir) {
    for (const name of candidates) {
      const full = join(parent, name);
      if (isFafCandidate(parent, full)) {return full;}
    }
  }
  return null;
}

/** Repo-root-relative path of a .faf, computed BY git — runtime- and OS-independent.
 *  Replaces `path.relative(top, fafPath)`, which breaks on Windows when git's
 *  long-form `--show-toplevel` and an 8.3 short-name cwd (e.g. `RUNNER~1`) disagree.
 *  git resolves both representations internally and emits forward slashes; works for
 *  tracked AND untracked .faf (it's the cwd's location under the root, not file status).
 *  Caller must already be inside a git repo. */
export function gitRepoRel(fafPath: string, cwd: string = process.cwd()): string {
  const prefix = execFileSync('git', ['-C', dirname(fafPath), 'rev-parse', '--show-prefix'], {
    cwd,
    encoding: 'utf-8',
  }).trim(); // '' at repo root, or 'sub/dir/' (trailing slash)
  return prefix + basename(fafPath);
}

/**
 * How the context files faf writes into `dir` name the facts file: the AGENTS.md
 * pointer, the `claim=` stamp and the "Authored from" line. One rule for every
 * file: the path from `dir` (the folder faf writes into, the project folder by
 * default) to the facts file as found, also for a file in a subfolder such as
 * `.github/copilot-instructions.md`. It names the facts file; it is not a link
 * relative to each file. It finds a legacy `.faf` or a project.faf one folder
 * up, and uses real folder paths so a symlinked folder still resolves; a linked
 * facts file keeps its own name. When `dir` is
 * outside the project (an `--output` elsewhere), the path would climb out and
 * carry this machine's folders into a file meant to be shared, so it is the
 * file name alone.
 *
 * Both paths must exist: it resolves real paths, so a `dir` not yet created
 * throws ENOENT. Create the folder first (as `faf export` does) and pass a
 * found facts file, never `findFafFile()`'s null.
 */
export function factsRefFor(dir: string, fafPath: string): string {
  const realDir = realpathSync(dir);
  // The facts file's folder is resolved, its name is kept: a project.faf that
  // links to conf/base.faf is named project.faf, the file an agent can open
  // here, not its target's name (#296).
  const realFaf = join(realpathSync(dirname(fafPath)), basename(fafPath));
  const fromFaf = relative(dirname(realFaf), realDir);
  // Climbing out is `..` or `../…`; a folder named `..cache` is inside.
  const insideProject = fromFaf !== '..' && !fromFaf.startsWith(`..${sep}`) && !isAbsolute(fromFaf);
  return insideProject
    ? relative(realDir, realFaf).split('\\').join('/') || basename(realFaf)
    : basename(realFaf);
}
