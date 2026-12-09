/**
 * WJTTC — `faf innit`, init for Londoners: the same command as `faf init`,
 * with a nod first, and hidden from --help.
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';

const CLI = join(import.meta.dir, '../../src/cli.ts');
const faf = (cwd: string, ...args: string[]) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1' }, timeout: 30_000 });

describe('TYRE: faf innit', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'faf-innit-'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'tea-shop', version: '1.0.0' }));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('says the line, then writes project.faf and the birth certificate as init does', () => {
    const r = faf(dir, 'innit');
    expect(r.status).toBe(0);
    expect(r.stdout.split('\n')[0]).toBe('🇬🇧 doing it now, bruv');
    expect(existsSync(join(dir, 'project.faf'))).toBe(true);
    expect(existsSync(join(dir, '.faf-dna'))).toBe(true);
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toContain('tea-shop');
  }, 30_000);

  test('is hidden from faf --help', () => {
    const r = faf(dir, '--help');
    expect(r.stdout).toContain('init');
    expect(r.stdout).not.toContain('innit');
  }, 30_000);
});
