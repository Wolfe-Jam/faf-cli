import { execFileSync } from '../core/run-sync.js';
import { createInterface, emitKeypressEvents } from 'readline';
import { dirname, join } from 'path';
import { aliasKeptNote, findFafFile, readFaf, readFafRaw, withKernel, writeFaf } from '../interop/faf.js';
import { APP_TYPE_CATEGORIES, NO_CLASSIFYING_SIGNALS, SLOTS, SLOTIGNORED, isPlaceholder, isTypedWords } from '../core/slots.js';
import { KEPT_IN_GO, typeToAsk } from '../core/typed-none.js';
import { withTypeSlots, COMPLEX_IS_FAFB } from './edit.js';
import type { SlotDef } from '../core/types.js';
import { helpForSlot, questionForSlot } from '../core/interview.js';
import { suggestIntent, isIntentPath, type IntentPath, type IntentSuggestions } from '../core/suggest.js';
import { githubDescription } from '../interop/fetch-repo.js';
import { githubRepoOf } from '../detect/git-url.js';
import { displayWidth } from '../ui/text-width.js';
import { startField, fieldKey, renderField, type FieldDone, type FieldKey } from '../ui/suggest-field.js';
import { getNestedValue, setNestedValue, blockingStep, blockedMessage } from '../core/dot-path.js';
import * as kernel from '../wasm/kernel.js';
import { enrichScore } from '../core/scorer.js';
import { displayScore } from '../ui/display.js';
import { FafDNAManager } from '../core/faf-dna.js';
import { sayWhyDnaIsLeft } from './dna.js';
import { bold, dim, fafCyan } from '../ui/colors.js';
import { assertProjectCwd } from '../core/cwd-guard.js';
import { readBytesIfPresent, resolveInside, SafePathError, safeUnlink, safeWriteFile } from '../core/safe-write.js';
import { pendingTies, resolveTie, type PendingTie } from '../core/tie-note.js';

export interface GoOptions {
  resume?: boolean;
  /** Also suggest the goal from the repo's GitHub description (one API call). */
  github?: boolean;
  /** Started from the offer after `faf` / `faf auto`: the goal and six W's
   *  first, the score after each answer, a read-back at the end. */
  interview?: boolean;
}

const SESSION_FILE = '.faf-session.json';

interface GoSession {
  slotIndex: number;
  fafPath: string;
}

/** A session an earlier faf wrote for `faf go --resume` (exactly
 *  `JSON.stringify({ slotIndex, fafPath })`), or null when the bytes are
 *  anything else. faf no longer writes one: each answer is written to
 *  project.faf as it is given, so the score is the memory. */
export function goSessionOf(bytes: Uint8Array | null): GoSession | null {
  if (bytes === null) {return null;}
  const text = new TextDecoder().decode(bytes);
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    const keys = typeof j === 'object' && j !== null && !Array.isArray(j) ? Object.keys(j).sort().join(',') : '';
    if (keys !== 'fafPath,slotIndex' || typeof j.slotIndex !== 'number' || typeof j.fafPath !== 'string') {return null;}
    return JSON.stringify({ slotIndex: j.slotIndex, fafPath: j.fafPath }) === text ? { slotIndex: j.slotIndex, fafPath: j.fafPath } : null;
  } catch {
    return null;
  }
}

/** The bytes at the session path — through the project's link rules — or
 *  null when there is none, or it is refused (said in one line). */
function readSessionBytes(dir: string): Buffer | null {
  try {
    return readBytesIfPresent(resolveInside(dir, SESSION_FILE));
  } catch (e) {
    if (!(e instanceof SafePathError)) {throw e;}
    console.error(dim(`  ${SESSION_FILE}: ${e.message}`));
    return null;
  }
}

/** Remove a session an earlier faf wrote — only that; any other file stays. */
function clearSession(dir: string): void {
  const bytes = readSessionBytes(dir);
  if (goSessionOf(bytes) === null || bytes === null) {return;}
  try {
    safeUnlink(join(dir, SESSION_FILE), { root: dir, expect: bytes });
  } catch (e) {
    if (!(e instanceof SafePathError)) {throw e;}
  }
}

/**
 * An answer can only land under a mapping. If a slot's section holds a scalar
 * or a list (older writers stored `project: <name>`), refuse BEFORE asking
 * anything: faf never replaces that value with {}, and no typed answer is lost.
 */
function refuseBlockedSections(data: Record<string, unknown>, paths: string[]): void {
  const blocked = new Map<string, string>(); // step → message, one per section
  for (const path of paths) {
    const block = blockingStep(data, path);
    if (block && !blocked.has(block.at)) {blocked.set(block.at, blockedMessage(path, block));}
  }
  if (blocked.size === 0) {return;}
  console.error(`${bold('×')} go  project.faf has a section faf cannot write under — nothing was changed:`);
  for (const msg of blocked.values()) {console.error(`  ${msg}`);}
  const project = data.project;
  if (project !== null && project !== undefined && typeof project !== 'object') {
    console.error(dim("  'faf auto' moves a bare `project: <name>` to `project.name` for you."));
  }
  process.exit(1);
}

/** The question for `slot`, in the interview voice of the single-source
 *  registry (core/interview.ts) — the same question CFM's faf_go and every
 *  other consumer asks. Typed words (None, N/A, unknown) are shown as they
 *  are, so the person can keep them (Enter) or answer. */
function questionLine(slot: SlotDef, current: unknown): string {
  const keep = isTypedWords(current) ? ` ${dim(`now '${String(current).trim()}' — Enter keeps it`)}` : '';
  return `  ${bold(`#${slot.index}`)} ${questionForSlot(slot.path)} ${dim(`(${slot.path})`)}${keep}: `;
}

/** Guided interview to Trophy ✪: the goal and six W's suggested, the user confirms */
export async function goCommand(options: GoOptions = {}): Promise<void> {
  assertProjectCwd(process.cwd(), 'faf go');
  const fafPath = findFafFile();
  if (!fafPath) {
    console.error("Error: project.faf not found\n\n  Run 'faf init' to create one.");
    process.exit(2);
  }

  const dir = process.cwd();

  // Every answer is in project.faf as soon as it is given, so there is no
  // session to resume: `--resume` asks the slots still empty, as `faf go` does.
  // A session file an earlier faf wrote is removed.
  clearSession(dir);

  let data = readFaf(fafPath);
  // A project.faf the scoring kernel cannot read is refused in one line now,
  // before the interview and before anything is written.
  const current = withKernel(fafPath, () => enrichScore(kernel.score(readFafRaw(fafPath))));

  // Find empty slots. Typed words — None / N/A / not applicable, unknown —
  // are an empty slot, so they are asked about like any other; the question
  // shows the words, and Enter keeps them. `slotignored` (the app-type leaves the slot out) is never asked.
  // The interview asks the goal and the six W's first: they are the person's.
  const findEmpty = (): SlotDef[] => {
    const empty = SLOTS.filter(s => {
      const val = getNestedValue(data as Record<string, unknown>, s.path);
      return isPlaceholder(val) && val !== SLOTIGNORED;
    });
    return options.interview ? [...empty.filter(s => isHumanSlot(s.path)), ...empty.filter(s => !isHumanSlot(s.path))] : empty;
  };
  let emptySlots = findEmpty();

  refuseBlockedSections(data as Record<string, unknown>, emptySlots.map(s => s.path));

  // A person at a terminal sees the repo's suggestions for the goal and the
  // six W's in gray, and confirms them. With no TTY (CI, a pipe) there are no
  // suggestions: nothing is written that a human didn't confirm.
  const tty = Boolean(process.stdin.isTTY && process.stdout.isTTY);

  // Slots faf picked from a tie (core/tie-note.ts): asked at a terminal only,
  // even when every slot is filled. Piped answers never meet them, so the
  // piped question order is the same as before.
  const ties: PendingTie[] = tty ? pendingTies(readFafRaw(fafPath)) : [];

  if (emptySlots.length === 0 && ties.length === 0) {
    console.log(`${fafCyan('◆')} go  all slots populated — ✪ Trophy`);
    displayScore(current, fafPath);
    return;
  }

  if (emptySlots.length > 0) {
    console.log(`${fafCyan('go')} ${dim('— guided interview to ✪ Trophy')}`);
    const noun = emptySlots.length === 1 ? 'slot' : 'slots';
    console.log(dim(`  ${emptySlots.length} ${noun} from Trophy. Enter a value, "skip" to skip, or "quit" to stop.\n`));
  } else {
    console.log(`${fafCyan('go')} ${dim('— faf picked between values; the choice is yours')}\n`);
  }

  if (options.github && !tty) {console.log(dim('  --github: no terminal, so no suggestions; nothing is fetched.'));}
  const goalEmpty = emptySlots.some(s => s.path === 'project.goal');
  const github = tty && options.github && goalEmpty ? await githubSuggestionSource(dir) : null;
  const suggestions: IntentSuggestions = tty
    ? suggestIntent(dir, data as Record<string, unknown>, { githubDescription: github })
    : {};
  const answerer = tty ? ttyAnswerer() : pipeAnswerer();

  // Each answer is written when it is given, so a quit, a closed terminal or a
  // crash loses nothing. The file is read again after each write.
  const save = (toWrite: typeof data): void => {
    writeFaf(fafPath, toWrite, { onAliasKept: k => console.log(dim(`  ${aliasKeptNote(k)}`)) });
    data = readFaf(fafPath);
  };

  let filled = 0;
  let quit = false;

  // base or custom (no named type matched): ask what kind of app it is,
  // once. A type faf doesn't know gets the invitation; the interview carries
  // on either way.
  const asked = options.interview ? typeToAsk(readFafRaw(fafPath)) : null;
  if (asked !== null) {
    const done = await answerer.ask(appTypeQuestion(asked), null);
    if (done.kind === 'quit') {
      quit = true;
    } else if (done.kind === 'skip') {
      // Enter keeps the type: the person said so, and the type line says it,
      // so the question is not asked again.
      keepAskedType(fafPath, asked);
      data = readFaf(fafPath);
    } else if (done.kind === 'value') {
      const type = done.value.trim().toLowerCase();
      if (type === 'complex') {
        console.log(`  ${COMPLEX_IS_FAFB}`);
      } else if (Object.prototype.hasOwnProperty.call(APP_TYPE_CATEGORIES, type)) {
        setNestedValue(data as Record<string, unknown>, 'project.type', type);
        const set = withTypeSlots(data, dirname(fafPath));
        save(set);
        // `base` on a repo with backend facts is written as custom: say what was written.
        const written = (set as { project?: { type?: unknown } }).project?.type;
        console.log(`${fafCyan('updated')} project.type ${dim('→')} ${typeof written === 'string' ? written : type}`);
        emptySlots = findEmpty();
      } else {
        console.log(NEW_APP_TYPE_INVITATION);
      }
    }
  }

  // Each tie: the person's answer is written, or Enter keeps the pick; the
  // note goes either way, so it is asked once. A quit leaves it for next time.
  if (!quit && ties.length > 0) {
    quit = await askTies(fafPath, ties, q => answerer.ask(q, null));
    data = readFaf(fafPath);
  }

  const slotsToProcess = quit ? [] : emptySlots;
  for (let i = 0; i < slotsToProcess.length; i++) {
    const slot = slotsToProcess[i];
    const cur = getNestedValue(data as Record<string, unknown>, slot.path);
    const plan = fieldPlan(slot.path, cur, suggestions);
    const source = suggestions[slot.path as IntentPath]?.source;
    if (plan?.suggestion && source) {console.log(dim(`  suggested from ${source}`));}
    const done = await answerer.ask(questionLine(slot, cur), plan);

    // A quit stops here: every answer before it is already in project.faf.
    if (done.kind === 'quit') {break;}

    if (done.kind === 'skip') {
      continue;
    }

    setNestedValue(data as Record<string, unknown>, slot.path, done.value);
    save(data);
    filled++;
    // The interview shows the score climb with each answer.
    if (options.interview) {
      const now = withKernel(fafPath, () => enrichScore(kernel.score(readFafRaw(fafPath))));
      console.log(dim(`  ${now.score}%`));
    }
  }

  answerer.close();

  if (filled > 0) {
    console.log(`\n${fafCyan('◆')} go  filled ${filled} slot${filled === 1 ? '' : 's'}`);
  }
  if (options.interview) {readBack(data as Record<string, unknown>);}

  // Show updated score
  const result = withKernel(fafPath, () => enrichScore(kernel.score(readFafRaw(fafPath))));
  displayScore(result, fafPath);

  if (filled > 0) {recordGoGrowth(fafPath, result.score, filled);}

}

/** Enter at the type question: the person keeps the type, and the type line
 *  says so, so the question is not asked again. `library` (older faf-cli):
 *  its note becomes `# found: kept by …`. `base`: the note is added. `custom`:
 *  added after its closest note. Only the type line's comment changes (written
 *  as text), and only over the file as faf read it. */
function keepAskedType(fafPath: string, type: string): void {
  const text = readFafRaw(fafPath);
  const next = type === 'library'
    ? text.replace(new RegExp(`^( +type: library) +# found: [^\n]*${NO_CLASSIFYING_SIGNALS}$`, 'm'), `$1  # found: ${KEPT_IN_GO}`)
    : text.replace(new RegExp(`^( +type: ${type})(?: +# ?([^\n]*))?$`, 'm'),
      (_m, line: string, note: string | undefined) => `${line}  # ${note ? `${note.trim()}; ` : ''}${KEPT_IN_GO}`);
  if (next !== text) {safeWriteFile(fafPath, next, { expect: text });}
}

/** Ask each tie in turn; returns true when the person quit. The answer is
 *  written on the slot's line, or Enter keeps the pick; the note goes either
 *  way, so each tie is asked once. Exported for tests. */
export async function askTies(fafPath: string, ties: PendingTie[], ask: (question: string) => Promise<FieldDone>): Promise<boolean> {
  for (const tie of ties) {
    const done = await ask(tieQuestion(tie));
    if (done.kind === 'quit') {return true;}
    const typed = done.kind === 'value' && done.value.trim() !== '' ? done.value.trim() : null;
    // An answer that names an offered value takes its spelling (`docker compose`).
    const answer = typed === null ? null
      : [tie.value, ...tie.others].find(v => v.toLowerCase() === typed.toLowerCase()) ?? typed;
    const text = readFafRaw(fafPath);
    const next = resolveTie(text, tie.path, answer);
    if (next === null) {continue;}
    safeWriteFile(fafPath, next, { expect: text });
    if (answer !== null && answer !== tie.value) {console.log(`${fafCyan('updated')} ${tie.path} ${dim('→')} ${answer}`);}
  }
  return false;
}

/** The question for a slot faf picked from a tie. */
function tieQuestion(tie: PendingTie): string {
  const label = tie.path.split('.').pop()!.replace(/_/g, ' ');
  const name = label.charAt(0).toUpperCase() + label.slice(1);
  return `  ${bold(`${name}: ${[tie.value, ...tie.others].join(' or ')}?`)} ${dim(`faf picked ${tie.value}; Enter keeps it`)}: `;
}

/** The goal and the six W's: the slots only the person can fill. */
function isHumanSlot(path: string): boolean {
  return path === 'project.goal' || path.startsWith('human_context.');
}

/** The question for `base`, `custom`, or an older faf-cli's `library`. */
function appTypeQuestion(type: string): string {
  return `  ${bold('What kind of app is it?')} ${dim(`No named type matched (e.g. cli, mcp, frontend, backend, fullstack). Enter keeps ${type}`)}: `;
}

/** A type faf doesn't know: an invitation. faf sends nothing itself. */
export const NEW_APP_TYPE_INVITATION = [
  '  This looks like an app type faf doesn\'t detail yet.',
  '  Tell us about it: team@faf.one, or open an issue:',
  '  https://github.com/Wolfe-Jam/faf-cli/issues/new/choose',
].join('\n');

/** The person's answers for the goal and six W's, as they typed them. */
function readBack(data: Record<string, unknown>): void {
  const lines = SLOTS.filter(s => isHumanSlot(s.path))
    .map(s => [s.path.split('.')[1], getNestedValue(data, s.path)] as const)
    .filter(([, v]) => typeof v === 'string' && !isPlaceholder(v) && !isTypedWords(v));
  if (lines.length === 0) {return;}
  console.log(`\n  ${bold('Your project, in your words')}`);
  for (const [label, v] of lines) {console.log(`  ${dim(label.padEnd(5))}  ${String(v)}`);}
}

/** The interview is the biggest climb on the journey: record it on the DNA,
 *  next to the project.faf it filled. A .faf-dna faf did not write is left
 *  as it is — say so in one line. */
function recordGoGrowth(fafPath: string, score: number, filled: number): void {
  const dna = new FafDNAManager(dirname(fafPath));
  if (!dna.exists()) {return;}
  dna.recordGrowth(score, [`faf go — filled ${filled} slot${filled === 1 ? '' : 's'}`]);
  sayWhyDnaIsLeft(dna);
}

/** How a slot is asked on a terminal: the suggestion field (`{ suggestion,
 *  help }`, each '' when there is none) for an empty goal or W, or null for
 *  plain readline —
 *  every other slot, and a W holding typed words (None, N/A: Enter keeps them,
 *  so nothing competes with them). Readline keeps cursor keys, Ctrl-U/W and
 *  history where the field has nothing to offer. */
export function fieldPlan(path: string, cur: unknown, suggestions: IntentSuggestions): FieldPlan | null {
  if (!isIntentPath(path) || isTypedWords(cur)) {return null;}
  return { suggestion: suggestions[path]?.value ?? '', help: helpForSlot(path) };
}

/** What the field shows: the suggestion, else the help (never written). */
export interface FieldPlan { suggestion: string; help: string }

interface Answerer {
  ask(prompt: string, plan: FieldPlan | null): Promise<FieldDone>;
  close(): void;
}

/** A typed line as an answer: "quit" stops, empty or "skip" skips. */
function lineAnswer(answer: string): FieldDone {
  const a = answer.trim();
  if (a.toLowerCase() === 'quit') {return { kind: 'quit' };}
  if (a === '' || a.toLowerCase() === 'skip') {return { kind: 'skip' };}
  return { kind: 'value', value: a };
}

/** No TTY: each piped line answers the next question, in order. Lines are
 *  queued, so a pipe that sends them all at once loses none. Suggestions are
 *  never shown or applied. When the input ends, every question left is
 *  skipped (no session is saved for a closed pipe). */
function pipeAnswerer(): Answerer {
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lines: string[] = [];
  const waiting: ((line: string | null) => void)[] = [];
  let ended = false;
  rl.on('line', (line) => {
    const next = waiting.shift();
    if (next) {next(line);} else {lines.push(line);}
  });
  rl.on('close', () => {
    ended = true;
    for (const next of waiting.splice(0)) {next(null);}
  });
  return {
    ask: (prompt) => new Promise<FieldDone>(resolve => {
      process.stdout.write(prompt);
      const take = (line: string | null): void => {
        process.stdout.write('\n');
        resolve(line === null ? { kind: 'skip' } : lineAnswer(line));
      };
      if (lines.length > 0) {take(lines.shift()!);}
      else if (ended) {take(null);}
      else {waiting.push(take);}
    }),
    close: () => rl.close(),
  };
}

/** A terminal, a slot with no field: one readline question, with cursor keys,
 *  Ctrl-U/W and history. Ctrl-C or Ctrl-D stops the interview. */
function askReadline(prompt: string, answered: string[]): Promise<FieldDone> {
  return new Promise<FieldDone>(resolve => {
    // A new interface per question, so earlier answers are passed in: Up
    // recalls them.
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true, history: [...answered], historySize: 100 });
    let done = false;
    const finish = (d: FieldDone): void => {
      if (done) {return;}
      done = true;
      rl.close();
      process.stdin.pause();
      resolve(d);
    };
    rl.on('SIGINT', () => { process.stdout.write('\n'); finish({ kind: 'quit' }); });
    rl.on('close', () => finish({ kind: 'quit' }));
    rl.question(prompt, (answer) => {
      if (answer.trim()) {answered.unshift(answer);}
      finish(lineAnswer(answer));
    });
  });
}


/** Terminal rows `text` takes at `cols` columns — by column, not UTF-16 unit. */
export function rowsFor(text: string, cols: number): number {
  return Math.max(1, Math.ceil(displayWidth(text) / cols));
}

/** A TTY: the goal and six W's go through the suggestion field
 *  (ui/suggest-field.ts), redrawn in place by terminal column — the suggestion
 *  in gray until the person types or Tabs. Every other slot is a readline
 *  question (askReadline). */
function ttyAnswerer(): Answerer {
  emitKeypressEvents(process.stdin);
  const out = process.stdout;
  let rows = 1;
  // This run's readline answers, newest first: the history Up walks. One per
  // `faf go`, so a second run in the same process starts clean.
  const answered: string[] = [];
  const draw = (prompt: string, line: string): void => {
    // Back to the start of what was drawn last time, clear it, draw again.
    if (rows > 1) {out.write(`\u001b[${rows - 1}A`);}
    out.write(`\r\u001b[J${prompt}${line}`);
    rows = rowsFor(prompt + line, out.columns || 80);
  };
  return {
    ask: (prompt, plan) => plan === null ? askReadline(prompt, answered) : new Promise<FieldDone>(resolve => {
      let state = startField(plan.suggestion, plan.help);
      rows = 1;
      draw(prompt, renderField(state, { gray: dim }));
      process.stdin.setRawMode(true);
      process.stdin.resume();
      const onKey = (_s: string | undefined, key: FieldKey | undefined): void => {
        const r = fieldKey(state, key ?? { sequence: _s });
        state = r.state;
        if (r.done) {
          process.stdin.off('keypress', onKey);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          // Leave the answer on screen as it was decided.
          const shown = r.done.kind === 'value' ? r.done.value : dim(r.done.kind);
          draw(prompt, shown);
          out.write('\n');
          resolve(r.done);
          return;
        }
        draw(prompt, renderField(state, { gray: dim }));
      };
      process.stdin.on('keypress', onKey);
    }),
    close: () => { /* raw mode is released after every answer */ },
  };
}

/** For `faf go --github`: the GitHub description of this clone's `origin`, or
 *  null with one line saying why. Opt-in: it is the only network call faf go
 *  makes. */
async function githubSuggestionSource(dir: string): Promise<string | null> {
  let remote = '';
  try {
    remote = execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  } catch {
    // No git, no origin: said below.
  }
  // origin is a URL; a bare a/b (a relative local path) is not a GitHub repo.
  const repo = githubRepoOf(remote, { urlOnly: true });
  if (!repo) {
    console.log(dim("  --github: origin is not a GitHub repo, so there is no GitHub description to suggest."));
    return null;
  }
  const desc = await githubDescription(repo);
  if (!desc) {console.log(dim(`  --github: no description from GitHub for ${repo} (none set, offline, or private without GITHUB_TOKEN).`));}
  return desc;
}
