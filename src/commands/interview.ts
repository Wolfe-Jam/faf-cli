import { existsSync } from 'fs';
import { createInterface } from 'readline';
import { join } from 'path';
import { readFafRaw } from '../interop/faf.js';
import * as kernel from '../wasm/kernel.js';
import { enrichScore } from '../core/scorer.js';
import { scoreCeiling } from '../core/ceiling.js';
import { bold, dim } from '../ui/colors.js';
import { goCommand } from './go.js';
import { pendingTies, type PendingTie } from '../core/tie-note.js';

/** How the offer talks to the person: whether one is at the keyboard, and one
 *  question. `ask` gives null for Ctrl-C or a closed input. */
export interface OfferIO {
  tty: boolean;
  ask(question: string): Promise<string | null>;
  /** The interview itself; `faf go` in interview mode. */
  interview(): Promise<void>;
}

/** A person is at the keyboard only when stdin and stdout are both a
 *  terminal. Scripts, CI, pipes and AI agents never get the question. */
export function terminalIO(): OfferIO {
  return {
    tty: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    ask: (question) => new Promise<string | null>(resolve => {
      const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
      let done = false;
      const finish = (a: string | null): void => {
        if (done) {return;}
        done = true;
        rl.close();
        process.stdin.pause();
        resolve(a);
      };
      rl.on('SIGINT', () => { process.stdout.write('\n'); finish(null); });
      rl.on('close', () => finish(null));
      rl.question(question, finish);
    }),
    interview: () => goCommand({ interview: true }),
  };
}

/** True when `faf` / `faf auto` is about to offer the interview: a person at
 *  a terminal, and project.faf under 100% with 100% in reach. The lines that
 *  point to `faf go` are then held back; the offer says it. */
export function offerFollows(fafPath: string): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY) && (hundredInReach(fafPath) === true || tiesIn(fafPath).length > 0);
}

/** The slots faf picked from a tie and still notes (core/tie-note.ts). */
function tiesIn(fafPath: string): PendingTie[] {
  return existsSync(fafPath) ? pendingTies(readFafRaw(fafPath)) : [];
}

/** Enter, y or yes. */
export function saysYes(answer: string | null): boolean {
  return answer !== null && /^(y|yes)?$/i.test(answer.trim());
}

/** True when project.faf is under 100% and 100% is in reach; false at 100%
 *  or when it is out of reach; null when there is no file the kernel reads. */
function hundredInReach(fafPath: string): boolean | null {
  if (!existsSync(fafPath)) {return null;}
  const yaml = readFafRaw(fafPath);
  try {
    const result = enrichScore(kernel.score(yaml));
    return result.score < 100 && !scoreCeiling(yaml, result);
  } catch {
    return null;
  }
}

/**
 * After `faf` / `faf auto` has scored project.faf: offer to take the score to
 * 100%, once per run, and take no for an answer (James, 12-26: "The score
 * tells all"). The interview writes each answer as it is given, so the next
 * `faf` starts from the score, with the slots still empty. No offer at 100%,
 * or when 100% is out of reach (the score notes already said the highest
 * possible).
 */
export async function offerInterview(dir: string = process.cwd(), io: OfferIO = terminalIO()): Promise<void> {
  if (!io.tty) {return;}
  const fafPath = join(dir, 'project.faf');
  if (hundredInReach(fafPath) !== true) {
    // At 100% (or out of reach) a tie faf picked is still the person's call.
    const ties = tiesIn(fafPath);
    if (ties.length === 0) {return;}
    const slots = ties.map(t => t.path.split('.').pop()!.replace(/_/g, ' ')).join(', ');
    const answer = await io.ask(`\n  ${bold(`faf picked between two values for ${slots}. Would you like to choose?`)} [Y/n] `);
    if (!saysYes(answer)) {
      console.log(dim(`  Any time: ${bold('faf go')}`));
      return;
    }
    console.log('');
    await io.interview();
    return;
  }

  console.log(`\n  faf read your code. Now the part only you know.\n`);
  const answer = await io.ask(`  ${bold("Would you like to take this project's context score to 100%?")} [Y/n] `);
  if (!saysYes(answer)) {
    console.log(dim(`  Any time: ${bold('faf go')}`));
    return;
  }
  console.log('');
  await io.interview();
}
