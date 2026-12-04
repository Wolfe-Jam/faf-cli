import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  renderProjectHtml,
  generateProjectHtml,
  writeProjectHtml,
  hasProjectHtmlMark,
} from '../../src/interop/projecthtml.js';
import { execFileSync } from 'child_process';
import { realpathSync, writeFileSync } from 'fs';
import type { FafData, ScoreResult } from '../../src/core/types.js';

describe('ENGINE: interop/projecthtml', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = join(tmpdir(), `faf-test-html-${Date.now()}`);
    mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  const data: FafData = {
    faf_version: '3.0',
    project: {
      name: 'demo-project',
      goal: 'A demo for the visual render',
      main_language: 'TypeScript',
      type: 'cli',
    },
    stack: { runtime: 'Bun', frontend: 'slotignored', backend: 'Node.js' },
    human_context: {
      who: 'developers',
      what: 'a thing',
      why: 'a reason',
      where: 'npm',
      when: '2026',
      how: 'bunx',
    },
  };

  const result: ScoreResult = {
    score: 87,
    tier: { name: 'BRONZE', threshold: 85, indicator: '◇ BRONZE' },
    populated: 14,
    empty: 2,
    ignored: 1,
    active: 16,
    total: 17,
    slots: {},
  };

  test('renders project name, score, and canonical tier glyph', () => {
    const html = renderProjectHtml(data, result);
    expect(html).toContain('demo-project');
    expect(html).toContain('87%');
    expect(html).toContain('◇'); // BRONZE canonical glyph
    expect(html).toContain('BRONZE');
    expect(html).toContain("The 6 W's");
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
  });

  test('is deterministic — no timestamps, same input → identical output', () => {
    expect(renderProjectHtml(data, result)).toBe(
      renderProjectHtml(data, result),
    );
  });

  test('HTML-escapes hostile .faf content (no injection)', () => {
    const hostile: FafData = {
      ...data,
      project: { ...data.project, name: '<script>alert(1)</script>' },
    };
    const html = renderProjectHtml(hostile, result);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('zero external dependencies — fully self-contained', () => {
    const html = renderProjectHtml(data, result);
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain('@import');
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/<link[^>]+stylesheet/);
  });

  test('inherited (About Repo) score renders without a raw percentage', () => {
    const inherited: ScoreResult = {
      ...result,
      inherited: true,
      represents: 'Wolfe-Jam/private-src',
    };
    const html = renderProjectHtml(data, inherited);
    expect(html).toContain('inherited from Wolfe-Jam/private-src');
  });

  test('names the facts file (HTML-escaped); an absolute path gives only its file name (#300)', () => {
    const html = renderProjectHtml(data, result, '/repo/project.faf');
    expect(html).toContain('Rendered on-demand from your current');
    expect(html).toContain('current <strong>project.faf</strong>');
    expect(html).not.toContain('/repo/');
    const evil = renderProjectHtml(data, result, 'x/<b>p</b>.faf');
    expect(evil).not.toContain('<b>p</b>');
    expect(evil).toContain('&lt;b&gt;');
  });

  test('Trophy shows the awarded affirmation; sub-Trophy shows the diagnostic', () => {
    const trophy: ScoreResult = {
      ...result,
      score: 100,
      tier: { name: 'TROPHY', threshold: 100, indicator: '✪ TROPHY' },
    };
    const t = renderProjectHtml(data, trophy, '/x/project.faf');
    expect(t).toContain('✅ All Required slots filled.');
    expect(t).toContain('100% Trophy ✪ Awarded');
    expect(t).toContain('class="awd-win"');
    expect(t).not.toContain('slots populated ·');

    const bronze = renderProjectHtml(data, result, '/x/project.faf');
    expect(bronze).toContain('slots populated');
    expect(bronze).not.toContain('Awarded');

    // About-repo inherited 100 displays, does not earn — no "Awarded".
    const inherited: ScoreResult = {
      ...trophy,
      inherited: true,
      represents: 'Wolfe-Jam/src',
    };
    expect(renderProjectHtml(data, inherited, '/x/project.faf')).not.toContain(
      'Awarded',
    );
  });

  test('writeProjectHtml emits project.html at the given dir', () => {
    writeProjectHtml(testDir, data, result);
    const out = join(testDir, 'project.html');
    expect(existsSync(out)).toBe(true);
    expect(readFileSync(out, 'utf-8')).toContain('demo-project');
  });

  test('generateProjectHtml is a deprecated alias for renderProjectHtml', () => {
    expect(generateProjectHtml(data, result)).toBe(renderProjectHtml(data, result));
  });
});

// #300: the page names the facts file the way every other file faf writes
// does (factsRefFor), and never this machine's path.
describe('PIT: project.html names the facts file as found (#300)', () => {
  const CLI = join(import.meta.dir, '..', '..', 'src', 'cli.ts');
  const FAF = 'faf_version: "3.0"\nproject:\n  name: legacy-demo\n';

  test('a legacy .faf: title, eyebrow, description and footer say .faf; no folder path', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'faf-html-legacy-')));
    try {
      writeFileSync(join(dir, '.faf'), FAF);
      execFileSync(process.execPath, [CLI, 'export', '--html'], { cwd: dir, stdio: 'ignore' });
      const html = readFileSync(join(dir, 'project.html'), 'utf-8');
      expect(html).toContain('<title>legacy-demo — .faf</title>');
      expect(html).toContain('<div class="eyebrow">.faf · visual render</div>');
      expect(html).toContain('content="Visual render of .faf.');
      expect(html).toContain('current <strong>.faf</strong>');
      expect(html).not.toContain('project.faf');
      expect(html).not.toContain(dir);
      expect(hasProjectHtmlMark(new TextEncoder().encode(html))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a project.faf one folder up: faf show in a subfolder names ../project.faf', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'faf-html-parent-')));
    try {
      writeFileSync(join(root, 'project.faf'), FAF);
      mkdirSync(join(root, 'pkg'));
      // CI set: `faf show` opens a browser otherwise, on a folder the finally block deletes.
      execFileSync(process.execPath, [CLI, 'show'], { cwd: join(root, 'pkg'), stdio: 'ignore', env: { ...process.env, CI: '1' } });
      const html = readFileSync(join(root, 'pkg', 'project.html'), 'utf-8');
      expect(html).toContain('current <strong>../project.faf</strong>');
      expect(html).not.toContain(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a page from before 7.13 (no render hash, absolute footer) is faf\'s: faf export updates it, exit 0', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'faf-html-pre713-')));
    try {
      writeFileSync(join(dir, 'project.faf'), FAF);
      execFileSync(process.execPath, [CLI, 'export', '--html'], { cwd: dir, stdio: 'ignore' });
      // The page an older release wrote: project.faf in the head, this folder's
      // absolute path in the footer, and no faf-render line (before 7.13).
      const now = readFileSync(join(dir, 'project.html'), 'utf-8');
      const old = now
        .split('\n')
        .filter((l) => !l.startsWith('<meta name="faf-render"'))
        .join('\n')
        .replace('current <strong>project.faf</strong>', `current <strong>${join(dir, 'project.faf')}</strong>`);
      writeFileSync(join(dir, 'project.html'), old);
      execFileSync(process.execPath, [CLI, 'export', '--html'], { cwd: dir, stdio: 'ignore' }); // throws on a non-zero exit
      const after = readFileSync(join(dir, 'project.html'), 'utf-8');
      expect(after).toBe(now);
      expect(after).not.toContain(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a page from before 7.13 with a number in its facts (printed 2026.1 then) is still faf\'s, and now reads 2026.10 (#303)', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'faf-html-pre713-num-')));
    try {
      writeFileSync(join(dir, 'project.faf'), 'faf_version: "3.0"\nproject:\n  name: legacy-num\n  goal: 2026.10\n');
      execFileSync(process.execPath, [CLI, 'export', '--html'], { cwd: dir, stdio: 'ignore' });
      const now = readFileSync(join(dir, 'project.html'), 'utf-8');
      expect(now).toContain('2026.10');
      // What an older release wrote: the parsed number, no render hash, absolute footer.
      const old = now
        .split('\n')
        .filter((l) => !l.startsWith('<meta name="faf-render"'))
        .join('\n')
        .replaceAll('2026.10', '2026.1')
        .replace('current <strong>project.faf</strong>', `current <strong>${join(dir, 'project.faf')}</strong>`);
      writeFileSync(join(dir, 'project.html'), old);
      execFileSync(process.execPath, [CLI, 'export', '--html'], { cwd: dir, stdio: 'ignore' }); // throws on a non-zero exit
      expect(readFileSync(join(dir, 'project.html'), 'utf-8')).toBe(now);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the library renderer keeps an absolute path off the page: only the file name', () => {
    const html = renderProjectHtml({ project: { name: 'p' } } as FafData, { score: 0, tier: { name: 'WHITE' } } as unknown as ScoreResult, '/home/someone/work/repo/.faf');
    expect(html).not.toContain('/home/someone');
    expect(html).toContain('<title>p — .faf</title>');
  });

  test('a page from before still carries faf\'s mark, so faf may replace it', () => {
    const old = '<head>\n<meta name="description" content="Visual render of project.faf. Authored by faf — humans like visuals, we gave them one.">\n</head>';
    expect(hasProjectHtmlMark(new TextEncoder().encode(old))).toBe(true);
    const hand = '<meta name="description" content="Visual render of our roadmap, drawn by fafnir">';
    expect(hasProjectHtmlMark(new TextEncoder().encode(hand))).toBe(false);
  });
});

