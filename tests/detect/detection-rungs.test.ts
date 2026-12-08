/**
 * WJTTC — detection rungs on existing types (step 6 of fafHub's one engine).
 * Shapes from the 38-repo parity run (deno, turborepo, vaultwarden, thefuck,
 * awesome, react); file contents are cut down and made up.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { detectProjectTypeWithRationale } from '../../src/detect/scanner.js';
import { repoFolderName } from '../../src/interop/repo-folder.js';

const kb = (n: number): number => n * 1024;
let root = '';
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-rungs-'));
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
const links = (n: number): string => Array.from({ length: n }, (_, i) => `- [Item ${i}](https://example.com/${i}) - A thing.`).join('\n');

describe('BRAKE: the fetched folder carries the repo name', () => {
  test('a GitHub URL, a .git URL, an SSH URL', () => {
    expect(repoFolderName('https://github.com/acme/rocket-app')).toBe('rocket-app');
    expect(repoFolderName('https://example.com/acme/widget.git')).toBe('widget');
    expect(repoFolderName('git@example.com:acme/widget.git')).toBe('widget');
    expect(repoFolderName('acme/widget')).toBe('widget');
  });

  test('anything that is not a plain name gives repo', () => {
    expect(repoFolderName('https://github.com/acme/..')).toBe('repo');
    expect(repoFolderName('https://github.com/acme/.faf-temp')).toBe('repo');
    expect(repoFolderName('')).toBe('repo');
  });
});

describe('ENGINE: the app crate builds a program', () => {
  test('a workspace member named like the repo with [[bin]] is a CLI (deno)', () => {
    const d = detectProjectTypeWithRationale(
      repo('denolike', {
        'Cargo.toml': '[workspace]\nmembers = ["cli", "ext/fs", "ext/net"]\n',
        'cli/Cargo.toml': '[package]\nname = "denolike"\n\n[[bin]]\nname = "denolike"\npath = "main.rs"\n',
        'cli/main.rs': kb(40),
        'ext/fs/Cargo.toml': '[package]\nname = "denolike_fs"\n',
        'ext/fs/lib.rs': kb(20),
        'ext/net/Cargo.toml': '[package]\nname = "net_ext"\n',
        'ext/net/lib.rs': kb(20),
      }),
    );
    expect(d.type).toBe('cli');
    expect(d.found).toEqual(['cli/Cargo.toml (workspace member denolike) [[bin]]']);
  });

  test('a member in a folder named like the repo, with src/main.rs, is a CLI (turborepo)', () => {
    const d = detectProjectTypeWithRationale(
      repo('turbolike', {
        'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
        'crates/turbolike/Cargo.toml': '[package]\nname = "turbo"\n',
        'crates/turbolike/src/main.rs': kb(30),
        'crates/turbopath/Cargo.toml': '[package]\nname = "turbopath"\n',
        'crates/turbopath/src/lib.rs': kb(30),
        'crates/libvt/Cargo.toml': '[package]\nname = "libvt"\n',
        'crates/libvt/src/lib.rs': kb(10),
      }),
    );
    expect(d.type).toBe('cli');
    expect(d.found[0]).toContain('src/main.rs');
  });

  test('a single crate with src/main.rs and no [[bin]] is a CLI', () => {
    const d = detectProjectTypeWithRationale(repo('tool', { 'Cargo.toml': '[package]\nname = "tool"\n\n[dependencies]\nclap = "4"\n', 'src/main.rs': kb(20) }));
    expect(d.type).toBe('cli');
    expect(d.found).toEqual(['Cargo.toml src/main.rs']);
  });

  test('autobins = false turns src/main.rs off', () => {
    const d = detectProjectTypeWithRationale(
      repo('nobins', { 'Cargo.toml': '[package]\nname = "nobins"\nautobins = false\n', 'src/main.rs': kb(20), 'src/lib.rs': kb(20) }),
    );
    expect(d.type).toBe('library');
  });
});

describe('ENGINE: a program on a web framework is a server', () => {
  test('a crate with src/main.rs on rocket is backend (vaultwarden)', () => {
    const d = detectProjectTypeWithRationale(
      repo('vaultlike', {
        'Cargo.toml': '[package]\nname = "vaultlike"\n\n[dependencies]\nrocket = { version = "0.5", features = ["json"] }\npico-args = "0.5"\n',
        'src/main.rs': kb(60),
      }),
    );
    expect(d.type).toBe('backend');
    expect(d.found).toEqual(['Cargo.toml src/main.rs + rocket (Rust server)']);
  });

  test('actix-web with an underscore spelling counts', () => {
    const d = detectProjectTypeWithRationale(repo('svc', { 'Cargo.toml': '[package]\nname = "svc"\n\n[dependencies]\nactix_web = "4"\n', 'src/main.rs': kb(20) }));
    expect(d.type).toBe('backend');
  });

  test('a web framework in dev-dependencies only stays a CLI', () => {
    const d = detectProjectTypeWithRationale(
      repo('cli2', { 'Cargo.toml': '[package]\nname = "cli2"\n\n[dependencies]\nclap = "4"\n\n[dev-dependencies]\naxum = "0.7"\n', 'src/main.rs': kb(20) }),
    );
    expect(d.type).toBe('cli');
  });
});

describe('ENGINE: setup.py entry_points set by a variable (thefuck)', () => {
  test('entry_points=entry_points, assigned in both branches of an if', () => {
    const setup = [
      'from setuptools import setup',
      "if 'win' in sys.platform:",
      "    entry_points = {'console_scripts': [",
      "        'thefixer = thefixer.entrypoints.main:main']}",
      'else:',
      "    entry_points = {'console_scripts': [",
      "        'thefixer = thefixer.entrypoints.main:main']}",
      "setup(name='thefixer', packages=['thefixer'], entry_points=entry_points)",
    ].join('\n');
    const d = detectProjectTypeWithRationale(repo('thefixer', { 'setup.py': setup, 'thefixer/main.py': kb(20) }));
    expect(d.type).toBe('cli');
    expect(d.found[0]).toContain('thefixer');
  });
});

describe('AERO: a monorepo names its tool', () => {
  test('a private pnpm workspace with turbo.json says Turborepo and points to fafb', () => {
    const d = detectProjectTypeWithRationale(
      repo('mono', {
        'package.json': JSON.stringify({ name: 'mono', private: true }),
        'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
        'turbo.json': '{}',
      }),
    );
    expect(d.type).toBe('monorepo-root');
    expect(d.found).toEqual(['private workspace + multi-package (Turborepo); fafb scores a monorepo in full']);
  });

  test('a yarn workspace with no tool file names none', () => {
    const d = detectProjectTypeWithRationale(repo('mono2', { 'package.json': JSON.stringify({ name: 'mono2', private: true, workspaces: ['packages/*'] }) }));
    expect(d.found).toEqual(['private workspace + multi-package; fafb scores a monorepo in full']);
  });
});

describe('TYRE: a list of links is documentation (awesome)', () => {
  test('a README of 40 links and no code', () => {
    const d = detectProjectTypeWithRationale(repo('awesome-things', { 'README.md': `# Awesome\n\n${links(40)}\n`, 'contributing.md': 'Be nice.' }));
    expect(d.type).toBe('documentation');
    expect(d.found).toEqual(['README.md lists 40 links, no code (a list of links)']);
  });

  test('a README of links beside real code is not', () => {
    const d = detectProjectTypeWithRationale(repo('linked-code', { 'README.md': links(40), 'src/a.c': kb(30) }));
    expect(d.type).toBe('library');
  });

  test('a short README of links is not', () => {
    const d = detectProjectTypeWithRationale(repo('few-links', { 'README.md': links(10) }));
    expect(d.type).toBe('library');
  });

  test('a manifest wins: a Python package with a README of links', () => {
    const d = detectProjectTypeWithRationale(repo('pylinks', { 'README.md': links(40), 'pyproject.toml': '[project]\nname = "pylinks"\n' }));
    expect(d.type).not.toBe('documentation');
  });
});
