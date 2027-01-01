/**
 * Shared .faf assembly pipeline. The full slot-filling flow used to build a
 * FRESH .faf for a directory:
 *   detect → interrogate → slotignore inactive categories → Turbo-Cat
 * (the goal and six W's stay empty — suggestions, confirmed in `faf go`)
 *
 * Used by BOTH `faf auto` (new-file path) and `faf git` (cloned repo) so they
 * can't drift — `faf git` previously ran detectStack alone (~33% vs ~75%).
 */

import { detectStackWithFacts } from './stack.js';
import { detectDatabase, narrowMcpType } from './database.js';
import { runtimeBacked } from './scanner.js';
import { interrogateRepo } from '../interrogate/index.js';
import { turboCatFill, type TiePick } from './turbo-cat.js';
import { getNestedValue } from '../core/dot-path.js';
import { repoExists } from '../core/safe-write.js';
import {
  APP_TYPE_ADDS,
  APP_TYPE_CATEGORIES,
  MCP_TYPES,
  NO_CLASSIFYING_SIGNALS,
  closestType,
  SLOTS,
  SLOT_BY_PATH,
  SLOTIGNORED,
  appTypeUsesSlot,
  fileUsesSlot,
  fileDecidesSlot,
  isPlaceholder,
  isTypedWords,
} from '../core/slots.js';
import type { SlotDef } from '../core/types.js';
import { asFafMapping, isMapping } from '../core/shape.js';
import { carryFafSource, fafSourceOf, markAsFill } from '../core/faf-source.js';
import { typeIsFallback } from '../core/typed-none.js';

/** Build a fresh .faf for `dir` using the full slot-filling pipeline. */
export function assembleFreshFaf(dir: string): Record<string, unknown> {
  const { data, facts: stackFacts } = detectStackWithFacts(dir);
  const detected = data as Record<string, unknown>;
  const facts = interrogateRepo(dir);

  // File-facts (stack / commands / security — docker-compose, Makefile, .env)
  // are ground truth: they WIN over detectStack's root-only presence guesses.
  const factLayer: Record<string, unknown> = {};
  if (facts.stack) {factLayer.stack = facts.stack;}
  if (facts.commands) {factLayer.commands = facts.commands;}
  if (facts.security) {factLayer.security = facts.security;}
  // The goal and the six W's are the human's: README prose and the
  // package.json description are suggestions (core/suggest.ts), confirmed in
  // `faf go` — never written here. The slots are left empty.
  const hostingPick = preferDeployTarget(dir, factLayer, undefined);
  const seeded = fillEmpties(factLayer, blankIntent(detected));
  applySlotIgnore(seeded);
  const cat = turboCatFill(dir);
  const out = fillEmpties(seeded, cat.slots as Record<string, unknown>);
  const repo = repoStackFacts(dir, stackFacts, factLayer, cat.slots as Record<string, unknown>);
  const settled = toCustom(out, repo, undefined);
  const typed = typeOf(settled) === 'custom' ? applyAppType(settled, out, repo) : settled;
  return withTies(typed, cat.ties, seeded, hostingPick);
}

/** Deploy configs that name where a repo is hosted, in the order faf prefers them. */
const DEPLOY_TARGETS: Array<[file: string, host: string]> = [
  ['vercel.json', 'Vercel'],
  ['netlify.toml', 'Netlify'],
  ['wrangler.toml', 'Cloudflare'],
  ['fly.toml', 'Fly.io'],
  ['render.yaml', 'Render'],
  ['railway.toml', 'Railway'],
  ['railway.json', 'Railway'],
];

/**
 * Compose and a deploy config disagree on hosting (docker-compose.yml says
 * Docker Compose, fly.toml says Fly.io): Compose is how the repo runs on a
 * laptop, the deploy config is where it is hosted. The deploy config is
 * picked and the slot flagged, so the person decides in `faf go`. Only when
 * the slot is empty in `existing` (a slot with a value is never flagged) and
 * the file has no `_meta` of its own (it would carry no flag). `facts` is
 * changed in place.
 */
function preferDeployTarget(
  dir: string,
  facts: Record<string, unknown>,
  existing: Record<string, unknown> | undefined,
): TiePick | null {
  if (getNestedValue(facts, 'stack.hosting') !== 'Docker Compose') {return null;}
  if (existing && ('_meta' in existing || !isPlaceholder(getNestedValue(existing, 'stack.hosting')))) {return null;}
  const hosts = [...new Set(DEPLOY_TARGETS.filter(([file]) => repoExists(dir, file)).map(([, host]) => host))];
  if (hosts.length === 0) {return null;}
  (facts.stack as Record<string, unknown>).hosting = hosts[0];
  return { path: 'stack.hosting', picked: hosts[0], others: [...hosts.slice(1), 'Docker Compose'] };
}

/**
 * The ties `out` really carries: the slot was empty `before` Turbo-Cat's pick and
 * holds the picked value now (a detector's own value, a slotignore or a value
 * the file had is not a tie). They ride in `_meta.ties` for writeFaf, which
 * notes them on the slot's line; `faf go` asks. A file with a `_meta` of its
 * own gets none (that key is the person's).
 */
function withTies(
  out: Record<string, unknown>,
  ties: TiePick[],
  before: Record<string, unknown>,
  hostingPick: TiePick | null,
  fileHasMeta = false,
): Record<string, unknown> {
  if (fileHasMeta) {return out;}
  const real = ties.filter(t => isPlaceholder(getNestedValue(before, t.path)) && getNestedValue(out, t.path) === t.picked);
  // The hosting pick was checked against the file before it was made.
  if (hostingPick && getNestedValue(out, hostingPick.path) === hostingPick.picked) {real.unshift(hostingPick);}
  if (real.length === 0) {return out;}
  const meta = isMapping(out._meta) ? out._meta : {};
  out._meta = { ...meta, ties: real };
  return out;
}

/** A copy of `layer` with the goal and every six-W slot it carries set to
 *  `''`: the keys stay (so the file shows the empty slot and `faf go` asks
 *  for it), the words don't. Only a human fills these slots. */
function blankIntent(layer: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...layer };
  if (isMapping(out.project) && 'goal' in out.project) {
    out.project = { ...out.project, goal: '' };
  }
  if (isMapping(out.human_context)) {
    out.human_context = Object.fromEntries(Object.keys(out.human_context).map(k => [k, '']));
  }
  return out;
}

/**
 * Update an EXISTING .faf for `dir`. Existing values win; interrogated → detected
 * → Turbo-Cat (formats) fill only the remaining empties. The goal and the six
 * W's are never filled: they're suggested (core/suggest.ts) and `faf go` asks.
 * This is exactly the chain `faf auto` runs on an existing file — exported so
 * consumers (faf-mcp's faf_auto) compose it instead of re-deriving it and
 * drifting (they used to merge assembleFreshFaf's slotignore'd output over the
 * existing file, losing interrogated facts such as a docker-compose Redis).
 *
 * Shape: `existing` must be a mapping (an empty document, null, reads as `{}`);
 * a scalar or a list throws rather than being spread into character keys. A
 * non-null scalar `project:` (older writers stored `project: <name>`) is lifted
 * to `{ name: String(value) }`, so the name is kept and the rest can be filled.
 *
 * Words typed into a slot — a typed none (`None` / `N/A` / `not applicable`)
 * or any other placeholder word (`unknown`, `"null"`), any case — are an
 * empty slot: they score 0 until filled.
 *   - In a tech slot (every slot but the 6Ws) a repo fact fills it: "if it's
 *     a fact, fill the slot". With no fact the words stay exactly as the file
 *     has them, comment included; faf never writes `''` over them.
 *   - In a tech slot the file's app-type (`project.type`) leaves out, the
 *     app-type's decision is the fact: with no repo fact, the slot becomes
 *     `slotignored` in place of the words, an empty value or a
 *     placeholder. A real value there is kept. `slotignored` comes only from
 *     the app-type — in a slot the app-type uses, it is never written, even
 *     when detection reads the repo as another type; such a slot gets the
 *     repo's fact for it instead (`runtime: Go` from go.mod), or keeps what
 *     it had. A `project.type` faf does not know decides nothing, and neither
 *     does a `library` an older faf-cli wrote with its no-classifying-signals
 *     note.
 *   - In a 6W (`human_context.*`) the words are the person's: auto never
 *     replaces them (`faf go` asks).
 * A slot that says `slotignored` under either of its names (`stack.db` for
 * `stack.database`) gets no detected value under either. A slot the file
 * names only by its Mk4 name (`stack.db`) keeps that name: faf adds no
 * on-wire twin (`stack.database`), and a repo fact fills the name the file
 * uses.
 *
 * The result is marked as a fill: writeFaf leaves a node with an anchor that
 * an alias reads as written (`frontend: &x None` with `ui_library: *x`) —
 * filling it would change every alias — and reports it like a kept alias.
 */
export function updateExistingFaf(dir: string, existing: Record<string, unknown>): Record<string, unknown> {
  const base = liftScalarProject(asFafMapping(existing, 'updateExistingFaf: the existing .faf'));
  const { data, facts } = detectStackWithFacts(dir);
  const detected = data as Record<string, unknown>;
  // Interrogated file-facts only: its goal / six-W prose is a suggestion
  // (core/suggest.ts) for `faf go`, never a fill.
  const { project: _prose, human_context: _sixWs, ...fileFacts } = interrogateRepo(dir);
  const hostingPick = preferDeployTarget(dir, fileFacts as Record<string, unknown>, base);
  const withInterrogated = fillEmpties(base, fileFacts as Record<string, unknown>);
  const merged = fillEmpties(withInterrogated, blankIntent(detected));
  const cat = turboCatFill(dir);
  const repo = repoStackFacts(dir, facts, fileFacts as Record<string, unknown>, cat.slots as Record<string, unknown>);
  const filled = toCustom(narrowMcp(useFileSlotNames(fillEmpties(merged, cat.slots as Record<string, unknown>), base), base, dir, facts), repo, base);
  const decided = scoredNamesInStep(appTypeIsFact(existing, base, detected)
    ? applyAppType(keepNotApplicable(filled, base), base, typeOf(filled) === 'custom' ? repo : facts)
    : keepNotApplicable(filled, base), base);
  const tied = withTies(decided, cat.ties, merged, hostingPick, '_meta' in base);
  // The result is the read `existing` came from, filled: writeFaf checks it
  // against that read, so an edit made while detection ran is never written over.
  return markAsFill(carryFafSource(existing, tied));
}

/** The type the file declares, trimmed, or undefined. */
function typeOf(data: Record<string, unknown>): string | undefined {
  const t = fieldAt(data, 'project.type');
  return typeof t === 'string' ? t.trim() : undefined;
}

/** The repo's fact for each stack slot (field → value, '' for none): from
 *  detection, then the file-facts (docker-compose, Makefile …), then
 *  Turbo-Cat, first real value wins. A slot found under its Mk4 name counts.
 *  A database framework found only in devDependencies (Prisma's CLI) is a
 *  tool, not the app's database (#340): database and connection leave it out.
 *  Other dev dependencies are the app's (Tailwind builds its CSS). */
function repoStackFacts(dir: string, detected: Record<string, string>, ...layers: Array<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = { ...detected };
  for (const field of ['database', 'connection']) {
    if (isFact(out[field]) && !runtimeBacked(dir, out[field])) {out[field] = '';}
  }
  for (const slot of SLOTS) {
    if (!slot.path.startsWith('stack.')) {continue;}
    const field = slot.path.slice('stack.'.length);
    if (isFact(out[field])) {continue;}
    for (const layer of layers) {
      const v = slotLocations(slot).map(loc => fieldAt(layer, loc)).find(isFact);
      if (typeof v === 'string') {out[field] = v; break;}
    }
  }
  return out;
}

/** A `base` file becomes `custom` when the repo shows a frontend or backend
 *  fact (more than its runtime), with the nearest named type as a note on
 *  the type line (`# closest: backend`), unless the file keeps a `_meta` of
 *  its own. Never the other way, and never to a named type: the app type is
 *  the repo's facts, read the same way every run. */
function toCustom(filled: Record<string, unknown>, facts: Record<string, string>, base: Record<string, unknown> | undefined): Record<string, unknown> {
  if (typeOf(filled) !== 'base') {return filled;}
  const closest = closestType(facts);
  if (closest === null) {return filled;}
  const out = { ...filled };
  putField(out, 'project.type', 'custom');
  if (!base || !('_meta' in base)) {
    const meta = isMapping(out._meta) ? out._meta : {};
    out._meta = { ...meta, closest };
  }
  return out;
}

/** The database slot's value when it may narrow `mcp`: not a framework found
 *  only in devDependencies, such as Prisma's CLI (#340). */
function runtimeDatabase(dir: string, database: string | undefined): string | undefined {
  return database && runtimeBacked(dir, database) ? database : undefined;
}

/** An MCP type the file declares takes its variant from the repo's facts
 *  (database.ts):
 *   - `mcp` narrows to `mcp-database` (a database declared) or
 *     `mcp-stateless` (the manifests declare none);
 *   - `mcp-stateless` becomes `mcp-database` when a database appears;
 *   - a variant is never moved back to `mcp-stateless`: a database the
 *     manifests don't name (`node:sqlite`, a cloud store) is the person's
 *     fact, and no driver is not proof of no database.
 *  With no manifest read, the type stays. The reason goes in `# found:`,
 *  unless the file keeps a `_meta` of its own. Any other type is the file's. */
function narrowMcp(filled: Record<string, unknown>, base: Record<string, unknown>, dir: string, facts: Record<string, string>): Record<string, unknown> {
  const own = fieldAt(filled, 'project.type');
  if (typeof own !== 'string' || !MCP_TYPES.has(own.trim())) {return filled;}
  const narrowed = narrowMcpType('mcp', detectDatabase(dir), runtimeDatabase(dir, facts.database));
  const from = own.trim();
  const moves = from === 'mcp' ? narrowed.type !== 'mcp' : from === 'mcp-stateless' && narrowed.type === 'mcp-database';
  if (!moves) {return filled;}
  const out = { ...filled };
  putField(out, 'project.type', narrowed.type);
  if (!('_meta' in base)) {
    const meta = isMapping(out._meta) ? out._meta : {};
    out._meta = { ...meta, found: narrowed.note ? [narrowed.note] : [] };
  }
  return out;
}

/** True when the app-type the filled file will declare is a fact: a type the
 *  file names (unless its line carries the no-classifying-signals note older
 *  faf-cli wrote on `library`), or one detection fills in. That older note
 *  decides no slot, on this run or a later one. */
function appTypeIsFact(existing: Record<string, unknown>, base: Record<string, unknown>, detected: Record<string, unknown>): boolean {
  if (!isPlaceholder(fieldAt(base, 'project.type'))) {
    const text = fafSourceOf(existing)?.text;
    return text === undefined || !typeIsFallback(text);
  }
  const found = (detected._meta as { found?: string[] } | undefined)?.found ?? [];
  return !found.includes(NO_CLASSIFYING_SIGNALS);
}

/** The places a slot can live: its on-wire path and its Mk4 canonical name. */
function slotLocations(slot: SlotDef): string[] {
  return slot.canonical ? [slot.path, slot.canonical] : [slot.path];
}

/** `section.field` of a .faf data object (every slot path has two parts). */
function fieldAt(data: Record<string, unknown>, path: string): unknown {
  const [section, field] = path.split('.');
  const s = data[section];
  return isMapping(s) ? s[field] : undefined;
}

/** Set (or, with `undefined`, remove) `section.field`, copying the section so
 *  the caller's objects are never changed. Setting the value the field
 *  already holds leaves the section as it is (no copy, no change for the
 *  merge to see). */
function putField(data: Record<string, unknown>, path: string, value: unknown): void {
  const [section, field] = path.split('.');
  const s = data[section];
  if (!isMapping(s)) {return;}
  if (value === undefined ? !(field in s) : s[field] === value) {return;}
  const copy = { ...s };
  if (value === undefined) {
    delete copy[field];
  } else {
    copy[field] = value;
  }
  data[section] = copy;
}

/** `slotignored`: the app-type leaves the slot out. Typed words are not this. */
const isSlotIgnored = (v: unknown): boolean => typeof v === 'string' && v.trim() === SLOTIGNORED;

/** True when `base` says `slotignored` under one of the slot's names and
 *  holds no real value under any of them. */
function decidedNotApplicable(base: Record<string, unknown>, locs: string[]): boolean {
  const values = locs.map(loc => fieldAt(base, loc));
  return values.some(isSlotIgnored) && values.every(v => isPlaceholder(v) || isSlotIgnored(v));
}

/** After filling: a slot `base` marks `slotignored` gets no detected value
 *  under any of its names — each keeps exactly what `base` had there. Only
 *  `slotignored` is kept this way; typed words are an empty slot, and a fact
 *  fills it (see fillEmpties). */
function keepNotApplicable(filled: Record<string, unknown>, base: Record<string, unknown>): Record<string, unknown> {
  const out = { ...filled };
  for (const slot of SLOTS) {
    const locs = slotLocations(slot);
    if (!decidedNotApplicable(base, locs)) {continue;}
    for (const loc of locs) {
      const before = fieldAt(base, loc);
      if (fieldAt(out, loc) !== before) {putField(out, loc, before);}
    }
  }
  return out;
}

/** True when `data` has a key at `section.field` (whatever its value). */
function hasField(data: Record<string, unknown>, path: string): boolean {
  const [section, field] = path.split('.');
  const s = data[section];
  return isMapping(s) && Object.prototype.hasOwnProperty.call(s, field);
}

/** A slot the file names only by its Mk4 name (`stack.db`, not
 *  `stack.database`) keeps that one name: the on-wire twin the fill added is
 *  taken out again, and a repo fact it carried fills the Mk4 name when that
 *  holds no real value (empty, or typed words) — "if it's a fact, fill the
 *  slot", under the name the file uses. */
function useFileSlotNames(filled: Record<string, unknown>, base: Record<string, unknown>): Record<string, unknown> {
  const out = { ...filled };
  for (const slot of SLOTS) {
    if (!slot.canonical || !hasField(base, slot.canonical) || hasField(base, slot.path)) {continue;}
    const twin = fieldAt(out, slot.path);
    putField(out, slot.path, undefined);
    const own = fieldAt(out, slot.canonical);
    if (isFact(twin) && isPlaceholder(own)) {putField(out, slot.canonical, twin);}
  }
  return out;
}

/** The scoring kernel reads a slot under its on-wire name (`stack.database`),
 *  never its Mk4 name (`stack.db`). When the file names a slot only by its
 *  Mk4 name, faf keeps the on-wire name in step with it — a repo fact or
 *  `slotignored` — so the score counts what the file says. faf adds that
 *  key; the file's own line is left as the steps above decided. A Mk4 name
 *  that still holds no real value (empty, or typed words) adds nothing: the
 *  slot is empty under either name. */
function scoredNamesInStep(decided: Record<string, unknown>, base: Record<string, unknown>): Record<string, unknown> {
  const out = { ...decided };
  for (const slot of SLOTS) {
    if (!slot.canonical || !hasField(base, slot.canonical) || hasField(base, slot.path)) {continue;}
    const own = fieldAt(out, slot.canonical);
    if (isFact(own) || isSlotIgnored(own)) {putField(out, slot.path, own);}
  }
  return out;
}

/** The file's app-type decides which tech slots count (after filling, so a
 *  type detection filled in counts too; a type faf does not know decides
 *  nothing):
 *   - a slot it leaves out that holds no real value under either of its
 *     names — only empty values, placeholders or typed words — becomes
 *     `slotignored`, under each of the slot's names the file has (or its
 *     on-wire name when it has neither);
 *   - a slot it uses never takes `slotignored` from detection (which may have
 *     read the repo as another type): it gets the repo's fact for it from
 *     `facts` (detection's fact for every stack slot, whatever the type), or
 *     keeps what `base` had there (`''` when `base` had nothing). A
 *     `slotignored` of the file's own stays. */
function applyAppType(filled: Record<string, unknown>, base: Record<string, unknown>, facts: Record<string, string> = {}): Record<string, unknown> {
  const project = filled.project;
  const type = isMapping(project) ? project.type : undefined;
  const out = { ...filled };
  for (const slot of SLOTS) {
    if (slot.category === 'human') {continue;}
    const uses = appTypeUsesSlot(type, slot);
    if (uses === null) {return filled;}
    if (fileDecidesSlot(type, slot)) {
      applyFileDecidedSlot(out, base, slot, type as string, facts);
      continue;
    }
    if (type === 'custom' && !uses) {
      // custom leaves out the Advanced slots: only a value the file itself
      // held stays; detection's facts never fill them.
      leaveOutFromFile(out, base, slot);
      continue;
    }
    if (slot.category === 'project') {
      // name, goal and language stay as written; a type may leave one out (jira: the language)
      if (!uses) {markLeftOutSlot(out, slot);}
      continue;
    }
    if (uses) {
      const added = typeof type === 'string' && APP_TYPE_ADDS[type]?.has(slot.path) === true;
      keepUsedSlot(out, base, slot, slot.path.startsWith('stack.') ? facts[slot.path.slice('stack.'.length)] : undefined, added);
    } else {
      markLeftOutSlot(out, slot);
    }
  }
  return out;
}

/** A slot the type leaves out, judged by the file as it was before
 *  detection merged in (`base`): a real value the file held stays under its
 *  own names; every other name it holds, or the on-wire name, says
 *  `slotignored`. Detection's fact for the slot is dropped. */
function leaveOutFromFile(out: Record<string, unknown>, base: Record<string, unknown>, slot: SlotDef): void {
  const locs = slotLocations(slot);
  const realIn = (loc: string): boolean => hasField(base, loc) && !isPlaceholder(fieldAt(base, loc)) && !isSlotIgnored(fieldAt(base, loc));
  if (locs.some(realIn)) {
    for (const loc of locs) {putField(out, loc, hasField(base, loc) ? fieldAt(base, loc) : undefined);}
    return;
  }
  const held = locs.filter(loc => hasField(base, loc));
  for (const loc of locs) {putField(out, loc, undefined);}
  for (const loc of held.length > 0 ? held : [slot.path]) {putField(out, loc, SLOTIGNORED);}
}

/** A slot beyond the 12 in a custom or complex file. The app type decides
 *  it, never faf: from the file as it was before detection merged in (`base`).
 *  - complex, an Advanced slot: fafb's. Each name keeps exactly what the file
 *    had: no fact from the repo, nothing merged.
 *  - A slot the file holds: on stays on (and takes the repo's fact when it is
 *    empty). `slotignored` stays, except in custom when the repo verifies a
 *    fact for it: then it opens with that fact.
 *  - custom, a slot the file doesn't hold: on with the repo's fact when the
 *    repo verifies one; `slotignored` when it doesn't. custom's slots are the
 *    ones the repo shows.
 *  - complex, any other slot the file doesn't hold: on, as the scorer counts it. */
function applyFileDecidedSlot(out: Record<string, unknown>, base: Record<string, unknown>, slot: SlotDef, type: string, facts: Record<string, string>): void {
  const locs = slotLocations(slot);
  if (type === 'complex' && slot.category.startsWith('enterprise')) {
    for (const loc of locs) {putField(out, loc, hasField(base, loc) ? fieldAt(base, loc) : undefined);}
    return;
  }
  const fact = slot.path.startsWith('stack.') ? facts[slot.path.slice('stack.'.length)] : undefined;
  const held = locs.some(loc => hasField(base, loc));
  // custom: on where the repo verifies a fact, so a fact opens a slot the
  // file marked slotignored; nothing closes an on slot.
  const on = held
    ? fileUsesSlot({ ...base, project: { ...(isMapping(base.project) ? base.project : {}), type } }, slot) === true || (type === 'custom' && isFact(fact))
    : type !== 'custom' || isFact(fact);
  if (on) {keepUsedSlot(out, base, slot, fact);} else {markLeftOutSlot(out, slot);}
}

/** `data` with its slots set by its own `project.type`, as `faf edit
 *  project.type` saves it: a slot the type uses that says `slotignored` opens
 *  (empty), and a slot it leaves out with no real value becomes `slotignored`.
 *  Real values are kept; `faf auto` fills the opened slots from the repo. A
 *  type faf does not know changes nothing (check `appTypeSlots(type)` for
 *  null). With `addSections`, for a .faf built without `faf init`, a missing
 *  `stack:` or `monorepo:` section is made so its left-out slots can say
 *  `slotignored`; `faf edit` leaves it off. */
/** `data` with its `base` or `custom` type set from the repo in `dir`, the
 *  same detection `faf auto` runs: a `base` repo that shows a frontend or
 *  backend fact becomes `custom` (with its closest note), and `custom`'s
 *  slots open where the repo verifies a fact. Any other type: as
 *  {@link slotsForType}. */
export function slotsForTypeFromRepo(dir: string, data: Record<string, unknown>): Record<string, unknown> {
  const type = typeOf(data);
  if (type !== 'base' && type !== 'custom') {return slotsForType(data);}
  const { facts } = detectStackWithFacts(dir);
  const { project: _prose, human_context: _sixWs, ...fileFacts } = interrogateRepo(dir);
  const repo = repoStackFacts(dir, facts, fileFacts as Record<string, unknown>, turboCatFill(dir).slots as Record<string, unknown>);
  const typed = toCustom(data, repo, data);
  return applyAppType(typed, data, repo);
}

export function slotsForType(data: Record<string, unknown>, opts: { addSections?: boolean } = {}): Record<string, unknown> {
  if (!opts.addSections) {return applyAppType(data, data);}
  // addSections: a section the file doesn't have (or holds null) is made when
  // the type leaves a slot in it out. The scorer reads `slotignored`, not the
  // type, so a .faf built without `faf init` and with no `stack:` would count
  // every stack slot as empty. A section that isn't a mapping is left as it is.
  const type = isMapping(data.project) ? data.project.type : undefined;
  let base = data;
  for (const slot of SLOTS) {
    if (appTypeUsesSlot(type, slot) !== false) {continue;}
    const section = slot.path.slice(0, slot.path.indexOf('.'));
    if (base[section] === undefined || base[section] === null) {base = { ...base, [section]: {} };}
  }
  return applyAppType(base, base);
}

/** A slot the app-type uses takes no `slotignored` from detection: each name
 *  of it gets back what `base` had there (`''` when it had nothing). A slot
 *  the type adds by name (`added`) takes none from the file either. Then,
 *  when the repo has a fact for the slot (`fact`, detection's value whatever
 *  the type) and the slot holds no real value under any of its names, each
 *  name the file has that holds none — empty, or typed words, never the
 *  file's own `slotignored` — gets the fact (the on-wire name when it has
 *  neither): "if it's a fact, fill the slot". */
function keepUsedSlot(out: Record<string, unknown>, base: Record<string, unknown>, slot: SlotDef, fact: string | undefined, added = false): void {
  const locs = slotLocations(slot);
  const real = (loc: string): boolean => !isPlaceholder(fieldAt(out, loc)) && !isSlotIgnored(fieldAt(out, loc));
  for (const loc of locs) {
    if (!isSlotIgnored(fieldAt(out, loc))) {continue;}
    if (added || isSlotIgnored(fieldAt(base, loc))) {
      // The type uses this slot, so the file's own `slotignored` there
      // contradicts it (`slotignored` comes only from the app-type, #336): it
      // opens (empty), or goes when the slot's other name holds a real value.
      putField(out, loc, locs.some(real) ? undefined : '');
    } else {
      putField(out, loc, hasField(base, loc) ? fieldAt(base, loc) : '');
    }
  }
  if (!isFact(fact)) {return;}
  const present = locs.filter(loc => hasField(out, loc));
  if (present.some(loc => !isPlaceholder(fieldAt(out, loc)))) {return;} // a real value (or the file's slotignored) stays
  for (const loc of present.length > 0 ? present : [slot.path]) {putField(out, loc, fact);}
}

/** A slot the app-type leaves out, with no real value under either of its
 *  names, becomes `slotignored` under each name the file has (or its on-wire
 *  name when it has neither). A real value there is kept. */
function markLeftOutSlot(out: Record<string, unknown>, slot: SlotDef): void {
  const present = slotLocations(slot).filter(loc => hasField(out, loc));
  const real = (loc: string): boolean => !isPlaceholder(fieldAt(out, loc)) && !isSlotIgnored(fieldAt(out, loc));
  if (present.some(real)) {return;}
  for (const loc of present.length > 0 ? present : [slot.path]) {
    if (isPlaceholder(fieldAt(out, loc))) {putField(out, loc, SLOTIGNORED);}
  }
}

/** `project: <scalar>` → `project: { name: String(value) }`. A list is left as it is
 *  (fillEmpties never descends into or spreads a list). Returns a new object. */
function liftScalarProject(data: Record<string, unknown>): Record<string, unknown> {
  const project = data.project;
  if (project === null || project === undefined || isMapping(project) || Array.isArray(project)) {return data;}
  return { ...data, project: { name: String(project) } };
}

/** Mark slots outside the app-type's active categories, and not added by
 *  the type, as `slotignored`. */
function applySlotIgnore(seeded: Record<string, unknown>): void {
  const projectType = (seeded.project as { type?: string } | undefined)?.type ?? 'library';
  for (const slot of SLOTS) {
    if (appTypeUsesSlot(projectType, slot) ?? appTypeUsesSlot('library', slot)) {continue;}
    const [section, field] = slot.path.split('.');
    if (section === 'stack' && seeded.stack) {
      (seeded.stack as Record<string, string>)[field] = 'slotignored';
    }
    if (section === 'monorepo' && seeded.monorepo) {
      (seeded.monorepo as Record<string, string>)[field] = 'slotignored';
    }
  }
}

/** Fill empty slots in `target` with values from `source`. `target` wins
 *  when its slot is non-empty. Empty here is '', null, undefined, an empty
 *  list or mapping — this is what lets interrogated/detected values overwrite
 *  the empty-string defaults that detectStack writes to human_context.
 *
 *  Typed words — a typed none (`None`, `N/A`, `not applicable`) or any other
 *  placeholder word (`unknown`, `"null"`), any case — are an empty slot, but
 *  only a fact replaces them: in a tech slot (every slot but the 6Ws, under
 *  either of its names) a source value that is real content — not empty, not
 *  a placeholder, not `slotignored` — fills it. Anything else leaves the
 *  words exactly as they are: no fact, a 6W (`human_context.*`, the
 *  person's), or a place that is not a slot.
 *
 *  A `_meta` the target already carries (the user's own) is never filled
 *  over: faf's runtime `_meta` from `source` is merged only into a target
 *  without one. */
export function fillEmpties(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
): Record<string, unknown> {
  return fillAt(target, source, '');
}

/** A tech slot: any slot but the 6Ws, under its path or its canonical name. */
function isTechSlot(path: string): boolean {
  const slot = SLOT_BY_PATH.get(path);
  return slot !== undefined && slot.category !== 'human';
}

/** A value the repo gave for a slot: real content. Not empty, not a
 *  placeholder or typed words, and not `slotignored` (the app-type's word,
 *  never a fact about the repo). */
function isFact(value: unknown): boolean {
  if (typeof value === 'number' || typeof value === 'boolean') {return true;}
  return typeof value === 'string' && value.trim() !== '' && !isPlaceholder(value) && !isSlotIgnored(value);
}

/** True when `value` may replace typed words at `path`: a fact, in a tech slot. */
function factFillsTypedNone(path: string, value: unknown): boolean {
  return isTechSlot(path) && isFact(value);
}

function fillAt(target: Record<string, unknown>, source: Record<string, unknown>, prefix: string): Record<string, unknown> {
  const result = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const existing = result[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (path === '_meta' && existing !== undefined) {continue;}
    if (isTypedWords(existing)) {
      // Typed words are an empty slot: a fact fills a tech slot; otherwise the words stay.
      if (factFillsTypedNone(path, value)) {result[key] = value;}
      continue;
    }
    if (isPlaceholder(existing)) {
      result[key] = value;
    } else if (isMapping(value) && isMapping(existing)) {
      result[key] = fillAt(existing, value, path);
    }
  }
  return result;
}
