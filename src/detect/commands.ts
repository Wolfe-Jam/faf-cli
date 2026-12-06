import { readRepoDir, readRepoFile, repoExists } from '../core/safe-write.js';
import { listRootCsprojs } from './csharp.js';
import { detectDartProject } from './dart.js';
import { primaryPython } from './python.js';
import { parseGemfileGems, parseGemfileLockGems } from './ruby.js';
import { readToml, tomlHas } from './toml-lite.js';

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
  if (repoExists(dir, 'tox.ini') || (pyproject !== null && tomlHas(pyproject, 'tool.tox'))) {out.test = 'tox';}
  else if (repoExists(dir, 'noxfile.py')) {out.test = 'nox';}
  else if (usesPytest(dir)) {out.test = `${run}pytest`;}
  if (py.buildBackend) {out.build = PY_BUILD[py.packageManager] ?? 'python -m build';}
  if (repoExists(dir, 'ruff.toml') || repoExists(dir, '.ruff.toml') || (pyproject !== null && tomlHas(pyproject, 'tool.ruff'))) {
    out.lint = `${run}ruff check .`;
  }
  return out;
}

// ── Ruby ─────────────────────────────────────────────────────────────────────

/** Ruby: RSpec when the repo uses it, else `bin/rails test`, else the
 *  Rakefile's test task; `gem build` for a root gemspec; RuboCop when it is a
 *  dependency or configured. `bundle exec` beside a Gemfile. */
function rubyCommands(dir: string): Commands {
  const gemspec = (readRepoDir(dir) ?? []).map(e => e.name).filter(f => f.endsWith('.gemspec')).sort();
  const hasGemfile = repoExists(dir, 'Gemfile') || repoExists(dir, 'gems.rb');
  if (!hasGemfile && gemspec.length === 0) {return {};}
  const gems = new Set([
    ...parseGemfileGems(text(dir, 'Gemfile') || text(dir, 'gems.rb')),
    ...parseGemfileLockGems(text(dir, 'Gemfile.lock') || text(dir, 'gems.locked')),
  ]);
  const specText = gemspec.map(f => text(dir, f)).join('\n');
  const dep = (name: string) => gems.has(name) || new RegExp(`add_(?:development_)?dependency\\s*\\(?\\s*["']${name}["']`).test(specText);
  const exec = hasGemfile ? 'bundle exec ' : '';
  const out: Commands = {};
  if (dep('rspec') || dep('rspec-rails') || repoExists(dir, '.rspec')) {out.test = `${exec}rspec`;}
  else if (repoExists(dir, 'bin/rails') && dep('rails')) {out.test = 'bin/rails test';}
  else if (/Rake::TestTask|Minitest::TestTask|\btask\s*\(?\s*:test\b/.test(text(dir, 'Rakefile'))) {out.test = `${exec}rake test`;}
  if (gemspec.length === 1) {out.build = `gem build ${gemspec[0]}`;}
  if (dep('rubocop') || repoExists(dir, '.rubocop.yml')) {out.lint = `${exec}rubocop`;}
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
    || /Include\s*=\s*"(?:Microsoft\.NET\.Test\.Sdk|xunit|xunit\.v3|NUnit|MSTest\.TestFramework|MSTest)"/i.test(content);
}

/** The .csproj files at the root and up to two folders down (`tests/App.Tests/`). */
function csprojsNear(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string, depth: number) => {
    for (const e of readRepoDir(dir, rel || '.') ?? []) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isFile() && e.name.endsWith('.csproj')) {out.push(path);}
      else if (e.isDirectory() && depth > 0 && !e.name.startsWith('.') && !['bin', 'obj', 'node_modules'].includes(e.name)) {walk(path, depth - 1);}
    }
  };
  walk('', 2);
  return out;
}

/** `dotnet build` for a root project or solution; `dotnet test` when a test project is there. */
function csharpCommands(dir: string): Commands {
  const solution = (readRepoDir(dir) ?? []).some(e => /\.slnx?$/.test(e.name));
  if (!solution && listRootCsprojs(dir).length === 0) {return {};}
  const out: Commands = { build: 'dotnet build' };
  if (csprojsNear(dir).some(f => isTestCsproj(text(dir, f)))) {out.test = 'dotnet test';}
  return out;
}

// ── Swift ────────────────────────────────────────────────────────────────────

/** SwiftPM: `swift build`; `swift test` when Package.swift declares a test target. */
function swiftCommands(dir: string): Commands {
  const manifest = readRepoFile(dir, 'Package.swift');
  if (manifest === null) {return {};}
  const out: Commands = { build: 'swift build' };
  if (/\.testTarget\s*\(/.test(manifest)) {out.test = 'swift test';}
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
  for (const read of [pythonCommands, jvmCommands, csharpCommands, rubyCommands, swiftCommands, dartCommands]) {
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
