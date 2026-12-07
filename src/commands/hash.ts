import { existsSync, readFileSync } from 'fs';
import { factsHash, FACTS_HASH_VERSION } from '../core/facts-hash.js';
import { findFafFile } from '../interop/faf.js';

export interface HashOptions {
  json?: boolean;
}

/** `faf hash [file]`: the facts hash of a .faf (default: this project's), the
 *  value fafHub keeps for each version. Exit 1 when there is no file. */
export async function hashCommand(file: string | undefined, options: HashOptions): Promise<void> {
  const path = file ?? findFafFile(process.cwd());
  if (!path || !existsSync(path)) {
    console.error(`faf: ${file ? `${file} not found` : 'no .faf here: run faf init, or name a file'}`);
    process.exit(1);
  }
  const hash = await factsHash(readFileSync(path, 'utf-8'));
  if (options.json) {
    console.log(JSON.stringify({ file: path, version: FACTS_HASH_VERSION, hash }, null, 2));
  } else {
    console.log(hash);
  }
}
