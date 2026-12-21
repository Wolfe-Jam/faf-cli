import { readRepoDir, readRepoFile } from '../core/safe-write.js';
import { languageCount, MIN_CODE_BYTES, type LanguageCount } from './language-bytes.js';

/**
 * Clojure detection — CONTENT-AWARE deps.edn / project.clj classification (#351).
 *
 * A Clojure manifest alone ≠ a type. The same deps.edn backs libraries, web
 * servers (Ring + a server adapter, Compojure, Reitit, Pedestal) and CLIs
 * (tools.cli). We read the TOP-LEVEL dependencies only: an alias (`:test`,
 * `:dev`) pulls ring-mock or ring-devel into any library, and that is not a
 * server. A ClojureScript app (shadow-cljs, or a JS frontend at the root)
 * with no server in its dependencies is left to the JS ladder: logseq is a
 * frontend.
 */

export type ClojureAppType = 'backend' | 'cli' | 'library';

export interface ClojureProject {
  appType: ClojureAppType;
  /** The manifest read: `deps.edn` or `project.clj`. */
  manifest: string;
  /** The web framework named by the dependencies (Compojure, Ring…) or ''. */
  framework: string;
  /** Top-level dependency names (`ring/ring-core`), in declared order. */
  dependencies: string[];
  /** Alias names (`test`, `dev`) of a deps.edn; Leiningen has none. */
  aliases: Map<string, { mainOpts: boolean; execFn: boolean }>;
  /** Rationale for the `# found:` comment. */
  found: string;
}

/** The manifests that make a folder a Clojure project. bb.edn (babashka
 *  tasks), build.boot and shadow-cljs.edn sit in other stacks' repos too, so
 *  they name neither the language nor a type. */
export const CLOJURE_MANIFESTS = ['deps.edn', 'project.clj'];

/** Another stack's manifest at the root: then the repo is that stack's, and a
 *  deps.edn beside it is tooling (a Python app's, a Rails app's). */
const OTHER_STACK_FILES = [
  'Cargo.toml', 'go.mod', 'pyproject.toml', 'setup.py', 'setup.cfg', 'Pipfile', 'Gemfile', 'gems.rb',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'build.zig', 'Package.swift', 'pubspec.yaml', 'mix.exs',
  'composer.json', 'gleam.toml',
];

/** A manifest larger than this is not read. */
const MAX_MANIFEST = 512 * 1024;

/** Routers and server stacks: their presence makes a Clojure app a backend.
 *  First match names the framework, so the most specific come first. Ring's
 *  core alone is not here: every Ring middleware library depends on it. */
const SERVER_DEPS: ReadonlyArray<[dep: string, framework: string]> = [
  ['io.pedestal/pedestal.service', 'Pedestal'],
  ['metosin/reitit', 'Reitit'], ['metosin/reitit-ring', 'Reitit'], ['metosin/reitit-http', 'Reitit'],
  ['compojure/compojure', 'Compojure'], ['compojure', 'Compojure'],
  ['yada/yada', 'yada'], ['yada', 'yada'],
  ['ring/ring-jetty-adapter', 'Ring'], ['ring/ring', 'Ring'], ['ring', 'Ring'], ['info.sunng/ring-jetty9-adapter', 'Ring'],
  ['http-kit/http-kit', 'http-kit'], ['http-kit', 'http-kit'],
  ['aleph/aleph', 'Aleph'], ['aleph', 'Aleph'],
];

/** Server stacks that are also HTTP clients: beside a CLI library they are
 *  the CLI's client (babashka), not a server. */
const ALSO_CLIENTS = new Set(['http-kit/http-kit', 'http-kit', 'aleph/aleph', 'aleph']);

/** Argument parsers that make a Clojure program a CLI. */
const CLI_DEPS = ['org.clojure/tools.cli', 'babashka/cli', 'cli-matic/cli-matic', 'cli-matic'];

/** JDBC drivers and Clojure database libraries, by dependency name. */
export const CLOJURE_DATABASES: Record<string, string> = {
  'org.postgresql/postgresql': 'PostgreSQL', 'com.h2database/h2': 'H2',
  'org.mariadb.jdbc/mariadb-java-client': 'MariaDB', 'mysql/mysql-connector-java': 'MySQL',
  'com.mysql/mysql-connector-j': 'MySQL', 'org.xerial/sqlite-jdbc': 'SQLite',
  'com.datomic/peer': 'Datomic', 'com.datomic/client-pro': 'Datomic', 'com.datomic/local': 'Datomic',
  'com.xtdb/xtdb-core': 'XTDB', 'com.novemberain/monger': 'MongoDB', 'org.mongodb/mongodb-driver-sync': 'MongoDB',
};

// ─── A small EDN / Clojure reader ───────────────────────────────────────────
// Enough for manifests: maps, vectors, lists, sets, strings, keywords,
// symbols, numbers; `;` comments, `#_` discards, `^meta` skipped. Maps are
// read as [key, value] pairs so duplicate keys and order survive.

export type Edn = string | number | null | boolean | EdnMap | Edn[];
export interface EdnMap { map: Array<[Edn, Edn]> }

const DELIMS = new Set(['(', ')', '[', ']', '{', '}', '"', ';', ',', '^']);

/** Forms that start with their own character: a string, a `#` dispatch, a character. */
const SPECIAL: Record<string, (r: Reader) => Edn> = {
  '"': r => r.str(),
  '#': r => r.dispatch(),
  '\\': r => r.char(),
};

class Reader {
  private i = 0;
  private depth = 0;
  constructor(private readonly s: string) {}

  /** The next form, or undefined at the end. Throws on malformed input. */
  next(): Edn | undefined {
    this.skip();
    if (this.i >= this.s.length) {return undefined;}
    return this.form();
  }

  private skip(): void {
    const s = this.s;
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === ';') {
        while (this.i < s.length && s[this.i] !== '\n') {this.i++;}
      } else if (c === ',' || /\s/.test(c)) {
        this.i++;
      } else if (c === '#' && s[this.i + 1] === '_') {
        this.discard();
      } else {
        return;
      }
    }
  }

  /** `#_` drops the next form, wherever it sits (`#_#_ a b`, a trailing `#_`). */
  private discard(): void {
    this.i += 2;
    this.skip();
    if (this.i < this.s.length && !')]}'.includes(this.s[this.i])) {this.form();}
  }

  private form(): Edn {
    if (++this.depth > 200) {throw new Error('too deep');}
    try {
      return this.read();
    } finally {
      this.depth--;
    }
  }

  private read(): Edn {
    const c = this.s[this.i];
    if ('([{'.includes(c)) {return this.collection(c);}
    if (')]}'.includes(c)) {throw new Error(`unexpected ${c}`);}
    if ("^'`~@".includes(c)) {return this.prefixed(c);}
    const special = SPECIAL[c];
    return special ? special(this) : this.atom();
  }

  /** A list, vector or map (maps as [key, value] pairs). */
  private collection(c: string): Edn {
    this.i++;
    if (c !== '{') {return this.seq(c === '(' ? ')' : ']');}
    const items = this.seq('}');
    const map: Array<[Edn, Edn]> = [];
    for (let k = 0; k + 1 < items.length; k += 2) {map.push([items[k], items[k + 1]]);}
    return { map };
  }

  /** `#'` var, `##` value, `#{}` set, `#"…"` regex, `#(…)` fn, or a tagged literal. */
  dispatch(): Edn {
    const d = this.s[this.i + 1];
    if (d === "'") {
      // `#'ns/var`: the var
      this.i += 2;
      this.skip();
      return this.must();
    }
    if (d === '#') {
      // `##Inf`, `##NaN`
      this.i += 2;
      return this.atom();
    }
    if (d === '{') {
      this.i += 2;
      return this.seq('}');
    }
    this.i++;
    if (d === '"' || d === '(') {return this.read();}
    // A tagged literal (#inst "…", #uuid "…", #?(...)): the tag, then its form
    this.atom();
    this.skip();
    return this.must();
  }

  /** `^meta form` (the meta is skipped), and quote / syntax-quote / unquote / deref. */
  private prefixed(c: string): Edn {
    this.i++;
    if (c === '^') {
      this.must();
    } else if (this.s[this.i] === '@') {
      this.i++;
    }
    this.skip();
    return this.must();
  }

  /** A character literal (`\a`, `\newline`): read past, as nil. */
  char(): Edn {
    const s = this.s;
    this.i += 2;
    while (this.i < s.length && !DELIMS.has(s[this.i]) && !/\s/.test(s[this.i])) {this.i++;}
    return null;
  }

  private must(): Edn {
    const f = this.next();
    if (f === undefined) {throw new Error('unexpected end');}
    return f;
  }

  private seq(close: string): Edn[] {
    const out: Edn[] = [];
    for (;;) {
      this.skip();
      if (this.i >= this.s.length) {throw new Error(`missing ${close}`);}
      if (this.s[this.i] === close) {
        this.i++;
        return out;
      }
      out.push(this.form());
    }
  }

  str(): string {
    const s = this.s;
    this.i++;
    let out = '';
    while (this.i < s.length && s[this.i] !== '"') {
      if (s[this.i] === '\\') {this.i++;}
      out += s[this.i++] ?? '';
    }
    if (this.i >= s.length) {throw new Error('unterminated string');}
    this.i++;
    return out;
  }

  private atom(): Edn {
    const s = this.s;
    const start = this.i;
    while (this.i < s.length && !DELIMS.has(s[this.i]) && !/\s/.test(s[this.i]) && !')]}'.includes(s[this.i])) {this.i++;}
    const t = s.slice(start, this.i);
    if (!t) {
      this.i++;
      throw new Error(`unexpected ${s[start]}`);
    }
    if (t === 'nil') {return null;}
    if (t === 'true' || t === 'false') {return t === 'true';}
    if (/^[+-]?\d/.test(t)) {return Number.parseFloat(t);}
    return t;
  }
}

/** Every top-level form of a Clojure/EDN text; null when it doesn't read. */
export function readEdnForms(text: string): Edn[] | null {
  try {
    const r = new Reader(text);
    const out: Edn[] = [];
    for (let f = r.next(); f !== undefined; f = r.next()) {out.push(f);}
    return out;
  } catch {
    return null;
  }
}

function isMap(v: Edn | undefined): v is EdnMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'map' in v;
}

function get(m: EdnMap, key: string): Edn | undefined {
  return m.map.find(([k]) => k === key)?.[1];
}

/** A dependency symbol as written (`ring/ring-core`, `compojure`). */
function depName(v: Edn): string | null {
  return typeof v === 'string' && !v.startsWith(':') ? v : null;
}

// ─── Manifests ──────────────────────────────────────────────────────────────

interface ManifestFacts {
  manifest: string;
  dependencies: string[];
  aliases: Map<string, { mainOpts: boolean; execFn: boolean }>;
  main: boolean;
  name: string;
}

function readSmall(dir: string, file: string): string | null {
  const text = readRepoFile(dir, file);
  return text !== null && text.length <= MAX_MANIFEST ? text : null;
}

/** deps.edn: the top-level `:deps` keys and the `:aliases`. */
function depsEdnFacts(dir: string): ManifestFacts | null {
  const text = readSmall(dir, 'deps.edn');
  if (text === null) {return null;}
  const root = readEdnForms(text)?.[0];
  if (!isMap(root)) {return null;}
  const deps = get(root, ':deps');
  const dependencies = isMap(deps) ? deps.map.map(([k]) => depName(k)).filter((n): n is string => n !== null) : [];
  const aliases = new Map<string, { mainOpts: boolean; execFn: boolean }>();
  const al = get(root, ':aliases');
  if (isMap(al)) {
    for (const [k, v] of al.map) {
      if (typeof k !== 'string' || !k.startsWith(':') || !isMap(v)) {continue;}
      aliases.set(k.slice(1), { mainOpts: get(v, ':main-opts') !== undefined, execFn: get(v, ':exec-fn') !== undefined });
    }
  }
  return { manifest: 'deps.edn', dependencies, aliases, main: false, name: '' };
}

/** project.clj: `(defproject name "version" :dependencies [[dep "v"] …] :main ns …)`. */
function projectCljFacts(dir: string): ManifestFacts | null {
  const text = readSmall(dir, 'project.clj');
  if (text === null) {return null;}
  const form = readEdnForms(text)?.find(f => Array.isArray(f) && f[0] === 'defproject');
  if (!Array.isArray(form)) {return null;}
  const name = typeof form[1] === 'string' ? form[1] : '';
  let dependencies: string[] = [];
  let main = false;
  for (let k = 3; k + 1 < form.length; k += 2) {
    if (form[k] === ':dependencies' && Array.isArray(form[k + 1])) {
      dependencies = (form[k + 1] as Edn[]).map(d => (Array.isArray(d) ? depName(d[0]) : null)).filter((n): n is string => n !== null);
    }
    if (form[k] === ':main') {main = true;}
  }
  return { manifest: 'project.clj', dependencies, aliases: new Map(), main, name };
}

/** True when a Clojure manifest (deps.edn, project.clj) is at the root. */
export function hasClojureManifest(dir: string): boolean {
  return CLOJURE_MANIFESTS.some(f => readRepoFile(dir, f) !== null);
}

/** True when another stack's manifest is at the root. */
function otherStackAtRoot(dir: string): boolean {
  if (OTHER_STACK_FILES.some(f => readRepoFile(dir, f) !== null)) {return true;}
  return (readRepoDir(dir) ?? []).some(e => /^requirements.*\.txt$/.test(e.name) || /\.(cs|fs|vb)proj$/.test(e.name));
}

/**
 * The gate every Clojure reader passes first (#353 review): the Clojure
 * project at `dir` when the repo is Clojure's — a deps.edn or project.clj, no
 * other stack's manifest at the root, and Clojure the language with the most
 * code, however little (with under 10 KB: no package.json either). Null
 * otherwise, so a stray deps.edn changes nothing in another stack's repo.
 * `count` is faf's count, or the forge's; faf counts when none is given.
 */
export function clojureRepo(dir: string, count?: LanguageCount): ClojureProject | null {
  if (!hasClojureManifest(dir) || otherStackAtRoot(dir)) {return null;}
  const project = detectClojureProject(dir);
  if (!project) {return null;}
  return clojureLeadsCode(dir, count ?? languageCount(dir)) ? project : null;
}

/** A frontend at the root that is not Clojure's own server: shadow-cljs, or a
 *  JS frontend framework in package.json. */
function jsFrontendAtRoot(dir: string): boolean {
  if (readRepoFile(dir, 'shadow-cljs.edn') !== null) {return true;}
  const text = readRepoFile(dir, 'package.json');
  if (text === null) {return false;}
  try {
    const pkg = JSON.parse(text) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
    const all = { ...(pkg.devDependencies ?? {}), ...(pkg.dependencies ?? {}) };
    return ['react', 'vue', 'svelte', '@angular/core', 'solid-js', 'preact'].some(d => d in all);
  } catch {
    return false;
  }
}

/**
 * The Clojure project at `dir`, from deps.edn (first) or project.clj. Null when
 * there is none, or when it is a ClojureScript/JS frontend with no server in
 * its top-level dependencies (the JS ladder types it).
 */
export function detectClojureProject(dir: string): ClojureProject | null {
  const facts = depsEdnFacts(dir) ?? projectCljFacts(dir);
  if (!facts) {return null;}
  const has = new Set(facts.dependencies);
  const cliDep = CLI_DEPS.find(d => has.has(d));
  const server = SERVER_DEPS.find(([d]) => has.has(d) && !(cliDep && ALSO_CLIENTS.has(d)));
  if (server) {
    return { ...project(facts, 'backend', server[1]), found: `${facts.manifest} ${server[0]} (${server[1]})` };
  }
  if (jsFrontendAtRoot(dir)) {return null;}
  if (cliDep) {return { ...project(facts, 'cli', ''), found: `${facts.manifest} ${cliDep} (CLI)` };}
  if (facts.main) {return { ...project(facts, 'cli', ''), found: 'project.clj :main (CLI)' };}
  return { ...project(facts, 'library', ''), found: `${facts.manifest} (Clojure library)` };
}

function project(f: ManifestFacts, appType: ClojureAppType, framework: string): Omit<ClojureProject, 'found'> {
  return { appType, manifest: f.manifest, framework, dependencies: f.dependencies, aliases: f.aliases };
}

/** The runtime a Clojure project names: the JVM for a server, or for a
 *  project with no package.json (a ClojureScript frontend's tooling is not). */
export function clojureRuntime(dir: string): string {
  const p = clojureRepo(dir);
  return p && (p.appType === 'backend' || readRepoFile(dir, 'package.json') === null) ? 'JVM' : '';
}

/** Every database the project's top-level dependencies declare, in declared
 *  order, one per name: [dependency, database]. */
export function clojureDatabases(project: ClojureProject): Array<[string, string]> {
  const seen = new Set<string>();
  const out: Array<[string, string]> = [];
  for (const d of project.dependencies) {
    const name = CLOJURE_DATABASES[d];
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push([d, name]);
    }
  }
  return out;
}

/** The project's commands: Leiningen's own, or a deps.edn alias named for the job. */
export function clojureCommands(dir: string): Record<string, string> {
  const p = clojureRepo(dir);
  if (!p) {return {};}
  if (p.manifest === 'project.clj') {
    return p.appType === 'library' ? { test: 'lein test' } : { test: 'lein test', start: 'lein run', build: 'lein uberjar' };
  }
  const out: Record<string, string> = {};
  const alias = (name: string): string | null => {
    const a = p.aliases.get(name);
    if (!a) {return null;}
    if (a.execFn) {return `clojure -X:${name}`;}
    return a.mainOpts ? `clojure -M:${name}` : null;
  };
  for (const [job, names] of [['test', ['test']], ['build', ['build', 'uberjar']], ['start', ['run']], ['lint', ['lint', 'kondo']]] as const) {
    for (const n of names) {
      const cmd = alias(n);
      if (cmd) {
        out[job] = cmd;
        break;
      }
    }
  }
  return out;
}

/** Clojure leads whatever code there is; with too little to weigh, there is
 *  no package.json either. */
function clojureLeadsCode(dir: string, c: LanguageCount): boolean {
  const code = c.bytes.reduce((n, [, b]) => n + b, 0);
  const leads = code === 0 || c.bytes[0]?.[0] === 'Clojure';
  return leads && (code >= MIN_CODE_BYTES || readRepoFile(dir, 'package.json') === null);
}

/**
 * The main language when a Clojure manifest sits beside a JS one (a tsconfig
 * or TypeScript in package.json): Clojure when the repo passes the gate
 * (metabase), else the manifest's answer. A stray deps.edn keeps TypeScript.
 */
export function clojureOverJs(dir: string, fromManifest: string, count: LanguageCount): string {
  if (fromManifest !== 'TypeScript' && fromManifest !== 'JavaScript') {return fromManifest;}
  return clojureRepo(dir, count) ? 'Clojure' : fromManifest;
}
