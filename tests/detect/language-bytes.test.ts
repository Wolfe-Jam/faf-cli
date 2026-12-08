/**
 * WJTTC — main_language from bytes of code (the twin check on the manifest).
 * Cases from the 38-repo parity run (2026-12-07); repo names are only the
 * shapes, the bytes are made up.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { languageBacked, languageBytes, languageCount, languageCountFrom, mainLanguageFromBytes, MIN_CODE_BYTES, type LanguageCount } from '../../src/detect/language-bytes.js';
import { authorFafFromRepo, serializeFaf } from '../../src/index.js';

const kb = (n: number): number => n * 1024;
const c = (bytes: Array<[string, number]>, notebooks = 0): LanguageCount => ({ bytes, notebooks, aside: [], partial: false });

describe('BRAKE: the manifest stands only when the bytes back it', () => {
  test('a Python manifest stays Python though Cython has most of the code', () => {
    const r = mainLanguageFromBytes(
      'Python',
      c([
        ['Cython', kb(700)],
        ['Python', kb(300)],
      ]),
    );
    expect(r.language).toBe('Python');
    expect(r.why).toBeNull();
  });

  test('a JVM hint names Java/Kotlin', () => {
    const r = languageBacked(
      'Kotlin',
      c([
        ['Go', kb(3000)],
        ['Java', kb(30)],
      ]),
    );
    expect(r.backed).toBe(false);
    expect(r.hint).toContain('Java/Kotlin is');
  });

  test('a stray manifest is overruled: build.zig in a Vim Script + C + Lua repo', () => {
    const r = mainLanguageFromBytes(
      'Zig',
      c([
        ['Vim Script', kb(900)],
        ['C', kb(700)],
        ['Lua', kb(500)],
        ['Zig', kb(5)],
      ]),
    );
    expect(r.language).toBe('Vim Script');
    expect(r.why).toContain('Zig manifest covers 0%');
  });

  test('a stray Gemfile in a TypeScript app', () => {
    expect(
      mainLanguageFromBytes(
        'Ruby',
        c([
          ['TypeScript', kb(5000)],
          ['Kotlin', kb(800)],
          ['Ruby', kb(20)],
        ]),
      ).language,
    ).toBe('TypeScript');
  });

  test('a manifest with a real share keeps the call (no why)', () => {
    expect(
      mainLanguageFromBytes(
        'Rust',
        c([
          ['Rust', kb(500)],
          ['Python', kb(400)],
        ]),
      ),
    ).toEqual({ language: 'Rust', why: null });
  });

  test('inside the JS family the bytes pick the member: Flow or JSDoc repos are JavaScript', () => {
    const r = mainLanguageFromBytes(
      'TypeScript',
      c([
        ['JavaScript', kb(3000)],
        ['Svelte', kb(300)],
        ['TypeScript', kb(200)],
      ]),
    );
    expect(r.language).toBe('JavaScript');
    expect(
      mainLanguageFromBytes(
        'TypeScript',
        c([
          ['TypeScript', kb(900)],
          ['JavaScript', kb(100)],
        ]),
      ).language,
    ).toBe('TypeScript');
  });

  test('no manifest: the most code, but only past MIN_CODE_BYTES (an awesome-list has none)', () => {
    expect(
      mainLanguageFromBytes(
        '',
        c([
          ['C', kb(9000)],
          ['Python', kb(50)],
        ]),
      ).language,
    ).toBe('C');
    expect(mainLanguageFromBytes('', c([['Shell', MIN_CODE_BYTES - 1]]))).toEqual({ language: '', why: null });
  });

  test('too little code to weigh: a new TS project with only a JS config keeps TypeScript', () => {
    expect(mainLanguageFromBytes('TypeScript', c([['JavaScript', 40]]))).toEqual({ language: 'TypeScript', why: null });
  });

  test('no code counted: the manifest as it was', () => {
    expect(mainLanguageFromBytes('Python', c([]))).toEqual({ language: 'Python', why: null });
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
  }, 30_000);

  test('a forge’s counts: markup and data out, every code language kept, notebooks apart', () => {
    expect(languageCountFrom({ HTML: 9e9, C: 900, Makefile: 50, Python: 100, Nix: 300, 'Jupyter Notebook': 7 })).toEqual({
      bytes: [
        ['C', 900],
        ['Nix', 300],
        ['Python', 100],
      ],
      notebooks: 7,
      aside: [],
      partial: false,
    });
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

describe('TYRE: repo shapes from the #326 review (each was wrong before the fix)', () => {
  let root = '';
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'faf-langshapes-'));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const repo = (name: string, files: Record<string, number | string>): string => {
    const dir = join(root, name);
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), typeof body === 'number' ? 'x'.repeat(body) : body);
    }
    return dir;
  };
  const tsPkg = JSON.stringify({ name: 'app', devDependencies: { typescript: '^5' } });
  const lang = (dir: string): string | undefined => authorFafFromRepo(dir).project?.main_language;

  test('Yarn Berry: a committed .yarn release and .pnp.cjs do not make a TS repo JavaScript', () => {
    expect(lang(repo('berry', { 'package.json': tsPkg, 'src/a.ts': kb(300), '.yarn/releases/yarn-4.cjs': kb(2500), '.pnp.cjs': kb(900) }))).toBe('TypeScript');
  });

  test('tsc output committed in lib/ (about the source size) stays TypeScript', () => {
    expect(lang(repo('action', { 'package.json': tsPkg, 'src/main.ts': kb(300), 'lib/main.js': kb(320) }))).toBe('TypeScript');
  });

  test('a local .wrangler bundle is not counted: same answer as fafHub', () => {
    expect(lang(repo('worker', { 'package.json': tsPkg, 'src/index.ts': kb(80), '.wrangler/tmp/bundle/index.js': kb(900) }))).toBe('TypeScript');
  });

  test('Jupyter-heavy: notebooks back the Python manifest against a shell script', () => {
    expect(lang(repo('notebooks', { 'requirements.txt': 'numpy\n', 'nb/a.ipynb': kb(3000), 'run.sh': kb(12) }))).toBe('Python');
  });

  test('test fixtures do not overrule the manifest (a Rust parser with JS fixtures)', () => {
    expect(lang(repo('parser', { 'Cargo.toml': '[package]\nname = "p"\n', 'src/lib.rs': kb(150), 'tests/fixtures/big.js': kb(1000) }))).toBe('Rust');
  });

  test('built docs are not counted (a Python package with a Sphinx _build)', () => {
    expect(lang(repo('sphinx', { 'pyproject.toml': '[project]\nname = "s"\n', 's/core.py': kb(50), 'docs/_build/html/_static/jquery.js': kb(300) }))).toBe(
      'Python',
    );
  });

  test('.h headers go with C++ when the repo’s C++ source outweighs its C', () => {
    const dir = repo('cpplib', { 'include/lib.h': kb(400), 'src/lib.cpp': kb(100) });
    expect(languageCount(dir).bytes[0]).toEqual(['C++', kb(500)]);
    const c = repo('clib', { 'include/lib.h': kb(40), 'src/lib.c': kb(100) });
    expect(languageCount(c).bytes[0]).toEqual(['C', kb(140)]);
  });

  test('Spring Boot: com/example is real source, a little JS does not make it JavaScript', () => {
    expect(
      lang(
        repo('spring', { 'pom.xml': '<project></project>', 'src/main/java/com/example/demo/App.java': kb(500), 'src/main/resources/static/js/app.js': kb(30) }),
      ),
    ).toBe('Java');
  });

  test('Go: build/ and env/ packages deeper than the root are counted', () => {
    expect(lang(repo('gobuild', { 'go.mod': 'module x\n', 'internal/build/builder.go': kb(300), 'internal/env/env.go': kb(100), 'tools/x.sh': kb(20) }))).toBe(
      'Go',
    );
  });

  test('Rust: code in a root examples/ is set aside but backs the manifest', () => {
    expect(lang(repo('rsex', { 'Cargo.toml': '[package]\nname = "r"\n', 'examples/demo.rs': kb(300), 'tool.py': kb(15) }))).toBe('Rust');
  });

  test('a root build/ of Go source backs go.mod against a script', () => {
    expect(lang(repo('gorootbuild', { 'go.mod': 'module y\n', 'build/builder.go': kb(300), 'run.sh': kb(20) }))).toBe('Go');
  });

  test('folder names match in any case: Docs/_static is set aside', () => {
    expect(lang(repo('docscase', { 'pyproject.toml': '[project]\nname = "d"\n', 'd/core.py': kb(50), 'Docs/_static/jquery.js': kb(300) }))).toBe('Python');
  });

  test('set-aside code never becomes the main language on its own', () => {
    const r = mainLanguageFromBytes('Python', { bytes: [['Python', kb(50)]], notebooks: 0, aside: [['JavaScript', kb(5000)]], partial: false });
    expect(r).toEqual({ language: 'Python', why: null });
  });

  test('forge counts: template languages are not code (Blade over PHP)', () => {
    expect(languageCountFrom({ Blade: 900_000, PHP: 600_000, EJS: 50 }).bytes).toEqual([['PHP', 600_000]]);
  });

  test('the JS/TS pick counts set-aside code: TS in examples/ stays TypeScript against a build script', () => {
    expect(lang(repo('tsex', { 'package.json': tsPkg, 'examples/a.ts': kb(400), 'scripts/build.js': kb(12) }))).toBe('TypeScript');
  });

  test('notebooks in a set-aside folder still back Python', () => {
    expect(lang(repo('nbex', { 'requirements.txt': 'numpy\n', 'examples/a.ipynb': kb(3000), 'run.sh': kb(12) }))).toBe('Python');
  });

  test('skipped names match exactly: Vendors/ and lib/Target/ are source', () => {
    expect(
      lang(repo('csvend', { 'App.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>', 'Vendors/VendorService.cs': kb(400), 'wwwroot/js/site.js': kb(40) })),
    ).toBe('C#');
    expect(languageCount(repo('llvmish', { 'lib/Target/X86.cpp': kb(900), 'tools/x.py': kb(60) })).bytes[0][0]).toBe('C++');
  });

  test('the reason is written for a language with # in its name (C#)', () => {
    const data = { project: { name: 'x', main_language: 'C#', type: 'library' }, _meta: { found: [], language: 'C# has the most code (90%)' } };
    expect(serializeFaf(data as never)).toContain('main_language: C#  # found: C# has the most code (90%)');
  });
});
