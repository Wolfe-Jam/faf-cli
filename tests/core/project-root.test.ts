/**
 * 🏁 WJTTC BRAKE — the golden rule: project.faf lives in the project's root
 * folder, beside README.md (between package.json and README.md in an npm
 * project). faf creates project.faf, .faf and project.fafm only in a project
 * root: a folder with README.md or a stack manifest. Never in home, /, a
 * folder of projects like ~/Projects, or any other folder, whether the folder
 * came from cwd or an explicit path. A file a developer placed elsewhere is
 * theirs: faf edits it, but never creates one there.
 */
import { describe, test, expect, afterAll } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { spawnSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { isProjectRoot, isRootOnlyFafName } from '../../src/core/project-root.js';
import { SafePathError, safeWriteFile } from '../../src/core/safe-write.js';
import { writeFaf } from '../../src/interop/faf.js';

const CLI = join(import.meta.dir, '../../src/cli.ts');
const run = (cwd: string, args: string[]) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1' } });

const made: string[] = [];
const mk = (tag: string): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), `faf-root-${tag}-`)));
  made.push(d);
  return d;
};
afterAll(() => { for (const d of made) {rmSync(d, { recursive: true, force: true });} });

const YAML = 'faf_version: "3.0"\nproject:\n  name: acme-orders\n';

describe('ENGINE: isProjectRoot — README.md or a stack manifest', () => {
  test('README.md in any case, or a manifest, makes a project root', () => {
    for (const name of ['README.md', 'readme.md', 'Readme.md', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle.kts', 'Gemfile', 'Package.swift', 'pubspec.yaml', 'Acme.csproj', 'Acme.sln', 'acme.gemspec']) {
      const d = mk('yes');
      writeFileSync(join(d, name), '');
      expect(isProjectRoot(d)).toBe(true);
    }
  });

  test('an empty folder, a folder of projects, a missing folder: not a project root', () => {
    expect(isProjectRoot(mk('empty'))).toBe(false);
    const projects = mk('projects');
    mkdirSync(join(projects, 'acme-orders'));
    writeFileSync(join(projects, 'acme-orders', 'README.md'), '# acme\n');
    expect(isProjectRoot(projects)).toBe(false);
    expect(isProjectRoot(join(projects, 'nowhere'))).toBe(false);
  });

  test('the root-only names: project.faf, .faf and project.fafm; a soul and a named .faf are not', () => {
    expect(['project.faf', '.faf', 'project.fafm'].map(isRootOnlyFafName)).toEqual([true, true, true]);
    expect(['soul.fafm', 'x.faf', 'CLAUDE.md'].map(isRootOnlyFafName)).toEqual([false, false, false]);
  });
});

describe('BRAKE: the writers refuse to create project.faf outside a project root', () => {
  test('safeWriteFile and writeFaf: SafePathError not-project-root, nothing written', () => {
    for (const name of ['project.faf', '.faf', 'project.fafm']) {
      const d = mk('bare');
      let err: unknown;
      try { safeWriteFile(join(d, name), YAML); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(SafePathError);
      expect((err as SafePathError).reason).toBe('not-project-root');
      expect((err as Error).message).toContain('beside README.md');
      expect(existsSync(join(d, name))).toBe(false);
    }
    const d = mk('bare-writefaf');
    expect(() => writeFaf(join(d, 'project.faf'), { project: { name: 'acme-orders' } })).toThrow('is not a project root');
    expect(existsSync(join(d, 'project.faf'))).toBe(false);
  });

  test('in a project root they write; an existing file elsewhere is the developer\'s and is edited', () => {
    const root = mk('root');
    writeFileSync(join(root, 'package.json'), '{"name":"acme-orders"}');
    safeWriteFile(join(root, 'project.faf'), YAML);
    expect(readFileSync(join(root, 'project.faf'), 'utf-8')).toBe(YAML);

    const elsewhere = mk('dev-placed');
    writeFileSync(join(elsewhere, 'project.faf'), YAML);
    safeWriteFile(join(elsewhere, 'project.faf'), `${YAML}# edited\n`);
    expect(readFileSync(join(elsewhere, 'project.faf'), 'utf-8')).toContain('# edited');
  });

  test('a soul and a .faf the developer names are written where they say', () => {
    const d = mk('named');
    safeWriteFile(join(d, 'soul.fafm'), 'facts: []\n');
    safeWriteFile(join(d, 'x.faf'), YAML);
    expect(existsSync(join(d, 'soul.fafm')) && existsSync(join(d, 'x.faf'))).toBe(true);
  });
});

describe('BRAKE: the commands refuse up front, with the cd line', () => {
  test('faf init in a folder with no README.md or manifest: exit 1, nothing written', () => {
    const d = mk('init-bare');
    const r = run(d, ['init']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('is not a project root');
    expect(r.stderr).toContain('beside README.md');
    expect(existsSync(join(d, 'project.faf'))).toBe(false);
    expect(existsSync(join(d, '.faf-dna'))).toBe(false);
  });

  test('faf auto in a folder of projects (~/Projects): exit 1, nothing written', () => {
    const projects = mk('auto-projects');
    mkdirSync(join(projects, 'acme-orders'));
    writeFileSync(join(projects, 'acme-orders', 'README.md'), '# acme\n');
    const r = run(projects, ['auto']);
    expect(r.status).toBe(1);
    expect(existsSync(join(projects, 'project.faf'))).toBe(false);
  });

  test('faf init --output ../project.faf into a folder that is not a project root: refused', () => {
    const parent = mk('init-out');
    const repo = join(parent, 'acme-orders');
    mkdirSync(repo);
    writeFileSync(join(repo, 'README.md'), '# acme\n');
    const r = run(repo, ['init', '--output', join(parent, 'project.faf')]);
    expect(r.status).toBe(1);
    expect(existsSync(join(parent, 'project.faf'))).toBe(false);
  });

  test('faf init in a project root still writes project.faf beside README.md', () => {
    const d = mk('init-root');
    writeFileSync(join(d, 'README.md'), '# acme-orders\n');
    expect(run(d, ['init']).status).toBe(0);
    expect(existsSync(join(d, 'project.faf'))).toBe(true);
  });

  test('faf conductor import into a folder that is not a project root: exit 1, nothing written', () => {
    const d = mk('cond-bare');
    writeFileSync(join(d, 'conductor.json'), JSON.stringify({ name: 'acme', language: 'Python' }));
    const r = run(d, ['conductor', 'import', join(d, 'conductor.json')]);
    expect(r.status).toBe(1);
    expect(existsSync(join(d, 'project.faf'))).toBe(false);
  });
});
