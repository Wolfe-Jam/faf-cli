/**
 * Stack parity, step 2: every claimed stack names the project from its
 * manifest (the same project.faf name in any folder) and offers its
 * description for the goal (decision 4), labelled with the file it came from.
 */

import { describe, test, expect, afterEach } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { detectStack } from '../../src/detect/stack.js';
import { suggestIntent } from '../../src/core/suggest.js';

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) {rmSync(d, { recursive: true, force: true });}
});

function repo(files: Record<string, string>, folder: string): string {
  const root = mkdtempSync(join(tmpdir(), 'faf-identity-'));
  made.push(root);
  const dir = join(root, folder);
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
  return dir;
}

const nameOf = (dir: string) => (detectStack(dir) as { project: { name: string } }).project.name;

const STACKS: Array<[string, Record<string, string>, string, string | null, string]> = [
  ['Rust', { 'Cargo.toml': '[package]\nname = "quillpost"\nversion = "0.1.0"\ndescription = "Post notes to a quill board"\n', 'src/lib.rs': '' }, 'quillpost', 'Post notes to a quill board', 'Cargo.toml description'],
  ['Dart', { 'pubspec.yaml': 'name: tidy_tide\ndescription: Tide tables for small harbours.\n', 'lib/tidy_tide.dart': '' }, 'tidy_tide', 'Tide tables for small harbours.', 'pubspec.yaml description'],
  ['Go', { 'go.mod': 'module github.com/acme/ledger/v3\n\ngo 1.22\n' }, 'ledger', null, ''],
  ['C#', { 'Inkwell.csproj': '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n    <PackageId>Acme.Inkwell</PackageId>\n    <Description>Ink for every page</Description>\n  </PropertyGroup>\n</Project>\n' }, 'Acme.Inkwell', 'Ink for every page', 'Inkwell.csproj description'],
  ['Maven', { 'pom.xml': '<project>\n  <parent><artifactId>acme-parent</artifactId></parent>\n  <artifactId>ledger-service</artifactId>\n  <description>Ledgers for small shops</description>\n</project>\n' }, 'ledger-service', 'Ledgers for small shops', 'pom.xml description'],
  ['Gradle', { 'settings.gradle.kts': 'rootProject.name = "harbour-tides"\n', 'build.gradle.kts': 'description = "Tide tables as a service"\n' }, 'harbour-tides', 'Tide tables as a service', 'build.gradle.kts description'],
  ['Ruby', { 'quillpost.gemspec': 'Gem::Specification.new do |s|\n  s.name = "quillpost"\n  s.summary = "Post notes to a quill board"\nend\n' }, 'quillpost', 'Post notes to a quill board', 'quillpost.gemspec description'],
  ['Swift', { 'Package.swift': '// swift-tools-version:5.9\nimport PackageDescription\nlet package = Package(\n    name: "QuillKit",\n    targets: [.target(name: "QuillKit")]\n)\n' }, 'QuillKit', null, ''],
  ['Zig', { 'build.zig': '', 'build.zig.zon': '.{ .name = .quill, .version = "0.1.0" }\n' }, 'quill', null, ''],
];

describe('BRAKE: every stack names the project from its manifest, in any folder', () => {
  for (const [stack, files, name] of STACKS) {
    test(`${stack}: ${name}`, () => {
      expect(nameOf(repo(files, 'checkout-one'))).toBe(name);
      expect(nameOf(repo(files, 'another-folder'))).toBe(name);
    });
  }

  test('no manifest name: the folder names it, as before', () => {
    expect(nameOf(repo({ 'go.mod': 'go 1.22\n' }, 'plain-folder'))).toBe('plain-folder');
  });
});

describe('ENGINE: every stack offers its description for the goal (decision 4)', () => {
  for (const [stack, files, , description, label] of STACKS) {
    if (description === null) {continue;}
    test(`${stack}: ${label}`, () => {
      const s = suggestIntent(repo(files, 'any'));
      expect(s['project.goal']).toEqual({ value: description, source: label });
    });
  }

  test('a description goes to `what` when the goal is already the person\'s', () => {
    const s = suggestIntent(repo(STACKS[1][1], 'any'), { project: { goal: 'Their own goal' } });
    expect(s['human_context.what']).toEqual({ value: 'Tide tables for small harbours.', source: 'pubspec.yaml description' });
  });

  test('a Cargo member inheriting the root description is labelled with the root Cargo.toml', () => {
    const dir = repo({
      'Cargo.toml': '[workspace]\nmembers = ["inkwell"]\n\n[workspace.package]\ndescription = "Shared ink for every crate"\n',
      'inkwell/Cargo.toml': '[package]\nname = "inkwell"\nversion = "0.1.0"\ndescription = { workspace = true }\n',
      'inkwell/src/lib.rs': '',
    }, 'inkwell');
    expect(suggestIntent(dir)['project.goal']).toEqual({ value: 'Shared ink for every crate', source: 'Cargo.toml description' });
  });
});

describe('BRAKE: faf git keeps a declared name over the repo URL', () => {
  test('a go.mod name is kept; a repo with none takes the URL name', async () => {
    const { authorFafFromRepo } = await import('../../src/detect/git-repo.js');
    const named = repo({ 'go.mod': 'module github.com/acme/kelpbed\n\ngo 1.22\n' }, 'faf-git-tmp1');
    expect(authorFafFromRepo(named, { repoUrl: 'https://github.com/acme/kelpbed-server' }).project?.name).toBe('kelpbed');
    const bare = repo({ 'README.md': '# x\n' }, 'faf-git-tmp2');
    expect(authorFafFromRepo(bare, { repoUrl: 'https://github.com/acme/kelpbed-server' }).project?.name).toBe('kelpbed-server');
  });
});
