/**
 * WJTTC — an MCP SDK declared in the workspace member that names the project (#349)
 *
 * ENGINE: a private, nameless or code-less named npm/pnpm workspace root whose picked member is
 *         named as an MCP server (`mcp` in its package name or folder) and
 *         depends on the MCP SDK is an MCP server (`mcp`, then narrowed to
 *         `mcp-stateless` or `mcp-database`), with the member named in `found`.
 * BRAKE:  the root's own signals win first (bin → cli, Svelte → framework); a
 *         member not named as an MCP server doesn't count, however many deps it
 *         has (n8n's packages/cli); members under examples/ or docs/ never count;
 *         a root that names itself is the project unless it holds no code at
 *         all, and then only a member named like the folder counts (#349);
 *         dev dependencies and an
 *         empty version don't count; a broken member manifest is skipped.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { detectProjectTypeWithRationale } from '../../src/detect/scanner.js';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';
import { detectDatabase } from '../../src/detect/database.js';

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'faf-mcp-member-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
/** A project folder named `acme-mcp` (the name the picker matches) with `files`. */
function repo(files: Record<string, string>, folder = 'acme-mcp'): string {
  const dir = join(root, String(n++), folder);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const json = (v: unknown) => `${JSON.stringify(v)}\n`;
const SDK = { '@modelcontextprotocol/sdk': '^1.0.0' };
const type = (dir: string) => detectProjectTypeWithRationale(dir).type;

describe('ENGINE: the SDK in the member that names the project makes it an MCP server', () => {
  test('private npm workspace, lone member packages/mcp-server: mcp, found names it', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/mcp-server/package.json': json({ name: '@acme/server', dependencies: SDK }),
    }, 'acme');
    const got = detectProjectTypeWithRationale(dir);
    expect(got.type).toBe('mcp');
    expect(got.found.join(' ')).toContain('packages/mcp-server/package.json @modelcontextprotocol/sdk');
  });

  test('nameless, not-private root; member named like the folder: mcp', () => {
    const dir = repo({
      'package.json': json({ workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
      'packages/docs/package.json': json({ name: 'docs' }),
    });
    expect(type(dir)).toBe('mcp');
  });

  test('pnpm-workspace.yaml member list, @modelcontextprotocol/server: mcp', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true }),
      'pnpm-workspace.yaml': 'packages:\n  - "apps/*"\n',
      'apps/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { '@modelcontextprotocol/server': '^2.0.0' } }),
    });
    expect(type(dir)).toBe('mcp');
  });

  test('the full read narrows it: no database → mcp-stateless', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-stateless');
  });

  test('the full read narrows it: a driver in the member → mcp-database', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { ...SDK, pg: '^8.0.0' } }),
    });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-database');
  });
});

describe('BRAKE: only the picked member of a workspace root, only runtime dependencies', () => {
  test('a root that names a package is the project: an SDK in examples/* does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'acme-lib', workspaces: ['examples/*'], main: 'index.js' }),
      'examples/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('the SDK as a dev dependency of the member does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', devDependencies: SDK }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('an SDK in a member the picker does not choose does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp' }),
      'packages/tools/package.json': json({ name: 'tools', dependencies: SDK }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('a broken member manifest is skipped, not thrown', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': '{ "name": "acme-mcp", "dependencies": ',
    });
    expect(() => type(dir)).not.toThrow();
    expect(type(dir)).not.toMatch(/^mcp/);
  });
});

describe('BRAKE: the member must be the MCP server, and the root speaks first (#352 review)', () => {
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`dep-${i}`, '^1.0.0']));

  test('a platform whose main member uses the SDK among many deps (n8n shape) is not mcp', () => {
    const dir = repo({
      'package.json': json({ name: 'n8n-monorepo', private: true }),
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
      'packages/cli/package.json': json({ name: 'n8n', bin: { n8n: 'bin/n8n' }, dependencies: { ...many, ...SDK, pg: '^8.0.0' } }),
      'packages/editor-ui/package.json': json({ name: 'n8n-editor-ui' }),
    }, 'n8n');
    expect(type(dir)).not.toMatch(/^mcp/);
    expect(authorFafFromRepo(dir).project?.type).not.toMatch(/^mcp/);
  });

  test('a lone member not named as MCP (packages/server) does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/server/package.json': json({ name: '@acme/server', dependencies: SDK }),
    }, 'acme');
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('a Next app that uses the SDK as a client (apps/web) does not count', () => {
    const dir = repo({
      'package.json': json({ private: true, workspaces: ['apps/*'] }),
      'apps/web/package.json': json({ name: 'acme-web', dependencies: { next: '^15.0.0', react: '^19.0.0', ...SDK } }),
    }, 'acme');
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('the root has a bin: cli, whatever packages/plugin-mcp declares', () => {
    const dir = repo({
      'package.json': json({ name: 'acme', private: true, bin: { acme: 'cli.js' }, workspaces: ['packages/*'] }),
      'packages/plugin-mcp/package.json': json({ name: 'plugin-mcp', dependencies: SDK }),
    }, 'acme');
    expect(type(dir)).toBe('cli');
  });

  test('a private Svelte workspace stays framework, whatever packages/mcp declares', () => {
    const dir = repo({
      'package.json': json({ private: true, workspaces: ['packages/*'], devDependencies: { svelte: '^5.0.0', '@sveltejs/kit': '^2.0.0' } }),
      'packages/mcp/package.json': json({ name: 'mcp', dependencies: SDK }),
    }, 'acme');
    expect(type(dir)).toBe('framework');
  });

  test('a lone examples/mcp-demo member never types the repo', () => {
    const dir = repo({
      'package.json': json({ name: 'acme', private: true, workspaces: ['examples/*'], devDependencies: { vite: '^6.0.0' } }),
      'src/index.ts': 'export {};\n',
      'examples/mcp-demo/package.json': json({ name: 'mcp-demo', dependencies: SDK }),
    }, 'acme');
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('an empty SDK version does not count (read as the root reads it)', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { '@modelcontextprotocol/sdk': '' } }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });
});

describe('a named, not-private root with no code of its own is a workspace root (#349)', () => {
  test('root named, not private, no entry field; member acme-mcp declares the SDK: mcp', () => {
    const dir = repo({
      'package.json': json({ name: 'acme-mcp-monorepo', workspaces: ['packages/*'], devDependencies: { typescript: '^5.0.0' } }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    const got = detectProjectTypeWithRationale(dir);
    expect(got.type).toBe('mcp');
    expect(got.found.join(' ')).toContain('packages/acme-mcp/package.json @modelcontextprotocol/sdk');
  });

  test('the full read narrows it: a driver in the member → mcp-database', () => {
    const dir = repo({
      'package.json': json({ name: 'acme', workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { ...SDK, pg: '^8.0.0' } }),
    });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-database');
  });

  for (const [field, value] of [['main', 'dist/index.js'], ['exports', './dist/index.js'], ['bin', 'cli.js'], ['module', 'esm.js'], ['types', 'index.d.ts']] as const) {
    test(`a root with "${field}" ships code: it is the project, the member does not count`, () => {
      const dir = repo({
        'package.json': json({ name: 'acme', workspaces: ['packages/*'], [field]: value }),
        'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
      });
      expect(type(dir)).not.toMatch(/^mcp/);
    });
  }

  test('a root index.js, npm default entry, ships code: the member does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'acme', workspaces: ['packages/*'] }),
      'index.js': 'module.exports = {};\n',
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    expect(type(dir)).not.toMatch(/^mcp/);
  });

  test('a code-less named root with runtime deps of its own reads only a member named like the folder', () => {
    const dir = repo({
      'package.json': json({ name: 'acme', workspaces: ['packages/*'], dependencies: { express: '^4.0.0' } }),
      'packages/mcp-server/package.json': json({ name: 'mcp-server', dependencies: SDK }),
    }, 'acme');
    expect(type(dir)).not.toMatch(/^mcp/);
  });
});

describe('BRAKE: a named root that is the app stays the app (#358 review)', () => {
  const member = { 'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }) };
  const named = (extra: Record<string, unknown>) => json({ name: 'acme-mcp', workspaces: ['packages/*'], ...extra });
  const cases: Array<[string, Record<string, string>]> = [
    ['a start script + src/index.ts', { 'package.json': named({ scripts: { start: 'bun src/index.ts' } }), 'src/index.ts': 'export {};\n' }],
    ['a root index.ts', { 'package.json': named({}), 'index.ts': 'export {};\n' }],
    ['a root index.mjs', { 'package.json': named({}), 'index.mjs': 'export {};\n' }],
    ['a root server.js', { 'package.json': named({}), 'server.js': 'require("http");\n' }],
    ['files: [lib] + lib/index.js', { 'package.json': named({ files: ['lib'] }), 'lib/index.js': '\n' }],
    ['publishConfig + peerDependencies', { 'package.json': named({ publishConfig: { main: 'dist/index.js' }, peerDependencies: { zod: '^3' } }) }],
    ['Next.js in devDependencies + next.config.js', { 'package.json': named({ devDependencies: { next: '^15', react: '^19' } }), 'next.config.js': 'module.exports = {};\n' }],
    ['Astro in devDependencies + astro.config.mjs', { 'package.json': named({ devDependencies: { astro: '^5' } }), 'astro.config.mjs': 'export default {};\n' }],
    ['a Django project beside it', { 'package.json': named({}), 'pyproject.toml': '[project]\nname = "acme"\ndependencies = ["django"]\n', 'manage.py': '\n' }],
  ];
  for (const [label, files] of cases) {
    test(`${label}: not mcp`, () => {
      expect(type(repo({ ...files, ...member }))).not.toMatch(/^mcp/);
    });
  }

  test('tooling configs at the root do not count as code', () => {
    const dir = repo({ 'package.json': named({ devDependencies: { eslint: '^9', vitest: '^3' } }), 'eslint.config.js': '\n', 'vitest.config.ts': '\n', 'turbo.json': '{}\n', ...member });
    expect(type(dir)).toBe('mcp');
  });

  test('an empty main or a null one is no code', () => {
    expect(type(repo({ 'package.json': named({ main: '' }), ...member }))).toBe('mcp');
    expect(type(repo({ 'package.json': named({ main: null }), ...member }))).toBe('mcp');
  });

  test('a named root reads only the member named like the folder: a lone packages/mcp does not count', () => {
    const dir = repo({ 'package.json': named({}), 'packages/mcp/package.json': json({ name: '@acme/mcp', dependencies: SDK }) });
    expect(type(dir)).not.toMatch(/^mcp/);
  });
});

describe('BRAKE: the database check reads no member of a named root that is not code-less (#358 review)', () => {
  test('a Django root with js/tools declaring pg: the database slot stays open', () => {
    const dir = repo({
      'package.json': json({ name: 'acme', workspaces: ['js/*'] }),
      'pyproject.toml': '[project]\nname = "acme"\ndependencies = ["django"]\n',
      'manage.py': '\n',
      'js/tools/package.json': json({ name: 'acme-tools', dependencies: { pg: '^8' } }),
    }, 'acme');
    expect(authorFafFromRepo(dir).stack?.database ?? '').not.toBe('PostgreSQL');
  });

  test('a named root with a lone packages/seed (mongoose): no database read', () => {
    const dir = repo({
      'package.json': json({ name: 'acme', workspaces: ['packages/*'], devDependencies: { typescript: '^5' } }),
      'packages/seed/package.json': json({ name: 'seed', dependencies: { mongoose: '^8' } }),
    }, 'acme');
    expect(detectDatabase(dir).database).toBeNull();
  });
});
