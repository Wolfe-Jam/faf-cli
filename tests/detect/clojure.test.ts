/**
 * WJTTC — Clojure projects read as Clojure (#351)
 *
 * ENGINE: deps.edn / project.clj are read (top-level dependencies only): a
 *         router or server stack → backend with its framework, tools.cli or
 *         :main → cli, else library; .cljc / .bb count as Clojure; a Clojure
 *         manifest beside a tsconfig takes main_language when Clojure has more
 *         bytes (metabase), by faf's count or the forge's; a Clojure server
 *         runs on the JVM, names every database it declares, and its own
 *         aliases give the commands.
 * BRAKE:  an alias (ring-mock, ring-devel) or Ring's core alone never makes a
 *         backend; a ClojureScript app with no server stays frontend (logseq);
 *         a stray deps.edn never retypes or relanguages a TypeScript repo; a
 *         pom.xml keeps the JVM step; Go + React is unchanged; a broken
 *         manifest is skipped.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';
import { detectProjectTypeWithRationale, detectLanguage } from '../../src/detect/scanner.js';
import { readEdnForms } from '../../src/detect/clojure.js';
import { languageBacked } from '../../src/detect/language-bytes.js';

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'faf-clojure-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
function repo(files: Record<string, string>, folder = 'acme'): string {
  const dir = join(root, String(n++), folder);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const json = (v: unknown) => `${JSON.stringify(v)}\n`;
/** `kb` kilobytes of source in a file. */
const code = (kb: number, line = '(def x 1)\n') => line.repeat(Math.ceil((kb * 1024) / line.length));
interface Read { project: Record<string, string>; stack: Record<string, string>; tech_stack: string[]; commands: Record<string, string>; key_files: string[] }
const faf = (dir: string, opts = {}): Read => authorFafFromRepo(dir, opts) as unknown as Read;

/** A metabase-shaped root: deps.edn with comments, metadata and aliases; a
 *  React frontend with tsconfig, bunfig and shadow-cljs; more Clojure than TS. */
const METABASE_DEPS = `{:paths ["src" "resources"]
 :deps
 {amalloy/ring-gzip-middleware {:mvn/version "0.1.4"}  ; Ring middleware; GZIP
  com.h2database/h2            ^:antq/exclude
                               {:mvn/version "2.1.214"}
  compojure/compojure          {:mvn/version "1.7.2"   ; HTTP routing
                                :exclusions [ring/ring-codec]}
  org.mariadb.jdbc/mariadb-java-client ^:antq/exclude {:mvn/version "2.7.10"}
  org.postgresql/postgresql    {:mvn/version "42.7.15"}
  ring/ring-core               {:mvn/version "1.15.6"}
  ring/ring-jetty-adapter      {:mvn/version "1.15.6"}
  #_old/dropped                #_{:mvn/version "0"}
  medley/medley                {:mvn/version "1.4.0"}}
 :aliases
 {:dev  {:extra-deps {ring/ring-devel {:mvn/version "1.15.6"} ring/ring-mock {:mvn/version "0.6.2"}}}
  :test {:exec-fn metabase.test-runner/run :exec-args {:only "test"}}
  :run  {:main-opts ["-m" "metabase.core.bootstrap"]}
  :kondo {:main-opts ["-m" "clj-kondo.main"]}}}
`;
function metabase(): string {
  return repo({
    'deps.edn': METABASE_DEPS,
    'shadow-cljs.edn': '{:builds {}}\n',
    'bunfig.toml': '[install]\n',
    'tsconfig.json': '{}\n',
    'package.json': json({ name: 'metabase', private: true, scripts: { build: 'x', test: 'jest' }, dependencies: { react: '^18.0.0' }, devDependencies: { typescript: '^5.0.0' } }),
    'src/metabase/core.clj': code(60),
    'src/metabase/util.cljc': code(10),
    'frontend/src/app.tsx': code(40, 'export const x = 1;\n'),
  }, 'metabase');
}

describe('ENGINE: Clojure manifests are read', () => {
  test('metabase shape: Clojure, fullstack (React, #354), Compojure, JVM, every database, its own commands', () => {
    const f = faf(metabase());
    expect(f.project.main_language).toBe('Clojure');
    expect(f.project.type).toBe('fullstack');
    expect(f.stack.frontend).toBe('React');
    expect(f.stack.backend).toBe('Compojure');
    expect(f.stack.runtime).toBe('JVM');
    expect(f.stack.database).toBe('H2, MariaDB, PostgreSQL');
    expect(f.tech_stack.slice(0, 2)).toEqual(['Clojure', 'Compojure']);
    expect(f.commands.test).toBe('clojure -X:test');
    expect(f.commands.start).toBe('clojure -M:run');
    expect(f.commands.lint).toBe('clojure -M:kondo');
  });

  test('metabase shape, by the forge\'s language count: Clojure', () => {
    const f = faf(metabase(), { languages: { Clojure: 74_800_000, TypeScript: 49_400_000, JavaScript: 1_500_000 } });
    expect(f.project.main_language).toBe('Clojure');
  });

  test('deps.edn with Reitit and http-kit: backend, Reitit; key_files lists deps.edn', () => {
    const f = faf(repo({
      'deps.edn': '{:deps {metosin/reitit {:mvn/version "0.7.0"} http-kit/http-kit {:mvn/version "2.8.0"}}}\n',
      'src/app/core.clj': code(12),
    }));
    expect(f.project.type).toBe('backend');
    expect(f.stack.backend).toBe('Reitit');
    expect(f.key_files).toContain('deps.edn');
  });

  test('project.clj with tools.cli: cli, Leiningen commands', () => {
    const f = faf(repo({
      'project.clj': '(defproject acme/tool "0.1.0"\n  :description "a tool"\n  :dependencies [[org.clojure/clojure "1.11.1"] [org.clojure/tools.cli "1.0.219"]]\n  :profiles {:dev {:dependencies [[ring/ring-mock "0.4.0"]]}})\n',
      'src/acme/tool.clj': code(12),
    }));
    expect(f.project.type).toBe('cli');
    expect(f.project.main_language).toBe('Clojure');
    expect(f.commands.test).toBe('lein test');
  });

  test('project.clj with :main and nothing else: cli', () => {
    const dir = repo({ 'project.clj': '(defproject app "1.0.0" :dependencies [[org.clojure/clojure "1.11.1"]] :main app.core)\n', 'src/app/core.clj': code(12) });
    expect(detectProjectTypeWithRationale(dir).type).toBe('cli');
  });

  test('a deps.edn library: library, Clojure, found names the manifest', () => {
    const got = detectProjectTypeWithRationale(repo({ 'deps.edn': '{:deps {medley/medley {:mvn/version "1.4.0"}}}\n', 'src/lib.clj': code(12) }));
    expect(got.type).toBe('library');
    expect(got.found.join(' ')).toContain('deps.edn (Clojure library)');
  });

  test('.cljc counts as Clojure: a .cljc-only library has a language', () => {
    const f = faf(repo({ 'src/a.cljc': code(12) }));
    expect(f.project.main_language).toBe('Clojure');
  });

  test('the type hint names Clojure as Clojure/Java, not Java/Kotlin', () => {
    expect(languageBacked('Clojure', { bytes: [['C', 200_000], ['Clojure', 1_000]], notebooks: 0, aside: [], partial: false }).hint)
      .toBe('Clojure/Java is under 1% of the code');
  });
});

describe('BRAKE: only real Clojure servers, never another stack\'s repo', () => {
  test('ring-mock and ring-devel in an alias, ring-core at the top: library, not backend', () => {
    const got = detectProjectTypeWithRationale(repo({
      'deps.edn': '{:deps {ring/ring-core {:mvn/version "1.15.6"}}\n :aliases {:test {:extra-deps {ring/ring-mock {:mvn/version "0.6.2"} ring/ring-devel {:mvn/version "1"}}}}}\n',
      'src/mw.clj': code(12),
    }));
    expect(got.type).toBe('library');
  });

  test('a ClojureScript app (shadow-cljs + React, no server) stays frontend (logseq)', () => {
    const f = faf(repo({
      'deps.edn': '{:deps {rum/rum {:mvn/version "0.12.11"} medley/medley {:mvn/version "1.4.0"}}}\n',
      'shadow-cljs.edn': '{:builds {:app {:target :browser}}}\n',
      'package.json': json({ name: 'logseq', dependencies: { react: '^18.0.0' } }),
      'src/main/app.cljs': code(60),
    }, 'logseq'));
    expect(f.project.type).toBe('frontend');
    expect(f.stack.runtime).not.toBe('JVM');
  });

  test('a ClojureScript app keeps its package.json test and lint commands', () => {
    const f = faf(repo({
      'deps.edn': '{:deps {rum/rum {:mvn/version "0.12.11"}}}\n',
      'shadow-cljs.edn': '{:builds {}}\n',
      'package.json': json({ name: 'app', scripts: { test: 'x', lint: 'y' }, dependencies: { react: '^18.0.0' } }),
      'src/main/app.cljs': code(30),
    }));
    expect(f.commands.test).toBe('npm run test');
    expect(f.commands.lint).toBe('npm run lint');
  });

  test('a stray deps.edn in a TypeScript app: TypeScript stays, no JVM, no Clojure type', () => {
    const dir = repo({
      'deps.edn': '{:deps {medley/medley {:mvn/version "1.4.0"}}}\n',
      'tsconfig.json': '{}\n',
      'package.json': json({ name: 'acme', bin: { acme: 'cli.js' }, devDependencies: { typescript: '^5' } }),
      'scripts/tool.clj': code(2),
      'src/index.ts': code(80, 'export const x = 1;\n'),
    });
    const f = faf(dir);
    expect(f.project.main_language).toBe('TypeScript');
    expect(f.project.type).toBe('cli');
    expect(f.stack.runtime).not.toBe('JVM');
  });

  test('pom.xml + deps.edn keeps the JVM step\'s reading', () => {
    const dir = repo({
      'pom.xml': '<project><modelVersion>4.0.0</modelVersion><groupId>a</groupId><artifactId>b</artifactId><version>1</version></project>\n',
      'deps.edn': '{:deps {compojure/compojure {:mvn/version "1.7.2"}}}\n',
      'src/a.clj': code(12),
    });
    expect(detectProjectTypeWithRationale(dir).type).not.toBe('backend');
  });

  test('Go + Gin with a React package.json is unchanged by this (the TS-first rule is #8\'s question)', () => {
    const dir = repo({
      'go.mod': 'module example.com/acme\n\ngo 1.22\n\nrequire github.com/gin-gonic/gin v1.10.0\n',
      'main.go': code(30, 'package main\n'),
      'tsconfig.json': '{}\n',
      'package.json': json({ name: 'web', dependencies: { react: '^18.0.0' } }),
      'web/app.tsx': code(10, 'export const x = 1;\n'),
    });
    expect(detectLanguage(dir)).toBe('TypeScript');
  });

  test('a broken deps.edn is skipped, not thrown', () => {
    const dir = repo({ 'deps.edn': '{:deps {ring/ring-core {:mvn/version "1"', 'src/a.clj': code(12) });
    expect(() => faf(dir)).not.toThrow();
    expect(detectProjectTypeWithRationale(dir).type).not.toBe('backend');
  });
});

describe('BRAKE: a stray Clojure file changes nothing in another stack\'s repo (#353 review)', () => {
  const SERVER_DEPS = '{:deps {compojure/compojure {:mvn/version "1.7.2"} org.postgresql/postgresql {:mvn/version "42"}}\n :aliases {:build {:exec-fn b/uber}}}\n';

  test('Django with a deps.edn stays Python: name, type, runtime', () => {
    const f = faf(repo({
      'pyproject.toml': '[project]\nname = "x"\ndependencies = ["django>=5"]\n',
      'manage.py': 'import django\n',
      'app/views.py': code(40, 'x = 1\n'),
      'deps.edn': '{:paths ["src"] :deps {org.clojure/clojure {:mvn/version "1.11.1"}}}\n',
    }));
    expect(f.project.name).toBe('x');
    expect(f.project.main_language).toBe('Python');
    expect(f.stack.runtime).not.toBe('JVM');
  });

  test('a small FastAPI app with a deps.edn keeps its backend type and framework', () => {
    const f = faf(repo({
      'pyproject.toml': '[project]\nname = "x"\ndependencies = ["fastapi"]\n',
      'main.py': code(3, 'x = 1\n'),
      'deps.edn': '{:deps {}}\n',
    }));
    expect(f.project.type).toBe('backend');
    expect(f.stack.backend).toBe('FastAPI');
  });

  test('a TypeScript Express app with a server deps.edn: Node.js, no Clojure databases, no clojure commands', () => {
    const f = faf(repo({
      'tsconfig.json': '{}\n',
      'package.json': json({ name: 'api', scripts: { test: 'jest' }, dependencies: { express: '^4' }, devDependencies: { typescript: '^5' } }),
      'src/index.ts': code(40, 'export const x = 1;\n'),
      'deps.edn': SERVER_DEPS,
    }));
    expect(f.project.main_language).toBe('TypeScript');
    expect(f.stack.runtime).toBe('Node.js');
    expect(JSON.stringify(f)).not.toContain('PostgreSQL');
    expect(JSON.stringify(f.commands ?? {})).not.toContain('clojure');
  });

  test('a Rails app with a deps.edn: no JVM runtime', () => {
    const f = faf(repo({ 'Gemfile': "gem 'rails'\n", 'config.ru': 'run App\n', 'app/a.rb': code(40, 'x = 1\n'), 'deps.edn': '{:deps {medley/medley {:mvn/version "1"}}}\n' }));
    expect(f.stack?.runtime).not.toBe('JVM');
  });

  test('under 10 KB: a TS CLI, a Rust CLI and Rails keep their types beside Clojure manifests', () => {
    const ts = repo({ 'package.json': json({ name: 't', bin: { t: 'cli.js' }, devDependencies: { typescript: '^5' } }), 'src/cli.ts': code(5, 'export const x = 1;\n'), 'deps.edn': SERVER_DEPS });
    const rust = repo({ 'Cargo.toml': '[package]\nname = "r"\nversion = "0.1.0"\n', 'src/main.rs': code(4, 'fn main() {}\n'), 'deps.edn': '{:deps {}}\n' });
    const rails = repo({ 'Gemfile': "gem 'rails'\n", 'config.ru': 'run App\n', 'app/a.rb': code(4, 'x = 1\n'), 'project.clj': '(defproject x "1" :dependencies [])\n' });
    expect(detectProjectTypeWithRationale(ts).type).toBe('cli');
    expect(detectProjectTypeWithRationale(rust).type).toBe('cli');
    expect(detectProjectTypeWithRationale(rails).type).not.toBe('library');
    expect(JSON.stringify(faf(rails).commands ?? {})).not.toContain('lein');
  });

  test('under 10 KB, a stack outside the manifest list (Deno, Scala, C, a bare .py) is not taken over', () => {
    const DEPS = '{:deps {compojure/compojure {:mvn/version "1.7.2"} org.postgresql/postgresql {:mvn/version "42"}}}\n';
    for (const files of [
      { 'deno.json': '{}\n', 'main.ts': code(3, 'export const x = 1;\n') },
      { 'build.sbt': 'name := "a"\n', 'src/main/scala/A.scala': code(3, 'object A\n') },
      { 'Makefile': 'all:\n', 'main.c': code(3, 'int x = 1;\n') },
      { 'app.py': code(2, 'x = 1\n') },
    ]) {
      const f = faf(repo({ ...files, 'deps.edn': DEPS }));
      expect(f.project.main_language).not.toBe('Clojure');
      expect(JSON.stringify(f)).not.toContain('Compojure');
    }
  });

  test('bb.edn alone never names the language: a small JS library stays JavaScript, a Zig CLI stays Zig', () => {
    const js = repo({ 'package.json': json({ name: 'j', main: 'index.js' }), 'index.js': code(3, 'module.exports = 1;\n'), 'bb.edn': '{:tasks {test (shell "npm test")}}\n' });
    const zig = repo({ 'build.zig': 'const std = @import("std");\n', 'src/main.zig': code(3, 'pub fn main() void {}\n'), 'bb.edn': '{:tasks {}}\n' });
    expect(faf(js).project.main_language).toBe('JavaScript');
    expect(faf(zig).project.main_language).toBe('Zig');
  });

  test('.bb files (BitBake recipes) are not Clojure', () => {
    const f = faf(repo({ 'conf/layer.conf': 'BBPATH .= ":${LAYERDIR}"\n', 'recipes-core/foo/foo_1.0.bb': code(40, 'SRC_URI = "x"\n'), 'scripts/a.py': code(15, 'x = 1\n') }));
    expect(f.project.main_language).toBe('Python');
  });

  test('pom.xml + a server deps.edn: no Compojure or database facts from the deps.edn', () => {
    const f = faf(repo({
      'pom.xml': '<project><modelVersion>4.0.0</modelVersion><groupId>a</groupId><artifactId>b</artifactId><version>1</version></project>\n',
      'deps.edn': SERVER_DEPS,
      'src/a.clj': code(12),
    }));
    expect(JSON.stringify(f)).not.toContain('Compojure');
  });
});

describe('ENGINE: Clojure dependencies read right (#353 review)', () => {
  test('Leiningen bare [ring "1.9.6"] with :main is a backend', () => {
    const dir = repo({ 'project.clj': '(defproject app "0.1.0" :dependencies [[org.clojure/clojure "1.11.1"] [ring "1.9.6"]] :main app.core)\n', 'src/app/core.clj': code(12) });
    expect(detectProjectTypeWithRationale(dir).type).toBe('backend');
  });

  test('http-kit beside tools.cli is the CLI\'s client: cli, not backend (babashka)', () => {
    const dir = repo({ 'deps.edn': '{:deps {http-kit/http-kit {:mvn/version "2.7"} org.clojure/tools.cli {:mvn/version "1"}}}\n', 'src/a.clj': code(12) });
    expect(detectProjectTypeWithRationale(dir).type).toBe('cli');
  });
});

describe('ENGINE: the EDN reader', () => {
  test('#_ anywhere: #_#_ pairs, a trailing #_ in a map, a trailing top-level #_', () => {
    expect(readEdnForms('{:deps {compojure/compojure {:mvn/version "1.7.1"} #_#_ring/ring-devel {:mvn/version "1.9.6"}}}')).toEqual([
      { map: [[':deps', { map: [['compojure/compojure', { map: [[':mvn/version', '1.7.1']] }]] }]] },
    ]);
    expect(readEdnForms('{:a 1} #_{:old true}')).toEqual([{ map: [[':a', 1]] }]);
    expect(readEdnForms('[1 #_]')).toEqual([[1]]);
  });

  test("#'var is one form, ##Inf reads", () => {
    expect(readEdnForms("[#'a/b 1 ##Inf]")).toEqual([['a/b', 1, 'Inf']]);
  });

  test('a project.clj with #\'var in :aliases still reads its deps and :main', () => {
    const dir = repo({ 'project.clj': '(defproject a "1" :dependencies [[compojure "1"]] :aliases {"x" ["run" #\'a.b/c]} :main a.b)\n', 'src/a.clj': code(12) });
    expect(detectProjectTypeWithRationale(dir).type).toBe('backend');
  });

  test('comments, #_ discards, metadata, sets, tagged literals, strings with ; and }', () => {
    const forms = readEdnForms('; head\n{:a ^:m {:b 1} #_ :dropped :c #{1 2} :d #inst "2026-01-01" :e "x ; } y"}\n');
    expect(forms).toEqual([{ map: [[':a', { map: [[':b', 1]] }], [':c', [1, 2]], [':d', '2026-01-01'], [':e', 'x ; } y']] }]);
  });

  test('unbalanced input reads as null', () => {
    expect(readEdnForms('{:a [1 2}')).toBeNull();
  });
});
