/**
 * WJTTC — the twin rule for project types: a manifest or build file sets the
 * type only when the repo's code backs its language. Shapes from the 38-repo
 * parity run (neovim's build.zig, expo's Gemfile); bytes are made up.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { detectProjectTypeWithRationale } from '../../src/detect/scanner.js';

const kb = (n: number): number => n * 1024;
let root = '';
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-twin-'));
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

describe('BRAKE: a stray file is a hint, not the type', () => {
  test('build.zig with a wasm target in a Vim Script + C + Lua repo is not wasm (said once)', () => {
    const d = detectProjectTypeWithRationale(
      repo('editor', { 'build.zig': 'const t = .wasm32;\n', 'src/main.c': kb(700), 'runtime/x.vim': kb(900), 'runtime/y.lua': kb(400) }),
    );
    expect(d.type).not.toBe('wasm');
    expect(d.found.filter((f) => f.includes(': a hint,'))).toEqual(['build.zig wasm target: a hint, Zig is under 1% of the code']);
  });

  test('a Gemfile with commander beside a TypeScript app is not a Ruby CLI', () => {
    const d = detectProjectTypeWithRationale(
      repo('app', {
        'package.json': JSON.stringify({ name: 'app', main: 'index.js', devDependencies: { typescript: '^5' } }),
        Gemfile: "source 'https://rubygems.org'\ngem 'commander'\n",
        'packages/a/src/index.ts': kb(800),
        'docs/Rakefile.rb': kb(5),
      }),
    );
    expect(d.type).not.toBe('cli');
    expect(d.found.some((f) => f.startsWith('Gemfile') && f.includes(': a hint, Ruby is'))).toBe(true);
  });
});

describe('ENGINE: a backed file still sets the type', () => {
  test('a Zig repo with a wasm target is wasm', () => {
    expect(detectProjectTypeWithRationale(repo('zigwasm', { 'build.zig': 'const t = .wasm32;\n', 'src/root.zig': kb(60) })).type).toBe('wasm');
  });

  test('a new project with too little code to weigh keeps its manifest’s type', () => {
    expect(detectProjectTypeWithRationale(repo('zignew', { 'build.zig': 'pub fn build() void {}\n', 'src/main.zig': kb(1), 'web/app.js': kb(5) })).type).toBe(
      'cli',
    );
  });

  test('a Rust binary crate with a little JS around it is still a CLI', () => {
    expect(
      detectProjectTypeWithRationale(
        repo('rscli', { 'Cargo.toml': '[package]\nname = "t"\n\n[[bin]]\nname = "t"\npath = "src/main.rs"\n', 'src/main.rs': kb(200), 'site/app.js': kb(30) }),
      ).type,
    ).toBe('cli');
  });
});

/** The type with the signal's language fully backed: what detection gives
 *  without the twin check. A real app's type must not change. */
const ungated = (dir: string, language: string): string =>
  detectProjectTypeWithRationale(dir, { bytes: [[language, kb(1000)]], notebooks: 0, aside: [], partial: false }).type;

describe('TYRE: real app shapes keep their type (from the #327 review)', () => {
  const keeps = (name: string, language: string, files: Record<string, number | string>): void => {
    const dir = repo(name, files);
    const want = ungated(dir, language);
    expect(want).not.toBe('library'); // the shape really is an app type
    expect(detectProjectTypeWithRationale(dir).type).toBe(want);
  };

  test('an Objective-C Xcode app (MacPass-like)', () => {
    keeps('macpass', 'Swift', {
      'MacPass.xcodeproj/project.pbxproj': 'productType = "com.apple.product-type.application";\nSDKROOT = macosx;\n',
      'MacPass/App.m': kb(600),
      'MacPass/App.h': kb(100),
    });
  });

  test('Go + gin with a committed UI bundle (go:embed)', () => {
    keeps('goembed', 'Go', {
      'go.mod': 'module x\n\nrequire github.com/gin-gonic/gin v1.9.0\n',
      'main.go': 'package main\n' + 'x'.repeat(kb(200)),
      'web/build/static/js/main.4f2a.js': kb(2000),
    });
  });

  test('an Android app with a big NDK C++ core', () => {
    keeps('ndk', 'Kotlin', {
      'settings.gradle.kts': 'include(":app")\n',
      'app/build.gradle.kts': 'plugins { id("com.android.application") }\n',
      'app/src/main/java/a/Main.kt': kb(100),
      'app/src/main/cpp/engine.cpp': kb(1500),
    });
  });

  test('a Flutter desktop app whose runner C++ outweighs its Dart', () => {
    keeps('flutterdesk', 'Dart', {
      'pubspec.yaml': 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\nflutter:\n  uses-material-design: true\n',
      'lib/main.dart': kb(30),
      'windows/runner/main.cpp': kb(80),
      'linux/runner/my_application.cc': kb(70),
    });
  });

  test('a Python CLI mostly in Cython', () => {
    keeps('cyth', 'Python', {
      'pyproject.toml': '[project]\nname = "fastx"\n\n[project.scripts]\nfastx = "fastx.cli:main"\n',
      'fastx/core.pyx': kb(300),
      'fastx/cli.py': kb(12),
    });
  });

  test('a Rust CLI with a JS corpus in tests/specs and tests/fixture', () => {
    keeps('rsspecs', 'Rust', {
      'Cargo.toml': '[package]\nname = "t"\n\n[[bin]]\nname = "t"\npath = "src/main.rs"\n',
      'src/main.rs': kb(150),
      'tests/specs/a.js': kb(900),
      'tests/fixture/b.ts': kb(900),
    });
  });

  test('a Go CLI with a big notebook beside it', () => {
    keeps('gonb', 'Go', {
      'go.mod': 'module x\n\nrequire github.com/spf13/cobra v1.8.0\n',
      'main.go': 'package main\n' + 'x'.repeat(kb(200)),
      'cmd/root.go': kb(20),
      'analysis/a.ipynb': kb(2000),
    });
  });

  test('a wasm keyword on C++ compiled to wasm is not checked (stockfish.wasm-like)', () => {
    const dir = repo('sfwasm', {
      'package.json': JSON.stringify({ name: 'sf.wasm', keywords: ['wasm', 'chess'] }),
      'index.html': '<html></html>',
      'src/engine.cpp': kb(900),
    });
    expect(detectProjectTypeWithRationale(dir).type).toBe('wasm');
  });
});

describe('BRAKE: a rejected manifest stays rejected down the ladder', () => {
  test('a C repo with a numpy pyproject is not data-science, and the hint is said once', () => {
    const d = detectProjectTypeWithRationale(
      repo('cnumpy', { 'pyproject.toml': '[project]\nname = "tools"\ndependencies = ["numpy"]\n', 'src/core.c': kb(900), 'tools/a.py': kb(5) }),
    );
    expect(d.type).not.toBe('data-science');
    expect(d.found.filter((f) => f.includes(': a hint,')).length).toBe(1);
    expect(d.found).not.toContain('pyproject.toml depends on numpy');
  });

  test('the hint names the family and rounds down', () => {
    const d = detectProjectTypeWithRationale(
      repo('ktgem', { Gemfile: "source 'https://rubygems.org'\ngem 'jekyll'\n", 'app/src/A.kt': kb(950), 'docs/plugin.rb': kb(40) }),
    );
    const hint = d.found.find((f) => f.includes(': a hint,')) ?? '';
    expect(hint).toMatch(/Ruby is (under 1%|[0-4]%) of the code$/);
  });
});
