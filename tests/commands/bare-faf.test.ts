import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';

// `faf` is `faf auto`: the same files, the same output under the header, the
// same exit code. One word is all a newcomer has to type.
const CLI = join(import.meta.dir, '../../src/cli.ts');

describe('BRAKE: faf with no arguments is faf auto', () => {
  let dirs: string[] = [];
  const project = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bare-faf-')));
    dirs.push(dir);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { express: '^4' } }));
    return dir;
  };
  const run = (dir: string, args: string[]) => {
    const r = spawnSync('bun', [CLI, ...args], { cwd: dir, encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1' } });
    return { status: r.status, out: r.stdout.replaceAll(dir, 'DIR'), err: r.stderr.replaceAll(dir, 'DIR') };
  };
  // `generated` is the time of writing.
  const faf = (dir: string) => readFileSync(join(dir, 'project.faf'), 'utf-8').replace(/^generated:.*$/m, '');

  beforeEach(() => { dirs = []; });
  afterEach(() => { for (const d of dirs) {rmSync(d, { recursive: true, force: true });} });

  const same = (a: string, b: string) => {
    const bare = run(a, []);
    const auto = run(b, ['auto']);
    expect(auto.out.length).toBeGreaterThan(0);
    expect(bare.out).toEndWith(auto.out);
    expect(bare.err).toBe(auto.err);
    expect(bare.status).toBe(auto.status);
    expect(faf(a)).toBe(faf(b));
    return bare;
  };

  test('no project.faf: it is created and scored, with its birth certificate', () => {
    const [a, b] = [project(), project()];
    const bare = same(a, b);
    expect(bare.out).toContain('Nelly Never Forgets');
    expect(bare.out).toContain('faf --help');
    expect(bare.out).toContain('faf go');
    expect(existsSync(join(a, '.faf-dna'))).toBe(true);
  }, 60000);

  test('a project.faf that is there: it is updated from the repo', () => {
    const [a, b] = [project(), project()];
    for (const d of [a, b]) {
      run(d, ['init']);
      writeFileSync(join(d, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { express: '^4', pg: '^8' } }));
    }
    same(a, b);
  }, 60000);

  test('an unreadable project.faf: the same refusal, and the file is left alone', () => {
    const [a, b] = [project(), project()];
    for (const d of [a, b]) {writeFileSync(join(d, 'project.faf'), 'project: [\n');}
    const bare = run(a, []);
    const auto = run(b, ['auto']);
    expect(auto.status).not.toBe(0);
    expect(bare.status).toBe(auto.status);
    expect(bare.err).toBe(auto.err);
    expect(readFileSync(join(a, 'project.faf'), 'utf-8')).toBe('project: [\n');
  }, 60000);

  test('the home folder: refused, as faf auto refuses it', () => {
    const had = existsSync(join(homedir(), 'project.faf'));
    const home = project();
    const env = { ...process.env, NO_COLOR: '1', HOME: home, USERPROFILE: home };
    const go = (args: string[]) => spawnSync('bun', [CLI, ...args], { cwd: home, encoding: 'utf-8', env });
    const [bare, auto] = [go([]), go(['auto'])];
    expect(bare.status).toBe(auto.status);
    expect(bare.stderr).toBe(auto.stderr);
    expect(auto.status).not.toBe(0);
    expect(existsSync(join(home, 'project.faf'))).toBe(false);
    expect(existsSync(join(homedir(), 'project.faf'))).toBe(had);
  }, 60000);
});
