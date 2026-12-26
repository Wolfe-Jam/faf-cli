import { existsSync } from 'fs';
import { createInterface } from 'readline';
import { join } from 'path';
import { readFafRaw } from '../interop/faf.js';
import * as kernel from '../wasm/kernel.js';
import { enrichScore } from '../core/scorer.js';
import { scoreCeiling } from '../core/ceiling.js';
import { bold, dim } from '../ui/colors.js';
import { endGoal, goCommand, keepGoal, keptGoal } from './go.js';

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
 * 100% (James, 12-26). A yes is a goal faf keeps: the next `faf` here says
 * where things stand and carries on, until 100%. No offer at 100%, or when
 * 100% is out of reach (the score notes already said the highest possible).
 */
export async function offerInterview(dir: string = process.cwd(), io: OfferIO = terminalIO()): Promise<void> {
  if (!io.tty) {return;}
  const fafPath = join(dir, 'project.faf');
  const reachable = hundredInReach(fafPath);
  if (reachable === null) {return;}
  const kept = keptGoal(dir);
  if (!reachable) {
    if (kept) {endGoal(dir);}
    return;
  }

  if (kept) {
    console.log(`\n  ${bold('Score is not 100%.')} Let's get back on it.\n`);
  } else {
    console.log(`\n  faf read your code. Now the part only you know.\n`);
    const answer = await io.ask(`  ${bold("Would you like to take this project's context score to 100%?")} [Y/n] `);
    if (!saysYes(answer)) {
      console.log(dim(`  Any time: ${bold('faf go')}`));
      return;
    }
    keepGoal(dir, fafPath);
    console.log('');
  }
  await io.interview();
}
