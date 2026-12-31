/**
 * The public API, written down. Every name each package entry point exports
 * (package.json `exports`: `.`, `./fetch`, `./fetch-archive`, `./pack`) is
 * listed in tests/fixtures/public-api.txt, so any export added or removed
 * shows in the PR diff. A removal breaks consumers (the FAF MCP servers
 * compose faf-cli): it needs a deprecation in a minor and the removal in a
 * major. An addition is a minor (SemVer §7).
 *
 * After a deliberate change, rewrite the list:
 *   FAF_API_SNAPSHOT=write bun test tests/core/public-api-snapshot.test.ts
 */
import { describe, test, expect } from 'bun:test';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(import.meta.dir, '..', '..');
const FILE = join(ROOT, 'tests', 'fixtures', 'public-api.txt');
const ENTRIES: Array<[string, string]> = [
  ['.', 'src/index.ts'],
  ['./fetch', 'src/fetch.ts'],
  ['./fetch-archive', 'src/fetch-archive.ts'],
  ['./pack', 'src/interop/pack.ts'],
];

async function listing(): Promise<string> {
  const lines: string[] = [];
  for (const [entry, src] of ENTRIES) {
    const mod = await import(join(ROOT, src));
    for (const name of Object.keys(mod).sort()) lines.push(`${entry} ${name}`);
  }
  return lines.join('\n') + '\n';
}

// BRAKE: a removed export breaks every consumer that composes faf-cli.
describe('BRAKE: the public API is written down', () => {
  test('the package entry points in package.json are the ones listed here', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
    expect(Object.keys(pkg.exports).sort()).toEqual(ENTRIES.map(([e]) => e).sort());
  });

  test('every exported name matches tests/fixtures/public-api.txt', async () => {
    const now = await listing();
    if (process.env.FAF_API_SNAPSHOT === 'write') writeFileSync(FILE, now);
    // Windows checkouts may turn the file's line endings into CRLF.
    expect(now).toBe(readFileSync(FILE, 'utf-8').replace(/\r\n/g, '\n'));
  });
});
