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
    // Not a program (autobins = false); with src/main.rs beside src/lib.rs no
    // library is claimed either (cargo-workspace.test.ts), so no named type: base.
    expect(d.type).toBe('base');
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
    const d = detectProjectTypeWithRationale(
      repo('awesome-things', {
        'README.md': `# Awesome\n\n${links(40)}\n`,
        'contributing.md': 'Be nice.',
        license: 'CC0',
        'media/logo.ai': kb(80),
        'media/badge.sketch': kb(20),
        '.github/workflows/lint.sh': kb(1),
      }),
    );
    expect(d.type).toBe('documentation');
    expect(d.found).toEqual(['README.md lists 40 links, no code (a list of links)']);
  });

  test('a README of links beside real code is not', () => {
    const d = detectProjectTypeWithRationale(repo('linked-code', { 'README.md': links(40), 'src/a.c': kb(30) }));
    expect(d.type).toBe('base');
  });

  test('a short README of links is not', () => {
    const d = detectProjectTypeWithRationale(repo('few-links', { 'README.md': links(10) }));
    expect(d.type).toBe('base');
  });

  test('a manifest wins: a Python package with a README of links', () => {
    const d = detectProjectTypeWithRationale(repo('pylinks', { 'README.md': links(40), 'pyproject.toml': '[project]\nname = "pylinks"\n' }));
    expect(d.type).not.toBe('documentation');
  });
});

describe('BRAKE: shapes from the #328 review (each was wrong before the fix)', () => {
  test('mdBook: [[bin]] + clap + an optional axum for serve stays a CLI', () => {
    const d = detectProjectTypeWithRationale(
      repo('booklike', {
        'Cargo.toml':
          '[package]\nname = "booklike"\n\n[[bin]]\nname = "booklike"\npath = "src/main.rs"\n\n[dependencies]\nclap = { workspace = true }\naxum = { workspace = true, features = ["ws"], optional = true }\n',
        'src/main.rs': kb(30),
      }),
    );
    expect(d.type).toBe('cli');
    expect(d.found).toEqual(['Cargo.toml [[bin]]']);
  });

  test('trunk: a build tool with clap and a dev server on axum stays a CLI', () => {
    const d = detectProjectTypeWithRationale(
      repo('trunklike', { 'Cargo.toml': '[package]\nname = "trunklike"\n\n[dependencies]\naxum = "0.7"\nclap = { version = "4", features = ["derive"] }\n', 'src/main.rs': kb(30) }),
    );
    expect(d.type).toBe('cli');
  });

  test('a Tauri app (workspace member src-tauri, React frontend) keeps frontend', () => {
    const d = detectProjectTypeWithRationale(
      repo('chatlike', {
        'Cargo.toml': '[workspace]\nmembers = ["src-tauri"]\n',
        'src-tauri/Cargo.toml': '[package]\nname = "chatlike"\n\n[dependencies]\ntauri = "2"\n',
        'src-tauri/src/main.rs': kb(20),
        'package.json': JSON.stringify({ name: 'chatlike', dependencies: { react: '^18', 'react-dom': '^18' } }),
        'src/App.tsx': kb(20),
      }),
    );
    expect(d.type).toBe('frontend');
  });

  test('a Tauri shell with no frontend framework is not claimed as a CLI', () => {
    const d = detectProjectTypeWithRationale(
      repo('shelllike', { 'Cargo.toml': '[package]\nname = "shelllike"\n\n[dependencies]\ntauri = "2"\n', 'src/main.rs': kb(20) }),
    );
    expect(d.type).not.toBe('cli');
  });

  test('a root crate with src/main.rs beside Next.js stays fullstack', () => {
    const d = detectProjectTypeWithRationale(
      repo('nextrs', {
        'Cargo.toml': '[package]\nname = "nextrs"\n',
        'src/main.rs': kb(20),
        'package.json': JSON.stringify({ name: 'nextrs', dependencies: { next: '^15', react: '^19' } }),
      }),
    );
    expect(d.type).toBe('fullstack');
  });

  test('a Turborepo workspace with a small Rust codegen tool stays monorepo-root', () => {
    const d = detectProjectTypeWithRationale(
      repo('monotool', {
        'package.json': JSON.stringify({ name: 'monotool', private: true }),
        'pnpm-workspace.yaml': 'packages:\n  - apps/*\n',
        'turbo.json': '{}',
        'Cargo.toml': '[workspace]\nmembers = ["tools/codegen"]\n',
        'tools/codegen/Cargo.toml': '[package]\nname = "codegen"\n',
        'tools/codegen/src/main.rs': kb(5),
      }),
    );
    expect(d.type).toBe('monorepo-root');
  });

  test('a crate with a small demo src/main.rs is never a cli', () => {
    const d = detectProjectTypeWithRationale(repo('libdemo', { 'Cargo.toml': '[package]\nname = "libdemo"\n', 'src/lib.rs': kb(80), 'src/main.rs': kb(1) }));
    // The demo main never makes it a cli; with src/main.rs beside src/lib.rs
    // no library is claimed (cargo-workspace.test.ts): no named type, base.
    expect(d.type).toBe('base');
  });

  test('the common-prefix member wins over a helper in a folder named like the repo', () => {
    const d = detectProjectTypeWithRationale(
      repo('jprec-repo', {
        'Cargo.toml': '[workspace]\nmembers = ["jprec", "jprec-derive", "tools/jprec-repo"]\n',
        'jprec/Cargo.toml': '[package]\nname = "jprec"\n',
        'jprec/src/lib.rs': kb(60),
        'jprec-derive/Cargo.toml': '[package]\nname = "jprec-derive"\n',
        'jprec-derive/src/lib.rs': kb(10),
        'tools/jprec-repo/Cargo.toml': '[package]\nname = "helper"\n',
        'tools/jprec-repo/src/main.rs': kb(2),
      }),
    );
    // No member is read as the project's crate, so no named type matches:
    // base. The helper's src/main.rs never makes it a cli.
    expect(d.type).toBe('base');
  });

  test('the folder name matches the crate in any case', () => {
    const d = detectProjectTypeWithRationale(
      repo('MixedCase', {
        'Cargo.toml': '[workspace]\nmembers = ["app", "core-a", "zz"]\n',
        'app/Cargo.toml': '[package]\nname = "mixedcase"\n\n[[bin]]\nname = "mixedcase"\n',
        'app/src/main.rs': kb(20),
        'core-a/Cargo.toml': '[package]\nname = "core-a"\n',
        'zz/Cargo.toml': '[package]\nname = "zz"\n',
      }),
    );
    expect(d.type).toBe('cli');
  });

  test('axum.workspace = true and [dependencies.axum] are both a server', () => {
    const a = detectProjectTypeWithRationale(repo('srv-a', { 'Cargo.toml': '[package]\nname = "srv-a"\n\n[dependencies]\naxum.workspace = true\n', 'src/main.rs': kb(20) }));
    const b = detectProjectTypeWithRationale(
      repo('srv-b', { 'Cargo.toml': '[package]\nname = "srv-b"\n\n[dependencies.axum]\nversion = "0.7"\n', 'src/main.rs': kb(20) }),
    );
    expect([a.type, b.type]).toEqual(['backend', 'backend']);
  });

  test('sigma: a README of links over YAML rules and set-aside Python is not documentation', () => {
    const d = detectProjectTypeWithRationale(
      repo('rules-repo', { 'README.md': links(50), 'rules/a.yml': kb(60), 'tests/test_rules.py': kb(31) }),
    );
    expect(d.type).not.toBe('documentation');
  });

  test('a Helm chart, a Terraform module, a Nix flake, a shell tool with a README of links are not documentation', () => {
    const shapes: Array<[string, Record<string, number | string>]> = [
      ['helm-links', { 'Chart.yaml': 'name: x\n', 'templates/deploy.yaml': kb(30) }],
      ['tf-links', { 'main.tf': kb(40) }],
      ['nix-links', { 'flake.nix': kb(40) }],
      ['sh-links', { 'install.sh': kb(8) }],
    ];
    for (const [name, files] of shapes) {
      expect(detectProjectTypeWithRationale(repo(name, { 'README.md': links(35), ...files })).type).not.toBe('documentation');
    }
  });

  test('+ bullets and README.rst lists count, and the found line names the file', () => {
    const plus = detectProjectTypeWithRationale(repo('plus-list', { 'README.md': links(35).replace(/^- /gm, '+ ') }));
    expect(plus.type).toBe('documentation');
    const rst = Array.from({ length: 35 }, (_, i) => `* \`Item ${i} <https://example.com/${i}>\`_`).join('\n');
    const r = detectProjectTypeWithRationale(repo('rst-list', { 'README.rst': rst, LICENSE: 'MIT' }));
    expect(r.type).toBe('documentation');
    expect(r.found).toEqual(['README.rst lists 35 links, no code (a list of links)']);
  });
});
