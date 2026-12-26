/**
 * WJTTC BRAKE — the database check reads runtime dependencies only (#340)
 *
 * Text that names a database without making it a runtime dependency never
 * counts: setup.py's extras, keywords and commented-out lines; a Gradle
 * project's own name or group, and test configurations over several lines;
 * a Maven plugin's own dependencies; go.mod's `// indirect` requires; and
 * Prisma's CLI alone in devDependencies. The real declarations still count.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { detectDatabase } from '../../src/detect/database.js';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';

const made: string[] = [];
afterAll(() => { for (const d of made) {rmSync(d, { recursive: true, force: true });} });
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'faf-db-runtime-'));
  made.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const db = (files: Record<string, string>) => detectDatabase(repo(files)).database?.name ?? null;

describe('BRAKE: setup.py: install_requires only', () => {
  test('extras_require (dev extras) does not count', () => {
    expect(db({ 'setup.py': 'setup(name="acme", install_requires=["click"], extras_require={"dev": ["psycopg2"]})\n' })).toBeNull();
  });
  test('keywords after a named install_requires do not count', () => {
    expect(db({ 'setup.py': 'REQS = ["click"]\nsetup(name="acme", install_requires=REQS, keywords=["sqlalchemy"])\n' })).toBeNull();
  });
  test('a commented-out install_requires does not count', () => {
    expect(db({ 'setup.py': '# install_requires=["psycopg2"]\nsetup(name="acme")\n' })).toBeNull();
  });
  test('the real list counts, written in the call or bound to a name', () => {
    expect(db({ 'setup.py': 'setup(name="acme", install_requires=[\n  "psycopg2>=2",\n])\n' })).toBe('PostgreSQL');
    expect(db({ 'setup.py': 'REQS = [\n  "SQLAlchemy[asyncio]>=2",\n]\nsetup(name="acme", install_requires=REQS)\n' })).not.toBeNull();
  });
});

describe('BRAKE: Gradle: runtime configurations only', () => {
  test('the project named or grouped com.h2database does not count', () => {
    expect(db({ 'build.gradle': "group = 'com.h2database.demo'\ndependencies {\n  implementation 'info.picocli:picocli:4.7.5'\n}\n" })).toBeNull();
  });
  test('testImplementation over several lines does not count', () => {
    expect(db({ 'build.gradle.kts': 'dependencies {\n  testImplementation(\n    "com.h2database:h2:2.2.224"\n  )\n}\n' })).toBeNull();
  });
  test('implementation counts, on one line, over several, or in map notation', () => {
    expect(db({ 'build.gradle': "dependencies {\n  implementation 'org.postgresql:postgresql:42.7.3'\n}\n" })).toBe('PostgreSQL');
    expect(db({ 'build.gradle.kts': 'dependencies {\n  runtimeOnly(\n    "com.h2database:h2:2.2.224"\n  )\n}\n' })).toBe('H2');
    expect(db({ 'build.gradle': "dependencies {\n  implementation group: 'com.h2database', name: 'h2'\n}\n" })).toBe('H2');
  });
});

describe('BRAKE: pom.xml: a plugin\'s own dependencies do not count', () => {
  const plugin = '<build><plugins><plugin><artifactId>flyway-maven-plugin</artifactId><dependencies><dependency><groupId>org.postgresql</groupId><artifactId>postgresql</artifactId></dependency></dependencies></plugin></plugins></build>';
  test('a JDBC driver only inside <plugin> does not count', () => {
    expect(db({ 'pom.xml': `<project><dependencies><dependency><groupId>info.picocli</groupId><artifactId>picocli</artifactId></dependency></dependencies>${plugin}</project>\n` })).toBeNull();
  });
  test('the same driver as a project dependency counts', () => {
    expect(db({ 'pom.xml': `<project><dependencies><dependency><groupId>org.postgresql</groupId><artifactId>postgresql</artifactId></dependency></dependencies>${plugin}</project>\n` })).toBe('PostgreSQL');
  });
});

describe('BRAKE: go.mod: // indirect requires do not count', () => {
  test('an indirect driver does not count; a direct one does', () => {
    expect(db({ 'go.mod': 'module acme\n\ngo 1.22\n\nrequire (\n\tgithub.com/lib/pq v1.10.9 // indirect\n)\n' })).toBeNull();
    expect(db({ 'go.mod': 'module acme\n\ngo 1.22\n\nrequire (\n\tgithub.com/lib/pq v1.10.9\n)\n' })).toBe('PostgreSQL');
  });
});

describe('BRAKE: Prisma: the CLI alone in devDependencies is not a database', () => {
  const server = { name: 'acme-mcp', bin: { 'acme-mcp': 'dist/index.js' }, dependencies: { '@modelcontextprotocol/sdk': '^1.0.0' } };
  test('prisma only in devDependencies: mcp-stateless', () => {
    const dir = repo({ 'package.json': JSON.stringify({ ...server, devDependencies: { prisma: '^6' } }) });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-stateless');
  });
  test('with a schema it is a database: mcp-database', () => {
    const dir = repo({ 'package.json': JSON.stringify({ ...server, devDependencies: { prisma: '^6' } }), 'prisma/schema.prisma': 'datasource db { provider = "postgresql" }\n' });
    expect(authorFafFromRepo(dir).project?.type).toBe('mcp-database');
  });
});

describe('BRAKE: real declarations still count (#359 review)', () => {
  test('Gradle: a database named by its artifact, in map, named-argument and positional forms', () => {
    expect(db({ 'build.gradle': "dependencies {\n  implementation group: 'org.xerial', name: 'sqlite-jdbc', version: '3.45'\n}\n" })).toBe('SQLite');
    expect(db({ 'build.gradle.kts': 'dependencies {\n  implementation(group = "org.hibernate.orm", name = "hibernate-core", version = "6")\n}\n' })).toBe('Hibernate');
    expect(db({ 'build.gradle.kts': 'dependencies {\n  implementation("org.xerial", "sqlite-jdbc", "3.45")\n}\n' })).toBe('SQLite');
    expect(db({ 'build.gradle.kts': 'dependencies {\n  implementation(\n    group = "org.xerial",\n    name = "sqlite-jdbc",\n  )\n}\n' })).toBe('SQLite');
  });
  test('Gradle: a second coordinate in one call, source-set and string-invoked configurations', () => {
    expect(db({ 'build.gradle': "dependencies {\n  implementation 'info.picocli:picocli:4', 'org.postgresql:postgresql:42'\n}\n" })).toBe('PostgreSQL');
    expect(db({ 'build.gradle.kts': 'kotlin { sourceSets { val jvmMain by getting { dependencies {\n  "jvmMainImplementation"("org.postgresql:postgresql:42")\n} } } }\n' })).toBe('PostgreSQL');
    expect(db({ 'build.gradle.kts': 'dependencies {\n  add("implementation", "org.postgresql:postgresql:42")\n}\n' })).toBe('PostgreSQL');
    expect(db({ 'build.gradle': "dependencies {\n  debugImplementation 'org.xerial:sqlite-jdbc:3'\n}\n" })).toBe('SQLite');
  });
  test('setup.py: a # inside a string is not a comment', () => {
    expect(db({ 'setup.py': 'setup(url="https://x/#readme", install_requires=["psycopg2"])\n' })).toBe('PostgreSQL');
  });
  test('setup.py: an earlier mention that names no list does not hide the real one', () => {
    expect(db({ 'setup.py': '"""Note: install_requires = see below."""\nsetup(install_requires=["psycopg2"])\n' })).toBe('PostgreSQL');
  });
  test('setup.py: a bound list plus a written one', () => {
    expect(db({ 'setup.py': 'BASE = ["click"]\nsetup(install_requires=BASE + ["psycopg2"])\n' })).toBe('PostgreSQL');
    expect(db({ 'setup.py': 'DB = ["psycopg2"]\nsetup(install_requires=["click"] + DB, keywords=["mysql"])\n' })).toBe('PostgreSQL');
  });
});

describe('BRAKE: a top-level install_requires ends with its own line (#359 confirm pass)', () => {
  test('later tests_require, dev and keywords lists do not count', () => {
    expect(db({ 'setup.py': 'install_requires = ["click"]\ntests_require = ["psycopg2"]\nsetup(install_requires=install_requires, tests_require=tests_require)\n' })).toBeNull();
    expect(db({ 'setup.py': 'install_requires = [\n  "click",\n]\n\ndev_requires = ["pytest", "psycopg2"]\n\nsetup(install_requires=install_requires, extras_require={"dev": dev_requires})\n' })).toBeNull();
    expect(db({ 'setup.py': 'install_requires = ["click"]\nclassifiers = ["Programming Language :: Python"]\nkeywords = ["mysql", "sqlalchemy"]\nsetup(install_requires=install_requires, keywords=keywords)\n' })).toBeNull();
  });
  test('its own list still counts, on one line or several', () => {
    expect(db({ 'setup.py': 'install_requires = [\n  "psycopg2",\n]\nsetup(install_requires=install_requires)\n' })).toBe('PostgreSQL');
  });
  test('a backslash continues the statement onto the next line', () => {
    expect(db({ 'setup.py': 'install_requires = \\\n  ["psycopg2"]\nsetup(install_requires=install_requires)\n' })).toBe('PostgreSQL');
    expect(db({ 'setup.py': 'BASE = ["click"]\ninstall_requires = BASE + \\\n  ["psycopg2"]\nsetup(install_requires=install_requires)\n' })).toBe('PostgreSQL');
  });
  test('a backslash continues it in a CRLF file too', () => {
    expect(db({ 'setup.py': 'install_requires = \\\r\n  ["psycopg2"]\r\nsetup(install_requires=install_requires)\r\n' })).toBe('PostgreSQL');
  });
  test('a backslash at the end of a comment does not continue it', () => {
    expect(db({ 'setup.py': 'install_requires = ["click"]  # see docs \\\nextras = ["psycopg2"]\nsetup(install_requires=install_requires)\n' })).toBeNull();
    expect(db({ 'setup.py': 'DEV = ["psycopg2"]\ninstall_requires = ["click"]  # win path C:\\\ntests_require = DEV\nsetup(install_requires=install_requires)\n' })).toBeNull();
  });
  test('inside the call, a value may run over lines', () => {
    expect(db({ 'setup.py': 'BASE = ["click"]\nsetup(\n  install_requires=BASE\n    + ["psycopg2"],\n)\n' })).toBe('PostgreSQL');
  });
});
