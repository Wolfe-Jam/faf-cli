/**
 * WJTTC — the runtime follows the main language (#354, PR 1)
 *
 * ENGINE: a repo whose main language is not JavaScript runs on that language's
 *         runtime (go.mod → Go, Cargo.toml → Rust), not on the Node.js its
 *         frontend's package.json implies or the Bun its bunfig.toml names
 *         (gitea reads Go / Node.js on 8.18.0); the forge's language count
 *         moves the runtime with it.
 * BRAKE:  a JavaScript or TypeScript main language keeps Node.js, Bun or Deno;
 *         a language faf names no runtime for leaves the slot empty rather
 *         than wrong; a runtime that isn't a JS one is never touched.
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

  test('a language faf names no runtime for (Ruby): empty, never Node.js', () => {
    expect(runtimeForLanguage(repo({ 'Gemfile': "gem 'rails'\n", 'package.json': json({ name: 'r' }) }), 'Ruby', 'Node.js')).toBe('');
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
