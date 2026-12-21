/**
 * WJTTC — a server with a JS frontend reads true (#354)
 *
 * ENGINE: language — TypeScript/JavaScript from the manifests yields to the
 *         language whose own server step decided the type (backend, cli, mcp)
 *         when its family has more code than the JS family (mastodon: Ruby 67%
 *         beside a tsconfig), by faf's count or the forge's; runtime, commands,
 *         tech_stack and the `# found` reason follow. Type — a language step's
 *         `backend` + a root frontend framework (not a docs generator) + JS/TS
 *         at 5% or more of the code → fullstack, both slots filled (gitea at
 *         8%, jhipster keeping TypeScript, metabase).
 * BRAKE:  a TS app with a small server helper keeps TypeScript; a docs site
 *         (Docusaurus) is not a frontend; a frontend under 5% of the code
 *         (clerk) stays backend; a CLI or library is never made fullstack; a JS
 *         app's own ladder is unchanged; too little code keeps the manifest's
 *         language; another language's tooling (requirements.txt, a Capacitor
 *         plugin's Package.swift, Laravel, Phoenix) never takes a JS app or its
 *         commands; docs-only JS, no JS files, an Astro site are no frontend.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { authorFafFromRepo } from '../../src/detect/git-repo.js';
import { detectProjectTypeWithRationale } from '../../src/detect/scanner.js';

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'faf-fullstack-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
function repo(files: Record<string, string>): string {
  const dir = join(root, String(n++), 'acme');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
const json = (v: unknown) => `${JSON.stringify(v)}\n`;
const code = (kb: number, line: string) => line.repeat(Math.ceil((kb * 1024) / line.length));
const TS = 'export const x = 1;\n';
interface Read { project: Record<string, string>; stack: Record<string, string>; commands?: Record<string, string> }
const faf = (dir: string, opts = {}): Read => authorFafFromRepo(dir, opts) as unknown as Read;
const type = (dir: string) => detectProjectTypeWithRationale(dir).type;

const GIN = { 'go.mod': 'module example.com/acme\n\ngo 1.22\n\nrequire github.com/gin-gonic/gin v1.10.0\n' };
const RAILS = { 'Gemfile': "source 'https://rubygems.org'\ngem 'rails'\n", 'config/application.rb': 'module App; end\n' };
const reactTs = (extra: Record<string, unknown> = {}) => ({
  'tsconfig.json': '{}\n',
  'package.json': json({ name: 'ui', dependencies: { react: '^18.0.0', 'react-dom': '^18.0.0' }, devDependencies: { typescript: '^5' }, ...extra }),
});

describe('ENGINE: the server language leads, and a JS frontend makes it fullstack', () => {
  test('Rails + React with a tsconfig, Ruby 67% (mastodon): Ruby, fullstack, React + Rails, Ruby runtime', () => {
    const f = faf(repo({ ...RAILS, ...reactTs(), 'app/a.rb': code(67, 'x = 1\n'), 'app/javascript/app.tsx': code(33, TS) }));
    expect(f.project.main_language).toBe('Ruby');
    expect(f.project.type).toBe('fullstack');
    expect(f.stack.frontend).toBe('React');
    expect(f.stack.backend).toBe('Rails');
    expect(f.stack.runtime).toBe('Ruby');
  });

  test('a mastodon-style workspace list (`.` + a member) is still the server\'s frontend', () => {
    const f = faf(repo({ ...RAILS, ...reactTs({ private: true, workspaces: ['.', 'streaming'] }), 'app/a.rb': code(67, 'x = 1\n'), 'app/javascript/app.tsx': code(33, TS) }));
    expect(f.project.type).toBe('fullstack');
  });

  test('Go + Gin + Vue at 8% of the code (gitea): Go, fullstack, Vue.js', () => {
    const f = faf(repo({ ...GIN, 'package.json': json({ name: 'ui', dependencies: { vue: '^3.4.0' } }), 'main.go': code(92, 'package main\n'), 'web_src/app.js': code(8, TS) }));
    expect(f.project.main_language).toBe('Go');
    expect(f.project.type).toBe('fullstack');
    expect(f.stack.frontend).toBe('Vue.js');
    expect(f.stack.runtime).toBe('Go');
  });

  test('Spring + Angular, TypeScript 58% (jhipster): TypeScript stays, fullstack', () => {
    const f = faf(repo({
      'pom.xml': '<project><modelVersion>4.0.0</modelVersion><groupId>a</groupId><artifactId>b</artifactId><version>1</version><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>\n',
      'tsconfig.json': '{}\n',
      'package.json': json({ name: 'app', dependencies: { '@angular/core': '^18' }, devDependencies: { typescript: '^5' } }),
      'src/main/java/A.java': code(42, 'class A {}\n'), 'src/main/webapp/app.ts': code(58, TS),
    }));
    expect(f.project.main_language).toBe('TypeScript');
    expect(f.project.type).toBe('fullstack');
    expect(f.stack.frontend).toBe('Angular');
  });

  test('a Rust axum server + React: Rust, fullstack, Rust runtime', () => {
    const f = faf(repo({
      'Cargo.toml': '[package]\nname = "acme"\nversion = "0.1.0"\n\n[dependencies]\naxum = "0.7"\n\n[[bin]]\nname = "acme"\npath = "src/main.rs"\n',
      'src/main.rs': code(60, 'fn main() {}\n'), ...reactTs(), 'web/app.tsx': code(30, TS),
    }));
    expect(f.project.main_language).toBe('Rust');
    expect(f.project.type).toBe('fullstack');
    expect(f.stack.runtime).toBe('Rust');
  });

  test('the forge\'s count moves language, runtime, commands and tech_stack together, both ways', () => {
    const dir = repo({ ...GIN, ...reactTs({ scripts: { build: 'vite build', test: 'vitest', lint: 'eslint .' } }), 'main.go': code(17, 'package main\n'), 'web/app.tsx': code(83, TS) });
    const go = faf(dir, { languages: { Go: 700_000, TypeScript: 300_000 } }) as Read & { tech_stack: string[] };
    expect(go.project.main_language).toBe('Go');
    expect(go.stack.runtime).toBe('Go');
    expect(go.commands?.build).toBe('go build ./...');
    expect(go.tech_stack[0]).toBe('Go');
    const ts = faf(dir, { languages: { TypeScript: 700_000, Go: 300_000 } }) as Read & { tech_stack: string[] };
    expect(ts.project.main_language).toBe('TypeScript');
    expect(ts.commands?.lint).toBe('npm run lint');
  });

  test('the forge flipping the language keeps a Makefile\'s commands (ground truth)', () => {
    const dir = repo({ ...GIN, ...reactTs({ scripts: { dev: 'vite' } }), 'Makefile': 'build:\n\tgo build\ntest:\n\tgo test ./...\nlint:\n\tgolangci-lint run\n', 'main.go': code(17, 'package main\n'), 'web/app.tsx': code(83, TS) });
    for (const languages of [{ Go: 80_000, TypeScript: 20_000 }, { TypeScript: 80_000, Go: 20_000 }]) {
      const f = faf(dir, { languages });
      expect(f.commands?.test).toBe('make test');
      expect(f.commands?.lint).toBe('make lint');
    }
  });

  test('a JVM server split across Java and Kotlin is weighed as one family', () => {
    const f = faf(repo({
      'build.gradle.kts': 'plugins { id("org.springframework.boot") version "3.3.0"; kotlin("jvm") }\ndependencies { implementation("org.springframework.boot:spring-boot-starter-web") }\n',
      'src/main/kotlin/A.kt': code(35, 'class A\n'), 'src/main/java/B.java': code(25, 'class B {}\n'), ...reactTs(), 'web/app.tsx': code(40, TS),
    }));
    expect(['Kotlin', 'Java']).toContain(f.project.main_language);
    expect(f.stack.runtime).toBe('JVM');
  });

  test('the reason is written beside main_language', () => {
    const f = authorFafFromRepo(repo({ ...RAILS, ...reactTs(), 'app/a.rb': code(67, 'x = 1\n'), 'app/javascript/app.tsx': code(33, TS) })) as unknown as { _meta?: { language?: string } };
    expect(f._meta?.language).toContain('the Ruby server has more code');
  });

  test('a ClojureScript app with 20%+ JS reads Clojure when Clojure leads, and stays frontend', () => {
    const f = faf(repo({
      'deps.edn': '{:deps {rum/rum {:mvn/version "0.12.11"}}}\n', 'shadow-cljs.edn': '{:builds {}}\n',
      ...reactTs(), 'src/main/app.cljs': code(70, '(def x 1)\n'), 'src/js/glue.ts': code(30, TS),
    }));
    expect(f.project.main_language).toBe('Clojure');
    expect(f.project.type).toBe('frontend');
  });
});

describe('BRAKE: only true servers with real frontends move', () => {
  test('a TypeScript app with a small Go/Gin helper keeps TypeScript', () => {
    const f = faf(repo({ ...GIN, ...reactTs(), 'tools/main.go': code(10, 'package main\n'), 'src/app.tsx': code(90, TS) }));
    expect(f.project.main_language).toBe('TypeScript');
  });

  test('a Go server with a Docusaurus site at the root stays backend', () => {
    const dir = repo({ ...GIN, 'package.json': json({ name: 'docs', dependencies: { '@docusaurus/core': '^3', react: '^18' } }), 'main.go': code(74, 'package main\n'), 'docs/x.js': code(26, TS) });
    expect(type(dir)).toBe('backend');
  });

  test('a frontend under 5% of the code (clerk shape) stays backend', () => {
    const dir = repo({ ...GIN, 'package.json': json({ name: 'ui', dependencies: { react: '^18' } }), 'main.go': code(99, 'package main\n'), 'web/a.js': code(1, TS) });
    expect(type(dir)).toBe('backend');
  });

  test('a Go CLI with a React package.json stays cli', () => {
    const dir = repo({ 'go.mod': 'module example.com/acme\n\ngo 1.22\n\nrequire github.com/spf13/cobra v1.8.0\n', 'cmd/acme/main.go': code(60, 'package main\n'), 'package.json': json({ name: 'ui', dependencies: { react: '^18' } }), 'web/a.js': code(20, TS) });
    expect(type(dir)).toBe('cli');
  });

  test('an Express + React JS app keeps its own ladder\'s reading', () => {
    const dir = repo({ 'package.json': json({ name: 'app', dependencies: { express: '^4', react: '^18' } }), 'server.js': code(30, TS) });
    expect(type(dir)).not.toBe('backend');
  });

  test('too little code keeps the manifest\'s language', () => {
    expect(faf(repo({ ...GIN, ...reactTs(), 'main.go': code(4, 'package main\n'), 'web/a.tsx': code(2, TS) })).project.main_language).toBe('TypeScript');
  });

  test('an Express app with a tooling requirements.txt and more Python than any one JS language keeps TypeScript and its commands', () => {
    const f = faf(repo({
      'tsconfig.json': '{}\n', 'package.json': json({ name: 'api', scripts: { build: 'tsc', test: 'vitest', lint: 'eslint .' }, dependencies: { express: '^4' }, devDependencies: { typescript: '^5' } }),
      'requirements.txt': 'requests\n', 'tools/report.py': code(40, 'x = 1\n'), 'src/server.ts': code(35, TS), 'public/app.js': code(25, 'var x = 1;\n'),
    }));
    expect(f.project.main_language).toBe('TypeScript');
    expect(f.stack.runtime).toBe('Node.js');
    expect(f.commands?.test).toBe('npm run test');
    expect(f.commands?.lint).toBe('npm run lint');
  });

  test('a Capacitor plugin (Package.swift beside package.json) keeps TypeScript', () => {
    const f = faf(repo({
      ...reactTs({ scripts: { build: 'tsc', lint: 'eslint .' }, dependencies: { '@capacitor/core': '^6' } }),
      'Package.swift': '// swift-tools-version:5.9\nimport PackageDescription\nlet package = Package(name: "Plugin", products: [.library(name: "Plugin", targets: ["Plugin"])], targets: [.target(name: "Plugin")])\n',
      'ios/Sources/Plugin/P.swift': code(40, 'let x = 1\n'), 'android/src/P.java': code(35, 'class P {}\n'), 'src/index.ts': code(25, TS),
    }));
    expect(f.project.main_language).toBe('TypeScript');
    expect(f.commands?.lint).toBe('npm run lint');
  });

  test('Laravel (composer.json + Vue) keeps its package.json test and lint', () => {
    const f = faf(repo({
      'composer.json': json({ require: { 'laravel/framework': '^11' } }), 'app/A.php': code(70, '<?php $x = 1;\n'),
      'tsconfig.json': '{}\n', 'package.json': json({ name: 'l', scripts: { build: 'vite build', test: 'vitest', lint: 'eslint .' }, dependencies: { vue: '^3' }, devDependencies: { typescript: '^5' } }),
      'resources/js/app.ts': code(30, TS),
    }));
    expect(f.commands?.test).toBe('npm run test');
    expect(f.commands?.lint).toBe('npm run lint');
  });

  test('JS only under docs/, no JS files at all, or an Astro site: not a frontend', () => {
    const docsOnly = repo({ ...GIN, 'package.json': json({ name: 'ui', dependencies: { react: '^18' } }), 'main.go': code(90, 'package main\n'), 'docs/a.js': code(10, TS) });
    const noJs = repo({ ...GIN, 'package.json': json({ name: 'ui', dependencies: { react: '^18' } }), 'main.go': code(4, 'package main\n') });
    const astro = repo({ ...GIN, 'package.json': json({ name: 'site', dependencies: { astro: '^4' } }), 'astro.config.mjs': 'export default {}\n', 'main.go': code(70, 'package main\n'), 'src/pages/a.js': code(30, TS) });
    for (const dir of [docsOnly, noJs, astro]) {expect(type(dir)).toBe('backend');}
  });

  test('the found line names the framework without claiming package.json', () => {
    const got = detectProjectTypeWithRationale(repo({ ...GIN, 'package.json': json({ name: 'ui', dependencies: { vue: '^3' } }), 'main.go': code(80, 'package main\n'), 'web/a.js': code(20, TS) }));
    expect(got.found.join(' ; ')).toContain('frontend framework Vue.js at the root');
  });
});
