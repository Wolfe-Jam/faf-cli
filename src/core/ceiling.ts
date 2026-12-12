/**
 * When 100% is out of reach as the file stands, say so, plainly (his rule,
 * 2026-12-12): "N% is the highest score possible while these stay", one
 * line per cause, then the three ways out.
 *
 * A cause is a slot the file's app-type counts where a person typed words
 * (`None`, `N/A`, `unknown`): it counts as empty, and faf never writes over a
 * person's words without a repo fact. The ceiling is the slots the type
 * counts, less the causes, over the slots it counts, rounded down.
 *
 * A `slotignored` written by hand into a slot the type counts is not a
 * ceiling: the kernel drops it (it counts markers, never the type), and
 * `faf auto` corrects it from the type (#336). It gets its own line, with no
 * percentage. A type faf does not know (or its `library` fallback) decides
 * nothing: no lines. Reads the text only; nothing is written.
 */
import { parseDocument } from 'yaml';
import { SLOTS, SLOTIGNORED, appTypeUsesSlot, isTypedWords } from './slots.js';
import { isMapping } from './shape.js';
import { typeIsFallback } from './typed-none.js';
import type { ScoreResult } from './types.js';

export interface ScoreCeiling {
  /** The highest score the file can reach as it stands. */
  ceiling: number;
  /** One line per cause: `stack.database: slotignored by hand, but mcp-database counts it`. */
  causes: string[];
}

/** The three ways out, the last line of every ceiling. */
export const CEILING_WAYS_OUT = 'Fix it yourself, ask your AI, or report it to team@faf.one';

interface SlotOverrides {
  type: string;
  /** Slots the type counts that say `slotignored` in the file. */
  handIgnored: string[];
  /** Slots the type counts that hold typed words, with the words. */
  typed: [string, string][];
}

/** The slots the file's type counts that a person took out by hand. */
function overrides(yaml: string, result: Pick<ScoreResult, 'slots'>): SlotOverrides | null {
  let data: unknown;
  try {
    const doc = parseDocument(yaml, { logLevel: 'error' });
    if (doc.errors.length > 0) {return null;}
    data = doc.toJS();
  } catch {
    return null;
  }
  if (!isMapping(data) || !isMapping(data.project) || typeIsFallback(yaml)) {return null;}
  const type = data.project.type;
  const found: SlotOverrides = { type: String(type), handIgnored: [], typed: [] };
  for (const slot of SLOTS) {
    if (slot.category === 'human' || appTypeUsesSlot(type, slot) !== true) {continue;}
    const [section, field] = slot.path.split('.');
    const s = (data as Record<string, unknown>)[section];
    const value = isMapping(s) ? s[field] : undefined;
    const state = result.slots[slot.path];
    if (state === 'slotignored' && typeof value === 'string' && value.trim() === SLOTIGNORED) {
      found.handIgnored.push(slot.path);
    } else if (state === 'empty' && isTypedWords(value)) {
      found.typed.push([slot.path, String(value).trim()]);
    }
  }
  return found;
}

/** The ceiling, or null when 100% is in reach (or the type decides nothing). */
export function scoreCeiling(yaml: string, result: Pick<ScoreResult, 'slots' | 'active'>): ScoreCeiling | null {
  const o = overrides(yaml, result);
  if (o === null || o.typed.length === 0 || result.active <= 0) {return null;}
  const ceiling = Math.floor((100 * (result.active - o.typed.length)) / result.active);
  const causes = o.typed.map(([path, words]) => `${path}: says '${words}', but ${o.type} counts it`);
  return ceiling < 100 ? { ceiling, causes } : null;
}

/** One line per slot the type counts that says `slotignored` by hand. */
export function handIgnoredLines(yaml: string, result: Pick<ScoreResult, 'slots'>): string[] {
  const o = overrides(yaml, result);
  if (o === null) {return [];}
  return o.handIgnored.map(path => `${path} says slotignored, but ${o.type} counts it: faf auto sets it from the type`);
}

/** The notes under a score: the typed-words hints (each names its slot), a
 *  line for each `slotignored` written by hand into a slot the type counts,
 *  and, when the typed words cap the score, the ceiling and the three ways
 *  out. */
export function scoreNotes(yaml: string, result: Pick<ScoreResult, 'slots' | 'active'>, hints: string[]): string[] {
  const c = scoreCeiling(yaml, result);
  return [
    ...hints,
    ...handIgnoredLines(yaml, result),
    ...(c ? [`${c.ceiling}% is the highest score possible while the typed words above stay.`, CEILING_WAYS_OUT] : []),
  ];
}
