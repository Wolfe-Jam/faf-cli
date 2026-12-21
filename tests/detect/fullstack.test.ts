/**
 * WJTTC — a server with a JS frontend reads true (#354)
 *
 * ENGINE: language — TypeScript/JavaScript from the manifests yields to the
 *         language with the most code when its own manifest is at the root
 *         (mastodon: Ruby 67% beside a tsconfig), by faf's count or the
 *         forge's; runtime and commands follow. Type — a language step's
 *         `backend` + a root frontend framework (not a docs generator) + JS/TS
 *         at 5% or more of the code → fullstack, both slots filled (gitea at
 *         8%, jhipster keeping TypeScript, metabase).
 * BRAKE:  a TS app with a small server helper keeps TypeScript; a docs site
 *         (Docusaurus) is not a frontend; a frontend under 5% of the code
 *         (clerk) stays backend; a CLI or library is never made fullstack; a JS
 *         app's own ladder is unchanged; too little code keeps the manifest's
 *         language; a stray Python manifest never takes a TS app.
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

  test('the forge\'s count moves the language (Go 70% by the forge, a tsconfig locally)', () => {
    const dir = repo({ ...GIN, ...reactTs(), 'main.go': code(30, 'package main\n'), 'web/app.tsx': code(30, TS) });
    expect(faf(dir, { languages: { Go: 700_000, TypeScript: 300_000 } }).project.main_language).toBe('Go');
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

  test('a TS app with a scripts requirements.txt keeps TypeScript', () => {
    const f = faf(repo({ ...reactTs(), 'requirements.txt': 'requests\n', 'scripts/a.py': code(20, 'x = 1\n'), 'src/app.tsx': code(80, TS) }));
    expect(f.project.main_language).toBe('TypeScript');
  });
});
