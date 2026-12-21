/**
 * WJTTC — a Python repo reads as well as a package.json repo (stack parity,
 * step 1). The name, type, description, runtime, package manager, build tool
 * and hosting come from what the repo declares; the folder name is used only
 * when no manifest names the project. Made-up names only.
 */
import { afterAll, describe, test, expect } from 'bun:test';
import { mkdirSync, realpathSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { tempDirs } from '../helpers/temp-dirs.js';
import { readToml, tomlKeys, tomlString, tomlStrings } from '../../src/detect/toml-lite.js';
import { requirementName } from '../../src/detect/python.js';
import { detectLanguage, detectProjectTypeWithRationale } from '../../src/detect/scanner.js';
import { detectStack, detectStackWithFacts } from '../../src/detect/stack.js';
import { turboCatScan } from '../../src/detect/turbo-cat.js';
import { suggestIntent } from '../../src/core/suggest.js';

const temp = tempDirs();
afterAll(() => temp.removeAll());

function repo(files: Record<string, string>, folder = 'repo'): string {
  const root = realpathSync(temp.mkdtemp(join(tmpdir(), 'faf-python-')));
  const dir = join(root, folder);
  mkdirSync(dir);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

const PUBLISH = 'on: release\njobs:\n  pypi:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: pypa/gh-action-pypi-publish@release/v1\n';

/** A pydantic-shaped library: PEP 621, hatchling, uv, classifiers, a PyPI release. */
const TIDEWATER = {
  'pyproject.toml': [
    '[build-system]',
    'requires = ["hatchling"]',
    'build-backend = "hatchling.build"',
    '',
    '[project]',
    'name = "tidewater"',
    'description = "Tide tables for harbour pilots"',
    'requires-python = ">=3.10"',
    'classifiers = [',
    "    'Development Status :: 5 - Production/Stable',",
    "    'Intended Audience :: Developers',",
    "    'Intended Audience :: Science/Research',",
    "    'Topic :: Scientific/Engineering :: Oceanography',",
    ']',
    'dependencies = ["httpx>=0.27"]',
    '',
    '[tool.uv]',
    'default-groups = ["dev"]',
    '',
  ].join('\n'),
  'uv.lock': 'version = 1\n',
  '.github/workflows/release.yml': PUBLISH,
};

describe('BRAKE: toml-lite reads declared values', () => {
  test('multi-line arrays, comments, quoted keys, triple-quoted strings; [[tables]] and inline tables kept apart', () => {
    const t = readToml([
      '[project]',
      'name = "a#b" # the # inside the string stays',
      "description = '''",
      'Two lines',
      "of text'''",
      'dependencies = [',
      '  "x>=1",  # first',
      "  'y',",
      '  { path = "z" },',
      ']',
      'license = { text = "MIT" }',
      '',
      '[project.scripts]',
      '"my-tool" = "pkg:main"',
      '',
      '[[tool.thing]]',
      'name = "ignored"',
    ].join('\n'));
    expect(tomlString(t, 'project', 'name')).toBe('a#b');
    expect(tomlString(t, 'project', 'description')).toBe('Two lines\nof text');
    expect(tomlStrings(t, 'project', 'dependencies')).toEqual(['x>=1', 'y']);
    expect(tomlString(t, 'project', 'license')).toBeNull();
    expect(tomlKeys(t, 'project.scripts')).toEqual(['my-tool']);
    expect(t.has('tool.thing')).toBe(false);
  });

  test('requirement names are PEP 503-normalised', () => {
    expect(requirementName('FastAPI[standard]>=0.110 ; python_version > "3.9"')).toBe('fastapi');
    expect(requirementName('Typing_Extensions==4')).toBe('typing-extensions');
    expect(requirementName('zope.interface')).toBe('zope-interface');
  });
});

describe('BRAKE: a Python library reads from its manifest, not its folder', () => {
  test('name, type with its # found:, runtime, package manager, build backend, hosting', () => {
    const dir = repo(TIDEWATER, 'renamed-clone');
    const { data, facts } = detectStackWithFacts(dir);
    const project = data.project as Record<string, string>;
    expect(project.name).toBe('tidewater');
    expect(project.type).toBe('library');
    expect(project.main_language).toBe('Python');
    expect((data._meta as { found: string[] }).found).toEqual(['pyproject.toml declares package tidewater, no scripts']);
    expect(facts.runtime).toBe('Python >=3.10');
    expect(facts.package_manager).toBe('uv');
    expect(facts.build).toBe('hatchling');
    expect(facts.hosting).toBe('PyPI');
    expect(data.key_files).toContain('pyproject.toml');
  });

  test('the same repo in two folders gives the same detection', () => {
    const a = detectStack(repo(TIDEWATER, 'tidewater'));
    const b = detectStack(repo(TIDEWATER, 'some-other-folder'));
    expect(b).toEqual(a);
  });

  test('no release workflow: hosting stays empty, never assumed', () => {
    const { ['.github/workflows/release.yml']: _drop, ...rest } = TIDEWATER;
    expect(detectStackWithFacts(repo(rest)).facts.hosting).toBe('');
  });

  test('suggestions: the description for goal and what; classifiers for who and when', () => {
    const s = suggestIntent(repo(TIDEWATER));
    expect(s['project.goal']).toEqual({ value: 'Tide tables for harbour pilots', source: 'pyproject.toml description' });
    expect(s['human_context.who']).toEqual({ value: 'Developers, Science/Research', source: 'pyproject.toml Intended Audience' });
    expect(s['human_context.when']).toEqual({ value: 'Production/Stable', source: 'pyproject.toml Development Status' });
    // what: the description is already the goal (one text, one slot), so the Topic follows
    expect(s['human_context.what']?.source).toBe('pyproject.toml Topic');
  });

  test('Turbo-Cat agrees with the scanner', () => {
    const { slotFills } = turboCatScan(repo(TIDEWATER));
    expect(slotFills.mainLanguage).toBe('Python');
    expect(slotFills.packageManager).toBe('uv');
    expect(slotFills.buildTool).toBe('hatchling');
    expect(slotFills.runtime).toBe('Python >=3.10');
  });
});

describe('BRAKE: Python apps and CLIs', () => {
  test('requirements.txt with Flask is a Flask backend', () => {
    const { data } = detectStackWithFacts(repo({ 'requirements.txt': 'Flask==3.0\ngunicorn\n' }));
    expect((data.project as Record<string, string>).type).toBe('backend');
    expect((data.stack as Record<string, string>).backend).toBe('Flask');
    expect(data.key_files).toContain('requirements.txt');
  });

  test('[project.scripts] is a CLI, as package.json bin is', () => {
    const dir = repo({ 'pyproject.toml': '[project]\nname = "kelpctl"\n\n[project.scripts]\nkelpctl = "kelpctl:main"\n' });
    expect(detectProjectTypeWithRationale(dir)).toEqual({ type: 'cli', found: ['pyproject.toml scripts: kelpctl'], language: 'Python' });
  });

  test("a framework's own repo is a library (decision 7)", () => {
    const dir = repo({ 'pyproject.toml': '[project]\nname = "fastapi"\ndependencies = ["starlette"]\n' });
    expect(detectProjectTypeWithRationale(dir).type).toBe('library');
  });

  test('a bare requirements.txt classifies nothing: the fallback says so', () => {
    const dir = repo({ 'requirements.txt': 'requests\n' });
    expect(detectProjectTypeWithRationale(dir).found).toEqual(['no classifying signals — fallback']);
    expect(detectLanguage(dir)).toBe('Python');
  });
});

describe('BRAKE: other stacks keep their ground', () => {
  test('a JS package beside a pyproject.toml stays a JS package', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'shoal', bin: { shoal: 'cli.js' }, dependencies: { commander: '^14' } }),
      'pyproject.toml': '[project]\nname = "shoal-py"\ndependencies = ["fastapi"]\n',
    });
    const project = detectStack(dir).project as Record<string, string>;
    expect(project.type).toBe('cli');
    expect(project.name).toBe('shoal');
  });

  test('requirements.txt beside a JS project does not make the repo Python', () => {
    const dir = repo({ 'package.json': JSON.stringify({ name: 'docs-site', devDependencies: { vite: '^7' } }), 'requirements.txt': 'mkdocs\n' });
    expect(detectLanguage(dir)).toBe('JavaScript');
  });

  test('a scripts-only package.json is tooling: the Python package names the repo and runs it (B8)', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'docs-tooling', scripts: { docs: 'mkdocs serve' } }),
      'pyproject.toml': '[project]\nname = "tidepool"\nrequires-python = ">=3.11"\n',
    });
    const { data, facts } = detectStackWithFacts(dir);
    expect((data.project as Record<string, string>).name).toBe('tidepool');
    expect(facts.runtime).toBe('Python >=3.11');
  });

  test('a polyglot root (package.json + uv workspace) is not typed by a member', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'reef-stack', private: true, workspaces: ['frontend'] }),
      'frontend/package.json': JSON.stringify({ name: 'frontend', dependencies: { react: '^19' } }),
      'pyproject.toml': '[tool.uv.workspace]\nmembers = ["backend"]\n',
      'backend/pyproject.toml': '[project]\nname = "backend"\ndependencies = ["fastapi"]\n',
    });
    expect(detectProjectTypeWithRationale(dir).found.some(f => f.includes('backend/pyproject.toml'))).toBe(false);
  });
});

/** Review of #313: each case keeps the result main gives. */
describe('BRAKE: a helper Python file never retypes, renames or re-describes another stack', () => {
  test('A1: a Rust CLI built with maturin stays a Rust CLI', () => {
    const dir = repo({
      'Cargo.toml': '[package]\nname = "brine"\n\n[[bin]]\nname = "brine"\npath = "src/main.rs"\n',
      'src/main.rs': 'fn main() {}\n',
      'pyproject.toml': '[build-system]\nbuild-backend = "maturin"\n\n[project]\nname = "brine"\n',
    });
    const { data, facts } = detectStackWithFacts(dir);
    expect((data._meta as { found: string[] }).found).toEqual(['Cargo.toml [[bin]]']);
    expect(facts.build).not.toBe('maturin');
  });

  test('A2: a SvelteKit app with a requirements.txt stays SvelteKit', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'kit-app', devDependencies: { '@sveltejs/kit': '^2', svelte: '^5' } }),
      'requirements.txt': 'pandas\n',
    });
    expect(detectProjectTypeWithRationale(dir).type).toBe('svelte');
  });

  test('A2: an exports-only TS library with a requirements.txt is not a Flask backend', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'buoy-lib', exports: { '.': './dist/index.js' } }),
      'requirements.txt': 'flask\n',
    });
    const { data, facts } = detectStackWithFacts(dir);
    expect((data.project as Record<string, string>).type).not.toBe('backend');
    expect(facts.backend).toBe('');
  });

  test('A3: a JS repo keeps its own package manager', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'pier', dependencies: { express: '^5' } }),
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      'requirements.txt': 'mkdocs\n',
    });
    expect(detectStackWithFacts(dir).facts.package_manager).toBe('pnpm');
  });

  test('A4: Ruby and Swift repos keep their language; a tool-only setup.cfg is not Python', () => {
    expect(detectLanguage(repo({ Gemfile: "gem 'rails'\n", 'requirements.txt': 'mkdocs\n' }))).toBe('Ruby');
    const swift = repo({ 'Package.swift': '// swift-tools-version:5.9\n', 'setup.cfg': '[flake8]\nmax-line-length = 100\n' });
    expect(detectLanguage(swift)).toBe('Swift');
    expect(detectStackWithFacts(swift).facts.runtime).not.toContain('Python');
  });

  test('A5 + A6: a Go CLI with a helper pyproject.toml keeps its name, backend and goal', () => {
    const dir = repo({
      'go.mod': 'module example.com/skiff\n\ngo 1.22\n',
      'main.go': 'package main\n\nfunc main() {}\n',
      'pyproject.toml': '[project]\nname = "skiff-docs"\ndescription = "Helper scripts for data import"\ndependencies = ["flask"]\n',
    }, 'skiff');
    const { data, facts } = detectStackWithFacts(dir);
    expect((data.project as Record<string, string>).name).toBe('skiff');
    expect(facts.backend).toBe('');
    expect(suggestIntent(dir)['project.goal']?.source).not.toBe('pyproject.toml description');
    expect(turboCatScan(dir).slotFills.backend).toBeUndefined();
  });

  test('A7: hosting is PyPI only from a real publish step', () => {
    const comment = { ...TIDEWATER, '.github/workflows/release.yml': 'on: push\njobs:\n  x:\n    steps:\n      # we do not twine upload from CI\n      - run: echo hi\n' };
    expect(detectStackWithFacts(repo(comment)).facts.hosting).toBe('');
    const testPypi = { ...TIDEWATER, '.github/workflows/release.yml': PUBLISH + '        with:\n          repository-url: https://test.pypi.org/legacy/\n' };
    expect(detectStackWithFacts(repo(testPypi)).facts.hosting).toBe('');
  });
});

/** Second review of #313. */
describe('BRAKE: round two — mixed repos, hosting, goal', () => {
  test('a package.json with type or files is a JS project: a requirements.txt beside it changes nothing', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'tiny-esm', version: '1.0.0', type: 'module', files: ['index.js'], scripts: { test: 'node --test' } }),
      'requirements.txt': 'sphinx\n',
    });
    expect(detectLanguage(dir)).toBe('JavaScript');
    const { facts } = detectStackWithFacts(dir);
    expect(facts.runtime).toBe('Node.js');
    expect(facts.package_manager).toBe('');
  });

  test('a plain library package beside SKILL.md folders stays a skills repo', () => {
    const dir = repo({ 'skills/tide/SKILL.md': '---\nname: tide\ndescription: Tide tables\n---\n', 'pyproject.toml': '[project]\nname = "skill-helpers"\n' });
    expect(detectProjectTypeWithRationale(dir).type).toBe('skills');
  });

  test('the PyPA guide workflow (PyPI job + TestPyPI job) is PyPI hosting; a dry run or a private index is not', () => {
    const guide = [
      'on: push',
      'jobs:',
      '  publish-to-pypi:',
      '    runs-on: ubuntu-latest',
      '    environment:',
      '      name: pypi',
      '    steps:',
      '      - uses: pypa/gh-action-pypi-publish@release/v1',
      '  publish-to-testpypi:',
      '    name: Publish to TestPyPI',
      '    environment:',
      '      name: testpypi',
      '      url: https://test.pypi.org/p/tidewater',
      '    steps:',
      '      - uses: pypa/gh-action-pypi-publish@release/v1',
      '        with:',
      '          repository-url: https://test.pypi.org/legacy/',
      '',
    ].join('\n');
    const hosting = (workflow: string): string =>
      detectStackWithFacts(repo({ ...TIDEWATER, '.github/workflows/release.yml': workflow })).facts.hosting;
    expect(hosting(guide)).toBe('PyPI');
    expect(hosting('jobs:\n  check:\n    steps:\n      - run: uv publish --dry-run\n')).toBe('');
    expect(hosting('jobs:\n  corp:\n    steps:\n      - run: twine upload --repository-url https://nexus.corp.invalid/pypi dist/*\n')).toBe('');
  });

  test('a tooling package.json names nothing and describes nothing in a Python repo', () => {
    const dir = repo({
      'pyproject.toml': '[project]\nname = "curlew"\ndescription = "Tide prediction library for estuaries"\n',
      'package.json': JSON.stringify({ name: 'curlew-docs-tooling', description: 'Prettier and markdownlint scripts for the docs', scripts: { lint: 'markdownlint .' } }),
    });
    const project = detectStack(dir).project as Record<string, string>;
    expect(project.name).toBe('curlew');
    expect(project.goal).toBe('Tide prediction library for estuaries');
    expect(suggestIntent(dir)['project.goal']?.source).toBe('pyproject.toml description');
  });

  test('deno.json beside a requirements.txt keeps the Deno repo; a tool-only pyproject declares nothing', () => {
    const deno = repo({ 'deno.json': '{}', 'requirements.txt': 'flask\n', 'wsgi.py': '' });
    expect(detectProjectTypeWithRationale(deno).type).not.toBe('backend');
    const cmake = repo({ 'CMakeLists.txt': 'project(reef)\n', 'pyproject.toml': '[tool.ruff]\nline-length = 100\n' });
    expect(detectStackWithFacts(cmake).facts.runtime).toBe('');
  });

  test('a Python backend lists its framework in tech_stack, as a package.json repo does', () => {
    const dir = repo({ 'requirements.txt': 'Flask==3.0\n', 'wsgi.py': 'app = None\n' });
    expect(detectStack(dir).tech_stack).toEqual(['Python', 'Flask']);
  });
});

/** Third review of #313. */
describe('BRAKE: round three — JS sites, polyglot roots, private indexes', () => {
  test('a zero-dependency JS site with a docs requirements.txt stays JavaScript and keeps its goal', () => {
    const dir = repo({
      'package.json': JSON.stringify({ name: 'harbour-map', version: '1.2.0', description: 'Interactive harbour map in vanilla JS', scripts: { start: 'npx serve .' }, license: 'MIT' }),
      'requirements.txt': 'mkdocs==1.6\n',
      'index.html': '<!doctype html>\n',
      'src/main.js': '',
    });
    expect(detectLanguage(dir)).toBe('JavaScript');
    expect((detectStack(dir).project as Record<string, string>).goal).toBe('Interactive harbour map in vanilla JS');
    expect(suggestIntent(dir)['project.goal']?.source).toBe('package.json description');
  });

  test('a Python root with sibling app folders in other languages stays polyglot', () => {
    const dir = repo({
      'pyproject.toml': '[project]\nname = "reefops"\ndependencies = ["mcp"]\n\n[project.scripts]\nreefops = "reefops:main"\n',
      'backend/Cargo.toml': '[package]\nname = "reef-backend"\n',
      'backend/src/main.rs': 'fn main() {}\n',
      'frontend/package.json': JSON.stringify({ name: 'reef-ui', dependencies: { react: '^19' } }),
      'frontend/tsconfig.json': '{}',
    });
    const t = detectProjectTypeWithRationale(dir);
    expect(t.found.some(f => f.startsWith('polyglot:'))).toBe(true);
  });

  test('a private index named on the publish command is not PyPI hosting', () => {
    const hosting = (run: string): string =>
      detectStackWithFacts(repo({ ...TIDEWATER, '.github/workflows/release.yml': `jobs:\n  publish:\n    steps:\n      - run: ${run}\n` })).facts.hosting;
    expect(hosting('twine upload -r corp-internal dist/*')).toBe('');
    expect(hosting('uv publish --index corp')).toBe('');
    expect(hosting('echo "remember to twine upload"')).toBe('');
    expect(hosting('uv publish')).toBe('PyPI');
  });
});

/** Focused check of 68e07b2e. */
describe('BRAKE: round three follow-up — web apps with data packages, bad escapes, publish lines', () => {
  test('a requirements-only Django app that also lists pandas stays a backend', () => {
    const dir = repo({ 'requirements.txt': 'django\npandas\n', 'manage.py': '' });
    expect(detectProjectTypeWithRationale(dir).type).toBe('backend');
  });

  test('an escape outside Unicode is kept as written, never a crash', () => {
    const dir = repo({ 'pyproject.toml': '[project]\nname = "marsh"\ndescription = "Bad \\U00110000 escape"\n' });
    expect(() => detectStack(dir)).not.toThrow();
    expect((detectStack(dir).project as Record<string, string>).goal).toBe('Bad \\U00110000 escape');
  });

  test('publish commands are read one shell command at a time', () => {
    const hosting = (run: string): string =>
      detectStackWithFacts(repo({ ...TIDEWATER, '.github/workflows/release.yml': `jobs:\n  publish:\n    steps:\n      - run: ${run}\n` })).facts.hosting;
    expect(hosting('pip install -r requirements-release.txt && twine upload dist/*')).toBe('PyPI');
    expect(hosting('echo "Publishing" && twine upload dist/*')).toBe('PyPI');
    expect(hosting('twine upload \\\n          --repository corp-internal dist/*')).toBe('');
    expect(hosting('twine upload -r pypi dist/*')).toBe('PyPI');
  });

  test('setup(description="""…""") is read as the description', () => {
    const dir = repo({ 'setup.py': 'from setuptools import setup\nsetup(name="marsh", description="""Marsh maps""")\n' });
    expect((detectStack(dir).project as Record<string, string>).goal).toBe('Marsh maps');
  });
});

