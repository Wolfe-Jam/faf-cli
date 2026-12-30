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

/** Lower-case words. `#` and `+` stay in a word (C#, C++); everything else
 *  splits, so "Node.js" is node + js and "Bun (bun build) + tsc" is
 *  bun bun build tsc. */
export function words(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9#+]+/).filter(w => w && w !== '+');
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
  for (const entry of stackList) {
    const value = asText(entry);
    if (value === null) {continue;}
    const hit = seen.find(s => sameFact(value, s));
    facts.push(hit
      ? { path: 'tech_stack', status: 'match', value, detected: hit }
      : seen.length === 0
        ? { path: 'tech_stack', status: 'not-checked', value }
        : { path: 'tech_stack', status: 'question', value, note: 'not found in the repo' });
  }

  // commands: compared by name; a command detection doesn't know is not checked.
  const commands = (file.commands ?? {}) as Record<string, unknown>;
  const freshCommands = (fresh.commands ?? {}) as Record<string, unknown>;
  if (commands && typeof commands === 'object' && !Array.isArray(commands)) {
    for (const [name, raw] of Object.entries(commands)) {
      const value = asText(raw);
      if (value === null) {continue;}
      facts.push(compare(`commands.${name}`, value, asText(freshCommands[name])));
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
