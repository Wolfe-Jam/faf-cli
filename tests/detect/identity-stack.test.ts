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

describe('BRAKE: a wrapper root is named by its member, also under faf git (review of #314)', () => {
  const MAVEN = {
    'pom.xml': '<project>\n  <artifactId>ledger-parent</artifactId>\n  <packaging>pom</packaging>\n  <description>Parent for ledger artifacts</description>\n  <modules>\n    <module>ledger</module>\n    <module>ledger-bom</module>\n    <module>ledger-tests</module>\n    <module>android</module>\n  </modules>\n</project>\n',
    'ledger/pom.xml': '<project><artifactId>ledger</artifactId><description>Ledgers for small shops</description></project>\n',
    'ledger-bom/pom.xml': '<project><artifactId>ledger-bom</artifactId></project>\n',
    'ledger-tests/pom.xml': '<project><artifactId>ledger-tests</artifactId></project>\n',
    'android/pom.xml': '<project><artifactId>ledger-android-parent</artifactId></project>\n',
  };
  const PUB = {
    'pubspec.yaml': 'name: workspace\npublish_to: none\nworkspace:\n  - packages/tidy\n  - packages/flutter_tidy\n  - examples/demo\n',
    'packages/tidy/pubspec.yaml': 'name: tidy\ndescription: Tidy state for Dart.\n',
    'packages/flutter_tidy/pubspec.yaml': 'name: flutter_tidy\n',
    'examples/demo/pubspec.yaml': 'name: demo\n',
  };

  test('a Maven parent: the member its name names (`ledger-parent` → ledger), never `*-parent`; its description is not offered', () => {
    const dir = repo(MAVEN, 'checkout');
    expect(nameOf(dir)).toBe('ledger');
    expect(suggestIntent(dir)['project.goal']).toEqual({ value: 'Ledgers for small shops', source: 'ledger/pom.xml description' });
    // No member named like the folder or by the root's name: the folder
    const other = { ...MAVEN, 'pom.xml': MAVEN['pom.xml'].replace('ledger-parent', 'acme-parent') };
    expect(nameOf(repo(other, 'checkout'))).toBe('checkout');
    // A member is matched with case, `-` and `_` aside
    expect(nameOf(repo(other, 'Ledger_Tests'))).toBe('ledger-tests');
  });

  test('faf git: the member named like the repo URL, or the URL name', async () => {
    const { authorFafFromRepo } = await import('../../src/detect/git-repo.js');
    expect(authorFafFromRepo(repo(MAVEN, 'repo'), { repoUrl: 'https://github.com/acme/ledger' }).project?.name).toBe('ledger');
    expect(authorFafFromRepo(repo(PUB, 'repo'), { repoUrl: 'https://github.com/acme/tidy' }).project?.name).toBe('tidy');
    expect(authorFafFromRepo(repo(PUB, 'repo'), { repoUrl: 'https://github.com/acme/tidy-monorepo' }).project?.name).toBe('tidy-monorepo');
  });

  test('a pub workspace shell in any folder is not named `workspace`', () => {
    expect(nameOf(repo(PUB, 'tidy'))).toBe('tidy');
    expect(nameOf(repo(PUB, 'checkout'))).toBe('checkout');
  });
});

describe('BRAKE: a wrapper that names nothing stops the search (focused check of #314)', () => {
  test('a Gradle root without its own name, beside a Package.swift: the folder, not the Swift name', () => {
    const dir = repo({
      'settings.gradle.kts': 'include(":shared")\ninclude(":androidApp")\n',
      'Package.swift': 'let package = Package(name: "Shared")\n',
    }, 'tidekit');
    expect(nameOf(dir)).toBe('tidekit');
  });

  test('faf git: a generator default (`demo`) gives way to the repo URL name', async () => {
    const { authorFafFromRepo } = await import('../../src/detect/git-repo.js');
    const dir = repo({ 'pom.xml': '<project><artifactId>demo</artifactId><description>Demo project for Spring Boot</description></project>\n' }, 'repo');
    expect(authorFafFromRepo(dir, { repoUrl: 'https://github.com/acme/ferrywatch' }).project?.name).toBe('ferrywatch');
    expect(suggestIntent(dir)['project.goal']).toBeUndefined();
  });
});

describe('BRAKE: a wrapper root never names the project itself (second focused check of #314)', () => {
  const ZK = {
    'pom.xml': '<project><artifactId>parent</artifactId><packaging>pom</packaging><modules><module>zookeeper-server</module><module>zookeeper-jute</module></modules></project>\n',
    'zookeeper-server/pom.xml': '<project><artifactId>zookeeper</artifactId><description>ZooKeeper server</description></project>\n',
    'zookeeper-jute/pom.xml': '<project><artifactId>zookeeper-jute</artifactId></project>\n',
  };

  test('faf git: the member named like the repo URL, never `parent`', async () => {
    const { authorFafFromRepo } = await import('../../src/detect/git-repo.js');
    expect(authorFafFromRepo(repo(ZK, 'clone9'), { repoUrl: 'https://github.com/apache/zookeeper' }).project?.name).toBe('zookeeper');
  });

  test('in a folder named like the repo, and in any other folder', () => {
    expect(nameOf(repo(ZK, 'zookeeper'))).toBe('zookeeper');
    expect(nameOf(repo(ZK, 'checkout'))).toBe('checkout');
  });

  test('a Gradle root named for the project, in an unrelated folder: the folder, as on main', () => {
    const dir = repo({ 'settings.gradle.kts': 'rootProject.name = "exposed"\ninclude(":exposed-core")\ninclude(":exposed-dao")\n' }, 'checkout');
    expect(nameOf(dir)).toBe('checkout');
  });
});

describe('BRAKE: a wrapper root named exactly like the repo names it, with its description (his call)', () => {
  const CXF = {
    'pom.xml': '<project><artifactId>cxf</artifactId><packaging>pom</packaging><description>Services framework for the JVM</description><modules><module>core</module><module>rt</module></modules></project>\n',
    'core/pom.xml': '<project><artifactId>cxf-core</artifactId></project>\n',
    'rt/pom.xml': '<project><artifactId>cxf-rt</artifactId></project>\n',
  };

  test('in a folder named like it, and under faf git', async () => {
    const dir = repo(CXF, 'cxf');
    expect(nameOf(dir)).toBe('cxf');
    expect(suggestIntent(dir)['project.goal']).toEqual({ value: 'Services framework for the JVM', source: 'pom.xml description' });
    const { authorFafFromRepo } = await import('../../src/detect/git-repo.js');
    expect(authorFafFromRepo(repo(CXF, 'repo'), { repoUrl: 'https://github.com/apache/cxf' }).project?.name).toBe('cxf');
  });

  test('the match is exact: a folder named `CXF` is not the root `cxf`', () => {
    expect(nameOf(repo(CXF, 'CXF'))).toBe('CXF');
  });

  test('in an unrelated folder: the folder, and the root description is not offered', () => {
    const dir = repo(CXF, 'checkout');
    expect(nameOf(dir)).toBe('checkout');
    expect(suggestIntent(dir)['project.goal']).toBeUndefined();
  });
});

describe('BRAKE: a name that is only the repo\'s plus a wrapper ending is not the project\'s (round 5)', () => {
  test('`klaxon-root` with src/ in klaxon: the folder; elsewhere the declared name; a crate is kept', () => {
    const files = { 'settings.gradle': "rootProject.name = 'klaxon-root'\ninclude 'klaxon'\ninclude 'klaxon-jackson'\n", 'src/main/kotlin/A.kt': '' };
    expect(nameOf(repo(files, 'klaxon'))).toBe('klaxon');
    expect(nameOf(repo({ 'Cargo.toml': '[package]\nname = "tide-build"\n' }, 'tide'))).toBe('tide-build');
  });

  test('faf git: the repo URL name', async () => {
    const { authorFafFromRepo } = await import('../../src/detect/git-repo.js');
    const files = { 'settings.gradle': "rootProject.name = 'specnaz-all'\ninclude 'specnaz-core'\n", 'src/main/java/A.java': '' };
    expect(authorFafFromRepo(repo(files, 'repo'), { repoUrl: 'https://github.com/acme/specnaz' }).project?.name).toBe('specnaz');
  });
});
