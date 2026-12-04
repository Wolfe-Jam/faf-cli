/**
 * WJTTC PIT — every number in every context file reads as written (#303).
 *
 * 8.13.x put the file's text back for the six W's only: an unquoted
 * `goal: 2026.10`, `version: 2026.10` or `hosting: 22.10` still came out as
 * `2026.1` / `v2026.1` / `22.1`. The renderers now print from the as-written
 * view, so every fact reads as the person wrote it.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { readFileSync, realpathSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import * as api from '../../src/index.js';
import { tempDirs } from '../helpers/temp-dirs.js';

const tempFolders = tempDirs();
afterAll(() => tempFolders.removeAll());

const FAF = [
  'faf_version: "3.0"',
  'project:',
  '  name: numbers',
  '  goal: 2026.10',
  '  version: 2026.10',
  '  main_language: TypeScript',
  'stack:',
  '  hosting: 22.10',
  'human_context:',
  '  who: developers',
  '  when: 2026.10',
  '',
].join('\n');

function read(): ReturnType<typeof api.readFaf> {
  const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-num-')));
  writeFileSync(join(dir, 'project.faf'), FAF);
  return api.readFaf(join(dir, 'project.faf'));
}

/** `2026.1` not followed by another digit: the number that lost its zero. */
const LOST = /2026\.1(?!\d)|22\.1(?!\d)/;

describe('PIT: numbers as written in every context file (#303)', () => {
  const renders: Array<[string, (d: ReturnType<typeof api.readFaf>) => string]> = [
    ['AGENTS.md', (d) => api.renderAgentsMd(d)],
    ['CLAUDE.md', (d) => api.renderClaudeMd(d)],
    ['GEMINI.md', (d) => api.renderGeminiMd(d)],
    ['.cursorrules', (d) => api.renderCursorrules(d)],
    ['copilot-instructions.md', (d) => api.renderCopilotInstructions(d)],
  ];
  for (const [file, render] of renders) {
    test(`${file}: no number loses its written form`, () => {
      const out = render(read());
      expect(out).toContain('2026.10');
      expect(out).not.toMatch(LOST);
    });
  }

  test('the goal, the version and a stack value each read as written where they are printed', () => {
    const d = read();
    expect(api.renderAgentsMd(d)).toContain('v2026.10'); // the version on the facts line
    expect(api.renderClaudeMd(d)).toContain('22.10'); // stack.hosting
    expect(api.renderGeminiMd(d)).toContain('Goal: 2026.10');
    expect(api.fafMetaTag(d)).toContain('| 2026.10 -->'); // the goal in the header line
  });

  test('a fact that was a number is printed, not left out (GEMINI.md, .cursorrules, Copilot)', () => {
    const d = read();
    expect(api.renderGeminiMd(d)).toContain('- Hosting: 22.10');
    expect(api.renderCursorrules(d)).toContain('# Hosting: 22.10');
    const cop = api.renderCopilotInstructions(d);
    expect(cop).toContain('2026.10'); // the goal paragraph
    expect(cop).toContain('**Hosting:** 22.10');
  });

  test('CLAUDE.md prints 0 and .nan as written, where a truthiness check used to skip them', () => {
    const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-num-')));
    writeFileSync(join(dir, 'project.faf'), 'faf_version: "3.0"\nproject:\n  name: zeros\nstack:\n  runtime: 0\n  database: .nan\n');
    const out = api.renderClaudeMd(api.readFaf(join(dir, 'project.faf')));
    expect(out).toContain('**Runtime:** 0');
    expect(out).toContain('**Database:** .nan');
  });

  test('AGENTS.md prints a numeric command as written', () => {
    const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-num-')));
    writeFileSync(join(dir, 'project.faf'), 'faf_version: "3.0"\nproject:\n  name: cmds\ncommands:\n  build: 1.10\n');
    api.writeAgentsMd(dir, api.readFaf(join(dir, 'project.faf')));
    const out = readFileSync(join(dir, 'AGENTS.md'), 'utf-8');
    expect(out).toContain('1.10');
    expect(out).not.toMatch(/(?<![\d.])1\.1(?!\d)/);
  });

  test('project.html: every number as written', () => {
    const html = api.renderProjectHtml(read(), { score: 0, tier: { name: 'RED' } } as never);
    expect(html).toContain('2026.10');
    expect(html).toContain('22.10');
    expect(html).not.toMatch(LOST);
  });

  test('project.html prints 0 and .nan as written, where a truthiness check used to skip them', () => {
    const dir = realpathSync(tempFolders.mkdtemp(join(tmpdir(), 'faf-num-')));
    writeFileSync(join(dir, 'project.faf'), 'faf_version: "3.0"\nproject:\n  name: zeros\nstack:\n  runtime: 0\n  database: .nan\n');
    const html = api.renderProjectHtml(api.readFaf(join(dir, 'project.faf')), { score: 0, tier: { name: 'RED' } } as never);
    expect(html).toMatch(/runtime<\/div><div class="v">0</);
    expect(html).toMatch(/database<\/div><div class="v">\.nan</);
  });

  test('data not read from a file renders as before (no source, no change)', () => {
    const d = { project: { name: 'n', goal: 2026.1 } } as unknown as ReturnType<typeof api.readFaf>;
    expect(api.fafMetaTag(d)).toContain('| 2026.1 -->');
  });
});
