import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  readPackageJson,
  detectFrameworks,
  detectLanguage,
  detectProjectType,
  detectRuntime,
  detectPackageManager,
  detectCicd,
  detectHosting,
  detectBuildTool,
} from '../../src/detect/scanner.js';

describe('scanner', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = join(tmpdir(), `faf-test-scan-${Date.now()}`);
    mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  function writePkg(deps: Record<string, string> = {}, devDeps: Record<string, string> = {}, extra: Record<string, unknown> = {}): void {
    writeFileSync(join(testDir, 'package.json'), JSON.stringify({
      name: 'test-project',
      version: '1.0.0',
      dependencies: deps,
      devDependencies: devDeps,
      ...extra,
    }));
  }

  describe('ENGINE: readPackageJson', () => {
    test('reads valid package.json', () => {
      writePkg({ react: '^18.0.0' });
      const pkg = readPackageJson(testDir);
      expect(pkg?.dependencies?.react).toBe('^18.0.0');
    });

    test('returns null when missing', () => {
      expect(readPackageJson(testDir)).toBeNull();
    });
  });

  describe('ENGINE: detectFrameworks', () => {
    test('detects React', () => {
      writePkg({ react: '^18.0.0' });
      const fws = detectFrameworks(testDir);
      expect(fws.some(f => f.slug === 'react')).toBe(true);
    });

    test('detects Next.js', () => {
      writePkg({ next: '^14.0.0', react: '^18.0.0' });
      const fws = detectFrameworks(testDir);
      expect(fws.some(f => f.slug === 'nextjs')).toBe(true);
    });

    test('detects Tailwind CSS', () => {
      writePkg({}, { tailwindcss: '^3.0.0' });
      const fws = detectFrameworks(testDir);
      expect(fws.some(f => f.slug === 'tailwind')).toBe(true);
    });

    test('detects Express', () => {
      writePkg({ express: '^4.18.0' });
      const fws = detectFrameworks(testDir);
      expect(fws.some(f => f.slug === 'express')).toBe(true);
    });

    test('detects by file pattern', () => {
      writePkg();
      writeFileSync(join(testDir, 'next.config.js'), 'module.exports = {}');
      const fws = detectFrameworks(testDir);
      expect(fws.some(f => f.slug === 'nextjs')).toBe(true);
    });

    test('returns empty for empty project', () => {
      writePkg();
      expect(detectFrameworks(testDir)).toHaveLength(0);
    });
  });

  describe('ENGINE: detectLanguage', () => {
    test('detects TypeScript', () => {
      writePkg({}, { typescript: '^5.0.0' });
      expect(detectLanguage(testDir)).toBe('TypeScript');
    });

    test('detects TypeScript by tsconfig', () => {
      writePkg();
      writeFileSync(join(testDir, 'tsconfig.json'), '{}');
      expect(detectLanguage(testDir)).toBe('TypeScript');
    });

    test('detects Rust', () => {
      writeFileSync(join(testDir, 'Cargo.toml'), '[package]');
      expect(detectLanguage(testDir)).toBe('Rust');
    });

    test('detects Go', () => {
      writeFileSync(join(testDir, 'go.mod'), 'module test');
      expect(detectLanguage(testDir)).toBe('Go');
    });

    test('falls back to JavaScript with package.json', () => {
      writePkg();
      expect(detectLanguage(testDir)).toBe('JavaScript');
    });
  });

  describe('AERO: detectProjectType', () => {
    test('detects CLI project', () => {
      writePkg({}, {}, { bin: { test: 'dist/cli.js' } });
      expect(detectProjectType(testDir)).toBe('cli');
    });

    // agents-md-facts regression: documentation heuristic ran before cli and
    // treated npm `files: ["dist", "README.md"]` as docs-only (bare "dist"
    // failed the old dist/ regex), even when package.json bin was present.
    test('CLI with npm-publish files (bare dist + README) stays cli — not documentation', () => {
      writePkg({}, {}, {
        bin: { 'agents-md-facts': 'dist/cli.js' },
        files: ['dist', 'README.md', 'LICENSE'],
      });
      expect(detectProjectType(testDir)).toBe('cli');
    });

    test('docs-only package.files without bin → documentation', () => {
      writePkg({}, {}, {
        files: ['README.md', 'docs/', 'examples/'],
      });
      expect(detectProjectType(testDir)).toBe('documentation');
    });

    test('package.files bare dist without bin is still source (not documentation)', () => {
      writePkg({}, {}, {
        main: 'dist/index.js',
        files: ['dist', 'README.md'],
      });
      // Not documentation; falls through to library (main present, no bin)
      expect(detectProjectType(testDir)).toBe('library');
    });

    test('detects library', () => {
      writePkg({}, {}, { main: 'dist/index.js' });
      expect(detectProjectType(testDir)).toBe('library');
    });

    test('detects frontend', () => {
      writePkg({ react: '^18.0.0' });
      expect(detectProjectType(testDir)).toBe('frontend');
    });

    test('detects backend', () => {
      writePkg({ express: '^4.0.0' });
      expect(detectProjectType(testDir)).toBe('backend');
    });

    test('detects fullstack', () => {
      writePkg({ react: '^18.0.0', express: '^4.0.0' });
      expect(detectProjectType(testDir)).toBe('fullstack');
    });

    test('detects Next.js as fullstack', () => {
      writePkg({ next: '^16.0.0', react: '^19.0.0' });
      expect(detectProjectType(testDir)).toBe('fullstack');
    });

    test('detects Nuxt as fullstack', () => {
      writePkg({ nuxt: '^3.0.0', vue: '^3.0.0' });
      expect(detectProjectType(testDir)).toBe('fullstack');
    });

    // Issue L — Zig project-type detection beyond language fall-through.
    // Before: Zig projects defaulted to 'library' regardless of layout.
    test('Zig: build.zig + src/main.zig → cli', () => {
      writeFileSync(join(testDir, 'build.zig'), '');
      mkdirSync(join(testDir, 'src'));
      writeFileSync(join(testDir, 'src/main.zig'), 'pub fn main() void {}');
      expect(detectProjectType(testDir)).toBe('cli');
    });

    test('Zig: build.zig + src/root.zig → library', () => {
      writeFileSync(join(testDir, 'build.zig'), '');
      mkdirSync(join(testDir, 'src'));
      writeFileSync(join(testDir, 'src/root.zig'), 'pub const x = 1;');
      expect(detectProjectType(testDir)).toBe('library');
    });

    test('Zig: build.zig + both main.zig + root.zig → cli (executable wins)', () => {
      writeFileSync(join(testDir, 'build.zig'), '');
      mkdirSync(join(testDir, 'src'));
      writeFileSync(join(testDir, 'src/main.zig'), 'pub fn main() void {}');
      writeFileSync(join(testDir, 'src/root.zig'), 'pub const x = 1;');
      expect(detectProjectType(testDir)).toBe('cli');
    });

    test('Zig: build.zig with no entry file falls through to library default', () => {
      writeFileSync(join(testDir, 'build.zig'), '');
      expect(detectProjectType(testDir)).toBe('library');
    });
  });

  describe('ENGINE: detectRuntime', () => {
    test('detects Bun', () => {
      writePkg();
      writeFileSync(join(testDir, 'bunfig.toml'), '');
      expect(detectRuntime(testDir)).toBe('Bun');
    });

    test('detects Node.js', () => {
      writePkg();
      expect(detectRuntime(testDir)).toBe('Node.js');
    });
  });

  describe('ENGINE: detectPackageManager', () => {
    test('detects npm', () => {
      writeFileSync(join(testDir, 'package-lock.json'), '{}');
      expect(detectPackageManager(testDir)).toBe('npm');
    });

    test('detects pnpm', () => {
      writeFileSync(join(testDir, 'pnpm-lock.yaml'), '');
      expect(detectPackageManager(testDir)).toBe('pnpm');
    });

    test('detects yarn', () => {
      writeFileSync(join(testDir, 'yarn.lock'), '');
      expect(detectPackageManager(testDir)).toBe('yarn');
    });

    test('no evidence → nothing (never a guessed npm)', () => {
      expect(detectPackageManager(testDir)).toBe('');
      writeFileSync(join(testDir, 'package.json'), '{"name":"x"}'); // a package.json alone names no manager
      expect(detectPackageManager(testDir)).toBe('');
    });

    test('package.json `packageManager` is a fact, read before lockfiles', () => {
      writeFileSync(join(testDir, 'package.json'), JSON.stringify({ name: 'x', packageManager: 'pnpm@9.1.0' }));
      expect(detectPackageManager(testDir)).toBe('pnpm');
      writeFileSync(join(testDir, 'package-lock.json'), '{}');
      expect(detectPackageManager(testDir)).toBe('pnpm');
      writeFileSync(join(testDir, 'package.json'), JSON.stringify({ name: 'x', packageManager: 'yarn@4.1.0+sha224.abc' }));
      expect(detectPackageManager(testDir)).toBe('yarn');
      writeFileSync(join(testDir, 'package.json'), JSON.stringify({ name: 'x', packageManager: 'not a manager' }));
      expect(detectPackageManager(testDir)).toBe('npm'); // the lockfile is then the fact
    });
  });

  describe('ENGINE: detectCicd', () => {
    test('detects GitHub Actions', () => {
      mkdirSync(join(testDir, '.github/workflows'), { recursive: true });
      expect(detectCicd(testDir)).toBe('GitHub Actions');
    });

    test('returns null when none', () => {
      expect(detectCicd(testDir)).toBeNull();
    });
  });

  describe('ENGINE: detectHosting', () => {
    test('detects Vercel', () => {
      writeFileSync(join(testDir, 'vercel.json'), '{}');
      expect(detectHosting(testDir)).toBe('Vercel');
    });

    test('a bare Dockerfile is not a hosting fact', () => {
      writeFileSync(join(testDir, 'Dockerfile'), 'FROM node');
      expect(detectHosting(testDir)).toBeNull();
    });
  });

  describe('ENGINE: detectBuildTool', () => {
    test('detects Vite from the build script', () => {
      writePkg({}, { vite: '^5.0.0' }, { scripts: { build: 'vite build' } });
      expect(detectBuildTool(testDir)).toBe('Vite 5');
    });

    test('detects TypeScript from the build script', () => {
      writePkg({}, { typescript: '^5.0.0' }, { scripts: { build: 'tsc -p tsconfig.build.json' } });
      writeFileSync(join(testDir, 'tsconfig.json'), '{}');
      expect(detectBuildTool(testDir)).toBe('TypeScript (tsc)');
    });

    test('a dependency alone is not the build tool (#322)', () => {
      writePkg({}, { vite: '^5.0.0', typescript: '^5.0.0' });
      writeFileSync(join(testDir, 'tsconfig.json'), '{}');
      expect(detectBuildTool(testDir)).toBeNull();
    });
  });
});
