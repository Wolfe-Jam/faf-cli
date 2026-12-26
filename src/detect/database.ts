/**
 * The database a repo's manifest declares: a driver, client or ORM among its
 * runtime dependencies. Read as text from the root's manifests (and, for
 * Rust, the main crate's Cargo.toml); nothing is run or installed. Only the
 * dependency lists are read — never names, keywords, scripts, comments, or
 * dev and test dependencies (they are for tests or tooling, not the server):
 *   - package.json: `dependencies`, `optionalDependencies`;
 *   - pyproject.toml: `[project] dependencies`, `[tool.poetry.dependencies]`;
 *     setup.py / setup.cfg: `install_requires`; Pipfile: `[packages]`;
 *     requirements.txt (not requirements-dev and the like);
 *   - Cargo.toml: the main crate's non-optional `[dependencies]`;
 *   - go.mod: `require`;
 *   - pom.xml: `<dependency>` blocks not in test scope; Gradle: dependency
 *     lines other than the test configurations;
 *   - *.csproj: `PackageReference` (a package named after a known one counts:
 *     `Npgsql.EntityFrameworkCore.PostgreSQL`);
 *   - Package.swift: package URLs.
 *
 * Then, when no root manifest declares one, a workspace root's main member
 * (the one that names the project: workspace-member.ts for npm and pnpm,
 * python.ts's mainUvMember for uv): its package.json or Python manifests.
 *
 * `checked` lists the manifests read. A repo with no manifest faf reads has
 * nothing checked, so "no database" is not a fact there: callers decide
 * nothing from it (an `mcp` server stays `mcp`).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { crateDependsOn, crateSource, mainCrate, tableText } from './cargo.js';
import { scanUpToLast, upToLast } from './text-scan.js';
import { mainNpmMember } from './workspace-member.js';
import { mainUvMember } from './python.js';

export interface DatabaseFact {
  /** The database it names, for the `database` slot (`PostgreSQL`). */
  name: string;
  /** The dependency that says so (`pg`). */
  dependency: string;
  /** The manifest it is declared in (`package.json`). */
  file: string;
}

export interface DatabaseCheck {
  database: DatabaseFact | null;
  /** The manifests read (empty: nothing was checked). */
  checked: string[];
}

/** A manifest larger than this is not read (a vendored lockfile, not a manifest). */
const MAX_MANIFEST_BYTES = 512 * 1024;

const NPM: Record<string, string> = {
  pg: 'PostgreSQL', postgres: 'PostgreSQL', '@neondatabase/serverless': 'PostgreSQL',
  '@vercel/postgres': 'PostgreSQL', '@electric-sql/pglite': 'PostgreSQL',
  mysql: 'MySQL', mysql2: 'MySQL', '@planetscale/database': 'MySQL',
  'better-sqlite3': 'SQLite', sqlite3: 'SQLite', sqlite: 'SQLite', '@libsql/client': 'libSQL',
  mongodb: 'MongoDB', mongoose: 'MongoDB',
  '@prisma/client': 'Prisma', 'drizzle-orm': 'Drizzle', typeorm: 'TypeORM',
  sequelize: 'Sequelize', knex: 'Knex', kysely: 'Kysely',
  '@supabase/supabase-js': 'Supabase', duckdb: 'DuckDB', '@duckdb/node-api': 'DuckDB',
};

const PYTHON: Record<string, string> = {
  psycopg: 'PostgreSQL', psycopg2: 'PostgreSQL', 'psycopg2-binary': 'PostgreSQL', asyncpg: 'PostgreSQL',
  pymysql: 'MySQL', mysqlclient: 'MySQL', aiomysql: 'MySQL',
  aiosqlite: 'SQLite', pymongo: 'MongoDB', motor: 'MongoDB',
  sqlalchemy: 'SQLAlchemy', sqlmodel: 'SQLModel', peewee: 'Peewee', 'tortoise-orm': 'Tortoise ORM',
  duckdb: 'DuckDB', supabase: 'Supabase', 'libsql-client': 'libSQL',
};

const RUST: Record<string, string> = {
  sqlx: 'SQLx', diesel: 'Diesel', rusqlite: 'SQLite', 'sea-orm': 'SeaORM',
  'tokio-postgres': 'PostgreSQL', postgres: 'PostgreSQL', mongodb: 'MongoDB',
  libsql: 'libSQL', duckdb: 'DuckDB', redb: 'redb', sled: 'sled',
};

const GO: Record<string, string> = {
  'github.com/lib/pq': 'PostgreSQL', 'github.com/jackc/pgx': 'PostgreSQL',
  'github.com/go-sql-driver/mysql': 'MySQL', 'github.com/mattn/go-sqlite3': 'SQLite',
  'modernc.org/sqlite': 'SQLite', 'gorm.io/gorm': 'GORM', 'go.mongodb.org/mongo-driver': 'MongoDB',
  'github.com/jmoiron/sqlx': 'sqlx', 'entgo.io/ent': 'Ent',
};

/** JVM coordinates, matched as text in pom.xml and Gradle files. */
const JVM: Record<string, string> = {
  'org.postgresql': 'PostgreSQL', 'mysql-connector': 'MySQL', 'com.h2database': 'H2',
  'sqlite-jdbc': 'SQLite', 'hibernate-core': 'Hibernate', 'spring-boot-starter-data-jpa': 'JPA',
  'spring-boot-starter-jdbc': 'JDBC', 'spring-boot-starter-data-mongodb': 'MongoDB',
  'mongodb-driver': 'MongoDB', 'org.jooq': 'jOOQ', 'exposed-core': 'Exposed',
};

const DOTNET: Record<string, string> = {
  Npgsql: 'PostgreSQL', 'Microsoft.EntityFrameworkCore': 'Entity Framework Core',
  'Microsoft.Data.Sqlite': 'SQLite', MySqlConnector: 'MySQL', 'MySql.Data': 'MySQL',
  'MongoDB.Driver': 'MongoDB', Dapper: 'Dapper', LiteDB: 'LiteDB',
  'Microsoft.Data.SqlClient': 'SQL Server', 'System.Data.SqlClient': 'SQL Server',
};

/** Swift packages, matched by their repository name in Package.swift. */
const SWIFT: Record<string, string> = {
  'GRDB.swift': 'SQLite', 'SQLite.swift': 'SQLite', 'postgres-nio': 'PostgreSQL',
  'mysql-nio': 'MySQL', 'fluent': 'Fluent', 'MongoKitten': 'MongoDB',
};

function readSmall(path: string): string | null {
  try {
    if (!statSync(path).isFile() || statSync(path).size > MAX_MANIFEST_BYTES) {return null;}
    return readFileSync(path, 'utf-8');
  } catch {
    return null;
  }
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A Python distribution name, normalized (PEP 503): `Psycopg2_Binary` → `psycopg2-binary`. */
const pyName = (s: string): string => s.trim().toLowerCase().replace(/[-_.]+/g, '-');

/** The distribution name a requirement string starts with (`SQLAlchemy[asyncio]>=2` → `sqlalchemy`). */
function requirementName(req: string): string | null {
  const m = req.trim().match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/);
  return m ? pyName(m[1]) : null;
}

/** The quoted strings of the TOML/Python list that follows `key =` (multi-line). */
function listAfter(text: string, key: RegExp): string[] {
  const m = key.exec(text);
  if (!m) {return [];}
  const open = text.indexOf('[', m.index + m[0].length - 1);
  return open < 0 ? [] : listAt(text, open);
}

/** The `[` that opens a value right after `at`, past spaces and newlines, or -1. */
function openingBracket(text: string, at: number): number {
  let i = at;
  while (i < text.length && /\s/.test(text[i])) {i++;}
  return text[i] === '[' ? i : -1;
}

/** The index of the quote that closes a string opening at `i`, or -1 when
 *  no string opens there. */
function stringEnd(text: string, i: number): number {
  const q = text[i];
  if (q !== '"' && q !== "'") {return -1;}
  let j = i + 1;
  while (j < text.length && text[j] !== q) {j += text[j] === '\\' ? 2 : 1;}
  return j;
}

/** How many brackets are open at `upTo`, strings and comments aside: 0 for a
 *  top-level statement, more for a keyword argument inside a call. */
function openBrackets(text: string, upTo: number): number {
  let depth = 0;
  for (let i = 0; i < upTo; i++) {
    const close = stringEnd(text, i);
    if (close >= 0) {i = close; continue;}
    const c = text[i];
    if (c === '#') {i = text.indexOf('\n', i); if (i < 0) {break;}} else if ('[({'.includes(c)) {depth++;} else if (')]}'.includes(c)) {depth = Math.max(0, depth - 1);}
  }
  return depth;
}

/** Whether a Python line has a comment, a `#` inside a string aside. */
function hasComment(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    const close = stringEnd(line, i);
    if (close >= 0) {i = close;} else if (line[i] === '#') {return true;}
  }
  return false;
}

/** The index of the newline that ends the line `i` is on (the text's length
 *  when it has none). */
function lineEnd(text: string, i: number): number {
  const nl = text.indexOf('\n', i);
  return nl < 0 ? text.length : nl;
}

/** Where reading resumes past a comment (just before its newline, which still
 *  ends a statement) or a backslash line continuation (past its newline), or
 *  -1 when neither starts at `i`. */
function skippedTo(text: string, i: number): number {
  if (text[i] === '#') {return lineEnd(text, i) - 1;}
  const continued = text[i] === '\\' && (text[i + 1] === '\n' || text.startsWith('\r\n', i + 1));
  return continued ? lineEnd(text, i) : -1;
}

/** The bracket depth after `c`, or -1 when `c` ends the value (one of `ends`
 *  at depth 0). A `,` or newline inside brackets leaves the depth as it is. */
function stepDepth(c: string, depth: number, ends: string): number {
  if ('[({'.includes(c)) {return depth + 1;}
  if (!ends.includes(c)) {return depth;}
  if (depth === 0) {return -1;}
  return c === ',' || c === '\n' ? depth : depth - 1;
}

/** The value starting at `at`, and where each `[` at its top level opens (as
 *  text indexes). A keyword argument's value ends at its own `,` or `)`; a
 *  top-level statement's (`statement`) also at the end of its line. */
function argumentValue(text: string, at: number, statement: boolean): { value: string; lists: number[] } {
  const lists: number[] = [];
  const ends = statement ? ')]},\n' : ')]},';
  let depth = 0;
  let i = at;
  for (; i < text.length; i++) {
    const close = stringEnd(text, i);
    if (close >= 0) {i = close; continue;}
    const c = text[i];
    if (c === '[' && depth === 0) {lists.push(i);}
    const skip = skippedTo(text, i);
    if (skip >= 0) {i = skip; continue;}
    const next = stepDepth(c, depth, ends);
    if (next < 0) {break;}
    depth = next;
  }
  return { value: text.slice(at, i), lists };
}

/** The list a top-level `name = [...]` binds, or none. */
function boundList(text: string, name: string): string[] {
  const bound = new RegExp(`^${name}\\s*=`, 'm').exec(text);
  const at = bound ? openingBracket(text, bound.index + bound[0].length) : -1;
  return at >= 0 ? listAt(text, at) : [];
}

/** The requirements an `install_requires` value names: its own lists and the
 *  top-level lists its names are bound to (`BASE + ["psycopg2"]`). */
function valueRequirements(text: string, start: number, statement: boolean): string[] {
  const { value, lists } = argumentValue(text, start, statement);
  const names = value.replace(/\[[\s\S]*?\]|"[^"]*"|'[^']*'/g, ' ').match(/\b[A-Za-z_]\w*\b/g) ?? [];
  return [...lists.flatMap(at => listAt(text, at)), ...names.flatMap(n => boundList(text, n))];
}

/** setup.py's `install_requires`. A commented-out line, `extras_require`,
 *  `keywords` or any later list never counts; a mention that names no list
 *  is passed over (#340). */
function setupPyRequires(text: string): string[] {
  for (const m of text.matchAll(/\binstall_requires\s*=/g)) {
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    if (hasComment(text.slice(lineStart, m.index))) {continue;}
    const found = valueRequirements(text, m.index + m[0].length, openBrackets(text, m.index) === 0);
    if (found.length > 0) {return found;}
  }
  return [];
}

/** The quoted strings of the list that opens at `open`, to its own `]`. */
function listAt(text: string, open: number): string[] {
  // The strings up to the list's own `]`: a `]` inside a string
  // (`"SQLAlchemy[asyncio]"`) is not the end, and a `#` comment is skipped.
  const out: string[] = [];
  let i = open + 1;
  while (i < text.length && text[i] !== ']') {
    const c = text[i];
    if (c === '#') {
      const nl = text.indexOf('\n', i);
      i = nl < 0 ? text.length : nl;
    } else if (c === '"' || c === "'") {
      const end = text.indexOf(c, i + 1);
      if (end < 0) {break;}
      out.push(text.slice(i + 1, end));
      i = end + 1;
    } else {
      i++;
    }
  }
  return out;
}

/** The keys of a TOML table (`[packages]`), comments left out. */
function tableKeys(text: string, table: string): string[] {
  const body = tableText(text, table) ?? '';
  return [...body.matchAll(/^[^\S\r\n\u2028\u2029]*["']?([A-Za-z0-9][A-Za-z0-9._-]*)["']?\s*=/gm)].map(x => x[1]);
}

/** The Python requirement names a manifest declares at runtime. */
function pythonRequirements(file: string, text: string): string[] {
  const names: (string | null)[] = [];
  if (file === 'pyproject.toml') {
    const project = tableText(text, 'project') ?? '';
    names.push(...listAfter(project, /^[^\S\r\n\u2028\u2029]*dependencies\s*=/m).map(requirementName));
    names.push(...tableKeys(text, 'tool.poetry.dependencies').map(pyName));
  } else if (file === 'setup.py') {
    names.push(...setupPyRequires(text).map(requirementName));
  } else if (file === 'setup.cfg') {
    const options = tableText(text, 'options') ?? '';
    const m = options.match(/^install_requires\s*=([\s\S]*?)(?=^\S|$(?![\s\S]))/m);
    if (m) {names.push(...m[1].split('\n').map(l => requirementName(l.replace(/#.*/, ''))));}
  } else if (file === 'Pipfile') {
    names.push(...tableKeys(text, 'packages').map(pyName));
  } else {
    for (const line of text.split('\n')) {
      const req = line.replace(/(^|\s)#.*$/, '').trim();
      if (req && !req.startsWith('-')) {names.push(requirementName(req));}
    }
  }
  return names.filter((n): n is string => n !== null && n !== 'python');
}

/** pom.xml with its comments, plugins' own dependencies and test-scope
 *  `<dependency>` blocks left out. */
function pomRuntime(text: string): string {
  const noComments = scanUpToLast(text, '-->', (t) => t.replace(/<!--[\s\S]*?-->/g, ''));
  const plain = scanUpToLast(noComments, '</plugin>', (t) => t.replace(/<plugin>[\s\S]*?<\/plugin>/g, ''));
  return [...upToLast(plain, '</dependency>')[0].matchAll(/<dependency>[\s\S]*?<\/dependency>/g)]
    .map(m => m[0])
    .filter(block => !/<scope>\s*test\s*<\/scope>/.test(block))
    .join('\n');
}

/** A test configuration's statement: `testImplementation`, `androidTestApi`… */
const GRADLE_TEST = /^\s*(test|androidTest|testFixtures)\w*\s*[(\s"']/;

/** The project's own name, group or version: text about the project, not a dependency. */
const GRADLE_PROJECT_KEY = /^\s*(rootProject\.name|project\.name|archivesBaseName|description|group|version|name)\s*=/;

/** The change in open round brackets a line makes, quoted text left out. */
function parenDelta(line: string): number {
  const bare = line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '');
  return (bare.match(/\(/g)?.length ?? 0) - (bare.match(/\)/g)?.length ?? 0);
}

/** A Gradle build's dependency lines: comments, the project's own name and
 *  group lines (outside any call), and each test configuration's whole
 *  statement, over as many lines as its brackets run (#340), left out. */
function gradleRuntime(text: string): string {
  const lines = scanUpToLast(text, '*/', (t) => t.replace(/\/\*[\s\S]*?\*\//g, '')).split('\n')
    .map(l => l.replace(/(^|\s)\/\/.*$/, ''));
  const kept: string[] = [];
  let depth = 0;
  let skipTo: number | null = null;
  for (const line of lines) {
    if (skipTo === null && GRADLE_TEST.test(line)) {skipTo = depth;}
    const drop = skipTo !== null || (depth === 0 && GRADLE_PROJECT_KEY.test(line));
    depth = Math.max(0, depth + parenDelta(line));
    if (!drop) {kept.push(line);}
    if (skipTo !== null && depth <= skipTo) {skipTo = null;}
  }
  return kept.join('\n');
}

/** The npm database dependency a package.json's runtime dependencies declare. */
function npmDatabase(text: string): [string, string] | null {
  try {
    const pkg = JSON.parse(text) as Record<string, unknown>;
    const deps = { ...(pkg.optionalDependencies as object ?? {}), ...(pkg.dependencies as object ?? {}) } as Record<string, unknown>;
    for (const [dep, name] of Object.entries(NPM)) {
      if (Object.prototype.hasOwnProperty.call(deps, dep)) {return [dep, name];}
    }
  } catch { /* not JSON: nothing declared */ }
  return null;
}

/** The database the root's manifests declare (then a workspace root's main
 *  member's), and the manifests read. */
export function detectDatabase(dir: string): DatabaseCheck {
  const checked: string[] = [];
  const hit = (dep: string, name: string, file: string): DatabaseCheck => ({ database: { name, dependency: dep, file }, checked: [...checked] });

  const pkgText = readSmall(join(dir, 'package.json'));
  if (pkgText !== null) {
    checked.push('package.json');
    const found = npmDatabase(pkgText);
    if (found) {return hit(found[0], found[1], 'package.json');}
  }

  let names: string[] = [];
  try { names = readdirSync(dir); } catch { names = []; }
  const python = new Map(Object.entries(PYTHON).map(([k, v]) => [pyName(k), [k, v] as const]));
  for (const file of ['pyproject.toml', 'setup.py', 'setup.cfg', 'Pipfile', 'requirements.txt']) {
    const text = readSmall(join(dir, file));
    if (text === null) {continue;}
    checked.push(file);
    for (const req of pythonRequirements(file, text)) {
      const found = python.get(req);
      if (found) {return hit(found[0], found[1], file);}
    }
  }

  const crate = mainCrate(dir);
  if (crate) {
    checked.push(crateSource(crate));
    for (const [dep, name] of Object.entries(RUST)) {
      if (crateDependsOn(crate, [dep])) {return hit(dep, name, crateSource(crate));}
    }
  }

  const gomod = readSmall(join(dir, 'go.mod'));
  if (gomod !== null) {
    checked.push('go.mod');
    // An `// indirect` require is a dependency's dependency, not the project's (#340)
    const plain = gomod.split('\n').filter(l => !/\/\/\s*indirect\b/.test(l)).map(l => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
    for (const [dep, name] of Object.entries(GO)) {
      if (new RegExp(`(^|\\s)${escape(dep)}(/v\\d+)?\\s+v`, 'm').test(plain)) {return hit(dep, name, 'go.mod');}
    }
  }

  for (const file of ['pom.xml', 'build.gradle', 'build.gradle.kts']) {
    const text = readSmall(join(dir, file));
    if (text === null) {continue;}
    checked.push(file);
    const runtime = file === 'pom.xml' ? pomRuntime(text) : gradleRuntime(text);
    for (const [dep, name] of Object.entries(JVM)) {
      if (runtime.includes(dep)) {return hit(dep, name, file);}
    }
  }

  for (const file of names.filter(n => n.endsWith('.csproj')).sort()) {
    const text = readSmall(join(dir, file));
    if (text === null) {continue;}
    checked.push(file);
    const refs = [...scanUpToLast(text, '-->', (t) => t.replace(/<!--[\s\S]*?-->/g, '')).matchAll(/PackageReference\s+Include\s*=\s*"([^"]+)"/gi)].map(m => m[1].toLowerCase());
    for (const [dep, name] of Object.entries(DOTNET)) {
      const key = dep.toLowerCase();
      if (refs.some(r => r === key || r.startsWith(`${key}.`))) {return hit(dep, name, file);}
    }
  }

  const swift = existsSync(join(dir, 'Package.swift')) ? readSmall(join(dir, 'Package.swift')) : null;
  if (swift !== null) {
    checked.push('Package.swift');
    const plain = swift.split('\n').map(l => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
    for (const [dep, name] of Object.entries(SWIFT)) {
      if (new RegExp(`/${escape(dep)}(\\.git)?"`).test(plain)) {return hit(dep, name, 'Package.swift');}
    }
  }

  // A workspace root's main member, only once no root manifest declared one
  const npmMember = mainNpmMember(dir);
  if (npmMember) {
    checked.push(npmMember.file);
    const found = npmDatabase(npmMember.content);
    if (found) {return hit(found[0], found[1], npmMember.file);}
  }
  const uvMember = mainUvMember(dir);
  if (uvMember) {
    checked.push(uvMember.manifest);
    for (const [dep, file] of uvMember.dependencies) {
      const found = python.get(dep);
      if (found) {return hit(found[0], found[1], file);}
    }
  }

  return { database: null, checked };
}

/**
 * `mcp` narrowed to its variant from the repo's facts: `mcp-database` when a
 * database is declared (`database`, or a database framework detection found),
 * `mcp-stateless` when the manifests were read and declare none. With nothing
 * checked, or any other type, the type stays as it is. `note` is the `# found:`
 * reason for the variant.
 */
export function narrowMcpType(type: string, check: DatabaseCheck, framework?: string): { type: string; note?: string } {
  if (type !== 'mcp') {return { type };}
  if (check.database) {
    return { type: 'mcp-database', note: `mcp-database: ${check.database.dependency} in ${check.database.file}` };
  }
  if (framework) {return { type: 'mcp-database', note: `mcp-database: ${framework}` };}
  if (check.checked.length > 0) {
    return { type: 'mcp-stateless', note: `mcp-stateless: no database in ${check.checked.join(', ')}` };
  }
  return { type };
}
