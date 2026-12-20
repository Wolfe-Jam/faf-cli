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
  test('metabase shape: Clojure, backend, Compojure, JVM, every database, its own commands', () => {
    const f = faf(metabase());
    expect(f.project.main_language).toBe('Clojure');
    expect(f.project.type).toBe('backend');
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

  test('.cljc and .bb count as Clojure: a .cljc-only library has a language', () => {
    const f = faf(repo({ 'src/a.cljc': code(8), 'tasks.bb': code(4) }));
    expect(f.project.main_language).toBe('Clojure');
  });

  test('a deps.edn in a C repo is a hint named Clojure/Java, not Java/Kotlin', () => {
    const got = detectProjectTypeWithRationale(repo({
      'deps.edn': '{:deps {compojure/compojure {:mvn/version "1.7.2"}}}\n',
      'tools/x.clj': code(1),
      'src/main.c': code(200, 'int x = 1;\n'),
    }));
    expect(got.type).not.toBe('backend');
    expect(got.found.join(' ')).toContain('a hint, Clojure/Java is under 1% of the code');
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

describe('ENGINE: the EDN reader', () => {
  test('comments, #_ discards, metadata, sets, tagged literals, strings with ; and }', () => {
    const forms = readEdnForms('; head\n{:a ^:m {:b 1} #_ :dropped :c #{1 2} :d #inst "2026-01-01" :e "x ; } y"}\n');
    expect(forms).toEqual([{ map: [[':a', { map: [[':b', 1]] }], [':c', [1, 2]], [':d', '2026-01-01'], [':e', 'x ; } y']] }]);
  });

  test('unbalanced input reads as null', () => {
    expect(readEdnForms('{:a [1 2}')).toBeNull();
  });
});
