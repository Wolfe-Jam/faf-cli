/**
 * WJTTC — main_language from bytes of code (the twin check on the manifest).
 * Cases from the 38-repo parity run (2026-12-07); repo names are only the
 * shapes, the bytes are made up.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { languageBytes, languageBytesFrom, mainLanguageFromBytes, MIN_CODE_BYTES } from '../../src/detect/language-bytes.js';
import { authorFafFromRepo, serializeFaf } from '../../src/index.js';

const kb = (n: number): number => n * 1024;

describe('BRAKE: the manifest stands only when the bytes back it', () => {
  test('a stray manifest is overruled: build.zig in a Vim Script + C + Lua repo', () => {
    const r = mainLanguageFromBytes('Zig', [
      ['Vim Script', kb(900)],
      ['C', kb(700)],
      ['Lua', kb(500)],
      ['Zig', kb(5)],
    ]);
    expect(r.language).toBe('Vim Script');
    expect(r.why).toContain('Zig manifest covers 0%');
  });

  test('a stray Gemfile in a TypeScript app', () => {
    expect(
      mainLanguageFromBytes('Ruby', [
        ['TypeScript', kb(5000)],
        ['Kotlin', kb(800)],
        ['Ruby', kb(20)],
      ]).language,
    ).toBe('TypeScript');
  });

  test('a manifest with a real share keeps the call (no why)', () => {
    expect(
      mainLanguageFromBytes('Rust', [
        ['Rust', kb(500)],
        ['Python', kb(400)],
      ]),
    ).toEqual({ language: 'Rust', why: null });
  });

  test('inside the JS family the bytes pick the member: Flow or JSDoc repos are JavaScript', () => {
    const r = mainLanguageFromBytes('TypeScript', [
      ['JavaScript', kb(3000)],
      ['Svelte', kb(300)],
      ['TypeScript', kb(200)],
    ]);
    expect(r.language).toBe('JavaScript');
    expect(
      mainLanguageFromBytes('TypeScript', [
        ['TypeScript', kb(900)],
        ['JavaScript', kb(100)],
      ]).language,
    ).toBe('TypeScript');
  });

  test('no manifest: the most code, but only past MIN_CODE_BYTES (an awesome-list has none)', () => {
    expect(
      mainLanguageFromBytes('', [
        ['C', kb(9000)],
        ['Python', kb(50)],
      ]).language,
    ).toBe('C');
    expect(mainLanguageFromBytes('', [['Shell', MIN_CODE_BYTES - 1]])).toEqual({ language: '', why: null });
  });

  test('too little code to weigh: a new TS project with only a JS config keeps TypeScript', () => {
    expect(mainLanguageFromBytes('TypeScript', [['JavaScript', 40]])).toEqual({ language: 'TypeScript', why: null });
  });

  test('no code counted: the manifest as it was', () => {
    expect(mainLanguageFromBytes('Python', [])).toEqual({ language: 'Python', why: null });
  });
});

describe('ENGINE: languageBytes counts the repo’s own code', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'faf-langbytes-'));
    const put = (rel: string, bytes: number): void => {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), 'x'.repeat(bytes));
    };
    put('src/main.go', 5000);
    put('src/util.go', 3000);
    put('scripts/a.py', 2000);
    put('README.md', 90000); // docs: not code
    put('site/index.html', 50000); // markup: not code
    put('node_modules/x/index.js', 90000); // installed
    put('vendor/lib.c', 90000); // vendored
    put('web/app.min.js', 90000); // minified
    put('types/index.d.ts', 90000); // declarations
    symlinkSync(join(dir, 'vendor/lib.c'), join(dir, 'src/linked.c')); // a link: not followed
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('code only, largest first; installed, vendored, minified, declarations, docs and links left out', () => {
    expect(languageBytes(dir)).toEqual([
      ['Go', 8000],
      ['Python', 2000],
    ]);
  });

  test('a forge’s counts: code languages only, largest first', () => {
    expect(languageBytesFrom({ HTML: 9e9, C: 900, Makefile: 50, Python: 100 })).toEqual([
      ['C', 900],
      ['Python', 100],
    ]);
  });
});

describe('AERO: authorFafFromRepo and the written file', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'faf-langrepo-'));
    writeFileSync(join(dir, 'pyproject.toml'), '[project]\nname = "kern"\n'); // a stray: tooling for a C repo
    mkdirSync(join(dir, 'kernel'));
    writeFileSync(join(dir, 'kernel', 'sched.c'), 'int x;\n'.repeat(4000));
    writeFileSync(join(dir, 'tool.py'), 'x = 1\n'.repeat(10));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('the bytes overrule a stray pyproject, and the written file says why', () => {
    const data = authorFafFromRepo(dir);
    expect(data.project?.main_language).toBe('C');
    expect(serializeFaf(data)).toMatch(/main_language: C {2}# found: C has the most code \(\d+%\); the Python manifest covers \d+% of it/);
  });

  test('a forge’s counts replace the folder’s (an archive read in part)', () => {
    const data = authorFafFromRepo(dir, { languages: { Python: 9000, C: 100 } });
    expect(data.project?.main_language).toBe('Python');
    expect(serializeFaf(data)).not.toContain('# found: C');
  });
});
