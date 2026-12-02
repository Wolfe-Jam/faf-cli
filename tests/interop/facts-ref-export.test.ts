/**
 * WJTTC PIT — factsRefFor is a root export.
 *
 * `faf export` passes factsRefFor(dir, fafPath) to every writer. faf-mcp and
 * claude-faf-mcp compose the writers through the package root and could not,
 * so a legacy `.faf` or a project.faf one folder up was stamped
 * `claim=project.faf`, naming a file that is not there.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import * as api from '../../src/index.js';
import { tempDirs } from '../helpers/temp-dirs.js';

const tempFolders = tempDirs();
afterAll(() => tempFolders.removeAll());
const posix = process.platform !== 'win32';
const FAF = 'faf_version: "3.0"\nproject:\n  name: ref-demo\n  main_language: TypeScript\n';

// Every root writer, end to end: the claim= stamp each file carries is the
// path factsRefFor returns, for a legacy .faf and for a project.faf one up.
const WRITERS: Array<[string, (dir: string, fafPath: string, ref: string) => void]> = [
  ['AGENTS.md', (d, f, r) => api.writeAgentsMd(d, api.enrichFromRepo(d, api.readFaf(f)), r)],
  ['GEMINI.md', (d, f, r) => api.writeGeminiMd(d, api.enrichFromRepo(d, api.readFaf(f)), r)],
  ['.cursorrules', (d, f, r) => api.writeCursorrules(d, api.readFaf(f), r)],
  ['.github/copilot-instructions.md', (d, f, r) => api.writeCopilotInstructions(d, api.readFaf(f), r)],
];

describe('PIT: factsRefFor is a root export', () => {
  test('a legacy .faf beside the files is named .faf', () => {
    const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-legacy-')));
    writeFileSync(join(dir, '.faf'), FAF);
    expect(api.factsRefFor(dir, join(dir, '.faf'))).toBe('.faf');
  });

  test('a project.faf one folder up is named ../project.faf', () => {
    const root = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-parent-')));
    const pkg = join(root, 'pkg');
    mkdirSync(pkg);
    writeFileSync(join(root, 'project.faf'), FAF);
    expect(api.factsRefFor(pkg, join(root, 'project.faf'))).toBe('../project.faf');
  });


  for (const [file, write] of WRITERS) {
    test(`${file}: a legacy .faf is stamped claim=.faf`, () => {
      const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-legacy-w-')));
      writeFileSync(join(dir, '.faf'), FAF);
      const fafPath = join(dir, '.faf');
      write(dir, fafPath, api.factsRefFor(dir, fafPath));
      const text = readFileSync(join(dir, file), 'utf-8');
      expect(text).toContain('claim=.faf');
      expect(text).not.toContain('claim=project.faf');
    });

    test(`${file}: a project.faf one folder up is stamped claim=../project.faf`, () => {
      const root = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-parent-w-')));
      const pkg = join(root, 'pkg');
      mkdirSync(pkg);
      writeFileSync(join(root, 'project.faf'), FAF);
      const fafPath = join(root, 'project.faf');
      write(pkg, fafPath, api.factsRefFor(pkg, fafPath));
      expect(readFileSync(join(pkg, file), 'utf-8')).toContain('claim=../project.faf');
    });
  }
});

// #296: a project.faf that is a link inside the project is named as found
// (`project.faf`), not by its target's file name (`base.faf`, which is not in
// the folder). A folder reached through a link still resolves, as before.
describe('PIT: a symlinked project.faf keeps its own name (#296)', () => {
  for (const [file, write] of WRITERS) {
    test.skipIf(!posix)(`${file}: project.faf → conf/base.faf is stamped claim=project.faf`, () => {
      const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-link-')));
      mkdirSync(join(dir, 'conf'));
      writeFileSync(join(dir, 'conf', 'base.faf'), FAF);
      symlinkSync(join('conf', 'base.faf'), join(dir, 'project.faf'));
      const fafPath = api.findFafFile(dir);
      expect(fafPath).toBe(join(dir, 'project.faf'));
      const ref = api.factsRefFor(dir, fafPath!);
      expect(ref).toBe('project.faf');
      write(dir, fafPath!, ref);
      const text = readFileSync(join(dir, file), 'utf-8');
      expect(text).toContain('claim=project.faf');
      expect(text).not.toContain('base.faf');
    });
  }

  test.skipIf(!posix)('a folder reached through a link still resolves: its subfolder names ../project.faf', () => {
    const real = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-realdir-')));
    writeFileSync(join(real, 'project.faf'), FAF);
    mkdirSync(join(real, 'pkg'));
    const linked = join(realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-linkdir-'))), 'proj');
    symlinkSync(real, linked);
    // The facts file is reached through the linked folder, the write folder
    // through the real one: only a resolved folder sees pkg as inside.
    expect(api.factsRefFor(join(real, 'pkg'), join(linked, 'project.faf'))).toBe('../project.faf');
    expect(api.factsRefFor(linked, join(linked, 'project.faf'))).toBe('project.faf');
  });
});
