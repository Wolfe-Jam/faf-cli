/**
 * WJTTC — the build tool is what the build script runs (#322), and
 * package.json scripts fill commands only in a JavaScript project (#323).
 * Shapes from the parity run (hono, django); contents are cut down and made up.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildToolOfScript, detectBuildTool, detectCommands } from '../../src/detect/scanner.js';
import { enrichFromRepo } from '../../src/detect/enrich.js';
import { detectStack } from '../../src/detect/stack.js';
import { authorFafFromRepo } from '../../src/index.js';

let root = '';
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'faf-build-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));
const repo = (name: string, files: Record<string, string | number>): string => {
  const dir = join(root, name);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), typeof body === 'number' ? 'x = 1\n'.repeat(body / 6) : body);
  }
  return dir;
};
const pkg = (scripts: Record<string, string>, devDependencies: Record<string, string> = {}) => ({ name: 'x', scripts, devDependencies });

describe('BRAKE: an installed tool is not the build tool (#322)', () => {
  test('hono: esbuild installed, the build script runs vp pack → Vite+, not esbuild', () => {
    const dir = repo('honoish', {
      'package.json': JSON.stringify(
        pkg({ build: 'pnpm run remove-dist && vp pack && pnpm run copy:package.cjs.json && publint', 'remove-dist': 'rimraf dist' }, { esbuild: '^0.25' }),
      ),
    });
    expect(detectBuildTool(dir)).toBe('Vite+');
    expect(detectStack(dir).stack?.build).toBe('Vite+');
  });

  test('a bunfig.toml does not make Bun the build tool', () => {
    const dir = repo('honobun', {
      'package.json': JSON.stringify(pkg({ build: 'pnpm run remove-dist && publint', 'remove-dist': 'rm -rf dist' }, { esbuild: '^0.25' })),
      'bunfig.toml': '[test]\nroot = "./src"\n',
    });
    const faf = authorFafFromRepo(dir) as { stack?: { build?: string } };
    expect(faf.stack?.build ?? '').toBe('');
  });

  test('vitest and vite-node are not Vite', () => {
    expect(buildToolOfScript(pkg({ build: 'vitest run && vite-node scripts/gen.ts' }), 'build')).toBeNull();
  });
});

describe('ENGINE: the tool the build script runs', () => {
  const cases: Array<[string, string]> = [
    ['next build', 'Next.js'],
    ['vite build', 'Vite'],
    ['cross-env NODE_ENV=production webpack --mode production', 'webpack'],
    ['NODE_ENV=production rollup -c', 'Rollup'],
    ['npx tsup src/index.ts', 'tsup'],
    ['rimraf dist && tsc -p tsconfig.build.json', 'TypeScript (tsc)'],
    ['turbo run build', 'Turborepo'],
    ['bun build ./src/cli.ts --outdir dist', 'Bun'],
    ['pnpm exec esbuild src/x.ts --bundle', 'esbuild'],
  ];
  for (const [script, tool] of cases) {
    test(`${script} → ${tool}`, () => {
      expect(buildToolOfScript(pkg({ build: script }), 'build')).toBe(tool);
    });
  }

  test('npm run, pnpm run, yarn and bun run follow into the named script', () => {
    expect(buildToolOfScript(pkg({ build: 'npm run clean && npm run build:js', clean: 'rimraf dist', 'build:js': 'rollup -c' }), 'build')).toBe('Rollup');
    expect(buildToolOfScript(pkg({ build: 'yarn compile', compile: 'tsc' }), 'build')).toBe('TypeScript (tsc)');
  });

  test('a script that runs itself does not loop', () => {
    expect(buildToolOfScript(pkg({ build: 'npm run build' }), 'build')).toBeNull();
    expect(buildToolOfScript(pkg({ build: 'npm run a', a: 'npm run b', b: 'npm run a' }), 'build')).toBeNull();
  });
});

describe('BRAKE: package.json scripts fill commands only in a JS project (#323)', () => {
  test('django: Python repo with a package.json for its JS tooling → no npm commands', () => {
    const dir = repo('djangoish', {
      'pyproject.toml': '[project]\nname = "djangoish"\n',
      'package.json': JSON.stringify(pkg({ test: 'grunt test --verbose', lint: 'eslint .' })),
      'djangoish/core.py': 60_000,
    });
    expect(detectCommands(dir, JSON.parse('{"scripts":{"test":"grunt test"}}'), 'Python').test).toBeUndefined();
    const commands = detectStack(dir).commands ?? {};
    expect(Object.values(commands).some(c => /^npm /.test(c))).toBe(false);
  });

  test('a TypeScript app with a Rust crate (Tauri) keeps its npm commands', () => {
    const dir = repo('tauriish', {
      'package.json': JSON.stringify(pkg({ build: 'vite build', dev: 'vite' })),
      'Cargo.toml': '[workspace]\nmembers = ["src-tauri"]\n',
    });
    expect(detectCommands(dir, pkg({ build: 'vite build', dev: 'vite' }), 'TypeScript')).toMatchObject({ build: 'npm run build', dev: 'npm run dev' });
  });

  test('no other stack manifest: package.json scripts fill commands whatever the main language', () => {
    const dir = repo('shellish', { 'package.json': JSON.stringify(pkg({ test: 'bats test' })) });
    expect(detectCommands(dir, pkg({ test: 'bats test' }), 'Shell').test).toBe('npm run test');
  });

  test('no main language given: as before', () => {
    const dir = repo('nolang', { 'pyproject.toml': '[project]\nname = "x"\n' });
    expect(detectCommands(dir, pkg({ test: 'jest' })).test).toBe('npm run test');
  });
});

describe('BRAKE: shapes from the #330 review (each was wrong before the fix)', () => {
  const tool = (scripts: Record<string, string>, devDependencies: Record<string, string> = {}, name = 'build') =>
    buildToolOfScript(pkg(scripts, devDependencies), name);

  test('a type-check before the bundler: the bundler builds (create-vite, obsidian plugin)', () => {
    expect(tool({ build: 'tsc -b && vite build' }, { vite: '^8' })).toBe('Vite 8');
    expect(tool({ build: 'tsc -noEmit -skipLibCheck && node esbuild.config.mjs production' }, { esbuild: '^0.25' })).toBe('esbuild');
    expect(tool({ build: 'tsc --noEmit && next build' })).toBe('Next.js');
    expect(tool({ build: 'npm run prebuild && vite build', prebuild: 'tsc' }, { vite: '^6' })).toBe('Vite 6');
    expect(tool({ build: 'tsc -p tsconfig.build.json' })).toBe('TypeScript (tsc)');
  });

  test('a package manager or launcher in front of the tool', () => {
    expect(tool({ build: 'yarn tsc -p tsconfig.json' })).toBe('TypeScript (tsc)');
    expect(tool({ build: 'pnpm vite build' })).toBe('Vite');
    expect(tool({ build: 'yarn rollup -c' })).toBe('Rollup');
    expect(tool({ build: 'bunx --bun vite build' })).toBe('Vite');
    expect(tool({ build: 'npx -y tsup' })).toBe('tsup');
    expect(tool({ build: 'dotenv -e .env.production -- vite build' })).toBe('Vite');
    expect(tool({ build: 'cross-env-shell NODE_ENV=production webpack' })).toBe('webpack');
    expect(tool({ build: './node_modules/.bin/webpack --mode production' })).toBe('webpack');
    expect(tool({ build: 'NODE_OPTIONS="--a --b" webpack' })).toBe('webpack');
    expect(tool({ build: 'npm run -s build:js', 'build:js': 'rollup -c' })).toBe('Rollup');
    expect(tool({ build: 'rimraf dist\nvite build' })).toBe('Vite');
    expect(tool({ build: 'if [ -n "$CI" ]; then vite build; fi' })).toBe('Vite');
    expect(tool({ build: 'concurrently "vite build" "tsc -w"' })).toBe('Vite');
  });

  test('bun build inside another script is Bun, not the build script', () => {
    expect(tool({ build: 'npm run clean && npm run bundle', clean: 'rm -rf dist', bundle: 'bun build src/index.ts --outdir dist' })).toBe('Bun');
    expect(tool({ build: 'bun run compile', compile: 'bun build src/cli.ts --compile' })).toBe('Bun');
  });

  test('run-p, run-s and npm-run-all are followed (create-vue)', () => {
    expect(tool({ build: 'run-p type-check "build-only {@}" --', 'build-only': 'vite build', 'type-check': 'vue-tsc --build' }, { vite: '^7' })).toBe('Vite 7');
    expect(tool({ build: 'run-s clean build:*', clean: 'rm -rf dist', 'build:js': 'rollup -c' })).toBe('Rollup');
    expect(tool({ build: 'npm-run-all -s clean bundle', clean: 'rm -rf dist', bundle: 'esbuild src/a.ts' })).toBe('esbuild');
  });

  test('node <file> names an installed tool; an uninstalled one is not guessed', () => {
    expect(tool({ build: 'node esbuild.js --production' }, { esbuild: '^0.25' })).toBe('esbuild');
    expect(tool({ build: 'node esbuild.js --production' })).toBeNull();
    expect(tool({ build: 'node scripts/build.js' }, { webpack: '^5' })).toBeNull();
  });

  test('no build script: build:*, compile, bundle or prepare', () => {
    expect(detectBuildTool(repo('buildprod', { 'package.json': JSON.stringify(pkg({ dev: 'vite', 'build:prod': 'vite build' }, { vite: '^6' })) }))).toBe('Vite 6');
    expect(detectBuildTool(repo('compileonly', { 'package.json': JSON.stringify(pkg({ compile: 'tsc -p .' })) }))).toBe('TypeScript (tsc)');
    expect(detectBuildTool(repo('prepareonly', { 'package.json': JSON.stringify(pkg({ prepare: 'tsc' })) }))).toBe('TypeScript (tsc)');
  });

  test('a tsc build stays tsc beside a vite.config.ts kept for tests (the script names a tool)', () => {
    const lib = repo('tsclib', { 'package.json': JSON.stringify(pkg({ build: 'pnpm tsc -p tsconfig.build.json', test: 'vitest' }, { vite: '^7' })), 'vite.config.ts': '' });
    expect((authorFafFromRepo(lib) as { stack?: { build?: string } }).stack?.build).toBe('TypeScript (tsc)');
  });

  test('no build script: a config file still fills the build slot', () => {
    const dir = repo('viteconfig', { 'package.json': JSON.stringify(pkg({ dev: 'vite' })), 'vite.config.ts': 'export default {}' });
    expect((authorFafFromRepo(dir) as { stack?: { build?: string } }).stack?.build).toBe('Vite');
  });

  test('Laravel builds with Vite+ (vp build)', () => {
    expect(buildToolOfScript(pkg({ build: 'vp build', dev: 'vp dev' }), 'build')).toBe('Vite+');
  });

  test('Laravel: PHP with a package.json asset pipeline keeps npm build and dev', () => {
    const dir = repo('laravelish', { 'composer.json': '{"name":"acme/app"}', 'package.json': JSON.stringify(pkg({ build: 'vite build', dev: 'vite' })) });
    expect(detectCommands(dir, pkg({ build: 'vite build', dev: 'vite' }), 'PHP')).toEqual({ build: 'npm run build', dev: 'npm run dev' });
  });

  test('a non-JS repo: package.json never fills test or lint, and the stack comes first', () => {
    const dir = repo('goui', { 'go.mod': 'module example.com/x\n', 'package.json': '{}' });
    const scripts = pkg({ build: 'vite build', dev: 'vite', lint: 'eslint .', test: 'vitest' });
    expect(detectCommands(dir, scripts, 'Go')).toEqual({ build: 'go build ./...', test: 'go test ./...', dev: 'npm run dev' });
  });

  test('a polyglot root whose combined language names JavaScript keeps its scripts', () => {
    const dir = repo('polyroot', { 'requirements.txt': 'flask\n', 'package.json': '{}' });
    const scripts = pkg({ build: 'npm run build:web', test: 'npm run test:all', dev: 'concurrently "x" "y"' });
    expect(detectCommands(dir, scripts, 'Python (backend); JavaScript (React · frontend)')).toMatchObject({ build: 'npm run build', test: 'npm run test' });
  });

  test('faf export path: enrichFromRepo passes the main language (django)', () => {
    const dir = repo('djangoexport', {
      'pyproject.toml': '[project]\nname = "djangoexport"\n',
      'package.json': JSON.stringify(pkg({ test: 'grunt test' })),
    });
    const out = enrichFromRepo(dir, { project: { name: 'djangoexport', main_language: 'Python' } } as never) as { commands?: Record<string, string> };
    expect(out.commands?.test).toBeUndefined();
  });
});

describe('BRAKE: the #330 confirm review — shapes main got right stay right', () => {
  test('Nuxt: nuxt build and nuxt generate are Nuxt', () => {
    expect(buildToolOfScript(pkg({ build: 'nuxt build' }), 'build')).toBe('Nuxt');
    expect(buildToolOfScript(pkg({ build: 'nuxi build' }), 'build')).toBe('Nuxt');
    expect(buildToolOfScript(pkg({ generate: 'nuxt generate' }), 'generate')).toBe('Nuxt');
    const dir = repo('nuxtapp', { 'package.json': JSON.stringify(pkg({ build: 'nuxt build', dev: 'nuxt dev' })), 'nuxt.config.ts': 'export default {}' });
    expect(detectBuildTool(dir)).toBe('Nuxt');
  });

  test('framework CLIs: astro, gatsby, ng, react-scripts, remix, webpack-cli, nx, lerna, tsup-node (labels as main gave them)', () => {
    const cases: Array<[string, string]> = [
      ['astro build', 'Vite'], ['gatsby build', 'Gatsby'], ['ng build', 'Angular CLI'],
      ['react-scripts build', 'Create React App'], ['remix vite:build', 'Vite'], ['remix build', 'Vite'],
      ['webpack-cli --mode production', 'webpack'], ['nx build app', 'Nx'], ['lerna run build', 'Lerna'], ['tsup-node src', 'tsup'],
    ];
    for (const [script, tool] of cases) {expect(buildToolOfScript(pkg({ build: script }), 'build')).toBe(tool);}
  });

  test('Python: an asset build script keeps the PEP 517 backend; a fallback script never beats it', () => {
    // The review's shape: a Django repo whose package.json has scripts only (with
    // devDependencies the repo reads as JavaScript-led, before and after #330).
    const pyproject = '[project]\nname = "acme-shop"\n\n[build-system]\nrequires = ["hatchling"]\nbuild-backend = "hatchling.build"\n';
    const asset = repo('djangoasset', { 'pyproject.toml': pyproject, 'manage.py': 'x', 'package.json': JSON.stringify({ name: 'acme-shop', scripts: { build: 'tailwindcss -i a.css -o b.css --minify' } }) });
    expect(detectBuildTool(asset)).toBe('hatchling');
    expect((authorFafFromRepo(asset) as { stack?: { build?: string } }).stack?.build).toBe('hatchling');
    const prep = repo('djangoprep', { 'pyproject.toml': pyproject, 'manage.py': 'x', 'package.json': JSON.stringify({ name: 'acme-shop', scripts: { prepare: 'husky && tsc' } }) });
    expect(detectBuildTool(prep)).toBe('hatchling');
  });

  test('a docs or storybook build is not the build; the next script is tried; pre/post scripts count', () => {
    expect(detectBuildTool(repo('docsfirst', { 'package.json': JSON.stringify(pkg({ 'build:docs': 'typedoc', compile: 'tsc' })) }))).toBe('TypeScript (tsc)');
    expect(detectBuildTool(repo('storyfirst', { 'package.json': JSON.stringify(pkg({ 'build-storybook': 'storybook build', compile: 'tsc' })) }))).toBe('TypeScript (tsc)');
    expect(detectBuildTool(repo('docsonly', { 'package.json': JSON.stringify(pkg({ 'build:docs': 'vite build docs' }, { vite: '^6' })) }))).toBeNull();
    expect(detectBuildTool(repo('postbuild', { 'package.json': JSON.stringify(pkg({ build: 'node build.js', postbuild: 'vite build' }, { vite: '^6' })) }))).toBe('Vite 6');
  });

  test('the JS check reads the language family in any case or form', () => {
    const scripts = { build: 'vite build', test: 'vitest', lint: 'eslint .' };
    for (const lang of ['typescript', 'TypeScript 5', 'TypeScript (strict)', 'JavaScript (ESM)', 'Node.js', 'JavaScript/TypeScript', 'Unknown', 'None']) {
      const dir = repo(`mkdocs-${lang.replace(/\W+/g, '-')}`, { 'requirements.txt': 'mkdocs\n', 'package.json': JSON.stringify(pkg(scripts)) });
      expect(Object.keys(detectCommands(dir, pkg(scripts), lang)).sort()).toEqual(['build', 'lint', 'test']);
    }
    const py = repo('mkdocs-python', { 'requirements.txt': 'mkdocs\n', 'package.json': JSON.stringify(pkg(scripts)) });
    expect(detectCommands(py, pkg(scripts), 'Python').test).toBeUndefined();
  });
});

describe('BRAKE: the #330 second confirm review', () => {
  test('a side build is matched by a whole part of its name: build:latest and build:history are builds', () => {
    expect(detectBuildTool(repo('buildlatest', { 'package.json': JSON.stringify(pkg({ 'build:latest': 'rollup -c' })) }))).toBe('Rollup');
    expect(detectBuildTool(repo('buildhistory', { 'package.json': JSON.stringify(pkg({ 'build:history': 'tsup src' })) }))).toBe('tsup');
    expect(detectBuildTool(repo('builddocs', { 'package.json': JSON.stringify(pkg({ 'build:docs': 'vite build docs' }, { vite: '^6' })) }))).toBeNull();
  });

  test('pre/post scripts count only when build itself runs no known tool', () => {
    expect(detectBuildTool(repo('pretsc', { 'package.json': JSON.stringify(pkg({ prebuild: 'tsc --noEmit', build: 'node esbuild.config.mjs' }, { esbuild: '^0.25' })) }))).toBe('esbuild');
    expect(detectBuildTool(repo('postastro', { 'package.json': JSON.stringify(pkg({ build: 'tsup', postbuild: 'astro build' })) }))).toBe('tsup');
  });

  test('JS check: short forms count; a value read by the language it names first', () => {
    const scripts = { build: 'vite build', test: 'vitest', lint: 'eslint .' };
    for (const lang of ['JS', 'TS', 'TSX', 'NodeJS', 'Deno', 'Bun', 'Rust; TypeScript']) {
      const dir = repo(`short-${lang.replace(/\W+/g, '-')}`, { 'requirements.txt': 'mkdocs\n', 'package.json': JSON.stringify(pkg(scripts)) });
      expect(detectCommands(dir, pkg(scripts), lang).test).toBe('npm run test');
    }
    for (const lang of ['Python/JavaScript', 'Python (Vue admin)']) {
      const dir = repo(`first-${lang.replace(/\W+/g, '-')}`, { 'requirements.txt': 'django\n', 'package.json': JSON.stringify(pkg(scripts)) });
      expect(detectCommands(dir, pkg(scripts), lang).test).toBeUndefined();
    }
  });

  test('a Python-led package keeps its PEP 517 backend over any package.json build script', () => {
    const pyproject = '[project]\nname = "acme-tools"\n\n[build-system]\nrequires = ["setuptools"]\nbuild-backend = "setuptools.build_meta"\n';
    expect(detectBuildTool(repo('pyvite', { 'pyproject.toml': pyproject, 'package.json': JSON.stringify({ name: 'acme-tools', scripts: { build: 'vite build' } }) }))).toBe('setuptools');
    expect(detectBuildTool(repo('pytsc', { 'pyproject.toml': pyproject, 'package.json': JSON.stringify({ name: 'acme-tools', scripts: { build: 'tsc' } }) }))).toBe('setuptools');
  });
});
describe('BRAKE: shapes from the #330 confirm pass', () => {
  const tool = (scripts: Record<string, string>, devDependencies: Record<string, string> = {}) => buildToolOfScript(pkg(scripts, devDependencies), 'build');

  test('framework CLIs name their build (gatsby-starter-blog, Astro, Vue CLI, Lerna, Babel, Remix, React Router, Angular)', () => {
    expect(tool({ build: 'gatsby build' })).toBe('Gatsby');
    expect(tool({ build: 'astro build' })).toBe('Vite');
    expect(tool({ build: 'vue-cli-service build' })).toBe('Vue CLI');
    expect(tool({ build: 'lerna run build' })).toBe('Lerna');
    expect(tool({ build: 'babel src -d lib' })).toBe('Babel');
    expect(tool({ build: 'remix vite:build' }, { vite: '^5' })).toBe('Vite 5');
    expect(tool({ build: 'react-router build' }, { vite: '^6' })).toBe('Vite 6');
    expect(tool({ build: 'ng build' })).toBe('Angular CLI');
    expect(tool({ build: 'webpack-cli --mode production' })).toBe('webpack');
  });

  test('a build script running an unknown tool leaves the config file to fill the slot (gatsby-starter-blog shape)', () => {
    const dir = repo('gatsbyish', { 'package.json': JSON.stringify(pkg({ build: 'gatsby-custom build' })), 'gatsby-config.js': 'module.exports = {}' });
    expect((authorFafFromRepo(dir) as { stack?: { build?: string } }).stack?.build).toBe('Gatsby');
  });

  test('a build:* script on an unknown tool falls through to prepare', () => {
    const dir = repo('docsprep', { 'package.json': JSON.stringify(pkg({ 'build:docs': 'vitepress build docs', prepare: 'husky && tsc -p .' })), 'tsconfig.json': '{}' });
    expect(detectBuildTool(dir)).toBe('TypeScript (tsc)');
  });

  test('a build that runs many scripts still finds the tool', () => {
    const scripts: Record<string, string> = { last: 'rollup -c' };
    const names = Array.from({ length: 15 }, (_, i) => `s${i}`);
    for (const n of names) {scripts[n] = 'echo ok';}
    scripts.build = `run-s ${names.join(' ')} last`;
    expect(tool(scripts)).toBe('Rollup');
  });

  test('node vitest.prepare.mjs is not Vite', () => {
    expect(tool({ build: 'node vitest.prepare.mjs && tsc' }, { vite: '^7' })).toBe('TypeScript (tsc)');
  });

  test('tools in a lint or test script the build runs are not the build tool', () => {
    expect(tool({ build: 'yarn lint && tsc', lint: 'eslint . && webpack --dry' })).toBe('TypeScript (tsc)');
    expect(tool({ build: 'npm run test && tsup', test: 'vite build --mode test' })).toBe('tsup');
  });
});

describe('BRAKE: the #330 third confirm review', () => {
  test('a bundler in postbuild beats a build that only runs tsc or a runner', () => {
    expect(detectBuildTool(repo('tscpostvite', { 'package.json': JSON.stringify(pkg({ build: 'tsc', postbuild: 'vite build' }, { vite: '^6' })) }))).toBe('Vite 6');
    expect(detectBuildTool(repo('turbopostvite', { 'package.json': JSON.stringify(pkg({ build: 'turbo run build', postbuild: 'vite build' }, { vite: '^6' })) }))).toBe('Vite 6');
    expect(detectBuildTool(repo('tsuppostastro', { 'package.json': JSON.stringify(pkg({ build: 'tsup', postbuild: 'astro build' })) }))).toBe('tsup');
  });

  test('tsc --noEmit is a type-check, not a build tool', () => {
    expect(buildToolOfScript(pkg({ build: 'tsc --noEmit && node build.mjs' }, { esbuild: '^0.25' }), 'build')).toBeNull();
    expect(detectBuildTool(repo('prenoemit', { 'package.json': JSON.stringify(pkg({ prebuild: 'tsc --noEmit', build: 'node build.mjs' }, { esbuild: '^0.25' })) }))).toBeNull();
  });

  test('concurrently npm:<script> is followed (rollup shape)', () => {
    expect(buildToolOfScript(pkg({ build: 'concurrently npm:build:cjs npm:build:esm', 'build:cjs': 'rollup -c', 'build:esm': 'rollup -c esm' }), 'build')).toBe('Rollup');
  });
});

describe('BRAKE: script following is bounded (a crafted package.json cannot stall detection)', () => {
  test('20 build:* scripts that each run-p build:* finish in well under a second', () => {
    const scripts: Record<string, string> = { build: 'run-s build:*' };
    for (let i = 0; i < 20; i++) {scripts[`build:${i}`] = 'run-p build:*';}
    scripts['build:z'] = 'rollup -c';
    const started = Date.now();
    buildToolOfScript(pkg(scripts), 'build');
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
