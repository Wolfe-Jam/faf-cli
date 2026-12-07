import { dim, fafCyan } from '../ui/colors.js';
import { removeStaleTempDirs } from '../core/safe-write.js';

/** Clear faf's temp directories — faf-git-* (clones) and faf-run-* (a child's
 *  output, left by a run that was killed) — faf's own: real folders (never a
 *  link) that belong to this user. */
export function clearCommand(): void {
  let removed = 0;

  try {
    removed = removeStaleTempDirs('faf-git-') + removeStaleTempDirs('faf-run-');
  } catch {
    // tmpdir read failed — nothing to clean
  }

  if (removed > 0) {
    console.log(`${fafCyan('cleared')} ${removed} cached director${removed === 1 ? 'y' : 'ies'}`);
  } else {
    console.log(dim('nothing to clear'));
  }
}
