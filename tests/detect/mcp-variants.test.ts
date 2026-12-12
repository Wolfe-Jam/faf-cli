/**
 * #336: the app-type owns the slots, and `mcp` narrows to its variant from
 * the repo's facts — mcp-database (a database declared) or mcp-stateless
 * (the manifests declare none). A `slotignored` written by hand into a slot
 * the type counts opens; `faf edit project.type` rewrites the slots; `faf
 * score` names what caps the score.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { spawnSync } from 'child_process';
import { parse } from 'yaml';
import { tempDirs } from '../helpers/temp-dirs.js';
import { detectDatabase, narrowMcpType } from '../../src/detect/database.js';
import { scoreCeiling } from '../../src/core/ceiling.js';

const tempFolders = tempDirs();
afterAll(() => tempFolders.removeAll());

const CLI = join(import.meta.dir, '../../src/cli.ts');
const tmp = (tag: string): string => realpathSync(tempFolders.mkdtemp(join(tmpdir(), `faf-mcp-variants-${tag}-`)));
const plain = (s: string): string => s.replace(/\x1b\[[0-9;]*m/g, '');

function faf(dir: string, ...args: string[]): { status: number | null; out: string; lines: string[] } {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf-8', env: { ...process.env, HOME: tmp('home'), NO_COLOR: '1' } });
  const out = plain(`${r.stdout}${r.stderr}`);
  return { status: r.status, out, lines: out.split('\n').map(l => l.trim()) };
}

/** A folder with these files (paths may hold one folder level). */
function repo(tag: string, files: Record<string, string>): string {
  const dir = tmp(tag);
  for (const [name, text] of Object.entries(files)) {
    if (name.includes('/')) {mkdirSync(join(dir, name.split('/')[0]), { recursive: true });}
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

const pkg = (deps: Record<string, string>, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ name: 'acme-mcp', bin: { 'acme-mcp': 'index.js' }, dependencies: { '@modelcontextprotocol/sdk': '^1', ...deps }, ...extra });

const fafOf = (dir: string): Record<string, Record<string, unknown>> => parse(readFileSync(join(dir, 'project.faf'), 'utf-8'));
const typeLine = (dir: string): string => readFileSync(join(dir, 'project.faf'), 'utf-8').split('\n').find(l => /^ {2}type:/.test(l)) ?? '';

describe('ENGINE: detectDatabase reads the manifests as text', () => {
  test('package.json: dependencies count, devDependencies do not', () => {
    expect(detectDatabase(repo('npm', { 'package.json': pkg({ pg: '^8' }) })).database).toEqual({ name: 'PostgreSQL', dependency: 'pg', file: 'package.json' });
    const dev = detectDatabase(repo('npm-dev', { 'package.json': pkg({}, { devDependencies: { 'better-sqlite3': '^9' } }) }));
    expect(dev.database).toBeNull();
    expect(dev.checked).toEqual(['package.json']);
  });

  test('Python, Rust, Go, JVM, .NET and Swift manifests', () => {
    const cases: [Record<string, string>, string, string][] = [
      [{ 'pyproject.toml': '[project]\nname = "acme"\ndependencies = ["mcp>=1.0", "SQLAlchemy[asyncio]>=2"]\n' }, 'SQLAlchemy', 'pyproject.toml'],
      [{ 'requirements.txt': 'mcp\nasyncpg==0.29\n' }, 'PostgreSQL', 'requirements.txt'],
      [{ 'Cargo.toml': '[package]\nname = "acme"\n\n[dependencies]\nrmcp = "0.9"\nsqlx = { version = "0.8" }\n' }, 'SQLx', 'Cargo.toml'],
      [{ 'go.mod': 'module example.com/acme\n\nrequire (\n\tgithub.com/jackc/pgx/v5 v5.6.0\n)\n' }, 'PostgreSQL', 'go.mod'],
      [{ 'pom.xml': '<project><dependency><groupId>org.postgresql</groupId><artifactId>postgresql</artifactId></dependency></project>' }, 'PostgreSQL', 'pom.xml'],
      [{ 'Acme.csproj': '<Project><ItemGroup><PackageReference Include="Npgsql" Version="8.0.0" /></ItemGroup></Project>' }, 'PostgreSQL', 'Acme.csproj'],
      [{ 'Package.swift': '.package(url: "https://github.com/groue/GRDB.swift.git", from: "6.0.0")' }, 'SQLite', 'Package.swift'],
    ];
    for (const [files, name, file] of cases) {
      const found = detectDatabase(repo('eco', files)).database;
      expect(found?.name).toBe(name);
      expect(found?.file).toBe(file);
    }
  });

  test('a name inside another word is not a match', () => {
    const r = detectDatabase(repo('py-near', { 'pyproject.toml': '[project]\ndependencies = ["mcp", "postgresql-docs-helper"]\n' }));
    expect(r.database).toBeNull();
  });

  test('no manifest: nothing checked, so mcp stays mcp', () => {
    const r = detectDatabase(repo('none', { 'README.md': '# acme\n' }));
    expect(r.checked).toEqual([]);
    expect(narrowMcpType('mcp', r).type).toBe('mcp');
  });

  test('only mcp narrows; other types are left as they are', () => {
    const r = detectDatabase(repo('cli', { 'package.json': pkg({ pg: '^8' }) }));
    expect(narrowMcpType('backend', r).type).toBe('backend');
    expect(narrowMcpType('mcp', r)).toEqual({ type: 'mcp-database', note: 'mcp-database: pg in package.json' });
  });
});

describe('BRAKE: faf init narrows an MCP server from its facts', () => {
  test('no database declared → mcp-stateless: 15 slots, database and connection slotignored', () => {
    const dir = repo('init-stateless', { 'package.json': pkg({}), 'index.js': 'console.log(1)\n', 'README.md': '# acme\n' });
    expect(faf(dir, 'init').status).toBe(0);
    const data = fafOf(dir);
    expect(data.project.type).toBe('mcp-stateless');
    expect(typeLine(dir)).toContain('mcp-stateless: no database in package.json');
    expect(data.stack.database).toBe('slotignored');
    expect(data.stack.connection).toBe('slotignored');
    expect(faf(dir, 'score').out).toContain('/15 slots');
  });

  test('pg declared → mcp-database: 17 slots, database filled from the fact', () => {
    const dir = repo('init-db', { 'package.json': pkg({ pg: '^8' }), 'index.js': 'console.log(1)\n', 'README.md': '# acme\n' });
    expect(faf(dir, 'init').status).toBe(0);
    const data = fafOf(dir);
    expect(data.project.type).toBe('mcp-database');
    expect(data.stack.database).toBe('PostgreSQL');
    expect(data.stack.connection).toBe('pg');
    expect(faf(dir, 'score').out).toContain('/17 slots');
  });
});

describe('BRAKE: an MCP server is found from its SDK', () => {
  test('the v2 TypeScript SDK (@modelcontextprotocol/server)', () => {
    const dir = repo('sdk-v2', { 'package.json': JSON.stringify({ name: 'acme-mcp', bin: { acme: 'index.js' }, dependencies: { '@modelcontextprotocol/server': '^2' } }), 'index.js': 'console.log(1)\n' });
    faf(dir, 'init');
    expect(fafOf(dir).project.type).toBe('mcp-stateless');
  });

  test('a Rust crate with a binary that depends on rmcp', () => {
    const code = 'fn main() {}\n'.repeat(2000);
    const dir = repo('rmcp', {
      'Cargo.toml': '[package]\nname = "acme-mcp"\nversion = "0.1.0"\n\n[dependencies]\nrmcp = { version = "0.9", features = ["server"] }\n',
      'src/main.rs': code,
    });
    faf(dir, 'init');
    expect(fafOf(dir).project.type).toBe('mcp-stateless');
    expect(typeLine(dir)).toContain('Cargo.toml rmcp (MCP server)');
  });

  test('a Rust library that depends on rmcp is not a server', () => {
    const dir = repo('rmcp-lib', {
      'Cargo.toml': '[package]\nname = "acme-mcp-kit"\nversion = "0.1.0"\n\n[dependencies]\nrmcp = "0.9"\n',
      'src/lib.rs': 'pub fn x() {}\n'.repeat(2000),
    });
    faf(dir, 'init');
    expect(String(fafOf(dir).project.type)).not.toMatch(/^mcp/);
  });
});

describe('BRAKE: faf auto on a file that says mcp', () => {
  test('our MCPs\' shape: mcp with database and connection slotignored by hand → mcp-stateless, nothing opened', () => {
    const dir = repo('ours', {
      'package.json': pkg({}),
      'project.faf': 'project:\n  name: acme-mcp\n  type: mcp\nstack:\n  backend: Node.js\n  database: slotignored\n  connection: slotignored\n',
    });
    // Before: the score leaves them out by hand, and says so.
    const before = faf(dir, 'score');
    expect(before.lines).toContain('stack.database says slotignored, but mcp counts it: faf auto sets it from the type');
    expect(before.out).not.toContain('highest score possible');
    expect(faf(dir, 'auto').status).toBe(0);
    const data = fafOf(dir);
    expect(data.project.type).toBe('mcp-stateless');
    expect(typeLine(dir)).toContain('# found: mcp-stateless: no database in package.json');
    expect(data.stack.database).toBe('slotignored');
    expect(faf(dir, 'score').out).not.toContain('says slotignored');
  });

  test('mcp-database with database slotignored by hand: faf auto opens it and fills the fact', () => {
    const dir = repo('db-hand', {
      'package.json': pkg({ pg: '^8' }),
      'project.faf': 'project:\n  name: acme-mcp\n  type: mcp-database\nstack:\n  database: slotignored\n',
    });
    expect(faf(dir, 'auto').status).toBe(0);
    expect(fafOf(dir).stack.database).toBe('PostgreSQL');
  });

  test('a variant follows the facts: mcp-stateless gains pg → mcp-database', () => {
    const dir = repo('follows', { 'package.json': pkg({}), 'index.js': 'console.log(1)\n' });
    faf(dir, 'init');
    expect(fafOf(dir).project.type).toBe('mcp-stateless');
    writeFileSync(join(dir, 'package.json'), pkg({ pg: '^8' }));
    expect(faf(dir, 'auto').status).toBe(0);
    const data = fafOf(dir);
    expect(data.project.type).toBe('mcp-database');
    expect(data.stack.database).toBe('PostgreSQL');
  });

  test('no manifest faf reads: mcp stays mcp', () => {
    const dir = repo('bare', { 'project.faf': 'project:\n  name: acme-mcp\n  type: mcp\n', 'README.md': '# acme\n' });
    faf(dir, 'auto');
    expect(fafOf(dir).project.type).toBe('mcp');
  });
});

describe('BRAKE: #336 — a type change rewrites the slots', () => {
  test('cli → faf edit project.type mcp: its slots open, the old # found: goes; faf auto narrows it', () => {
    const dir = repo('repro', { 'package.json': JSON.stringify({ name: 'acme-tool', bin: { acme: 'cli.js' } }), 'cli.js': 'console.log(1)\n', 'README.md': '# acme\n' });
    faf(dir, 'init');
    expect(fafOf(dir).project.type).toBe('cli');
    expect(fafOf(dir).stack.backend).toBe('slotignored');
    const edit = faf(dir, 'edit', 'project.type', 'mcp');
    expect(edit.status).toBe(0);
    expect(edit.out).toContain('mcp counts stack.backend, stack.api_type, stack.runtime, stack.database, stack.connection');
    const data = fafOf(dir);
    for (const field of ['backend', 'api_type', 'runtime', 'database', 'connection']) {expect(data.stack[field]).toBe('');}
    expect(typeLine(dir)).not.toContain('found:');
    expect(faf(dir, 'score').out).toContain('/17 slots');
    faf(dir, 'auto');
    expect(fafOf(dir).project.type).toBe('mcp-stateless');
    expect(faf(dir, 'score').out).toContain('/15 slots');
  });

  test('back to cli: the slots cli leaves out are slotignored again; real values stay', () => {
    const dir = repo('back', { 'project.faf': 'project:\n  name: acme\n  type: mcp\nstack:\n  backend: Express\n  runtime: ""\n' });
    expect(faf(dir, 'edit', 'project.type', 'cli').status).toBe(0);
    const data = fafOf(dir);
    expect(data.stack.backend).toBe('Express');
    expect(data.stack.runtime).toBe('slotignored');
  });

  test('a comment of the user\'s own on the type line is kept', () => {
    const dir = repo('own-comment', { 'project.faf': 'project:\n  name: acme\n  type: cli # we ship a binary\n' });
    faf(dir, 'edit', 'project.type', 'library');
    expect(typeLine(dir)).toBe('  type: library # we ship a binary');
  });
});

describe('BRAKE: faf score names what caps the score', () => {
  test('typed words in a slot the type counts: the ceiling and the three ways out', () => {
    const dir = repo('ceiling', { 'package.json': pkg({ pg: '^8' }), 'index.js': 'console.log(1)\n' });
    faf(dir, 'init');
    faf(dir, 'edit', 'stack.database', 'None');
    const r = faf(dir, 'score');
    expect(r.out).toContain('/17 slots');
    expect(r.lines).toContain("stack.database says 'None' — this app-type needs it, so it counts as empty until filled.");
    expect(r.lines).toContain("94% is the highest score possible while these stay: stack.database 'None'.");
    expect(r.lines).toContain('Fix it yourself, ask your AI, or report it to team@faf.one');
  });

  test('no typed words: no ceiling', () => {
    const yaml = 'project:\n  name: acme\n  type: mcp-stateless\nstack:\n  database: slotignored\n';
    expect(scoreCeiling(yaml, { slots: { 'stack.database': 'slotignored' } })).toBeNull();
  });

  test('a type faf does not know decides nothing', () => {
    const yaml = 'project:\n  name: acme\n  type: spaceship\nstack:\n  database: None\n';
    expect(scoreCeiling(yaml, { slots: { 'stack.database': 'empty' } })).toBeNull();
  });
});

// The confirm-review shapes (PR #338 review).
describe('BRAKE: review — a variant set by hand is the person\'s fact', () => {
  test('mcp-database with no driver in the manifest (node:sqlite) stays mcp-database after faf auto', () => {
    const dir = repo('hand-db', { 'package.json': pkg({}), 'index.js': 'console.log(1)\n' });
    faf(dir, 'init');
    expect(fafOf(dir).project.type).toBe('mcp-stateless');
    faf(dir, 'edit', 'project.type', 'mcp-database');
    faf(dir, 'edit', 'stack.database', 'SQLite');
    faf(dir, 'auto');
    const data = fafOf(dir);
    expect(data.project.type).toBe('mcp-database');
    expect(data.stack.database).toBe('SQLite');
    expect(data.stack.connection).not.toBe('slotignored');
  });

  test('a file that keeps its own _meta: found is not replaced, and the stale # found: goes', () => {
    const dir = repo('own-meta', {
      'package.json': pkg({}),
      'project.faf': 'project:\n  name: acme-mcp\n  type: mcp # found: MCP SDK signal\n_meta:\n  note: mine\n  found: [keep, this]\n',
    });
    faf(dir, 'auto');
    const data = fafOf(dir);
    expect(data.project.type).toBe('mcp-stateless');
    expect(data._meta).toEqual({ note: 'mine', found: ['keep', 'this'] });
    expect(typeLine(dir)).not.toContain('MCP SDK signal');
  });
});

describe('ENGINE: review — only dependency lists count', () => {
  const db = (files: Record<string, string>): string | null => detectDatabase(repo('dl', files)).database?.name ?? null;
  const cargo = (deps: string): string => `[package]\nname = "acme"\nversion = "0.1.0"\n\n${deps}`;

  test('Cargo.toml: features and dev-dependencies are not dependencies; table and workspace forms are', () => {
    expect(db({ 'Cargo.toml': cargo('[dependencies]\nrmcp = "0.9"\n\n[features]\npostgres = []\n') })).toBeNull();
    expect(db({ 'Cargo.toml': cargo('[dependencies]\nrmcp = "0.9"\n\n[dev-dependencies]\nrusqlite = "0.31"\n') })).toBeNull();
    expect(db({ 'Cargo.toml': cargo('[dependencies]\nrmcp = "0.9"\n\n[dependencies.sqlx]\nversion = "0.8"\n') })).toBe('SQLx');
    expect(db({ 'Cargo.toml': cargo('[dependencies]\nsqlx.workspace = true\n') })).toBe('SQLx');
  });

  test('a Cargo workspace: the main crate\'s dependencies', () => {
    const r = detectDatabase(repo('acme', {
      'Cargo.toml': '[workspace]\nmembers = ["acme"]\n',
      'acme/Cargo.toml': cargo('[dependencies]\nrmcp = "0.9"\nsqlx = "0.8"\n'),
    }));
    expect(r.database?.name).toBe('SQLx');
  });

  test('Python: names, keywords, scripts, comments, dev extras and requirements-dev do not count', () => {
    expect(db({ 'pyproject.toml': '[project]\nname = "motor"\nkeywords = ["mcp", "duckdb"]\ndependencies = ["mcp"]\n\n[project.scripts]\nsupabase = "x:main"\n\n[project.optional-dependencies]\ndev = ["sqlalchemy"]\n' })).toBeNull();
    expect(db({ 'requirements.txt': 'mcp  # no sqlalchemy here\n' })).toBeNull();
    expect(db({ 'requirements-dev.txt': 'psycopg2-binary\n' })).toBeNull();
    expect(db({ 'requirements.txt': 'psycopg2_binary==2.9\n' })).toBe('PostgreSQL');
    expect(db({ 'pyproject.toml': '[tool.poetry.dependencies]\npython = "^3.11"\nasyncpg = "^0.29"\n' })).toBe('PostgreSQL');
    expect(db({ 'Pipfile': '[packages]\npymongo = "*"\n\n[dev-packages]\nsqlalchemy = "*"\n' })).toBe('MongoDB');
  });

  test('JVM: comments and test scope do not count', () => {
    expect(db({ 'build.gradle': 'dependencies {\n  // TODO maybe add org.postgresql later\n  testImplementation "com.h2database:h2:2.2"\n}\n' })).toBeNull();
    expect(db({ 'pom.xml': '<project><dependency><groupId>com.h2database</groupId><artifactId>h2</artifactId><scope>test</scope></dependency></project>' })).toBeNull();
    expect(db({ 'build.gradle.kts': 'dependencies {\n  implementation("org.postgresql:postgresql:42.7")\n}\n' })).toBe('PostgreSQL');
  });

  test('.NET: a package named after a known one counts', () => {
    expect(db({ 'Acme.csproj': '<Project><ItemGroup><PackageReference Include="Npgsql.EntityFrameworkCore.PostgreSQL" Version="8.0" /></ItemGroup></Project>' })).toBe('PostgreSQL');
    expect(db({ 'Acme.csproj': '<Project><ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore.Sqlite" Version="8.0" /></ItemGroup></Project>' })).toBe('Entity Framework Core');
  });
});

describe('BRAKE: review — a Rust MCP client is not a server', () => {
  test('rmcp over several lines (rustfmt) with features ["client"] → not mcp', () => {
    const dir = repo('rmcp-client-multiline', {
      'Cargo.toml': '[package]\nname = "acme-agent"\nversion = "0.1.0"\n\n[dependencies]\nrmcp = { version = "0.8", features = [\n    "client",\n    "transport-child-process",\n] }\nclap = "4"\n',
      'src/main.rs': 'fn main() {}\n'.repeat(2000),
    });
    faf(dir, 'init');
    expect(String(fafOf(dir).project.type)).not.toMatch(/^mcp/);
  });

  test('rmcp over several lines with features ["server"] → mcp', () => {
    const dir = repo('rmcp-server-multiline', {
      'Cargo.toml': '[package]\nname = "acme-mcp"\nversion = "0.1.0"\n\n[dependencies]\nrmcp = { version = "0.9", features = [\n    "server",\n    "transport-io",\n] }\ntokio = "1"\n',
      'src/main.rs': 'fn main() {}\n'.repeat(2000),
    });
    faf(dir, 'init');
    expect(String(fafOf(dir).project.type)).toMatch(/^mcp/);
  });

  test('rmcp with features ["client"] → not mcp', () => {
    const dir = repo('rmcp-client', {
      'Cargo.toml': '[package]\nname = "acme-agent"\nversion = "0.1.0"\n\n[dependencies]\nrmcp = { version = "0.8", features = ["client"] }\nclap = "4"\n',
      'src/main.rs': 'fn main() {}\n'.repeat(2000),
    });
    faf(dir, 'init');
    expect(String(fafOf(dir).project.type)).not.toMatch(/^mcp/);
  });
});

describe('BRAKE: review — the ceiling counts the type\'s slots', () => {
  test('a real value in a slot the type leaves out counts too: the ceiling never sits below the score', () => {
    // cli counts 12; hosting None caps one; backend holds a real value the kernel counts (13 in all)
    const yaml = 'project:\n  name: acme\n  type: cli\nstack:\n  hosting: None\n  backend: Express\n';
    const c = scoreCeiling(yaml, { slots: { 'stack.hosting': 'empty', 'stack.backend': 'populated' } });
    expect(c).toEqual({ ceiling: 92, causes: ["stack.hosting 'None'"] });
  });

  test('cli without the enterprise markers: hosting None caps it at 11/12, out-of-type words cap nothing', () => {
    const yaml = 'project:\n  name: acme\n  type: cli\nstack:\n  hosting: None\n  database: None\n  backend: N/A\n';
    const c = scoreCeiling(yaml, { slots: { 'stack.hosting': 'empty', 'stack.database': 'empty', 'stack.backend': 'empty' } });
    expect(c).toEqual({ ceiling: 91, causes: ["stack.hosting 'None'"] });
  });

  test('a typed 6W is the person\'s to fill: no cap', () => {
    const yaml = 'project:\n  name: acme\n  type: mcp-stateless\nstack:\n  hosting: None\nhuman_context:\n  who: N/A\n';
    const c = scoreCeiling(yaml, { slots: { 'stack.hosting': 'empty', 'human_context.who': 'empty' } });
    expect(c).toEqual({ ceiling: 93, causes: ["stack.hosting 'None'"] });
  });
});
