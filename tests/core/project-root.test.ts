/**
 * 🏁 WJTTC BRAKE — the golden rule: project.faf goes in the repo's root folder
 * (beside README.md in most repos, between package.json and README.md in an
 * npm project). faf creates project.faf, .faf and project.fafm only there:
 *   - in a git repo, its top-level folder, never a folder inside it;
 *   - in a folder that is not a git repo yet, that folder, unless it is home,
 *     / or a folder of projects (~/Projects).
 * A file a developer placed elsewhere is theirs: faf edits it, but never
 * creates one there. README.md is a guide, not the test.
 */
import { describe, test, expect, afterAll } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { spawnSync } from 'child_process';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { gitTopLevel, isProjectRoot, isRootOnlyFafName, projectRootProblem } from '../../src/core/project-root.js';
import { SafePathError, safeWriteFile } from '../../src/core/safe-write.js';
import { writeFaf } from '../../src/interop/faf.js';
import { shellQuote } from '../../src/core/cwd-guard.js';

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

/** A git repo (a .git folder is all faf looks for) with a src/ inside. */
const repo = (tag: string): string => {
  const d = mk(tag);
  mkdirSync(join(d, '.git'));
  mkdirSync(join(d, 'src'));
  return d;
};

/** A folder of projects: subfolders with their own README.md or .git. */
const projects = (tag: string): string => {
  const d = mk(tag);
  mkdirSync(join(d, 'acme-orders'));
  writeFileSync(join(d, 'acme-orders', 'README.md'), '# acme\n');
  mkdirSync(join(d, 'acme-web', '.git'), { recursive: true });
  return d;
};

const YAML = 'faf_version: "3.0"\nproject:\n  name: acme-orders\n';

describe('ENGINE: the repo root — git top-level, or a folder that is not a folder of projects', () => {
  test('a git repo: its top-level folder is the root, a folder inside it is not', () => {
    const d = repo('git');
    expect(gitTopLevel(join(d, 'src'))).toBe(d);
    expect(isProjectRoot(d)).toBe(true);
    expect(isProjectRoot(join(d, 'src'))).toBe(false);
    expect(projectRootProblem(join(d, 'src'))).toContain(`is inside the git repo ${d}`);
  });

  test('a package inside a repo, with its own manifest, is a root (a published npm package, a crate)', () => {
    const d = repo('pkg');
    mkdirSync(join(d, 'npm'));
    writeFileSync(join(d, 'npm', 'package.json'), '{"name":"acme-tokens"}');
    expect(isProjectRoot(join(d, 'npm'))).toBe(true);
    mkdirSync(join(d, 'static', '.well-known'), { recursive: true });
    expect(isProjectRoot(join(d, 'static', '.well-known'))).toBe(false);
  });

  test('not a git repo yet: the folder itself, even empty; README.md is not needed', () => {
    expect(isProjectRoot(mk('empty'))).toBe(true);
  });

  test('home and a folder of projects: not a root', () => {
    expect(projectRootProblem(homedir())).toContain('is your home folder');
    expect(projectRootProblem(projects('projects'))).toContain('holds projects (acme-orders, acme-web)');
  });

  test('a folder of projects with its own README.md is a project (a monorepo root)', () => {
    const d = projects('mono');
    writeFileSync(join(d, 'README.md'), '# monorepo\n');
    expect(isProjectRoot(d)).toBe(true);
  });

  test('the root-only names, in any case: project.faf, .faf, project.fafm; a soul and a named .faf are not', () => {
    expect(['project.faf', '.faf', 'project.fafm', 'Project.faf', '.FAF', 'PROJECT.FAFM'].map(isRootOnlyFafName)).toEqual([true, true, true, true, true, true]);
    expect(['soul.fafm', 'x.faf', 'CLAUDE.md'].map(isRootOnlyFafName)).toEqual([false, false, false]);
  });
});

describe('BRAKE: the writers refuse to create project.faf outside the repo root', () => {
  test('safeWriteFile and writeFaf in a repo subfolder: SafePathError not-project-root, nothing written', () => {
    const d = repo('w-sub');
    for (const name of ['project.faf', '.faf', 'project.fafm', 'Project.faf']) {
      let err: unknown;
      try { safeWriteFile(join(d, 'src', name), YAML); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(SafePathError);
      expect((err as SafePathError).reason).toBe('not-project-root');
      expect((err as Error).message).toContain("goes in the repo's root folder");
      expect(existsSync(join(d, 'src', name))).toBe(false);
    }
    expect(() => writeFaf(join(d, 'src', 'project.faf'), { project: { name: 'acme-orders' } })).toThrow('is inside the git repo');
  });

  test('in a folder of projects: refused', () => {
    const d = projects('w-projects');
    expect(() => safeWriteFile(join(d, 'project.faf'), YAML)).toThrow('holds projects');
    expect(existsSync(join(d, 'project.faf'))).toBe(false);
  });

  test('in the repo root they write; an existing file elsewhere is the developer\'s and is edited', () => {
    const d = repo('w-root');
    safeWriteFile(join(d, 'project.faf'), YAML);
    expect(readFileSync(join(d, 'project.faf'), 'utf-8')).toBe(YAML);

    writeFileSync(join(d, 'src', 'project.faf'), YAML);
    safeWriteFile(join(d, 'src', 'project.faf'), `${YAML}# edited\n`);
    expect(readFileSync(join(d, 'src', 'project.faf'), 'utf-8')).toContain('# edited');
  });

  test('a soul and a .faf the developer names are written where they say', () => {
    const d = repo('w-named');
    safeWriteFile(join(d, 'src', 'soul.fafm'), 'facts: []\n');
    safeWriteFile(join(d, 'src', 'x.faf'), YAML);
    expect(existsSync(join(d, 'src', 'soul.fafm')) && existsSync(join(d, 'src', 'x.faf'))).toBe(true);
  });
});

describe('BRAKE: the commands refuse up front, with the cd line', () => {
  test('faf init in a repo subfolder: exit 1, names the root, nothing written', () => {
    const d = repo('init-sub');
    const r = run(join(d, 'src'), ['init']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`goes in the repo's root folder: ${d}`);
    expect(r.stderr).toContain("cd into the repo's root folder");
    expect(existsSync(join(d, 'src', 'project.faf'))).toBe(false);
    expect(existsSync(join(d, 'src', '.faf-dna'))).toBe(false);
  });

  test('the cd line names the root faf found, not a placeholder (#335)', () => {
    const d = repo('init-cd');
    const r = run(join(d, 'src'), ['init']);
    expect(r.stderr).toContain(`    cd ${d}\n`);
    expect(r.stderr).not.toContain('/path/to/your-project');
  });

  test('a root with a space in it is quoted for the shell (#335)', () => {
    const d = join(mk('init-space'), 'acme web');
    mkdirSync(join(d, '.git'), { recursive: true });
    mkdirSync(join(d, 'src'));
    const r = run(join(d, 'src'), ['init']);
    expect(r.stderr).toContain(`    cd ${shellQuote(d)}\n`);
    expect(shellQuote(d)).not.toBe(d);
  });

  test('faf auto in a folder of projects (~/Projects): exit 1, nothing written', () => {
    const d = projects('auto-projects');
    const r = run(d, ['auto']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('holds projects');
    expect(existsSync(join(d, 'project.faf'))).toBe(false);
  });

  test('a folder of projects: cd into one of them, by its full path (#335)', () => {
    const d = projects('init-projects-cd');
    const r = run(d, ['init']);
    expect(r.stderr).toContain('cd into one of the projects');
    expect(r.stderr).toContain(`    cd ${join(d, 'acme-orders')}\n`);
    expect(r.stderr).not.toContain("the repo's root folder, then");
  });

  test('--output outside the cwd: the cd line works from where the command ran (#335)', () => {
    const d = projects('init-out-up');
    const r = run(join(d, 'acme-orders'), ['init', '--output', '../project.faf']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`    cd ${join(d, 'acme-orders')}\n`);
    expect(existsSync(join(d, 'project.faf'))).toBe(false);
  });

  test('a project named "-" is never read as a cd option (#335)', () => {
    const d = mk('init-dash');
    mkdirSync(join(d, '-'));
    writeFileSync(join(d, '-', 'README.md'), '# dash\n');
    const r = run(d, ['init']);
    expect(r.stderr).toContain(`    cd ${join(d, '-')}\n`);
    expect(r.stderr).not.toContain('    cd -\n');
  });

  test('a hidden project folder is passed over for a visible one (#335)', () => {
    const d = projects('init-hidden');
    mkdirSync(join(d, '.cache'));
    writeFileSync(join(d, '.cache', 'README.md'), '# cache\n');
    const r = run(d, ['init']);
    expect(r.stderr).toContain(`    cd ${join(d, 'acme-orders')}\n`);
  });

  test('a quote in the path, on each shell (#335)', () => {
    expect(shellQuote("/work/it's here", 'linux')).toBe("'/work/it'\\''s here'");
    expect(shellQuote('/work/acme-web', 'darwin')).toBe('/work/acme-web');
    expect(shellQuote('C:\\work\\acme-web', 'win32')).toBe('C:\\work\\acme-web');
    expect(shellQuote("C:\\work\\it's here", 'win32')).toBe("\"C:\\work\\it's here\"");
    const d = join(mk('init-quote'), "it's");
    mkdirSync(join(d, '.git'), { recursive: true });
    mkdirSync(join(d, 'src'));
    expect(run(join(d, 'src'), ['init']).stderr).toContain(`    cd ${shellQuote(d)}\n`);
  });

  test('faf init --output into a repo subfolder: refused', () => {
    const d = repo('init-out');
    const r = run(d, ['init', '--output', join(d, 'src', 'project.faf')]);
    expect(r.status).toBe(1);
    expect(existsSync(join(d, 'src', 'project.faf'))).toBe(false);
  });

  test('faf init in a repo root, and in a new folder before git init, writes project.faf', () => {
    const d = repo('init-root');
    expect(run(d, ['init']).status).toBe(0);
    expect(existsSync(join(d, 'project.faf'))).toBe(true);
    const fresh = mk('init-fresh');
    expect(run(fresh, ['init']).status).toBe(0);
    expect(existsSync(join(fresh, 'project.faf'))).toBe(true);
  });

  test('faf conductor import in a repo subfolder: exit 1, nothing written', () => {
    const d = repo('cond-sub');
    writeFileSync(join(d, 'src', 'conductor.json'), JSON.stringify({ name: 'acme', language: 'Python' }));
    const r = run(join(d, 'src'), ['conductor', 'import', join(d, 'src', 'conductor.json')]);
    expect(r.status).toBe(1);
    expect(existsSync(join(d, 'src', 'project.faf'))).toBe(false);
  });
});
