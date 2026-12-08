import { readFileSync, statSync } from 'fs';
import { relative } from 'path';
import { factsHash, FACTS_HASH_VERSION } from '../core/facts-hash.js';
import { findFafFile } from '../interop/faf.js';

export interface HashOptions {
  json?: boolean;
}

/** `faf hash [file]`: the facts hash of a .faf (default: this project's), the
 *  value fafHub keeps for each version, printed as `<hash>  <file>`. Exit 1
 *  when there is no file to read. */
export async function hashCommand(file: string | undefined, options: HashOptions): Promise<void> {
  const path = file ?? findFafFile(process.cwd());
  if (!path) {
    fail('no .faf here: run faf init, or name a file');
  }
  let bytes: Buffer;
  try {
    if (!statSync(path).isFile()) {
      fail(`${path} is not a file`);
    }
    bytes = readFileSync(path);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    fail(code === 'ENOENT' ? `${path} not found` : `cannot read ${path} (${code ?? (e as Error).message})`);
  }
  // Decoded as fafHub decodes a file from GitHub: UTF-8, a leading BOM dropped.
  const hash = await factsHash(new TextDecoder('utf-8').decode(bytes));
  const shown = relative(process.cwd(), path) || path;
  if (options.json) {
    console.log(JSON.stringify({ file: shown, version: FACTS_HASH_VERSION, hash }, null, 2));
  } else {
    console.log(`${hash}  ${shown}`);
  }
}

function fail(message: string): never {
  console.error(`faf: ${message}`);
  process.exit(1);
}
