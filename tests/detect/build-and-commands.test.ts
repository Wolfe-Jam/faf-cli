/**
 * WJTTC — the build tool is what the build script runs (#322), and
 * package.json scripts fill commands only in a JavaScript project (#323).
 * Shapes from the parity run (hono, django); contents are cut down and made up.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildToolOfScript, detectBuildTool, detectCommands } from '../../src/detect/scanner.js';
import { detectStack } from '../../src/detect/stack.js';
import { authorFafFromRepo } from '../../src/index.js';

let root = '';
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-build-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));
const repo = (name: string, files: Record<string, string | number>): string => {
  const dir = join(root, name);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), typeof body === 'number' ? 'x = 1\n'.repeat(body / 6) : body);
  }
  return dir;
};
const pkg = (scripts: Record<string, string>, devDependencies: Record<string, string> = {}) => ({ name: 'x', scripts, devDependencies });

describe('BRAKE: an installed tool is not the build tool (#322)', () => {
  test('hono: esbuild installed, the build script runs vp pack → no build tool', () => {
    const dir = repo('honoish', {
      'package.json': JSON.stringify(
        pkg({ build: 'pnpm run remove-dist && vp pack && pnpm run copy:package.cjs.json && publint', 'remove-dist': 'rimraf dist' }, { esbuild: '^0.25' }),
      ),
    });
    expect(detectBuildTool(dir)).toBeNull();
    expect(detectStack(dir).stack?.build).toBe('');
  });

  test('hono: a bunfig.toml does not make Bun the build tool', () => {
    const dir = repo('honobun', {
      'package.json': JSON.stringify(pkg({ build: 'pnpm run remove-dist && vp pack && publint', 'remove-dist': 'rm -rf dist' }, { esbuild: '^0.25' })),
      'bunfig.toml': '[test]\nroot = "./src"\n',
    });
    const faf = authorFafFromRepo(dir) as { stack?: { build?: string } };
    expect(faf.stack?.build ?? '').toBe('');
  });

  test('vitest and vite-node are not Vite', () => {
    expect(buildToolOfScript(pkg({ build: 'vitest run && vite-node scripts/gen.ts' }), 'build')).toBeNull();
  });
});

describe('ENGINE: the tool the build script runs', () => {
  const cases: Array<[string, string]> = [
    ['next build', 'Next.js'],
    ['vite build', 'Vite'],
    ['cross-env NODE_ENV=production webpack --mode production', 'webpack'],
    ['NODE_ENV=production rollup -c', 'Rollup'],
    ['npx tsup src/index.ts', 'tsup'],
    ['rimraf dist && tsc -p tsconfig.build.json', 'TypeScript (tsc)'],
    ['turbo run build', 'Turborepo'],
    ['bun build ./src/cli.ts --outdir dist', 'Bun'],
    ['pnpm exec esbuild src/x.ts --bundle', 'esbuild'],
  ];
  for (const [script, tool] of cases) {
    test(`${script} → ${tool}`, () => {
      expect(buildToolOfScript(pkg({ build: script }), 'build')).toBe(tool);
    });
  }

  test('npm run, pnpm run, yarn and bun run follow into the named script', () => {
    expect(buildToolOfScript(pkg({ build: 'npm run clean && npm run build:js', clean: 'rimraf dist', 'build:js': 'rollup -c' }), 'build')).toBe('Rollup');
    expect(buildToolOfScript(pkg({ build: 'yarn compile', compile: 'tsc' }), 'build')).toBe('TypeScript (tsc)');
  });

  test('a script that runs itself does not loop', () => {
    expect(buildToolOfScript(pkg({ build: 'npm run build' }), 'build')).toBeNull();
    expect(buildToolOfScript(pkg({ build: 'npm run a', a: 'npm run b', b: 'npm run a' }), 'build')).toBeNull();
  });
});

describe('BRAKE: package.json scripts fill commands only in a JS project (#323)', () => {
  test('django: Python repo with a package.json for its JS tooling → no npm commands', () => {
    const dir = repo('djangoish', {
      'pyproject.toml': '[project]\nname = "djangoish"\n',
      'package.json': JSON.stringify(pkg({ test: 'grunt test --verbose', lint: 'eslint .' })),
      'djangoish/core.py': 60_000,
    });
    expect(detectCommands(dir, JSON.parse('{"scripts":{"test":"grunt test"}}'), 'Python').test).toBeUndefined();
    const commands = detectStack(dir).commands ?? {};
    expect(Object.values(commands).some(c => /^npm /.test(c))).toBe(false);
  });

  test('a TypeScript app with a Rust crate (Tauri) keeps its npm commands', () => {
    const dir = repo('tauriish', {
      'package.json': JSON.stringify(pkg({ build: 'vite build', dev: 'vite' })),
      'Cargo.toml': '[workspace]\nmembers = ["src-tauri"]\n',
    });
    expect(detectCommands(dir, pkg({ build: 'vite build', dev: 'vite' }), 'TypeScript')).toMatchObject({ build: 'npm run build', dev: 'npm run dev' });
  });

  test('no other stack manifest: package.json scripts fill commands whatever the main language', () => {
    const dir = repo('shellish', { 'package.json': JSON.stringify(pkg({ test: 'bats test' })) });
    expect(detectCommands(dir, pkg({ test: 'bats test' }), 'Shell').test).toBe('npm run test');
  });

  test('no main language given: as before', () => {
    const dir = repo('nolang', { 'pyproject.toml': '[project]\nname = "x"\n' });
    expect(detectCommands(dir, pkg({ test: 'jest' })).test).toBe('npm run test');
  });
});
