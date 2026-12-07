/**
 * Stack parity, step 3: build, test and lint commands per stack, from what
 * the repo declares — the stack's own tool, run the way the repo is set up
 * to run it, and only when the repo shows it.
 */

import { describe, test, expect, afterEach } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { detectCommands, readPackageJson } from '../../src/detect/scanner.js';
import { interrogateBuildFiles } from '../../src/interrogate/build-files.js';

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) {rmSync(d, { recursive: true, force: true });}
});

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'faf-commands-'));
  made.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
  return dir;
}

const commandsOf = (files: Record<string, string>) => {
  const dir = repo(files);
  return detectCommands(dir, readPackageJson(dir));
};

const PYPROJECT = (extra = '') => `[build-system]\nrequires = ["hatchling"]\nbuild-backend = "hatchling.build"\n\n[project]\nname = "tidewatch"\n${extra}`;

describe('ENGINE: JavaScript runs package.json scripts with the declared package manager', () => {
  const scripts = JSON.stringify({ name: 'quill', scripts: { build: 'tsc', test: 'vitest' } });

  test('packageManager pnpm → pnpm run', () => {
    expect(commandsOf({ 'package.json': JSON.stringify({ name: 'quill', packageManager: 'pnpm@9.1.0', scripts: { build: 'tsc', test: 'vitest' } }) }))
      .toEqual({ build: 'pnpm run build', test: 'pnpm run test' });
  });

  test('yarn.lock → yarn; bun.lock → bun run; package-lock or nothing → npm run', () => {
    expect(commandsOf({ 'package.json': scripts, 'yarn.lock': '' }).build).toBe('yarn build');
    expect(commandsOf({ 'package.json': scripts, 'bun.lock': '' }).build).toBe('bun run build');
    expect(commandsOf({ 'package.json': scripts, 'package-lock.json': '{}' }).build).toBe('npm run build');
    expect(commandsOf({ 'package.json': scripts }).build).toBe('npm run build');
  });

  test('the declared manager wins over a stray lockfile', () => {
    expect(commandsOf({ 'package.json': JSON.stringify({ name: 'q', packageManager: 'pnpm@9', scripts: { test: 'x' } }), 'package-lock.json': '{}' }).test)
      .toBe('pnpm run test');
  });
});

describe('ENGINE: Python, when it is the repo\'s own stack', () => {
  test('uv: uv run pytest, uv build, uv run ruff check .', () => {
    expect(commandsOf({
      'pyproject.toml': PYPROJECT('\n[tool.pytest.ini_options]\naddopts = "-q"\n\n[tool.ruff]\nline-length = 100\n'),
      'uv.lock': '',
    })).toEqual({ test: 'uv run pytest', build: 'uv build', lint: 'uv run ruff check .' });
  });

  test('poetry: poetry run pytest and poetry build', () => {
    const c = commandsOf({
      'pyproject.toml': '[build-system]\nrequires = ["poetry-core"]\nbuild-backend = "poetry.core.masonry.api"\n\n[tool.poetry]\nname = "tidewatch"\n\n[tool.poetry.group.dev.dependencies]\npytest = "^8"\n',
    });
    expect(c).toEqual({ test: 'poetry run pytest', build: 'poetry build' });
  });

  test('tox or nox, when configured, runs the tests', () => {
    expect(commandsOf({ 'pyproject.toml': PYPROJECT(), 'tox.ini': '[tox]\nenv_list = py312\n' }).test).toBe('tox');
    expect(commandsOf({ 'pyproject.toml': PYPROJECT(), 'noxfile.py': 'import nox\n\n@nox.session\ndef test(session):\n    pass\n' }).test).toBe('nox -s test');
  });

  test('a pyproject without a test setup or linter config gets only the build', () => {
    expect(commandsOf({ 'pyproject.toml': PYPROJECT() })).toEqual({ build: 'python -m build' });
  });

  test('a requirements-only app: nothing to build, pytest only when the repo says so', () => {
    expect(commandsOf({ 'requirements.txt': 'flask==3.0\n' })).toEqual({});
    expect(commandsOf({ 'requirements.txt': 'flask==3.0\npytest==8\n', 'conftest.py': '' })).toEqual({ test: 'pytest' });
  });
});

describe('ENGINE: JVM through the committed wrapper', () => {
  test('Maven: ./mvnw when committed, else mvn', () => {
    const pom = '<project><artifactId>ledger</artifactId></project>\n';
    expect(commandsOf({ 'pom.xml': pom, mvnw: '#!/bin/sh\n' })).toEqual({ build: './mvnw package', test: './mvnw test' });
    expect(commandsOf({ 'pom.xml': pom })).toEqual({ build: 'mvn package', test: 'mvn test' });
  });

  test('Gradle: ./gradlew when committed, else gradle', () => {
    expect(commandsOf({ 'build.gradle.kts': 'plugins { java }\n', gradlew: '#!/bin/sh\n' })).toEqual({ build: './gradlew build', test: './gradlew test' });
    expect(commandsOf({ 'settings.gradle': "rootProject.name = 'harbour'\n" })).toEqual({ build: 'gradle build', test: 'gradle test' });
  });
});

describe('ENGINE: C# / .NET', () => {
  const lib = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>\n';
  const tests = '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.0.0" /><PackageReference Include="xunit" Version="2.9.0" /></ItemGroup></Project>\n';

  test('a project with a test project two folders down: dotnet build and dotnet test', () => {
    expect(commandsOf({ 'Gullwing.csproj': lib, 'tests/Gullwing.Tests/Gullwing.Tests.csproj': tests })).toEqual({ build: 'dotnet build Gullwing.csproj', test: 'dotnet test Gullwing.csproj' });
  });

  test('a solution with no test project: dotnet build only', () => {
    expect(commandsOf({ 'Gullwing.sln': '', 'src/Gullwing/Gullwing.csproj': lib })).toEqual({ build: 'dotnet build Gullwing.sln' });
  });
});

describe('ENGINE: Ruby, through bundle exec beside a Gemfile', () => {
  test('RSpec, gem build and RuboCop', () => {
    expect(commandsOf({
      Gemfile: 'source "https://rubygems.org"\ngemspec\ngem "rspec"\ngem "rubocop"\n',
      'sandbar.gemspec': 'Gem::Specification.new do |s|\n  s.name = "sandbar"\nend\n',
    })).toEqual({ test: 'bundle exec rspec', build: 'gem build sandbar.gemspec', lint: 'bundle exec rubocop' });
  });

  test('a Rakefile test task, when there is no RSpec', () => {
    expect(commandsOf({ Gemfile: 'source "https://rubygems.org"\ngem "minitest"\n', Rakefile: 'require "rake/testtask"\nRake::TestTask.new(:test)\n' }))
      .toEqual({ test: 'bundle exec rake test' });
  });

  test('a Rails app: bin/rails test', () => {
    expect(commandsOf({ Gemfile: 'gem "rails"\n', 'bin/rails': '#!/usr/bin/env ruby\n', 'test/test_helper.rb': '' })).toEqual({ test: 'bin/rails test' });
    expect(commandsOf({ Gemfile: 'gem "rails"\n', 'bin/rails': '#!/usr/bin/env ruby\n' })).toEqual({});
  });
});

describe('ENGINE: Swift and Dart', () => {
  test('SwiftPM: swift test only with a test target', () => {
    expect(commandsOf({ 'Package.swift': 'let package = Package(name: "QuillKit", targets: [.target(name: "QuillKit"), .testTarget(name: "QuillKitTests")])\n' }))
      .toEqual({ build: 'swift build', test: 'swift test' });
    expect(commandsOf({ 'Package.swift': 'let package = Package(name: "QuillKit", targets: [.target(name: "QuillKit")])\n' }))
      .toEqual({ build: 'swift build' });
  });

  test('Flutter: flutter test with a test/ folder, flutter analyze with analysis_options.yaml; no build', () => {
    expect(commandsOf({
      'pubspec.yaml': 'name: skiff_notes\ndependencies:\n  flutter:\n    sdk: flutter\n',
      'test/widget_test.dart': '',
      'analysis_options.yaml': 'include: package:flutter_lints/flutter.yaml\n',
    })).toEqual({ test: 'flutter test', lint: 'flutter analyze' });
  });

  test('Dart: dart test', () => {
    expect(commandsOf({ 'pubspec.yaml': 'name: tide\n', 'test/tide_test.dart': '' })).toEqual({ test: 'dart test' });
  });
});

describe('BRAKE: a Makefile target that only starts with "build" is not the build (pydantic\'s build-constraints)', () => {
  test('build-constraints is not taken; build-all is', () => {
    expect(interrogateBuildFiles(repo({ Makefile: 'test:\n\tpytest\nbuild-constraints:\n\tpip-compile\n' })).commands).toEqual({ test: 'make test' });
    expect(interrogateBuildFiles(repo({ Makefile: 'build-all:\n\tgo build ./...\n' })).commands).toEqual({ build: 'make build-all' });
  });
});

describe('BRAKE: review of #318 — only what the repo sets up', () => {
  const PY = PYPROJECT('\n[project.optional-dependencies]\ndev = ["pytest"]\n');

  test('a tox.ini holding only flake8 or pytest settings is not tox', () => {
    expect(commandsOf({ 'pyproject.toml': PY, 'tox.ini': '[flake8]\nmax-line-length = 100\n' }).test).toBe('pytest');
    expect(commandsOf({ 'setup.py': 'from setuptools import setup\nsetup(name="tide")\n', 'tox.ini': '[pytest]\ntestpaths = tests\n' }).test).toBe('pytest');
    expect(commandsOf({ 'pyproject.toml': PY, 'tox.ini': '[testenv]\ncommands = pytest\n' }).test).toBe('tox');
    expect(commandsOf({ 'pyproject.toml': PY, 'setup.cfg': '[tox:tox]\nenvlist = py312\n' }).test).toBe('tox');
  });

  test('nox runs its test session by name; a docs-only noxfile is not the tests', () => {
    expect(commandsOf({ 'pyproject.toml': PY, 'noxfile.py': 'import nox\n\n@nox.session\ndef docs(session):\n    session.run("sphinx-build")\n' }).test).toBe('pytest');
    expect(commandsOf({ 'pyproject.toml': PY, 'noxfile.py': 'import nox\n\n@nox.session(python=["3.12"])\ndef tests(session):\n    session.run("pytest")\n' }).test).toBe('nox -s tests');
  });

  test('a Poetry app in non-package mode builds nothing', () => {
    const c = commandsOf({ 'pyproject.toml': '[build-system]\nrequires = ["poetry-core"]\nbuild-backend = "poetry.core.masonry.api"\n\n[tool.poetry]\nname = "tideapp"\npackage-mode = false\n', 'poetry.lock': '', 'manage.py': '' });
    expect(c.build).toBeUndefined();
  });

  test('dotnet only for SDK-style projects, and only with one target', () => {
    const lib = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>\n';
    expect(commandsOf({ 'CMakeLists.txt': '', 'tide.sln': '', 'tide.vcxproj': '<Project DefaultTargets="Build"></Project>\n' })).toEqual({});
    expect(commandsOf({ 'requirements.txt': 'flask\n', 'app.py': '', 'tide.sln': '', 'tide.pyproj': '<Project></Project>\n' })).toEqual({});
    expect(commandsOf({ 'A.csproj': lib, 'B.csproj': lib })).toEqual({});
    expect(commandsOf({ 'Tide.sln': '', 'Tide.csproj': lib })).toEqual({ build: 'dotnet build Tide.sln' });
    expect(commandsOf({ 'Tide.fsproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>\n' })).toEqual({ build: 'dotnet build Tide.fsproj' });
  });

  test('Ruby: direct dependencies only; Standard is standardrb; not beside another stack', () => {
    const lock = 'GEM\n  specs:\n    rubocop (1.60.0)\n    standard (1.30.0)\n      rubocop (~> 1.60)\n';
    expect(commandsOf({ Gemfile: 'gem "standard"\n', 'Gemfile.lock': lock, Rakefile: 'require "standard/rake"\n' }).lint).toBe('bundle exec standardrb');
    expect(commandsOf({ 'go.mod': 'module x\n', Gemfile: 'gem "rubocop"\n', 'Gemfile.lock': lock }).lint).toBeUndefined();
    expect(commandsOf({ Gemfile: 'gem "fastlane"\n', 'Gemfile.lock': lock })).toEqual({});
  });

  test('a Rakefile test task is run by its own name', () => {
    expect(commandsOf({ Gemfile: 'gem "rake"\ngem "minitest"\n', Rakefile: 'Rake::TestTask.new(:spec)\n', 'test/x_test.rb': '' }).test).toBe('bundle exec rake spec');
    expect(commandsOf({ Gemfile: 'gem "rake"\n', Rakefile: 'Rake::TestTask.new do |t|\nend\n' }).test).toBe('bundle exec rake test');
    expect(commandsOf({ Gemfile: 'gem "rspec-core"\ngem "rspec-expectations"\n' }).test).toBe('bundle exec rspec');
  });

  test('a Package.swift beside a package.json ships to iOS: no swift test; comments do not count', () => {
    const js = JSON.stringify({ name: 'tide-plugin', scripts: { build: 'tsc', lint: 'eslint .' } });
    expect(commandsOf({ 'package.json': js, 'Package.swift': 'let package = Package(name: "TidePlugin", targets: [.testTarget(name: "T")])\n' }))
      .toEqual({ build: 'npm run build', lint: 'npm run lint' });
    expect(commandsOf({ 'Package.swift': 'let package = Package(name: "Q", targets: [.target(name: "Q")\n// , .testTarget(name: "QT")\n])\n' }).test).toBeUndefined();
  });

  test('pnpm from pnpm-workspace.yaml, or a packageManager with no version', () => {
    const scripts = { name: 'q', scripts: { build: 'tsc' } };
    expect(commandsOf({ 'package.json': JSON.stringify(scripts), 'pnpm-workspace.yaml': 'packages:\n  - packages/*\n' }).build).toBe('pnpm run build');
    expect(commandsOf({ 'package.json': JSON.stringify({ ...scripts, packageManager: 'pnpm' }), 'package-lock.json': '{}' }).build).toBe('pnpm run build');
  });

  test('Makefile test and lint targets count by their whole name', () => {
    expect(interrogateBuildFiles(repo({ Makefile: 'test-requirements:\n\tpip-compile\nlint-docs:\n\tvale docs\n' })).commands ?? {}).toEqual({});
    expect(interrogateBuildFiles(repo({ Makefile: 'test-all:\n\tpytest\nlint:\n\truff check .\n' })).commands).toEqual({ test: 'make test-all', lint: 'make lint' });
  });
});

describe('BRAKE: focused check of #318 — the second round', () => {
  test('fastlane: a gem with a Package.swift keeps its Ruby commands', () => {
    expect(commandsOf({
      Gemfile: 'source "https://rubygems.org"\ngemspec\n',
      'fastlane.gemspec': 'Gem::Specification.new do |s|\n  s.name = "fastlane"\n  s.add_development_dependency("rspec")\n  s.add_development_dependency("rubocop")\nend\n',
      '.rspec': '--require spec_helper\n',
      'Package.swift': 'let package = Package(name: "Fastlane", targets: [.target(name: "Fastlane"), .testTarget(name: "FastlaneTests")])\n',
    })).toEqual({ test: 'bundle exec rspec', build: 'gem build fastlane.gemspec', lint: 'bundle exec rubocop' });
  });

  test('rake test whenever the Rakefile defines a test task (puma, liquid, debug, json)', () => {
    const gem = { Gemfile: 'gem "rake"\ngem "minitest"\n' };
    const testOf = (rakefile: string) => commandsOf({ ...gem, Rakefile: rakefile }).test;
    expect(testOf('namespace :test do\n  Rake::TestTask.new(:unit)\nend\nRake::TestTask.new(:test)\n')).toBe('bundle exec rake test');
    expect(testOf('Rake::TestTask.new(:base_test)\ntask :test do\n  Rake::Task[:base_test].invoke\nend\n')).toBe('bundle exec rake test');
    expect(testOf("Rake::TestTask.new(:test_test)\ntask test: 'test_console'\n")).toBe('bundle exec rake test');
    expect(testOf('UndocumentedTestTask.new do |t|\nend\ntask test: [:compile]\n')).toBe('bundle exec rake test');
    expect(testOf('Rake::TestTask.new :spec do |t|\nend\n')).toBe('bundle exec rake spec');
    expect(testOf('Rake::TestTask.new("test:unit")\n')).toBeUndefined();
  });

  test('a .NET target with a space is quoted', () => {
    const lib = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>\n';
    expect(commandsOf({ 'Tide Pool.sln': '', 'src/Tide/Tide.csproj': lib })).toEqual({ build: "dotnet build 'Tide Pool.sln'" });
  });

  test('nox: decorators over several lines, both imports, unit sessions, a renamed session by its name', () => {
    const PY = PYPROJECT('\n[project.optional-dependencies]\ndev = ["pytest"]\n');
    const nox = (body: string) => commandsOf({ 'pyproject.toml': PY, 'noxfile.py': body }).test;
    expect(nox('import nox\n\n@nox.session(\n    python=["3.10", "3.12"],\n)\ndef tests(session):\n    pass\n')).toBe('nox -s tests');
    expect(nox('from nox import session\n\n@session(python="3.12")\ndef test(session):\n    pass\n')).toBe('nox -s test');
    expect(nox('from nox_poetry import session\n\n@session\ndef tests(session):\n    pass\n')).toBe('nox -s tests');
    expect(nox('import nox\n\n@nox.session(python=["3.12"])\ndef unit(session):\n    pass\n\n@nox.session\ndef system(session):\n    pass\n')).toBe('nox -s unit');
    expect(nox('import nox\n\n@nox.session(name="unit-3.12")\ndef tests(session):\n    pass\n')).toBe('nox -s unit-3.12');
  });

  test('tox.toml is tox; fmt and format targets are formatters, not lint', () => {
    expect(commandsOf({ 'pyproject.toml': PYPROJECT(), 'tox.toml': 'env_list = ["3.12"]\n' }).test).toBe('tox');
    expect(interrogateBuildFiles(repo({ justfile: 'fmt:\n\tcargo fmt\ntest:\n\tcargo test\n' })).commands).toEqual({ test: 'just test' });
  });
});

describe('BRAKE: confirm pass of #318 round two', () => {
  test('a Swift package\'s tooling Gemfile gives no Ruby commands (Moya, SwiftGen); a gem with a Package.swift keeps them', () => {
    const swift = 'let package = Package(name: "Moya", targets: [.target(name: "Moya"), .testTarget(name: "MoyaTests")])\n';
    expect(commandsOf({ 'Package.swift': swift, Gemfile: 'gem "cocoapods"\ngem "rake"\ngem "rspec"\ngem "rubocop"\n', '.rubocop.yml': '', Rakefile: 'task :test do\n  sh "xcodebuild test"\nend\n' }))
      .toEqual({ build: 'swift build', test: 'swift test' });
  });

  test('nox: the exact session name wins over a variant; a docs-only test_ session is not the tests', () => {
    const PY = PYPROJECT('\n[project.optional-dependencies]\ndev = ["pytest"]\n');
    const nox = (body: string) => commandsOf({ 'pyproject.toml': PY, 'noxfile.py': body }).test;
    expect(nox('import nox\n\n@nox.session\ndef test_integration(session):\n    pass\n\n@nox.session\ndef test(session):\n    pass\n')).toBe('nox -s test');
    expect(nox('import nox\n\n@nox.session(name="tests-ssh")\n@nox.session\ndef tests(session):\n    pass\n')).toBe('nox -s tests');
    expect(nox('import nox\n\n@nox.session\ndef test_docs(session):\n    pass\n')).toBe('pytest');
    expect(nox('import nox\nPY = ["3.12"]\n\n@nox.session(python=sorted(set(v for v in PY)))\ndef tests(session):\n    pass\n')).toBe('nox -s tests');
  });

  test('Rake: a hash-form task name is read; a name in a variable gives no command', () => {
    const gem = { Gemfile: 'gem "rake"\n' };
    expect(commandsOf({ ...gem, Rakefile: 'Rake::TestTask.new(unit: :compile)\n' }).test).toBe('bundle exec rake unit');
    expect(commandsOf({ ...gem, Rakefile: '%w[a b].each do |name|\n  Rake::TestTask.new(name)\nend\n' }).test).toBeUndefined();
  });

  test('.NET: any name beyond letters, digits, ., _ and - is single-quoted', () => {
    const lib = '<Project Sdk="Microsoft.NET.Sdk"></Project>\n';
    expect(commandsOf({ 'Tide Pool.sln': '', 'src/Tide/Tide.csproj': lib }).build).toBe("dotnet build 'Tide Pool.sln'");
    expect(commandsOf({ 'Tide $HOME.sln': '', 'src/Tide/Tide.csproj': lib }).build).toBe("dotnet build 'Tide $HOME.sln'");
    expect(commandsOf({ 'A&B.sln': '', 'src/Tide/Tide.csproj': lib }).build).toBe("dotnet build 'A&B.sln'");
    expect(commandsOf({ 'Tide.Pool.sln': '', 'src/Tide/Tide.csproj': lib }).build).toBe('dotnet build Tide.Pool.sln');
  });
});
