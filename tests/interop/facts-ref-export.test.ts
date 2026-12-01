/**
 * WJTTC PIT — factsRefFor is a root export.
 *
 * `faf export` passes factsRefFor(dir, fafPath) to every writer. faf-mcp and
 * claude-faf-mcp compose the writers through the package root and could not,
 * so a legacy `.faf` or a project.faf one folder up was stamped
 * `claim=project.faf`, naming a file that is not there.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import * as api from '../../src/index.js';
import { tempDirs } from '../helpers/temp-dirs.js';

const tempFolders = tempDirs();
afterAll(() => tempFolders.removeAll());
const FAF = 'faf_version: "3.0"\nproject:\n  name: ref-demo\n  main_language: TypeScript\n';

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

  test('passed to a root writer, it is the claim= the file carries', () => {
    const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-ref-writer-')));
    writeFileSync(join(dir, '.faf'), FAF);
    const fafPath = join(dir, '.faf');
    api.writeAgentsMd(dir, api.enrichFromRepo(dir, api.readFaf(fafPath)), api.factsRefFor(dir, fafPath));
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
    expect(agents).toContain('claim=.faf');
    expect(agents).not.toContain('claim=project.faf');
  });
});
