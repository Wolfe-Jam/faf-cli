/**
 * WJTTC — the facts hash (v1), moved from MCPaaS into faf-cli so anyone can
 * recompute fafHub's value. The pinned values are MCPaaS's own: a change here
 * is a change to v1, which needs a new version.
 */
import { describe, test as it, expect } from 'bun:test';
import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { factsHash, factsOf, FACTS_HASH_VERSION } from '../../src/core/facts-hash.js';
import * as mainApi from '../../src/index.js';

const FILE = `# Authored: 2026-12-01T00:00:00Z
faf_version: 2.5.0
project:
  name: demo
  goal: A demo
metadata:
  description: A demo
  stars: "3"
  forks: "1"
  license: MIT
  topics: [cli]
  languages: ["TypeScript (90.0%)", "Shell (10.0%)"]
  last_updated: "2026-11-04T00:00:00Z"
generated_by:
  tool: mcpaas.live
  generated: "2026-12-01T00:00:00Z"
`;

describe('BRAKE: factsHash v1 (values pinned to MCPaaS)', () => {
  it('is versioned: "v1:" and a SHA-256', async () => {
    expect(FACTS_HASH_VERSION).toBe('v1');
    expect(await factsHash(FILE)).toMatch(/^v1:[0-9a-f]{64}$/);
  });

  it('pins v1 to a known value: changing the algorithm means a new version', async () => {
    expect(await factsHash(FILE)).toBe('v1:c364806ca495c5184d95d232619fd881bcaa6f9d357e9ce837d04cef8c4f65c1');
  });

  it('ignores stars, forks, last_updated, language shares, the generated time and comments', async () => {
    const noisy = FILE.replace('# Authored: 2026-12-01T00:00:00Z', '# Authored: 2027-01-01T00:00:00Z\n# Stars: 9.9K')
      .replace('stars: "3"', 'stars: "9.9K"')
      .replace('forks: "1"', 'forks: "200"')
      .replace('last_updated: "2026-11-04T00:00:00Z"', 'last_updated: "2026-12-04T00:00:00Z"')
      .replace('["TypeScript (90.0%)", "Shell (10.0%)"]', '["Shell (51.0%)", "TypeScript (49.0%)"]')
      .replace('generated: "2026-12-01T00:00:00Z"', 'generated: "2027-01-01T00:00:00Z"');
    expect(noisy).not.toBe(FILE);
    expect(await factsHash(noisy)).toBe(await factsHash(FILE));
  });

  it.each([
    ['description', 'description: A demo', 'description: A better demo'],
    ['topics', 'topics: [cli]', 'topics: [cli, mcp]'],
    ['license', 'license: MIT', 'license: Apache-2.0'],
    ['a language', '"Shell (10.0%)"]', '"Shell (10.0%)", "Rust (0.1%)"]'],
    ['the goal', 'goal: A demo', 'goal: Something else'],
  ])('changes when %s changes', async (_what, from, to) => {
    const changed = FILE.replace(from, to);
    expect(changed).not.toBe(FILE);
    expect(await factsHash(changed)).not.toBe(await factsHash(FILE));
  });

  it('pins the text fallback too', async () => {
    expect(await factsHash('a: [unclosed')).toBe('v1:986c0d051a76b1700c50cb03900f0d13c81da25b7d4e7742adf63423b5a8ac06');
  });

  it('ignores the shares in a mapping of languages, and odd share formats', async () => {
    const asMap = (a: string, b: string) => FILE.replace('languages: ["TypeScript (90.0%)", "Shell (10.0%)"]', `languages: { TypeScript: ${a}, Shell: ${b} }`);
    expect(await factsHash(asMap('90.1', '9.9'))).toBe(await factsHash(asMap('80.2', '19.8')));
    expect(await factsHash(asMap('90', '10'))).toBe(await factsHash(FILE));
    const odd = FILE.replace('"Shell (10.0%)"', '"Shell (1e1%)"');
    expect(await factsHash(odd)).toBe(await factsHash(FILE));
  });

  it('ignores a top-level generated time (older files)', async () => {
    const older = (t: string) => `generated: "${t}"\n` + FILE;
    expect(await factsHash(older('2026-01-01T00:00:00Z'))).toBe(await factsHash(older('2026-06-01T00:00:00Z')));
    expect(await factsHash(older('2026-01-01T00:00:00Z'))).toBe(await factsHash(FILE));
  });

  it('a file that is not one YAML mapping is hashed by its text: a comment edit is a new version', async () => {
    const twoDocs = 'a: 1\n---\nb: 2\n';
    expect(await factsHash(twoDocs + '# note\n')).not.toBe(await factsHash(twoDocs));
  });

  it('hashes a file that is not YAML by its text, without throwing', async () => {
    expect(await factsHash('a: [unclosed')).toMatch(/^v1:[0-9a-f]{64}$/);
    expect(await factsHash('a: [unclosed')).not.toBe(await factsHash('b: [unclosed'));
  });
});

describe('ENGINE: faf hash and the library export', () => {
  it('the main faf-cli import exports factsHash, factsOf and FACTS_HASH_VERSION', () => {
    expect(mainApi.factsHash).toBe(factsHash);
    expect(mainApi.factsOf).toBe(factsOf);
    expect(mainApi.FACTS_HASH_VERSION).toBe('v1');
  });

  it('faf hash prints the same value, and --json names file and version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faf-hash-'));
    try {
      writeFileSync(join(dir, 'project.faf'), FILE);
      const cli = resolve(import.meta.dir, '../../src/cli.ts');
      const plain = execFileSync('bun', [cli, 'hash'], { cwd: dir }).toString().trim();
      expect(plain).toBe('v1:c364806ca495c5184d95d232619fd881bcaa6f9d357e9ce837d04cef8c4f65c1  project.faf');
      const json = JSON.parse(execFileSync('bun', [cli, 'hash', 'project.faf', '--json'], { cwd: dir }).toString());
      expect(json).toEqual({ file: 'project.faf', version: 'v1', hash: plain.split('  ')[0] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('faf hash reads a file as fafHub does: a leading BOM is dropped (text-fallback files too)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faf-hash-bom-'));
    try {
      const text = 'a: 1\n---\nb: 2\n'; // two documents: hashed by its text
      writeFileSync(join(dir, 'x.faf'), '\uFEFF' + text);
      const cli = resolve(import.meta.dir, '../../src/cli.ts');
      const out = execFileSync('bun', [cli, 'hash', 'x.faf'], { cwd: dir }).toString().trim();
      expect(out).toBe(`${await factsHash(text)}  x.faf`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('faf hash on a folder is a one-line error, exit 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faf-hash-dir-'));
    try {
      mkdirSync(join(dir, 'sub'));
      const cli = resolve(import.meta.dir, '../../src/cli.ts');
      let code = 0;
      let stderr = '';
      try {
        execFileSync('bun', [cli, 'hash', 'sub'], { cwd: dir, stdio: 'pipe' });
      } catch (e) {
        code = (e as { status: number }).status;
        stderr = String((e as { stderr: Buffer }).stderr);
      }
      expect(code).toBe(1);
      expect(stderr.trim()).toBe('faf: sub is not a file');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('faf hash with no .faf exits 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faf-hash-none-'));
    try {
      const cli = resolve(import.meta.dir, '../../src/cli.ts');
      let code = 0;
      try {
        execFileSync('bun', [cli, 'hash'], { cwd: dir, stdio: 'pipe' });
      } catch (e) {
        code = (e as { status: number }).status;
      }
      expect(code).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('BRAKE: v1 corpus, values computed by MCPaaS (yaml 2.8.3)', () => {
  // A yaml release that changes a parse result changes v1 on one side only;
  // this corpus of edge cases fails first. Regenerate only for a new version.
  const corpus = JSON.parse(readFileSync(resolve(import.meta.dir, '../fixtures/facts-hash-v1-corpus.json'), 'utf-8')) as Array<{
    name: string;
    text: string;
    hash: string;
  }>;
  it('has the edge cases', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(28);
  });
  for (const c of corpus) {
    it(`same hash as MCPaaS: ${c.name}`, async () => {
      expect(await factsHash(c.text)).toBe(c.hash);
    });
  }
});
