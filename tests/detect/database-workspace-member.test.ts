/**
 * WJTTC — a database declared in the workspace member that names the project (#339)
 *
 * ENGINE: for an npm, pnpm or uv workspace, the database check reads the member
 *         that names the project (the rule a Cargo workspace already uses), after
 *         the root's own manifest. An MCP server whose driver is in that member
 *         is `mcp-database`, not `mcp-stateless`.
 * BRAKE:  only a workspace root's member is read (a root that is a package is
 *         the project), only once every root manifest declared none, only a
 *         member the root declares, does not exclude and the rule picks; dev
 *         dependencies don't count; nothing outside the project is read.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { detectDatabase, narrowMcpType } from '../../src/detect/database.js';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'faf-db-member-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
/** A project folder named `acme-mcp` (the name the picker matches) with `files`. */
function repo(files: Record<string, string>): string {
  const dir = join(root, String(n++), 'acme-mcp');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const json = (v: unknown) => `${JSON.stringify(v)}\n`;
const SDK = { '@modelcontextprotocol/sdk': '^1.0.0' };

describe('ENGINE: the member that names the project is read', () => {
  test('npm workspaces (array): the driver in packages/acme-mcp makes it mcp-database', () => {
    const dir = repo({
      'package.json': json({ name: 'acme-mcp-root', private: true, workspaces: ['packages/*'], dependencies: SDK }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { ...SDK, pg: '^8.0.0' } }),
      'packages/docs/package.json': json({ name: 'docs' }),
    });
    const check = detectDatabase(dir);
    expect(check.database).toEqual({ name: 'PostgreSQL', dependency: 'pg', file: 'packages/acme-mcp/package.json' });
    expect(narrowMcpType('mcp', check)).toEqual({ type: 'mcp-database', note: 'mcp-database: pg in packages/acme-mcp/package.json' });
  });

  test('npm workspaces ({ packages }) and a scoped name: @acme/acme-mcp is matched by its name without the scope', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: { packages: ['apps/*'] } }),
      'apps/server/package.json': json({ name: '@acme/acme-mcp', dependencies: { mongodb: '^6.0.0' } }),
      'apps/web/package.json': json({ name: '@acme/web' }),
    });
    expect(detectDatabase(dir).database?.file).toBe('apps/server/package.json');
  });

  test('a database fact for any type: a monorepo root\'s main member\'s driver is its database', () => {
    const dir = repo({
      'package.json': json({ private: true, workspaces: ['packages/*'], dependencies: { express: '^4.0.0' } }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database?.name).toBe('PostgreSQL');
  });

  test('pnpm-workspace.yaml alone (no package.json): its member is read', () => {
    const dir = repo({
      'pnpm-workspace.yaml': 'packages:\n  - srv\n',
      'srv/package.json': json({ name: 'srv', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database?.file).toBe('srv/package.json');
  });

  test('pnpm-workspace.yaml: the only member is read', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true }),
      'pnpm-workspace.yaml': 'packages:\n  - "packages/*"\n',
      'packages/server/package.json': json({ name: 'server', dependencies: { mysql2: '^3.0.0' } }),
    });
    expect(detectDatabase(dir).database?.dependency).toBe('mysql2');
  });

  test('uv workspace (virtual root): the member python.ts picks is read, its name normalised (acme_mcp)', () => {
    const dir = repo({
      'pyproject.toml': '[tool.uv.workspace]\nmembers = ["packages/*"]\n',
      'packages/server/pyproject.toml': '[project]\nname = "acme_mcp"\nversion = "0.1.0"\ndependencies = ["mcp>=1.0", "psycopg[binary]>=3"]\n',
      'packages/other/pyproject.toml': '[project]\nname = "other"\nversion = "0.1.0"\n',
    });
    const check = detectDatabase(dir);
    expect(check.database?.file).toBe('packages/server/pyproject.toml');
    expect(check.checked).toContain('packages/server/pyproject.toml');
  });

  test('end to end: the root declares the SDK (a member-only SDK is #349), the member the driver → type mcp-database', () => {
    const dir = repo({
      'README.md': '# acme-mcp\n',
      'package.json': json({ name: 'acme-mcp-root', private: true, workspaces: ['packages/*'], dependencies: SDK }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { ...SDK, pg: '^8.0.0' } }),
      'packages/acme-mcp/src/index.ts': 'import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";\n',
    });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-database');
  });

  test('no database anywhere: mcp-stateless, and the note names the member it read', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], dependencies: SDK }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: SDK }),
    });
    expect(narrowMcpType('mcp', detectDatabase(dir)).note).toBe('mcp-stateless: no database in package.json, packages/acme-mcp/package.json');
  });
});

describe('BRAKE: only the picked member, only runtime dependencies, only inside the project', () => {
  test('two members, neither named like the project: none is read', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/alpha/package.json': json({ name: 'alpha', dependencies: { pg: '^8.0.0' } }),
      'packages/beta/package.json': json({ name: 'beta' }),
    });
    const check = detectDatabase(dir);
    expect(check.database).toBeNull();
    expect(check.checked).toEqual(['package.json']);
  });

  test('a folder the root does not declare is not read', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('a driver only in the member\'s devDependencies does not count', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', devDependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('`!` and `**` patterns are passed over', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['!packages/acme-mcp', 'apps/**'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
      'apps/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('a member folder that links out of the project is not read', () => {
    const outside = join(root, 'outside-member');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'package.json'), json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }));
    const dir = repo({ 'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'] }) });
    mkdirSync(join(dir, 'packages'), { recursive: true });
    symlinkSync(outside, join(dir, 'packages', 'acme-mcp'));
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('the root\'s own database still wins', () => {
    const dir = repo({
      'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], dependencies: { postgres: '^3.0.0' } }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database?.file).toBe('package.json');
  });

  test('a root that is a package is the project: its examples/* member is not read (npm and uv)', () => {
    const npm = repo({
      'package.json': json({ name: 'acme-mcp', workspaces: ['examples/*'], dependencies: SDK }),
      'examples/todo/package.json': json({ name: 'todo-example', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(npm).database).toBeNull();
    const uv = repo({
      'pyproject.toml': '[project]\nname = "acme-mcp"\nversion = "0.1.0"\ndependencies = ["mcp"]\n\n[tool.uv.workspace]\nmembers = ["examples/*"]\n',
      'examples/demo/pyproject.toml': '[project]\nname = "demo"\nversion = "0.1.0"\ndependencies = ["sqlalchemy"]\n',
    });
    expect(detectDatabase(uv).database).toBeNull();
  });

  test('a database in any root manifest beats a member: the root pyproject.toml over an npm member', () => {
    const dir = repo({
      'package.json': json({ private: true, workspaces: ['web'] }),
      'web/package.json': json({ name: 'web', dependencies: { '@supabase/supabase-js': '^2.0.0' } }),
      'pyproject.toml': '[project]\nname = "acme-mcp"\nversion = "0.1.0"\ndependencies = ["mcp", "asyncpg"]\n',
    });
    expect(detectDatabase(dir).database?.file).toBe('pyproject.toml');
  });

  test('an excluded member is not read: npm `!`, pnpm `!`, uv `exclude`', () => {
    const npm = repo({
      'package.json': json({ private: true, workspaces: ['packages/*', '!packages/acme-mcp'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(npm).database).toBeNull();
    const pnpm = repo({
      'pnpm-workspace.yaml': 'packages:\n  - "packages/*"\n  - "!packages/acme-mcp"\n',
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(pnpm).database).toBeNull();
    const uv = repo({
      'pyproject.toml': '[tool.uv.workspace]\nmembers = ["packages/*"]\nexclude = ["packages/acme-mcp"]\n',
      'packages/acme-mcp/pyproject.toml': '[project]\nname = "acme-mcp"\nversion = "0.1.0"\ndependencies = ["asyncpg"]\n',
    });
    expect(detectDatabase(uv).database).toBeNull();
  });

  test('pnpm-workspace.yaml is the member list when present: package.json `workspaces` is not read', () => {
    const dir = repo({
      'package.json': json({ private: true, workspaces: ['legacy/*'] }),
      'pnpm-workspace.yaml': 'packages:\n  - other\n',
      'legacy/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('a member manifest over 512 KB is not read', () => {
    const dir = repo({
      'package.json': json({ private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' }, description: 'x'.repeat(600 * 1024) }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });

  test('a private root with dependencies of its own may be the server: a lone examples/* member is not read', () => {
    const dir = repo({
      'package.json': json({ name: 'acme-mcp', private: true, workspaces: ['examples/*'], dependencies: SDK }),
      'examples/todo/package.json': json({ name: 'todo-example', dependencies: { pg: '^8.0.0' } }),
    });
    expect(detectDatabase(dir).database).toBeNull();
    expect(narrowMcpType('mcp', detectDatabase(dir)).type).toBe('mcp-stateless');
  });

  test('a member manifest over 512 KB in bytes is not read, though shorter in characters', () => {
    const dir = repo({
      'package.json': json({ private: true, workspaces: ['packages/*'] }),
      'packages/acme-mcp/package.json': json({ name: 'acme-mcp', dependencies: { pg: '^8.0.0' }, description: '\u20ac'.repeat(200 * 1024) }),
    });
    expect(detectDatabase(dir).database).toBeNull();
  });
});
