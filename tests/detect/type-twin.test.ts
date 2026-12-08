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
    expect(d.found.filter((f) => f.includes('not the type'))).toEqual(['build.zig wasm target not the type: Zig is 0% of the code']);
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
    expect(d.found.some((f) => f.startsWith('Gemfile') && f.includes('not the type: Ruby is'))).toBe(true);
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
