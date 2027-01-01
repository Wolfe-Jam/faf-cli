/**
 * WJTTC — manifest scans stay linear
 *
 * BRAKE: a 500 KB manifest made of one delimiter repeated with no closer
 *        (`<!--` with no `-->`) is detected in seconds, not minutes. A lazy
 *        `open[\s\S]*?close` regex scans to the end of the file from every
 *        `open` when no `close` follows: time grows with the square of the size.
 * ENGINE: the same manifests with their closers still give the same facts.
 */

import { describe, test, expect, afterAll } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';
import { scanUpToLast, stripConditionalPropertyGroups } from '../../src/detect/text-scan.js';
import { tableText, tableTexts } from '../../src/detect/cargo.js';

const SIZE = 500 * 1024; // under the 512 KB per-file cap a remote read keeps
const fill = (unit: string) => unit.repeat(Math.ceil(SIZE / unit.length));
// Linear work on these finishes in well under a second; the quadratic scans
// took minutes (faf-cli 8.17.1: `faf auto` on the `<!--` pom.xml ran past 5 min).
const BUDGET_MS = 8000;

const root = mkdtempSync(join(tmpdir(), 'faf-linear-scan-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function repo(name: string, files: Record<string, string>): string {
  const dir = join(root, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const HOSTILE: Array<[string, Record<string, string>]> = [
  ['pom-comment-openers', { 'pom.xml': fill('<!--') }],
  ['pom-processing-openers', { 'pom.xml': fill('<?') }],
  ['pom-dependency-openers', { 'pom.xml': '<project>' + fill('<dependency>') }],
  ['pom-parent-openers', { 'pom.xml': '<project>' + fill('<parent>') }],
  ['csproj-comment-openers', { 'Acme.csproj': '<Project Sdk="Microsoft.NET.Sdk">' + fill('<!--') }],
  ['csproj-cdata-openers', { 'Acme.csproj': '<Project Sdk="Microsoft.NET.Sdk">' + fill('<![CDATA[') }],
  ['csproj-propertygroup-openers', { 'Acme.csproj': '<Project Sdk="Microsoft.NET.Sdk">' + fill('<PropertyGroup Condition="a"') + '></PropertyGroup>' }],
  ['gradle-plugins-openers', { 'build.gradle': fill('plugins {') }],
  ['gradle-settings-block-comment', { 'build.gradle': '', 'settings.gradle': fill('/* ') }],
  ['cargo-members-openers', { 'Cargo.toml': '[workspace]\n' + fill('members = [\n') }],
  ['swift-products-openers', { 'Package.swift': '// swift-tools-version:5.9\n' + fill('products: [') }],
  ['pyproject-unclosed-triple-quote', { 'pyproject.toml': '[project]\nname = "acme"\ndescription = """\n' + fill('a\n') }],
  ['readme-comment-openers', { 'README.md': '# Acme\n\n' + fill('<!--') }],
  // openers with one closer at the very end, so a cut at the last closer keeps everything
  ['cargo-blank-lines-one-closer', { 'Cargo.toml': '[package]\nname = "a"\nversion = "0.1.0"\n[workspace]\n' + fill('\n') + ']\n' }],
  ['csproj-propertygroup-no-condition', { 'Acme.csproj': '<Project Sdk="Microsoft.NET.Sdk">' + fill('<PropertyGroup ') + '</PropertyGroup>' }],
  // a run of whitespace under `^\s*` (multiline) or inside a tag
  ['cargo-blank-lines', { 'Cargo.toml': '[package]\nname = "a"\nversion = "0.1.0"\n' + fill('\n') }],
  ['gradle-settings-blank-lines', { 'build.gradle': '', 'settings.gradle': fill('\n') }],
  ['pyproject-blank-lines', { 'pyproject.toml': '[project]\nname = "acme"\n' + fill('\n') }],
  ['pom-packaging-spaces', { 'pom.xml': '<project><packaging>' + fill(' ') }],
  ['pom-groupid-spaces', { 'pom.xml': '<project><dependency><groupId>' + fill(' ') + '</dependency></project>' }],
  ['csproj-outputtype-spaces', { 'Acme.csproj': '<Project Sdk="Microsoft.NET.Sdk"><OutputType>' + fill(' ') }],
  ['gemspec-blank-lines', { 'acme.gemspec': fill('\n') }],
  ['gradle-settings-include-spaces', { 'build.gradle': '', 'settings.gradle': `include${' '.repeat(SIZE)}x` }],
  ['gradle-settings-include-paren-spaces', { 'build.gradle': '', 'settings.gradle': `include(${' '.repeat(SIZE)}x` }],
  ['gemspec-new-spaces', { 'acme.gemspec': `Gem::Specification.new${' '.repeat(SIZE)}x` }],
  ['gradle-settings-include-paren-openers', { 'build.gradle': '', 'settings.gradle': fill('include(') }],
  ['gemspec-new-openers', { 'acme.gemspec': fill('Gem::Specification.new ') }],
  ['cargo-many-dependency-tables', { 'Cargo.toml': '[package]\nname = "a"\nversion = "0.1.0"\n' + fill('[dependencies.a]\n \n') }],
  ['pyproject-unclosed-array', { 'pyproject.toml': '[project]\nname = "acme"\ndependencies = [\n' + fill('"a",\n') }],
];

describe('BRAKE: hostile manifests are detected in linear time', () => {
  for (const [name, files] of HOSTILE) {
    test(name, () => {
      const dir = repo(name, files);
      const start = performance.now();
      const faf = authorFafFromRepo(dir);
      const ms = performance.now() - start;
      expect(faf.project).toBeDefined();
      expect(ms).toBeLessThan(BUDGET_MS);
    }, 60_000);
  }
});

describe('ENGINE: scanUpToLast changes no result', () => {
  const cases: Array<[string, RegExp, string]> = [
    ['comments stripped', /<!--[\s\S]*?-->/g, 'a<!-- x -->b<!-- y -->c<!-- open'],
    ['no closer at all', /<!--[\s\S]*?-->/g, 'a<!--b<!--c'],
    ['closer only in the middle', /<!--[\s\S]*?-->/g, '<!--<!--x-->tail<!--<!--'],
    ['blocks with groups', /<dependency>([\s\S]*?)<\/dependency>/gi, '<dependency>a</dependency><DEPENDENCY>b</Dependency><dependency>c'],
  ];
  for (const [name, re, text] of cases) {
    test(name, () => {
      const replaced = scanUpToLast(text, re.flags.includes('i') ? '</dependency>' : '-->', (head) => head.replace(re, ''), re.flags.includes('i'));
      expect(replaced).toBe(text.replace(re, ''));
    });
  }
});

// Random strings from a few tokens: the rewritten scans against the regexes they replace.
function randomText(tokens: string[], seed: number, max = 24): string {
  let x = seed;
  const next = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  let out = '';
  const n = Math.floor(next() * max);
  for (let i = 0; i < n; i++) {out += tokens[Math.floor(next() * tokens.length)];}
  return out;
}

describe('ENGINE: the linear rewrites give the old results', () => {
  test('stripConditionalPropertyGroups equals the PropertyGroup regex', () => {
    const re = /<PropertyGroup\b(?=[^>]*\bCondition\s*=)[^>]*[^/]>[\s\S]*?<\/PropertyGroup>/g;
    const tokens = ['<PropertyGroup', '</PropertyGroup>', ' Condition="a"', 'Condition', ' =', '>', '/', '/>', 'x', 'Groupy', ' ', '\n'];
    for (let seed = 1; seed <= 30000; seed++) {
      const text = randomText(tokens, seed);
      expect(stripConditionalPropertyGroups(text)).toBe(text.replace(re, ''));
    }
  });

  test('a caret that cannot cross a line gives the same captures', () => {
    const before = /^\s*members\s*=\s*\[([\s\S]*?)\]/gm;
    const after = /^[^\S\r\n\u2028\u2029]*members\s*=\s*\[([\s\S]*?)\]/gm;
    const tokens = ['\n', '\r\n', ' ', '\t', 'members', ' = ', '[', ']', 'x', '\u2028', '#'];
    for (let seed = 1; seed <= 30000; seed++) {
      const text = randomText(tokens, seed);
      expect([...text.matchAll(after)].map(m => m[1])).toEqual([...text.matchAll(before)].map(m => m[1]));
    }
  });

  test('tableTexts reads each table as tableText does', () => {
    const tokens = ['[package]', '[dependencies.a]', '[dependencies."b"]', '[a] # note', ' [a]', '\n', 'x = 1', ' ', '#', '['];
    for (let seed = 1; seed <= 30000; seed++) {
      const text = randomText(tokens, seed);
      const all = tableTexts(text);
      for (const t of ['package', 'dependencies.a', 'dependencies."b"', 'a']) {
        expect(all.get(`[${t}]`) ?? null).toBe(tableText(text, t));
      }
    }
  });

  test('a tag read whole, then trimmed, gives the same value', () => {
    const before = /<module>\s*([^<]+?)\s*<\/module>/gi;
    const after = /<module>([^<]+)<\/module>/gi;
    const tokens = ['<module>', '</module>', '<MODULE>', ' ', '\n', 'a', 'b c', '<'];
    for (let seed = 1; seed <= 30000; seed++) {
      const text = randomText(tokens, seed);
      expect([...text.matchAll(after)].map(m => m[1].trim())).toEqual([...text.matchAll(before)].map(m => m[1].trim()));
    }
  });
});
