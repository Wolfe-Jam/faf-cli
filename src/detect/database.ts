/**
 * The database a repo's manifest declares: a driver, client or ORM it depends
 * on. Read as text from the manifests at the root (package.json, pyproject.toml,
 * requirements*.txt, Pipfile, setup.py, Cargo.toml, go.mod, pom.xml,
 * build.gradle(.kts), *.csproj, Package.swift); nothing is run or installed.
 *
 * `checked` lists the manifests read. A repo with no manifest faf reads has
 * nothing checked, so "no database" is not a fact there: callers decide
 * nothing from it (an `mcp` server stays `mcp`).
 *
 * package.json counts `dependencies` and `optionalDependencies` only: a
 * database in `devDependencies` is for tests or tooling, not the server.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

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

/** The first name from `table` the text declares, matched by `pattern(name)`. */
function firstIn(text: string, table: Record<string, string>, pattern: (n: string) => RegExp): [string, string] | null {
  for (const [dep, name] of Object.entries(table)) {
    if (pattern(escape(dep)).test(text)) {return [dep, name];}
  }
  return null;
}

/** A Python requirement name, as it sits in pyproject, requirements or Pipfile. */
const pyRequirement = (n: string): RegExp => new RegExp(`(^|[\\s"'\\[,])${n}(\\[[^\\]]*\\])?\\s*([<>=!~;,"'\\]]|$)`, 'im');

/** The database the root's manifests declare, and the manifests read. */
export function detectDatabase(dir: string): DatabaseCheck {
  const checked: string[] = [];
  const hit = (dep: string, name: string, file: string): DatabaseCheck => ({ database: { name, dependency: dep, file }, checked: [...checked] });

  const pkgText = readSmall(join(dir, 'package.json'));
  if (pkgText !== null) {
    checked.push('package.json');
    try {
      const pkg = JSON.parse(pkgText) as Record<string, unknown>;
      const deps = { ...(pkg.optionalDependencies as object ?? {}), ...(pkg.dependencies as object ?? {}) } as Record<string, unknown>;
      for (const [dep, name] of Object.entries(NPM)) {
        if (Object.prototype.hasOwnProperty.call(deps, dep)) {return hit(dep, name, 'package.json');}
      }
    } catch { /* not JSON: nothing declared */ }
  }

  const pyFiles = ['pyproject.toml', 'setup.py', 'setup.cfg', 'Pipfile'];
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { names = []; }
  pyFiles.push(...names.filter(n => /^requirements.*\.txt$/i.test(n)).sort());
  for (const file of pyFiles) {
    const text = readSmall(join(dir, file));
    if (text === null) {continue;}
    checked.push(file);
    const found = firstIn(text, PYTHON, pyRequirement);
    if (found) {return hit(found[0], found[1], file);}
  }

  const cargo = readSmall(join(dir, 'Cargo.toml'));
  if (cargo !== null) {
    checked.push('Cargo.toml');
    const found = firstIn(cargo, RUST, n => new RegExp(`^\\s*${n}\\s*=`, 'm'));
    if (found) {return hit(found[0], found[1], 'Cargo.toml');}
  }

  const gomod = readSmall(join(dir, 'go.mod'));
  if (gomod !== null) {
    checked.push('go.mod');
    const found = firstIn(gomod, GO, n => new RegExp(`(^|\\s)${n}(/v\\d+)?\\s+v`, 'm'));
    if (found) {return hit(found[0], found[1], 'go.mod');}
  }

  for (const file of ['pom.xml', 'build.gradle', 'build.gradle.kts']) {
    const text = readSmall(join(dir, file));
    if (text === null) {continue;}
    checked.push(file);
    const found = firstIn(text, JVM, n => new RegExp(n));
    if (found) {return hit(found[0], found[1], file);}
  }

  for (const file of names.filter(n => n.endsWith('.csproj')).sort()) {
    const text = readSmall(join(dir, file));
    if (text === null) {continue;}
    checked.push(file);
    const found = firstIn(text, DOTNET, n => new RegExp(`Include\\s*=\\s*"${n}"`, 'i'));
    if (found) {return hit(found[0], found[1], file);}
  }

  const swift = existsSync(join(dir, 'Package.swift')) ? readSmall(join(dir, 'Package.swift')) : null;
  if (swift !== null) {
    checked.push('Package.swift');
    const found = firstIn(swift, SWIFT, n => new RegExp(`/${n}(\\.git)?"`));
    if (found) {return hit(found[0], found[1], 'Package.swift');}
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
