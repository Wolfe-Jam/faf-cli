import { readRepoDir, readRepoFile, repoExists } from '../core/safe-write.js';
import { listRootCsprojs } from './csharp.js';
import { detectDartProject } from './dart.js';
import { primaryPython } from './python.js';
import { parseGemfileGems } from './ruby.js';
import { stripSwiftComments } from './swift.js';
import { readToml, tomlHas } from './toml-lite.js';
import { clojureCommands } from './clojure.js';

/**
 * Build, test and lint commands per stack, from what the repo declares (stack
 * parity, step 3). Each command is the stack's own tool, run the way the repo
 * is set up to run it: a Maven or Gradle wrapper when it is committed, the
 * Python package manager's `run` when it has one, `bundle exec` beside a
 * Gemfile. A command is filled only when the repo shows it: a test command
 * only with a test setup (a test target, a test folder, a test framework), a
 * lint command only with the linter's own config. Never guessed.
 *
 * package.json scripts, Rust, Zig and Go stay in scanner.ts (detectCommands),
 * which fills its own first; a Makefile, justfile or Taskfile target wins over
 * both (interrogate/build-files.ts).
 */

export type Commands = Record<string, string>;

const text = (dir: string, file: string): string => readRepoFile(dir, file) ?? '';

/** Fill each command `from` has that `into` does not. */
function fill(into: Commands, from: Commands): void {
  for (const [k, v] of Object.entries(from)) {
    if (!into[k] && v) {into[k] = v;}
  }
}

// ── Python ───────────────────────────────────────────────────────────────────

/** The repo says pytest: pytest.ini or conftest.py, or pytest named in
 *  pyproject.toml, setup.cfg or tox.ini (its config table or a dependency). */
export function usesPytest(dir: string): boolean {
  if (repoExists(dir, 'pytest.ini') || repoExists(dir, 'conftest.py')) {return true;}
  return ['pyproject.toml', 'setup.cfg', 'tox.ini'].some(f => /\bpytest\b/.test(text(dir, f)));
}

/** tox is set up, not only holding another tool's settings (flake8 and pytest
 *  keep theirs in tox.ini too): a `[tox]` or `[testenv]` section, `[tool.tox]`
 *  in pyproject.toml, or `[tox:tox]` in setup.cfg. */
function configuresTox(dir: string, pyproject: ReturnType<typeof readToml> | null): boolean {
  return repoExists(dir, 'tox.toml')
    || /^\[(?:tox|testenv)(?:[:\]])/m.test(text(dir, 'tox.ini'))
    || (pyproject !== null && tomlHas(pyproject, 'tool.tox'))
    || /^\[tox:tox\]/m.test(text(dir, 'setup.cfg'));
}

/** The noxfile's test session, by its real name, or ''. A session is a
 *  function under `@nox.session` (or `@session`, imported from nox or
 *  nox_poetry), its decorator on one line or several; its name is the
 *  decorator's `name=` when it gives one. A test session is named `test`,
 *  `tests` or `unit` (with a version or variant after it). A noxfile with
 *  only docs or lint sessions runs no tests. */
function noxTestSession(noxfile: string): string {
  if (!noxfile) {return '';}
  const sessions: string[] = [];
  // Arguments may nest two levels of parentheses: `sorted(set(...))`
  const PAREN = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`;
  const decorator = new RegExp(String.raw`@(?:nox(?:_poetry)?\.)?session\b(${PAREN})?`, 'g');
  const below = new RegExp(String.raw`^\s*(?:@[\w.]+(?:${PAREN})?\s*)*def\s+(\w+)\s*\(`);
  // Each session decorator names a session: its `name=`, else the function
  // it decorates (stacked decorators each register one)
  for (const m of noxfile.matchAll(decorator)) {
    const fn = noxfile.slice((m.index ?? 0) + m[0].length).match(below)?.[1];
    if (!fn) {continue;}
    sessions.push(m[1]?.match(/\bname\s*=\s*["']([^"']+)["']/)?.[1] ?? fn);
  }
  return sessions.find(n => /^(?:tests?|unit)$/.test(n))
    ?? sessions.find(n => /^(?:tests?|unit)[-.:\d]/.test(n))
    ?? '';
}

/** The prefix that runs a tool in the project's environment, per package manager. */
const PY_RUN: Record<string, string> = { uv: 'uv run ', poetry: 'poetry run ', pdm: 'pdm run ', pipenv: 'pipenv run ' };

/** The command that builds the package, per package manager. */
const PY_BUILD: Record<string, string> = { uv: 'uv build', poetry: 'poetry build', pdm: 'pdm build' };

/** Python, when it is the repo's own stack: tox or nox when configured, else
 *  pytest when the repo says pytest; the package build when a PEP 517 backend
 *  is declared; Ruff when it is configured. */
function pythonCommands(dir: string): Commands {
  const py = primaryPython(dir);
  if (py === null) {return {};}
  const pyproject = repoExists(dir, 'pyproject.toml') ? readToml(text(dir, 'pyproject.toml')) : null;
  const run = PY_RUN[py.packageManager] ?? '';
  const out: Commands = {};
  const noxTests = noxTestSession(text(dir, 'noxfile.py'));
  if (configuresTox(dir, pyproject)) {out.test = 'tox';}
  else if (noxTests) {out.test = `nox -s ${noxTests}`;}
  else if (usesPytest(dir)) {out.test = `${run}pytest`;}
  // Poetry writes [build-system] into every project; `package-mode = false` says it builds nothing
  const noPackage = /^[^\S\r\n\u2028\u2029]*package-mode\s*=\s*false\b/m.test(text(dir, 'pyproject.toml'));
  if (py.buildBackend && !noPackage) {out.build = PY_BUILD[py.packageManager] ?? 'python -m build';}
  if (repoExists(dir, 'ruff.toml') || repoExists(dir, '.ruff.toml') || (pyproject !== null && tomlHas(pyproject, 'tool.ruff'))) {
    out.lint = `${run}ruff check .`;
  }
  return out;
}

// ── Ruby ─────────────────────────────────────────────────────────────────────

/** Another stack's manifest at the root: Ruby beside it is tooling (a
 *  fastlane or CocoaPods Gemfile), not the project. package.json is not one
 *  (a Rails app carries one for its assets). Package.swift is one unless a
 *  root gemspec says the repo is a gem (fastlane ships one beside its gemspec). */
const NOT_RUBY = ['go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'pubspec.yaml', 'pyproject.toml', 'composer.json', 'mix.exs'];

/** The Rakefile's test task: `test` whenever the Rakefile defines one
 *  (`TestTask.new(:test)`, `TestTask.new` with no name, `task :test`,
 *  `task test: [...]`), since a namespaced or partial TestTask is often only
 *  a part of it (puma's `test:unit`, liquid's `base_test`). Another name only
 *  when it is the Rakefile's one test task (`Rake::TestTask.new :spec`).
 *  '' when there is none. */
function rakeTestTask(rakefile: string): string {
  const code = rakefile.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
  // `TestTask.new(:spec)`, `TestTask.new "spec"`, `TestTask.new(unit: :compile)`;
  // a name held in a variable is not readable: no command for it
  const tasks = [...code.matchAll(/(?:Rake::TestTask\.new|Minitest::TestTask\.create)\b[ \t]*(\(?)[ \t]*(?:[:"'](\w[\w:]*)["']?|(\w+):\s|(\w+))?/g)]
    .map(m => m[2] ?? m[3] ?? (m[4] && m[4] !== 'do' ? '?' : 'test'));
  if (tasks.includes('test') || /\btask\s*\(?\s*(?::test\b|["']test["']|test:)/.test(code)) {return 'test';}
  return tasks.length === 1 && tasks[0] !== '?' && !tasks[0].includes(':') ? tasks[0] : '';
}

/** Ruby, when it is the repo's own stack: RSpec when it is a direct
 *  dependency (or `.rspec`), else `bin/rails test` with a test/ folder, else
 *  the Rakefile's test task by its name; `gem build` for one root gemspec;
 *  Standard or RuboCop when one is a direct dependency or configured.
 *  `bundle exec` beside a Gemfile. A gem only a lockfile lists (rubocop under
 *  standard) is not the repo's choice. */
function rubyCommands(dir: string): Commands {
  const gemspec = (readRepoDir(dir) ?? []).map(e => e.name).filter(f => f.endsWith('.gemspec')).sort();
  const hasGemfile = repoExists(dir, 'Gemfile') || repoExists(dir, 'gems.rb');
  if (!hasGemfile && gemspec.length === 0) {return {};}
  if (NOT_RUBY.some(f => repoExists(dir, f))) {return {};}
  // A Swift package's Gemfile is tooling (cocoapods, danger); a gem that also
  // ships a Package.swift (fastlane) has its own gemspec
  if (repoExists(dir, 'Package.swift') && gemspec.length === 0) {return {};}
  const gems = parseGemfileGems(text(dir, 'Gemfile') || text(dir, 'gems.rb'));
  const specText = gemspec.map(f => text(dir, f)).join('\n');
  const dep = (name: string) => gems.has(name) || new RegExp(`add_(?:development_|runtime_)?dependency\\s*\\(?\\s*["']${name}["']`).test(specText);
  const exec = hasGemfile ? 'bundle exec ' : '';
  const out: Commands = {};
  const rake = rakeTestTask(text(dir, 'Rakefile'));
  if (['rspec', 'rspec-rails', 'rspec-core'].some(dep) || repoExists(dir, '.rspec')) {out.test = `${exec}rspec`;}
  else if (repoExists(dir, 'bin/rails') && dep('rails') && repoExists(dir, 'test')) {out.test = 'bin/rails test';}
  else if (rake) {out.test = `${exec}rake ${rake}`;}
  if (gemspec.length === 1) {out.build = `gem build ${gemspec[0]}`;}
  if (dep('standard') || repoExists(dir, '.standard.yml')) {out.lint = `${exec}standardrb`;}
  else if (dep('rubocop') || repoExists(dir, '.rubocop.yml')) {out.lint = `${exec}rubocop`;}
  return out;
}

// ── JVM ──────────────────────────────────────────────────────────────────────

/** Maven or Gradle, through the committed wrapper when there is one. */
function jvmCommands(dir: string): Commands {
  if (repoExists(dir, 'pom.xml')) {
    const mvn = repoExists(dir, 'mvnw') ? './mvnw' : 'mvn';
    return { build: `${mvn} package`, test: `${mvn} test` };
  }
  const gradleFiles = ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'];
  if (gradleFiles.some(f => repoExists(dir, f))) {
    const gradle = repoExists(dir, 'gradlew') ? './gradlew' : 'gradle';
    return { build: `${gradle} build`, test: `${gradle} test` };
  }
  return {};
}

// ── C# / .NET ────────────────────────────────────────────────────────────────

/** A test project: `<IsTestProject>true`, or a test SDK or framework reference. */
function isTestCsproj(content: string): boolean {
  return /<IsTestProject>\s*true\s*</i.test(content)
    || /Include\s*=\s*"(?:Microsoft\.NET\.Test\.Sdk|xunit|xunit\.v3|NUnit|MSTest\.TestFramework|MSTest)"/i.test(content)
    || /<Project\s+Sdk\s*=\s*"MSTest\.Sdk/i.test(content);
}

/** A modern .NET project file (C# or F#) that the dotnet CLI builds: it names an `Sdk`. */
const PROJECT = /\.(?:cs|fs)proj$/i;
const sdkStyle = (content: string): boolean => /<Project\s[^>]*\bSdk\s*=/i.test(content);

/** The .NET project files at the root and up to two folders down (`tests/App.Tests/`). */
function projectsNear(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string, depth: number) => {
    for (const e of readRepoDir(dir, rel || '.') ?? []) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isFile() && PROJECT.test(e.name)) {out.push(path);}
      else if (e.isDirectory() && depth > 0 && !e.name.startsWith('.') && !['bin', 'obj', 'node_modules'].includes(e.name)) {walk(path, depth - 1);}
    }
  };
  walk('', 2);
  return out;
}

/** `dotnet build <file>` and `dotnet test <file>` for the one root solution,
 *  else the one root project. Only for modern SDK-style projects: a solution of
 *  C++ or Python projects, or an old .NET Framework project, is not built by
 *  the dotnet CLI. Two solutions or projects at the root and no single
 *  target: no command (dotnet would refuse to choose). */
function csharpCommands(dir: string): Commands {
  const root = (readRepoDir(dir) ?? []).filter(e => e.isFile()).map(e => e.name);
  const solutions = root.filter(f => /\.slnx?$/i.test(f));
  const near = projectsNear(dir).map(f => ({ f, c: text(dir, f) })).filter(p => sdkStyle(p.c));
  if (near.length === 0) {return {};}
  const rootProjects = near.filter(p => !p.f.includes('/'));
  const target = solutions.length === 1 ? solutions[0]
    : solutions.length === 0 && rootProjects.length === 1 ? rootProjects[0].f
    : '';
  if (!target) {return {};}
  // Single quotes for any name beyond letters, digits, `.`, `_` and `-`:
  // nothing inside them expands
  const arg = /^[\w.-]+$/.test(target) ? target : `'${target.replace(/'/g, `'\\''`)}'`;
  const out: Commands = { build: `dotnet build ${arg}` };
  if (near.some(p => isTestCsproj(p.c))) {out.test = `dotnet test ${arg}`;}
  return out;
}

// ── Swift ────────────────────────────────────────────────────────────────────

/** SwiftPM, when Swift leads: `swift build`; `swift test` when Package.swift
 *  declares a test target (comments aside). Beside a package.json the
 *  Package.swift ships the package to iOS (a Capacitor plugin), and is not
 *  the project's own build. */
function swiftCommands(dir: string): Commands {
  const manifest = readRepoFile(dir, 'Package.swift');
  if (manifest === null || repoExists(dir, 'package.json')) {return {};}
  const out: Commands = { build: 'swift build' };
  if (/\.testTarget\s*\(/.test(stripSwiftComments(manifest))) {out.test = 'swift test';}
  return out;
}

// ── Dart / Flutter ───────────────────────────────────────────────────────────

/** `flutter` or `dart` test when there is a test/ folder, and analyze when
 *  analysis_options.yaml configures the analyzer. No build: a Flutter build
 *  names a platform, which the repo does not declare. */
function dartCommands(dir: string): Commands {
  const dart = detectDartProject(dir);
  if (dart === null) {return {};}
  const tool = dart.isFlutter ? 'flutter' : 'dart';
  const out: Commands = {};
  if (repoExists(dir, 'test')) {out.test = `${tool} test`;}
  if (repoExists(dir, 'analysis_options.yaml')) {out.lint = `${tool} analyze`;}
  return out;
}

/** Every non-JS, non-Rust/Zig/Go stack's declared commands, first stack first. */
export function stackCommands(dir: string): Commands {
  const out: Commands = {};
  for (const read of [pythonCommands, jvmCommands, csharpCommands, rubyCommands, swiftCommands, dartCommands, clojureCommands]) {
    fill(out, read(dir));
  }
  return out;
}

/** The runner for package.json scripts: the package manager package.json's
 *  `packageManager` field declares, else the one its lockfile names, else npm. */
export function scriptRunner(declared: string, lockfileManager: string): string {
  const manager = declared || lockfileManager || 'npm';
  return manager === 'yarn' ? 'yarn' : `${manager} run`;
}
