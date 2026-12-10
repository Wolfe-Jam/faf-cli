import { existsSync } from 'fs';
import { join, resolve } from 'path';
import { homeOrRootKind, projectRootProblem } from './project-root.js';
import { bold, dim, fafCyan } from '../ui/colors.js';

/**
 * Home / filesystem root are never a FAF project root.
 * Receipt: stranger ran `faf auto` in ~ and got Trophy DNA for "wolfejam" —
 * funny, not useful. Dev-notes already say `cd your-project`.
 *
 * Hard refuse for writers (auto / init / go / loop). No --force escape:
 * cd is the product.
 */

/** Which non-project root `dir` is — home, the filesystem root — or null. */
const nonProjectRootKind = homeOrRootKind;

/** True if dir is the user's home directory or the filesystem root — compared
 *  by identity (device + inode), not by spelling. */
export function isNonProjectRoot(dir: string = process.cwd()): boolean {
  return nonProjectRootKind(dir) !== null;
}

/**
 * Exit 1 with a clear cd instruction if cwd cannot be a project root.
 * Call at the top of commands that create or interview project.faf.
 */
export function assertProjectCwd(dir: string = process.cwd(), command = 'faf'): void {
  const kind = nonProjectRootKind(dir);
  if (kind === null) {return;}

  const where = kind === 'home' ? 'your home directory (~)' : 'the filesystem root';
  console.error(`${fafCyan('faf')}: ${where} is not a project.`);
  console.error('');
  console.error(`  ${bold('cd')} into a real repo (or any folder you mean to own), then run again:`);
  console.error(dim(`    cd /path/to/your-project`));
  console.error(dim(`    ${command}`));
  console.error('');
  console.error(dim('  Home will never be a git repo for this. project.faf belongs with the code.'));
  process.exit(1);
}

/**
 * Exit 1 before faf creates `name` (project.faf) in `dir` unless `dir` is a
 * repo's root folder (the golden rule, see project-root.ts). Home and the
 * filesystem root get assertProjectCwd's message. Call it only when the file
 * is not there yet: a file a developer placed is theirs to keep.
 */
export function assertProjectRoot(dir: string, command = 'faf', name = 'project.faf'): void {
  assertProjectCwd(dir, command);
  const problem = projectRootProblem(dir, name);
  if (problem === null) {return;}
  console.error(`${fafCyan('faf')}: ${problem}`);
  console.error('');
  console.error(`  ${bold('cd')} into the repo's root folder, then run again:`);
  console.error(dim(`    cd /path/to/your-project`));
  console.error(dim(`    ${command}`));
  if (existsSync(join(dir, '.faf'))) {
    console.error('');
    console.error(dim(`  A .faf is already here: faf score, faf go and faf edit work on it.`));
  }
  process.exit(1);
}
