/**
 * `faf check --facts`: compare the facts in a project.faf with what faf
 * detects in the repo now. Read-only: detection runs in memory
 * (assembleFreshFaf writes nothing), the file is never edited, and the score
 * is not touched. A mismatch is a question for the person, never a verdict:
 * detection can be wrong.
 *
 * Every fact gets one status:
 *   match       the file and the repo agree (whole words, see sameFact)
 *   question    the repo shows something else, or a key file is not on disk
 *   not-checked detection found nothing to compare it with
 *   person      the goal and the six W's: only a person can confirm them
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { checkKeyFiles } from '../commands/check.js';
import { assembleFreshFaf } from '../detect/assemble.js';
import { SLOTS, SLOTIGNORED, isPlaceholder, readSlotValue } from './slots.js';
import type { FafData } from './types.js';

export type FactStatus = 'match' | 'question' | 'not-checked' | 'person';

export interface FactRow {
  /** Where the fact lives in the file, e.g. "stack.cicd" or "tech_stack". */
  path: string;
  status: FactStatus;
  /** The file's value. */
  value: string;
  /** What the repo shows, when it was compared and differs or confirms. */
  detected?: string;
  /** Why it is a question, when that isn't a different value. */
  note?: string;
}

export interface FactReport {
  facts: FactRow[];
  counts: Record<FactStatus, number>;
}

/** Short forms that mean the same word. Kept short on purpose: a wrong
 *  alias would hide a real mismatch. */
const ALIASES: Record<string, string> = { ts: 'typescript', js: 'javascript', gh: 'github' };

/** Lower-case words. `#` and `+` stay in a word after letters (C#, C++);
 *  a version's `+` is dropped (3.10+ is 3 + 10); everything else splits, so
 *  "Node.js" is node + js and "Bun (bun build) + tsc" is bun bun build tsc. */
export function words(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9#+]+/)
    .map(w => (/^[0-9]+[+#]+$/.test(w) ? w.replace(/[+#]+$/, '') : w))
    .filter(w => w && !/^[+#]+$/.test(w))
    .map(w => ALIASES[w] ?? w);
}

function containsRun(hay: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > hay.length) {return false;}
  for (let i = 0; i + needle.length <= hay.length; i++) {
    if (needle.every((w, k) => hay[i + k] === w)) {return true;}
  }
  return false;
}

/** The same fact in different words: one value's words appear, in order and
 *  whole, inside the other's. "Bun (bun build) + tsc" matches "Bun";
 *  "JavaScript" does not match "Java", nor "Django" "Go". */
export function sameFact(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  return containsRun(wa, wb) || containsRun(wb, wa);
}

/** A slot value as text, or null when it is empty, a placeholder or slotignored. */
function asText(value: unknown): string | null {
  if (value === undefined || value === null) {return null;}
  if (isPlaceholder(value)) {return null;}
  let text: string;
  if (typeof value === 'string') {text = value;}
  else if (typeof value === 'number' || typeof value === 'boolean') {text = String(value);}
  else if (Array.isArray(value)) {text = value.filter(v => typeof v === 'string' || typeof v === 'number').join(', ');}
  else {return null;}
  text = text.trim();
  if (!text || text === SLOTIGNORED) {return null;}
  return text;
}

function compare(path: string, fileValue: string, detected: string | null): FactRow {
  if (detected === null) {return { path, status: 'not-checked', value: fileValue };}
  if (sameFact(fileValue, detected)) {return { path, status: 'match', value: fileValue, detected };}
  return { path, status: 'question', value: fileValue, detected };
}

const PMS = ['npm', 'pnpm', 'yarn', 'bun'];

function readJson(path: string): Record<string, unknown> {
  try { return JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>; } catch { return {}; }
}

function readText(path: string): string {
  try { return existsSync(path) ? readFileSync(path, 'utf-8') : ''; } catch { return ''; }
}

/** The dependency names the repo's manifests declare: package.json (every
 *  dependency field), pyproject.toml, requirements.txt, Cargo.toml, go.mod.
 *  Detection's tech_stack lists only a few of them. */
export function declaredDependencies(dir: string): string[] {
  const out = new Set<string>();
  const pkg = readJson(join(dir, 'package.json'));
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = pkg[field];
    if (deps && typeof deps === 'object') {for (const name of Object.keys(deps)) {out.add(name);}}
  }
  const pyNames = (text: string) => {
    for (const m of text.matchAll(/^\s*["']?([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*(?:[<>=!~;,"'@]|$)/gm)) {out.add(m[1]);}
  };
  const pyproject = readText(join(dir, 'pyproject.toml'));
  for (const block of pyproject.matchAll(/dependencies\s*=\s*\[([\s\S]*?)\]/g)) {
    for (const m of block[1].matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)/g)) {out.add(m[1]);}
  }
  for (const sec of pyproject.matchAll(/^\[project\.optional-dependencies\]([\s\S]*?)(?=^\[|$(?![\s\S]))/gm)) {
    for (const m of sec[1].matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)/g)) {out.add(m[1]);}
  }
  for (const sec of pyproject.matchAll(/^\[tool\.poetry\.(?:dev-)?dependencies\]([\s\S]*?)(?=^\[|$(?![\s\S]))/gm)) {
    for (const m of sec[1].matchAll(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/gm)) {out.add(m[1]);}
  }
  pyNames(readText(join(dir, 'requirements.txt')));
  for (const sec of readText(join(dir, 'Cargo.toml')).matchAll(/^\[(?:dev-|build-)?dependencies\]([\s\S]*?)(?=^\[|$(?![\s\S]))/gm)) {
    for (const m of sec[1].matchAll(/^\s*([A-Za-z0-9_-]+)\s*=/gm)) {out.add(m[1]);}
  }
  for (const m of readText(join(dir, 'go.mod')).matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]+\/[^\s]+)\s+v[0-9]/gm)) {
    out.add(m[1]);
    out.add(m[1].split('/').pop() as string);
  }
  return [...out];
}

/** The ways this repo runs its `name` script, with the package manager
 *  detection found (`detected` starts with it): `<pm> run name`, `<pm> name`
 *  (npm only for test and start), and the script's own body. Another
 *  manager's form is not this repo's command. */
function commandForms(name: string, detected: string, scripts: Record<string, unknown>): string[] {
  const pm = PMS.find(p => detected.startsWith(`${p} `));
  const forms: string[] = [];
  if (pm) {
    forms.push(`${pm} run ${name}`);
    if (pm !== 'npm' || name === 'test' || name === 'start') {forms.push(`${pm} ${name}`);}
  }
  const body = scripts[name];
  if (typeof body === 'string' && body.trim()) {forms.push(body.trim());}
  return forms;
}

function isHuman(path: string): boolean {
  return path === 'project.goal' || path.startsWith('human_context.');
}

/** Compare `data` (the parsed project.faf) with a fresh detection of `dir`. */
export function checkFacts(data: FafData, dir: string): FactReport {
  const file = data as Record<string, unknown>;
  const fresh = assembleFreshFaf(dir);
  const facts: FactRow[] = [];

  // The scored slots, in slot order. The goal and six W's are the person's.
  for (const slot of SLOTS) {
    // The name is the person's choice (a display name is not wrong).
    if (slot.path === 'project.name') {continue;}
    const value = asText(readSlotValue(file, slot));
    if (value === null) {continue;}
    if (isHuman(slot.path)) {
      facts.push({ path: slot.path, status: 'person', value });
      continue;
    }
    facts.push(compare(slot.path, value, asText(readSlotValue(fresh, slot))));
  }

  // project.type is not a slot, but it decides which slots apply.
  const project = (file.project ?? {}) as Record<string, unknown>;
  const freshProject = (fresh.project ?? {}) as Record<string, unknown>;
  const type = asText(project.type);
  if (type !== null) {facts.push(compare('project.type', type, asText(freshProject.type)));}

  // tech_stack: an entry the repo doesn't show is a question; something the
  // repo shows that the file leaves out is not flagged (the file may be brief).
  const stackList = Array.isArray(file.tech_stack) ? file.tech_stack : [];
  const seen = [
    ...(Array.isArray(fresh.tech_stack) ? fresh.tech_stack : []),
    ...Object.values((fresh.stack ?? {}) as Record<string, unknown>),
    freshProject.main_language,
  ].map(asText).filter((v): v is string => v !== null);
  const deps = declaredDependencies(dir);
  for (const entry of stackList) {
    const value = asText(entry);
    if (value === null) {continue;}
    // A declared dependency counts by its whole name (React is not
    // eslint-plugin-react); detection's own values by whole words.
    const dep = deps.find(d => d.toLowerCase() === value.toLowerCase());
    const hit = dep ?? seen.find(s => sameFact(value, s));
    facts.push(hit
      ? { path: 'tech_stack', status: 'match', value, detected: hit }
      : seen.length === 0 && deps.length === 0
        ? { path: 'tech_stack', status: 'not-checked', value }
        : { path: 'tech_stack', status: 'question', value, note: 'not detected in the repo' });
  }

  // commands: compared by name; a command detection doesn't know is not checked.
  const commands = (file.commands ?? {}) as Record<string, unknown>;
  const freshCommands = (fresh.commands ?? {}) as Record<string, unknown>;
  const pkgScripts = readJson(join(dir, 'package.json')).scripts;
  const scripts = (pkgScripts && typeof pkgScripts === 'object' ? pkgScripts : {}) as Record<string, unknown>;
  if (commands && typeof commands === 'object' && !Array.isArray(commands)) {
    for (const [name, raw] of Object.entries(commands)) {
      const value = asText(raw);
      if (value === null) {continue;}
      const detected = asText(freshCommands[name]);
      const row = compare(`commands.${name}`, value, detected);
      // The file's value holds the whole command (annotations after it are fine).
      if (row.status === 'question' && detected !== null
        && commandForms(name, detected, scripts).some(form => containsRun(words(value), words(form)))) {
        row.status = 'match';
      }
      facts.push(row);
    }
  }

  // key_files: each path is checked on disk (the same rule `faf check` uses).
  const keyFiles = checkKeyFiles(data, dir);
  const instant = file.instant_context as { key_files?: unknown } | undefined;
  const list = Array.isArray(file.key_files) ? file.key_files : Array.isArray(instant?.key_files) ? instant.key_files : [];
  for (const entry of list) {
    if (typeof entry !== 'string') {continue;}
    const at = entry.indexOf(' — ');
    const path = (at > 0 ? entry.slice(0, at) : entry).trim();
    if (!path) {continue;}
    if (keyFiles.missing.includes(path)) {
      facts.push({ path: 'key_files', status: 'question', value: path, note: 'not found in the repo' });
    } else if (keyFiles.skipped.includes(path)) {
      facts.push({ path: 'key_files', status: 'not-checked', value: path, note: 'a pattern' });
    } else {
      facts.push({ path: 'key_files', status: 'match', value: path });
    }
  }

  const counts: Record<FactStatus, number> = { match: 0, question: 0, 'not-checked': 0, person: 0 };
  for (const f of facts) {counts[f.status]++;}
  return { facts, counts };
}
