/**
 * WJTTC — the runtime follows the main language (#354, PR 1)
 *
 * ENGINE: when the main language has its own manifest at the root, a JS
 *         runtime (the Node.js a frontend's package.json implies, a bunfig's
 *         Bun) becomes that language's: go.mod → Go, Cargo.toml → Rust, a
 *         .csproj → .NET, pubspec → Dart, Gemfile → Ruby, pom/gradle → JVM,
 *         Python's manifests → Python (gitea reads Go / Node.js on 8.18.0).
 *         When the forge's count changes the language, the runtime follows.
 * BRAKE:  JS-family languages keep Node.js, Bun or Deno; a language without
 *         its manifest at the root, or outside the table (a C++ Node addon,
 *         Shell), keeps the runtime; another stack's stray manifest (a Rails
 *         app's Cargo.toml) never names it; a runtime faf or Turbo-Cat or
 *         compose filled is never overwritten on the forge path.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';
import { runtimeForLanguage } from '../../src/detect/scanner.js';

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'faf-runtime-lang-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
function repo(files: Record<string, string>): string {
  const dir = join(root, String(n++), 'acme');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const json = (v: unknown) => `${JSON.stringify(v)}\n`;
const code = (kb: number, line: string) => line.repeat(Math.ceil((kb * 1024) / line.length));
interface Read { project: Record<string, string>; stack: Record<string, string> }
const faf = (dir: string, opts = {}): Read => authorFafFromRepo(dir, opts) as unknown as Read;

const GO_SERVER = {
  'go.mod': 'module example.com/acme\n\ngo 1.22\n\nrequire github.com/gin-gonic/gin v1.10.0\n',
  'main.go': code(30, 'package main\n'),
  'package.json': json({ name: 'acme-ui', dependencies: { vue: '^3.4.0' } }),
  'web/app.js': code(2, 'export const x = 1;\n'),
};

describe('ENGINE: the runtime is the main language\'s', () => {
  test('a Go server with a Vue package.json (gitea shape): Go, not Node.js', () => {
    const f = faf(repo(GO_SERVER));
    expect(f.project.main_language).toBe('Go');
    expect(f.stack.runtime).toBe('Go');
  });

  test('the same with a bunfig.toml for the frontend: Go, not Bun', () => {
    expect(faf(repo({ ...GO_SERVER, 'bunfig.toml': '[install]\n' })).stack.runtime).toBe('Go');
  });

  test('a Rust server with a package.json: Rust', () => {
    const f = faf(repo({
      'Cargo.toml': '[package]\nname = "acme"\nversion = "0.1.0"\n\n[dependencies]\naxum = "0.7"\n\n[[bin]]\nname = "acme"\npath = "src/main.rs"\n',
      'src/main.rs': code(30, 'fn main() {}\n'),
      'package.json': json({ name: 'acme-ui', dependencies: { react: '^18.0.0' } }),
    }));
    expect(f.project.main_language).toBe('Rust');
    expect(f.stack.runtime).toBe('Rust');
  });

  test('the forge\'s count moves the runtime with the language (a tsconfig, Go 90%)', () => {
    const dir = repo({ ...GO_SERVER, 'tsconfig.json': '{}\n', 'package.json': json({ name: 'acme-ui', dependencies: { vue: '^3.4.0' }, devDependencies: { typescript: '^5' } }) });
    const f = faf(dir, { languages: { Go: 900_000, TypeScript: 100_000 } });
    expect(f.project.main_language).toBe('Go');
    expect(f.stack.runtime).toBe('Go');
  });
});

describe('ENGINE: each language\'s own manifest gives its runtime', () => {
  const ui = { 'package.json': json({ name: 'ui', dependencies: { react: '^18' } }) };
  test('.csproj → .NET, pubspec → Dart, pom.xml → JVM, pyproject → Python', () => {
    expect(runtimeForLanguage(repo({ ...ui, 'Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"/>\n' }), 'C#', 'Node.js')).toBe('.NET');
    expect(runtimeForLanguage(repo({ ...ui, 'pubspec.yaml': 'name: a\n' }), 'Dart', 'Node.js')).toBe('Dart');
    expect(runtimeForLanguage(repo({ ...ui, 'pom.xml': '<project/>\n' }), 'Java', 'Node.js')).toBe('JVM');
    expect(runtimeForLanguage(repo({ ...ui, 'pyproject.toml': '[project]\nname = "a"\n' }), 'Python', 'Bun')).toMatch(/^Python/);
  });

  test('a Spring app with a React package.json: JVM, not Node.js', () => {
    const f = faf(repo({
      'pom.xml': '<project><modelVersion>4.0.0</modelVersion><groupId>a</groupId><artifactId>b</artifactId><version>1</version><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>\n',
      'src/main/java/A.java': code(60, 'class A {}\n'),
      ...ui,
    }));
    expect(f.stack.runtime).toBe('JVM');
  });

  test('the language without its manifest at the root keeps the runtime', () => {
    expect(runtimeForLanguage(repo(ui), 'Go', 'Node.js')).toBe('Node.js');
  });
});

describe('BRAKE: the forge path keeps what the file already has (#355 review)', () => {
  test('a Ruby repo with .ruby-version, read with the forge\'s count, keeps Ruby', () => {
    const f = faf(repo({ 'Gemfile': "gem 'rails'\n", 'config/application.rb': 'module App; end\n', 'app/a.rb': code(60, 'x = 1\n'), '.ruby-version': '3.3.0\n' }), { languages: { Ruby: 900_000 } });
    expect(f.stack.runtime).toBe('Ruby');
  });

  test('a compose-filled runtime is not replaced when the forge agrees on the language', () => {
    const dir = repo({
      'go.mod': 'module example.com/acme\n\ngo 1.22\n\nrequire github.com/gin-gonic/gin v1.10.0\n', 'main.go': code(30, 'package main\n'),
      'docker-compose.yml': 'services:\n  kafka:\n    image: bitnami/kafka:3\n',
    });
    expect(faf(dir, { languages: { Go: 900_000 } }).stack.runtime).toBe(faf(dir).stack.runtime);
  });
});

describe('BRAKE: the forge moving the language to a JS one brings the JS runtime back (#355 confirm pass)', () => {
  test('Go locally, TypeScript by the forge: Node.js, not Go', () => {
    const dir = repo({ ...GO_SERVER, 'tsconfig.json': '{}\n', 'package.json': json({ name: 'ui', dependencies: { react: '^18' }, devDependencies: { typescript: '^5' } }), 'main.go': code(92, 'package main\n'), 'web/app.ts': code(8, 'export const x = 1;\n') });
    expect(faf(dir).stack.runtime).not.toBe('Node.js');
    const f = faf(dir, { languages: { TypeScript: 70_000, Go: 15_000, Python: 15_000 } });
    expect(f.project.main_language).toBe('TypeScript');
    expect(f.stack.runtime).toBe('Node.js');
  });
});

describe('BRAKE: JS repos keep their runtime; nothing wrong is written', () => {
  test('a TypeScript app with a small Go helper: TypeScript, Node.js', () => {
    const f = faf(repo({
      'tsconfig.json': '{}\n',
      'package.json': json({ name: 'acme', dependencies: { express: '^4' }, devDependencies: { typescript: '^5' } }),
      'src/index.ts': code(60, 'export const x = 1;\n'),
      'go.mod': 'module example.com/helper\n\ngo 1.22\n',
      'tools/main.go': code(3, 'package main\n'),
    }));
    expect(f.project.main_language).toBe('TypeScript');
    expect(f.stack.runtime).toBe('Node.js');
  });

  test('a Bun app keeps Bun', () => {
    const f = faf(repo({ 'bunfig.toml': '[install]\n', 'package.json': json({ name: 'b', dependencies: { hono: '^4' } }), 'index.js': code(20, 'export const x = 1;\n') }));
    expect(f.stack.runtime).toBe('Bun');
  });

  test('a C++ Node addon and a Shell-heavy Node app keep Node.js (#355 review)', () => {
    const addon = faf(repo({
      'package.json': json({ name: 'addon', scripts: { install: 'node-gyp rebuild' }, dependencies: { 'node-addon-api': '^8', express: '^4' } }),
      'binding.gyp': '{}\n', 'src/addon.cc': code(80, 'int x = 1;\n'), 'index.js': code(4, 'module.exports = 1;\n'),
    }));
    expect(addon.stack.runtime).toBe('Node.js');
    const sh = faf(repo({ 'package.json': json({ name: 's', dependencies: { express: '^4' } }), 'server.js': code(4, 'module.exports = 1;\n'), 'scripts/install.sh': code(60, 'echo x\n') }));
    expect(sh.stack.runtime).toBe('Node.js');
  });

  test('a Rails app with a small Cargo.toml and a package.json: Ruby, never Rust (#355 review)', () => {
    const f = faf(repo({
      'Gemfile': "source 'https://rubygems.org'\ngem 'rails'\n", 'config/application.rb': 'module App; end\n', 'app/a.rb': code(80, 'x = 1\n'),
      'Cargo.toml': '[workspace]\nmembers = ["ext"]\n', 'ext/src/lib.rs': code(4, 'pub fn x() {}\n'),
      'package.json': json({ name: 'app', dependencies: { react: '^18' } }),
    }));
    expect(f.project.main_language).toBe('Ruby');
    expect(f.stack.runtime).toBe('Ruby');
  });

  test('a Rails app with .nvmrc and a React package.json: Ruby, not Node.js, under any read order', () => {
    const f = faf(repo({
      'Gemfile': "gem 'rails'\n", 'config/application.rb': 'module App; end\n', 'app/a.rb': code(60, 'x = 1\n'),
      'package.json': json({ name: 'app', dependencies: { react: '^18' } }), '.nvmrc': '22\n',
    }));
    expect(f.stack.runtime).toBe('Ruby');
  });

  test('a runtime that is not a JS one is kept, whatever the language', () => {
    expect(runtimeForLanguage(repo({ 'go.mod': 'module x\n' }), 'Go', 'Go')).toBe('Go');
    expect(runtimeForLanguage(repo({}), 'Python', 'Python 3.12')).toBe('Python 3.12');
  });

  test('a JS-family main language keeps the JS runtime', () => {
    for (const lang of ['TypeScript', 'JavaScript', 'Svelte', 'Vue']) {
      expect(runtimeForLanguage(repo({ 'go.mod': 'module x\n' }), lang, 'Node.js')).toBe('Node.js');
    }
  });
});
