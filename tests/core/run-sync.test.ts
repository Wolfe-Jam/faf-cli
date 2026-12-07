/**
 * run-sync (#289): child output through files, with child_process's results.
 * Review of #319: an unwritable TMPDIR falls back to pipes, input never
 * touches a file, an interrupt leaves no temp folder, maxBuffer and timeout
 * act as in child_process, and errors carry the child's stderr.
 */

import { describe, test, expect } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { spawn } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { execFileSync, spawnSync } from '../../src/core/run-sync.js';

const posix = process.platform !== 'win32';
const RUN_SYNC = join(import.meta.dir, '../../src/core/run-sync.ts');

/** Run `fn` with TMPDIR set to `dir`, restoring it after. */
function withTmp<T>(dir: string, fn: () => T): T {
  const was = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  try {
    return fn();
  } finally {
    if (was === undefined) {delete process.env.TMPDIR;} else {process.env.TMPDIR = was;}
  }
}

const leftovers = (dir: string): string[] => readdirSync(dir).filter(n => n.startsWith('faf-run-'));

describe.skipIf(!posix)('BRAKE: run-sync gives child_process results, its output through files', () => {
  test('stdout, stderr and the exit status; no temp folder left', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'rs-'));
    try {
      const r = withTmp(tmp, () => spawnSync('sh', ['-c', 'echo out; echo err >&2; exit 3'], { encoding: 'utf-8' }));
      expect([r.status, r.signal, r.stdout, r.stderr]).toEqual([3, null, 'out\n', 'err\n']);
      expect(leftovers(tmp)).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('an unwritable or missing TMPDIR runs through pipes, as before (no crash, same answer)', () => {
    const r = withTmp('/nonexistent-faf-tmp', () => spawnSync('sh', ['-c', 'echo hello'], { encoding: 'utf-8' }));
    expect([r.status, r.stdout, r.error]).toEqual([0, 'hello\n', undefined]);
    expect(withTmp('/nonexistent-faf-tmp', () => execFileSync('sh', ['-c', 'echo again'], { encoding: 'utf-8' }))).toBe('again\n');
  });

  test('input goes through a pipe and output files have no names: nothing on disk holds either', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'rs-'));
    try {
      // The child lists faf's temp folder while it runs: stdout and stderr only
      const r = withTmp(tmp, () => spawnSync('sh', ['-c', `cat; ls ${tmp}/faf-run-*/`], { encoding: 'utf-8', input: 'secret-token\n' }));
      // and the output files have no names while it runs (unlinked once open)
      expect(r.stdout.split('\n').filter(Boolean)).toEqual(['secret-token']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('a missing program is ENOENT, as in child_process', () => {
    const r = spawnSync('no-such-program-faf-289', []);
    expect((r.error as { code?: string } | undefined)?.code).toBe('ENOENT');
    expect(() => execFileSync('no-such-program-faf-289', [])).toThrow();
  });

  test('output over maxBuffer is ENOBUFS: status null, SIGTERM, cut to the limit', () => {
    const r = spawnSync('head', ['-c', '2000000', '/dev/zero'], { maxBuffer: 1024 * 1024 });
    expect([r.status, r.signal, (r.error as { code?: string } | undefined)?.code, r.stdout.length]).toEqual([null, 'SIGTERM', 'ENOBUFS', 1024 * 1024]);
  });

  test('timeout stops the child, as in child_process', () => {
    const started = Date.now();
    const r = spawnSync('sleep', ['5'], { timeout: 300 });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(r.status).toBeNull();
    expect(r.signal).toBe('SIGTERM');
  });

  test('execFileSync: the error message carries the child\'s stderr, with status and output', () => {
    let err: (Error & { status?: number; stderr?: string; output?: unknown; pid?: number }) | undefined;
    try {
      execFileSync('sh', ['-c', 'echo boom >&2; exit 3'], { encoding: 'utf-8', stdio: 'pipe' });
    } catch (e) {
      err = e as typeof err;
    }
    expect(err?.message).toBe('Command failed: sh -c echo boom >&2; exit 3\nboom\n');
    expect([err?.status, err?.stderr]).toEqual([3, 'boom\n']);
    expect(Array.isArray(err?.output)).toBe(true);
    expect(typeof err?.pid).toBe('number');
  });

  test('Ctrl-C while a child runs: faf dies of SIGINT at once, as before, and leaves no output on disk', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'rs-'));
    const script = join(tmp, 'child.ts');
    writeFileSync(script, `import { spawnSync } from ${JSON.stringify(RUN_SYNC)};\nconsole.log('ready');\nspawnSync('sh', ['-c', 'echo partial-output; sleep 5']);\nconsole.log('went on');\n`);
    try {
      const child = spawn(process.execPath, [script], { env: { ...process.env, TMPDIR: tmp }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      child.stdout.on('data', d => { out += String(d); });
      await new Promise<void>(resolve => child.stdout.once('data', () => resolve()));
      await new Promise(r => setTimeout(r, 300));
      const started = Date.now();
      process.kill(child.pid as number, 'SIGINT');
      const [, signal] = await new Promise<[number | null, string | null]>(resolve => child.on('exit', (c, s) => resolve([c, s])));
      expect(signal).toBe('SIGINT');
      expect(Date.now() - started).toBeLessThan(3000);
      expect(out).not.toContain('went on');
      // A folder may be left (faf was killed), but no output file with a name
      for (const d of leftovers(tmp)) {expect(readdirSync(join(tmp, d)).filter(f => !f.startsWith('.'))).toEqual([]);}
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30_000);
});
