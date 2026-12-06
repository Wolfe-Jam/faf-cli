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
    expect(commandsOf({ 'pyproject.toml': PYPROJECT(), 'noxfile.py': 'import nox\n' }).test).toBe('nox');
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
    expect(commandsOf({ 'Gullwing.csproj': lib, 'tests/Gullwing.Tests/Gullwing.Tests.csproj': tests })).toEqual({ build: 'dotnet build', test: 'dotnet test' });
  });

  test('a solution with no test project: dotnet build only', () => {
    expect(commandsOf({ 'Gullwing.sln': '', 'src/Gullwing/Gullwing.csproj': lib })).toEqual({ build: 'dotnet build' });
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
    expect(commandsOf({ Gemfile: 'gem "rails"\n', 'bin/rails': '#!/usr/bin/env ruby\n' })).toEqual({ test: 'bin/rails test' });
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
