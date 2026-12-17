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
import { scanUpToLast } from '../../src/detect/text-scan.js';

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
  ['pyproject-unclosed-triple-quote', { 'pyproject.toml': '[project]\nname = "acme"\ndescription = \"\"\"\n' + fill('a\n') }],
  ['readme-comment-openers', { 'README.md': '# Acme\n\n' + fill('<!--') }],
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
