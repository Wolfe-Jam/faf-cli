/**
 * Gradle include lines and gemspec headers stay linear, and still read the
 * same names the old regexes read.
 */

import { describe, test, expect } from 'bun:test';
import { gradleIncludes } from '../../src/detect/identity.js';
import { parseSettingsIncludes } from '../../src/detect/jvm.js';

const OLD_INCLUDE = /^[^\S\r\n\u2028\u2029]*include\s*\(?((?:\s*["'][^"'\n]+["']\s*,?)+)\)?/gm;

function oldGradleIncludes(settings: string): string[] {
  const out: string[] = [];
  const text = settings.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const stmt of text.matchAll(OLD_INCLUDE)) {
    for (const q of stmt[1].matchAll(/["']([^"'\n]+)["']/g)) {
      const path = q[1].replace(/^:/, '').replace(/:/g, '/');
      if (path) {out.push(path);}
    }
  }
  return [...new Set(out)];
}

const CASES = [
  'include(":shared")\ninclude(":androidApp")\n',
  "include ':api'\ninclude 'app', 'lib'\n",
  'include("app", "lib")\n',
  'include ":app", ":lib"\n',
  'include\n":foo"\n',
  'include(\n":foo"\n)\n',
  'include(":a") extra\n',
  '  include(":a")\n',
  'x include(":a")\n',
  'includeBuild("x")\n',
  'includeFoo ":a"\n',
  'include(":a"":b")\n',
  'include(":a", \':b\')\n',
  'include(":a") // x\n',
  'include(":a"\n',
  'include()\n',
  'include   (  ":a"  ,  ":b"  )\n',
  '\tinclude(":a")\n',
  'include   \n  ":mod"\n',
  'include(":spring-boot-project:spring-boot")\n',
  'rootProject.name = "exposed"\ninclude(":exposed-core")\ninclude(":exposed-dao")\n',
];

describe('ENGINE: gradleIncludes matches the old include regex', () => {
  for (const text of CASES) {
    test(JSON.stringify(text), () => {
      expect(gradleIncludes(text)).toEqual(oldGradleIncludes(text));
    });
  }
});

describe('ENGINE: parseSettingsIncludes still reads the usual forms', () => {
  test('kts and groovy lists', () => {
    expect(parseSettingsIncludes('include("app", "lib")\n')).toEqual(['app', 'lib']);
    expect(parseSettingsIncludes("include ':api'\n")).toContain('api');
    expect(parseSettingsIncludes('include(":app")\n')).toEqual(['app']);
  });
});

describe('BRAKE: hostile include and gemspec lines finish quickly', () => {
  test('gradleIncludes on 200 KB of spaces after include', () => {
    const text = `include${' '.repeat(200_000)}x`;
    const start = performance.now();
    expect(gradleIncludes(text)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test('parseSettingsIncludes on 200 KB of spaces after include(', () => {
    const text = `include(${' '.repeat(200_000)}x`;
    const start = performance.now();
    expect(parseSettingsIncludes(text)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test('parseSettingsIncludes on repeated include( with no closer', () => {
    const text = 'include('.repeat(50_000);
    const start = performance.now();
    expect(parseSettingsIncludes(text)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
