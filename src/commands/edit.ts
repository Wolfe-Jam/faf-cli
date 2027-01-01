import { dirname } from 'path';
import { aliasKeptNote, findFafFile, readFaf, readFafRaw, writeFaf } from '../interop/faf.js';
import { enrichScore } from '../core/scorer.js';
import * as kernel from '../wasm/kernel.js';
import { FafDNAManager } from '../core/faf-dna.js';
import { sayWhyDnaIsLeft } from './dna.js';
import { blockingStep, blockedMessage, setNestedValue } from '../core/dot-path.js';
import { fafCyan, dim } from '../ui/colors.js';
import { slotsForType, slotsForTypeFromRepo } from '../detect/assemble.js';
import { carryFafSource } from '../core/faf-source.js';
import { SLOTS, SLOTIGNORED } from '../core/slots.js';

/** Edit a .faf field by dot-path */
export function editCommand(path: string, value: string): void {
  if (!path || value === undefined) {
    console.error('Usage: faf edit <path> <value>\n\n  Example: faf edit project.name "My Project"');
    process.exit(1);
  }

  const fafPath = findFafFile();
  if (!fafPath) {
    console.error("Error: project.faf not found\n\n  Run 'faf init' to create one.");
    process.exit(2);
  }

  const data = readFaf(fafPath);
  const parts = path.split('.');

  if (parts.length !== 2) {
    console.error('Error: path must be section.field (e.g. project.name)');
    process.exit(1);
  }

  // A section that holds a scalar or a list is never replaced with {} to make
  // room for the field — refuse and leave project.faf as it is.
  const block = blockingStep(data as Record<string, unknown>, path);
  if (block) {
    console.error(`Error: ${blockedMessage(path, block)}`);
    process.exit(1);
  }

  if (path === 'project.type' && value.trim().toLowerCase() === 'complex') {
    console.error(`Error: ${COMPLEX_IS_FAFB}`);
    process.exit(1);
  }

  setNestedValue(data as Record<string, unknown>, path, value);
  // A new type sets which slots count (#336): its slots open, the rest are
  // slotignored. Real values stay.
  const before = path === 'project.type' ? slotValues(data as Record<string, unknown>) : null;
  // The read check carries over, so a file changed since it was read is refused.
  // base and custom are read from the repo, as `faf auto` reads them.
  const toWrite = before ? withTypeSlots(data, dirname(fafPath)) : data;
  // faf never replaces an alias (`summary: *g`): that edit is not written.
  const kept: string[] = [];
  writeFaf(fafPath, toWrite, { onAliasKept: k => kept.push(aliasKeptNote(k)) });
  if (kept.length > 0) {
    for (const line of kept) {console.error(`Error: ${line}. Change the value its anchor holds, or replace the alias by hand.`);}
    process.exit(1);
  }

  // `faf edit project.type base` on a repo with backend facts writes custom.
  const written = before ? String((toWrite as { project?: { type?: unknown } }).project?.type ?? value) : value;
  console.log(`${fafCyan('updated')} ${path} ${dim('→')} ${written}`);
  if (before) {sayTypeSlots(before, slotValues(toWrite as Record<string, unknown>), written);}
  recordEditGrowth(fafPath, path);
}

/** `complex` is the type fafb writes, for a repo that needs Advanced slots:
 *  faf-cli reads it and never sets it. */
export const COMPLEX_IS_FAFB = 'complex is the app type fafb writes, for repos that need Advanced slots. In faf-cli, use custom: its slots are the ones your repo shows.';

/** The data with the new type's slots set, still carrying the file it was
 *  read from: writeFaf then refuses to write over a file changed since. */
export function withTypeSlots<T extends object>(data: T, dir?: string): T {
  const set = dir === undefined ? slotsForType(data as Record<string, unknown>) : slotsForTypeFromRepo(dir, data as Record<string, unknown>);
  return carryFafSource(data, set) as T;
}

/** Each slot's value, by path (`stack.database` → `slotignored`). */
function slotValues(data: Record<string, unknown>): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const slot of SLOTS) {
    const [section, field] = slot.path.split('.');
    const s = data[section];
    out.set(slot.path, s && typeof s === 'object' && !Array.isArray(s) ? (s as Record<string, unknown>)[field] : undefined);
  }
  return out;
}

/** One line on the slots the new type opened and the ones it left out. */
function sayTypeSlots(before: Map<string, unknown>, after: Map<string, unknown>, type: string): void {
  const opened: string[] = [];
  const ignored: string[] = [];
  for (const [path, was] of before) {
    const now = after.get(path);
    if (was === now) {continue;}
    if (was === SLOTIGNORED) {opened.push(path);} else if (now === SLOTIGNORED) {ignored.push(path);}
  }
  if (opened.length > 0) {console.log(dim(`  ${type} counts ${opened.join(', ')}: run faf auto to fill them from the repo`));}
  if (ignored.length > 0) {console.log(dim(`  ${type} leaves out ${ignored.join(', ')}: marked slotignored`));}
}

/** A slot filled by hand moves the score too: record it on the DNA journey,
 *  next to the project.faf. The edit is already written, so a file the kernel
 *  cannot score just leaves the DNA as it is. */
function recordEditGrowth(fafPath: string, path: string): void {
  const dna = new FafDNAManager(dirname(fafPath));
  if (!dna.exists()) {return;}
  let score: number;
  try {
    score = enrichScore(kernel.score(readFafRaw(fafPath))).score;
  } catch {
    return;
  }
  dna.recordGrowth(score, [`faf edit ${path}`]);
  sayWhyDnaIsLeft(dna);
}
