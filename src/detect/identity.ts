import { basename, join } from 'path';
import { parse as parseYaml } from 'yaml';
import { readRepoDir, readRepoFile, repoExists } from '../core/safe-write.js';
import { crateSource, mainCrate } from './cargo.js';
import { detectCsharpProject, listRootCsprojs, parseCsproj } from './csharp.js';
import { stripSwiftComments } from './swift.js';
import { readToml, tomlHas, tomlString } from './toml-lite.js';
import { scanUpToLast, stripConditionalPropertyGroups } from './text-scan.js';
import spec from './identity-detection.json';

/**
 * The project's own name and description, as its manifest declares them
 * (stack parity, step 2; decisions 3 and 4).
 *
 * package.json and Python are read where they are detected (stack.ts,
 * python.ts). This covers every other stack faf-cli claims: Cargo.toml,
 * pubspec.yaml, go.mod, .csproj, pom.xml / settings.gradle, .gemspec,
 * Package.swift and build.zig.zon. Read as text, never run; a value built
 * from a variable (`${project.artifactId}`, `$(Name)`, `Foo::NAME`) is not a
 * declared value and is left out.
 *
 * A root that only groups its members (a Maven parent with modules, a Gradle
 * build that only includes sub-projects, a pub or melos workspace with no
 * code of its own) is a wrapper, named as wrapperIdentity says. Names and
 * descriptions a project generator writes (identity-detection.json) are not
 * declared.
 */

export interface ManifestIdentity {
  /** The declared name, or null when the manifest declares none. */
  name: string | null;
  /** The declared description, on one line, or null. */
  description: string | null;
  /** The file it was read from, for `# found:`. */
  source: string;
  /** The file the description was read from, for the suggestion's label,
   *  when it is not `source` (a Cargo member inheriting the root's). */
  descriptionSource?: string;
  /** A wrapper root that found nothing: stop the search (internal). */
  stop?: boolean;
}

export interface IdentityOptions {
  /** The repo's own name (`faf git`'s URL), matched like the folder name
   *  when a wrapper root picks its member. */
  repoName?: string;
}

/** One line: runs of whitespace as one space. */
function oneLine(text: string | null | undefined): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t || null;
}

/** A declared name: one line, not built from a variable. */
function declaredName(text: string | null | undefined, stack?: keyof typeof spec.generatorDefaults.names): string | null {
  const t = oneLine(text);
  if (!t || /\$\{|\$\(|#\{/.test(t)) {return null;}
  return stack && spec.generatorDefaults.names[stack].some(n => n.toLowerCase() === t.toLowerCase()) ? null : t;
}

/** Descriptions a project generator writes ("A new Flutter project."): not
 *  the project's own words. Names are per stack (declaredName's `stack`):
 *  a pom's `demo` is Spring Initializr's, a crate named `app` is not a default. */
const DEFAULT_TEXTS = new Set(spec.generatorDefaults.descriptions.map(n => n.toLowerCase()));

/** A declared description: one line; `variable` is the format's own
 *  interpolation (Maven `${…}`, MSBuild `$(…)`), which makes the text not
 *  declared. Prose that mentions `$(HOME)` elsewhere is kept. */
function declaredText(text: string | null | undefined, variable?: RegExp): string | null {
  const t = oneLine(text);
  return t && !(variable && variable.test(t)) && !DEFAULT_TEXTS.has(t.toLowerCase()) ? t : null;
}

/** A name for matching: case, `-`, `_` and `.` aside (`Tide_Watch` = `tide-watch`). */
function norm(name: string): string {
  return name.toLowerCase().replace(/[_.\s]/g, '-');
}

// `melos_workspace_root` is as strong as `melos_workspace`
const STRONG = new RegExp(`^(.+?)[-_](?:${spec.wrapperSuffixesStrong.join('|')})(?:[-_]root)?$`, 'i');
const WEAK = new RegExp(`^(.+?)[-_](?:${spec.wrapperSuffixesWeak.join('|')})$`, 'i');

/** The name without an ending that only marks a wrapper (`guava-parent` →
 *  guava, `dio_workspace` → dio), or null when the name is not one. A bare
 *  wrapper name (`workspace`, `_`) gives ''. */
export function wrapperStem(name: string | null): string | null {
  if (name === null) {return '';}
  // A leading `_` marks a pub name that is not a package (`_flutter_packages`)
  if (spec.wrapperNames.includes(name.toLowerCase()) || name.startsWith('_')) {return '';}
  return name.match(STRONG)?.[1] ?? name.match(WEAK)?.[1] ?? null;
}

/** A name that marks a wrapper even when the root has code of its own
 *  (`kiln_workspace`, `micronaut-parent`, `_flutter_packages`). A weak ending
 *  (`tailwindcss_build`, `jade-data-repo`) marks one only without code. */
function stronglyMarked(name: string | null): boolean {
  return name !== null && (spec.wrapperNames.includes(name.toLowerCase()) || name.startsWith('_') || STRONG.test(name));
}

/** A wrapper root found nothing to name the project: the search stops here
 *  (no other stack's manifest speaks for it) and the folder names it. */
const STOP: ManifestIdentity = { name: null, description: null, source: '', stop: true };

/** A wrapper root's identity (decision 3; his rules, 2026-12-05). A wrapper
 *  root's own name is often only the wrapper's (`hadoop-main`, `apm`,
 *  `parent`), so it names the project only when it is the repo's. In order:
 *  1. the member named like the folder or the repo, else the root itself when
 *     its own name is exactly the folder's or the repo's;
 *  2. the member the root's name names without its wrapper ending
 *     (`guava-parent` → guava, `openapi-generator-project` → openapi-generator);
 *     Not for Gradle, whose member names are only its include folders
 *     (`flyway-parent` with `include 'flyway'` is micronaut-flyway);
 *  3. nothing: the folder (or `faf git`'s repo URL) names it, as before. */
function wrapperIdentity(
  dir: string, root: ManifestIdentity, members: ManifestIdentity[], opts: IdentityOptions, stemPick = true,
): ManifestIdentity {
  const asMember = (m: ManifestIdentity): ManifestIdentity => ({
    name: m.name,
    // A member description that only repeats its name (`swagger-core`) says nothing
    description: m.description && m.name && norm(m.description) === norm(m.name) ? null : m.description,
    source: `${m.source} (workspace member ${m.name})`,
    descriptionSource: m.descriptionSource ?? m.source,
  });
  const wanted = [basename(dir), opts.repoName].filter((n): n is string => Boolean(n)).map(norm);
  const like = members.find(m => m.name && wanted.includes(norm(m.name)));
  if (like) {return asMember(like);}
  // The root named exactly like the folder or the repo (cxf, tika): the repo
  // names it, not the wrapper, and its description is the project's
  const exact = [basename(dir), opts.repoName].filter(Boolean);
  if (root.name && exact.includes(root.name) && wrapperStem(root.name) === null) {return root;}
  const stem = wrapperStem(root.name);
  const named = stem && stemPick ? members.find(m => m.name && norm(m.name) === norm(stem)) : undefined;
  return named ? asMember(named) : STOP;
}

/** Cargo.toml: the crate that names the project (root, or the workspace
 *  member chosen by decision 3). A description written `{ workspace = true }`
 *  or `description.workspace = true` reads the root's `[workspace.package]`. */
function cargoIdentity(dir: string): ManifestIdentity | null {
  const crate = mainCrate(dir);
  if (crate === null) {return null;}
  const own = readToml(crate.content);
  const inherits = tomlHas(own, 'package.description');
  const description = inherits
    ? tomlString(readToml(readRepoFile(dir, 'Cargo.toml') ?? ''), 'workspace.package', 'description')
    : tomlString(own, 'package', 'description');
  return {
    name: declaredName(crate.name),
    description: declaredText(description),
    source: crateSource(crate),
    descriptionSource: inherits || crate.rel === '' ? 'Cargo.toml' : `${crate.rel}/Cargo.toml`,
  };
}

/** A YAML document's top-level mapping, or null. */
function yamlMapping(content: string | null): Record<string, unknown> | null {
  if (content === null) {return null;}
  try {
    const doc: unknown = parseYaml(content);
    return doc && typeof doc === 'object' && !Array.isArray(doc) ? doc as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** pubspec.yaml: `name` and `description`. A root whose members are listed
 *  (pub `workspace:`, or melos.yaml `packages:`) and that has no `lib/` or
 *  `bin/` of its own is a wrapper (see wrapperIdentity). */
function dartIdentity(dir: string, opts: IdentityOptions): ManifestIdentity | null {
  const doc = yamlMapping(readRepoFile(dir, 'pubspec.yaml'));
  if (doc === null) {return null;}
  const read = (d: Record<string, unknown>, source: string): ManifestIdentity => ({
    name: typeof d.name === 'string' ? declaredName(d.name) : null,
    description: typeof d.description === 'string' ? declaredText(d.description) : null,
    source,
  });
  const root = read(doc, 'pubspec.yaml');
  // A strongly marked name (`_`, `kiln_workspace`) is a wrapper even with code
  // of its own; otherwise a root with `lib/` or `bin/` is a package
  // (`tailwindcss_build`)
  const marked = root.name !== null && wrapperStem(root.name) !== null;
  const strong = stronglyMarked(root.name);
  const hasCode = repoExists(dir, 'lib') || repoExists(dir, 'bin');
  if (hasCode && !strong) {return root;}
  const melos = yamlMapping(readRepoFile(dir, 'melos.yaml'));
  const patterns = [doc.workspace, melos?.packages].flatMap(v => (Array.isArray(v) ? v : []))
    .filter((p): p is string => typeof p === 'string');
  const members: ManifestIdentity[] = [];
  for (const pattern of patterns) {
    for (const rel of expandGlob(dir, pattern)) {
      const member = yamlMapping(readRepoFile(dir, join(rel, 'pubspec.yaml')));
      // `.` lists the root itself, which is not its own member
      if (rel && member !== null && !members.some(m => m.source === `${rel}/pubspec.yaml`)) {members.push(read(member, `${rel}/pubspec.yaml`));}
    }
  }
  // With members, a wrapper; with none, a marked name names nothing
  // (amplify_flutter_repo), and an unmarked one is the package
  if (members.length > 0) {return wrapperIdentity(dir, root, members, opts);}
  return marked ? STOP : root;
}

/** The folders under `base`, to `depth` levels (dot-folders skipped). */
function descendants(dir: string, base: string, depth: number): string[] {
  if (depth === 0) {return [];}
  const out: string[] = [];
  for (const e of readRepoDir(dir, base || '.') ?? []) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') {continue;}
    const rel = base ? `${base}/${e.name}` : e.name;
    out.push(rel, ...descendants(dir, rel, depth - 1));
  }
  return out;
}

/** A member pattern → the folders it names, a `*` in any segment
 *  (`packages/*\/*`) and `**` for any depth (to 4 levels). `..` and absolute
 *  paths are not followed. */
function expandGlob(dir: string, pattern: string): string[] {
  const parts = pattern.replace(/\\/g, '/').split('/').filter(p => p && p !== '.');
  if (pattern.startsWith('/') || parts.includes('..')) {return [];}
  let paths = [''];
  for (const part of parts) {
    const next: string[] = [];
    for (const base of paths) {
      if (!part.includes('*')) {
        next.push(base ? `${base}/${part}` : part);
        continue;
      }
      if (part === '**') {
        next.push(...descendants(dir, base, 4));
        continue;
      }
      const re = new RegExp(`^${part.replace(/\*+/g, '*').split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      for (const e of readRepoDir(dir, base || '.') ?? []) {
        if (e.isDirectory() && !e.name.startsWith('.') && re.test(e.name)) {next.push(base ? `${base}/${e.name}` : e.name);}
      }
    }
    paths = next.sort();
  }
  return paths;
}

/** go.mod: the module path's last element (`github.com/spf13/cobra` →
 *  cobra), past a major-version suffix (`…/redis/v9` → redis,
 *  `gopkg.in/yaml.v3` → yaml). go.mod declares no description. */
export function goModuleName(modulePath: string): string | null {
  const parts = modulePath.replace(/^"|"$/g, '').split('/').filter(Boolean);
  // A generator's default (`go mod init app`) is a bare module, never a path
  const bare = parts.length === 1;
  let last = parts.pop();
  if (last && /^v\d+$/.test(last) && parts.length > 0) {last = parts.pop();}
  return declaredName(last?.replace(/\.v\d+$/, ''), bare ? 'go' : undefined);
}

function goIdentity(dir: string): ManifestIdentity | null {
  const content = readRepoFile(dir, 'go.mod');
  if (content === null) {return null;}
  const text = content.replace(/\/\/[^\n]*/g, '');
  // `module path` or the block form `module (\n\tpath\n)`
  const mod = text.match(/^[^\S\r\n\u2028\u2029]*module\s*(?:\(\s*)?("[^"]+"|[^\s()]+)/m)?.[1];
  return { name: mod ? goModuleName(mod) : null, description: null, source: 'go.mod' };
}

/** XML with comments and processing instructions removed, and each CDATA
 *  section's text escaped in place (so its `<` is text, not a tag). */
function xmlClean(content: string): string {
  let text = scanUpToLast(content, '-->', (t) => t.replace(/<!--[\s\S]*?-->/g, ''));
  text = scanUpToLast(text, '?>', (t) => t.replace(/<\?[\s\S]*?\?>/g, ''));
  return scanUpToLast(text, ']]>', (t) =>
    t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c: string) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')));
}

/** Entities in XML text as characters; null for text holding markup. */
function xmlText(text: string | undefined): string | null {
  if (text === undefined || text.includes('<')) {return null;}
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** The text of an unconditional MSBuild property (`<PackageId>…</PackageId>`),
 *  or null. A property with a `Condition` holds for some builds only. */
function msbuildProperty(content: string, prop: string): string | null {
  for (const m of content.matchAll(new RegExp(`<${prop}(\\s[^>]*)?>([^<]*)</${prop}>`, 'g'))) {
    if (!/\bCondition\s*=/.test(m[1] ?? '')) {return xmlText(m[2]);}
  }
  return null;
}

/** A test project: `<IsTestProject>`, or named `*.Tests` / `*.Specs`. */
function isTestCsproj(file: string, content: string): boolean {
  return parseCsproj(content).isTestProject || /\.(Tests?|Specs?|UnitTests|IntegrationTests)\.csproj$/i.test(file);
}

/** .csproj: the project the C# detector picks (a non-test one when there is
 *  one); its PackageId, else its AssemblyName, else the project file's name. */
function csharpIdentity(dir: string): ManifestIdentity | null {
  const project = detectCsharpProject(dir);
  if (project === null) {return null;}
  // A conditional PropertyGroup holds for some builds only
  const files = listRootCsprojs(dir).map(f => ({
    f,
    c: stripConditionalPropertyGroups(xmlClean(readRepoFile(dir, f) ?? '')),
  }));
  const nonTest = files.filter(x => !isTestCsproj(x.f, x.c));
  const pick = nonTest.find(x => basename(x.f, '.csproj') === project.projectName) ?? nonTest[0]
    ?? files.find(x => basename(x.f, '.csproj') === project.projectName);
  if (!pick) {return null;}
  const name = declaredName(msbuildProperty(pick.c, 'PackageId'))
    ?? declaredName(msbuildProperty(pick.c, 'AssemblyName'))
    ?? declaredName(basename(pick.f, '.csproj'));
  return { name, description: declaredText(msbuildProperty(pick.c, 'Description'), /\$\(/), source: pick.f };
}

/** The text of each direct child of the root element (`<project>`), comments
 *  skipped: a `<parent>`'s or a dependency's artifactId is not the project's. */
export function xmlRootChildren(content: string): Map<string, string> {
  const text = xmlClean(content);
  const out = new Map<string, string>();
  const tag = /<(\/?)([\w.:-]+)[^>]*?(\/?)>/g;
  let depth = 0;
  let start = -1;
  let name = '';
  let m: RegExpExecArray | null;
  while ((m = tag.exec(text)) !== null) {
    const [whole, close, tagName, selfClose] = m;
    if (selfClose) {continue;}
    if (!close) {
      depth++;
      if (depth === 2) {
        start = m.index + whole.length;
        name = tagName;
      }
    } else {
      if (depth === 2 && tagName === name && !out.has(name)) {out.set(name, text.slice(start, m.index));}
      depth--;
    }
  }
  return out;
}

/** One pom.xml's own artifactId and description. */
function pomIdentity(content: string, source: string): ManifestIdentity {
  const children = xmlRootChildren(content);
  return {
    name: declaredName(xmlText(children.get('artifactId')), 'maven'),
    description: declaredText(xmlText(children.get('description')), /\$\{/),
    source,
  };
}

/** The `<module>` folders of a pom's `<modules>`. */
function pomModules(modules: string | undefined): string[] {
  return [...(modules ?? '').matchAll(/<module>([^<]+)<\/module>/g)].map(m => m[1].trim()).filter(Boolean);
}

/** A top-level Gradle `description`: `description = "…"`, Groovy
 *  `description '…'`, `project.description = …`, or a `"""…"""` string. */
function gradleDescription(build: string): string | null {
  const m = build.match(/^(?:project\.)?description\s*(?:=\s*)?(?:"""([\s\S]*?)"""|"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')/m);
  if (!m) {return null;}
  // A double-quoted Groovy/Kotlin string interpolates `${…}` and `$name`
  if (m[2] !== undefined && /\$[{\w]/.test(m[2])) {return null;}
  return (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\(.)/g, '$1');
}

/** JS `\s`, including the Unicode spaces a Gradle file may hold. */
function isJsWs(ch: string): boolean {
  return ch.length === 1 && /\s/.test(ch);
}

/** Horizontal whitespace: JS `\s` except the line breaks `^` with `m` honours. */
function isHorizWs(ch: string): boolean {
  return isJsWs(ch) && ch !== '\n' && ch !== '\r' && ch !== '\u2028' && ch !== '\u2029';
}

function isLineBreak(ch: string): boolean {
  return ch === '\n' || ch === '\r' || ch === '\u2028' || ch === '\u2029';
}

function skipWhile(text: string, i: number, pred: (ch: string) => boolean): number {
  while (i < text.length && pred(text[i]!)) {i++;}
  return i;
}

/** Next `^` position under the `m` flag: start, or just after a line break. */
function nextLineStart(text: string, i: number): number {
  while (i < text.length && !isLineBreak(text[i]!)) {i++;}
  return i < text.length ? i + 1 : text.length;
}

/**
 * One `include` statement at `start`, as the old regex matched it:
 * `include`, optional `(`, one or more quoted names, optional `)`.
 * `end` is where the match stops; `group` is the argument text.
 */
function matchGradleInclude(text: string, start: number): { end: number; group: string } | null {
  let i = skipWhile(text, start, isHorizWs);
  if (!text.startsWith('include', i)) {return null;}
  i += 'include'.length;
  i = skipWhile(text, i, isJsWs);
  if (text[i] === '(') {i++;}
  const groupStart = i;
  let found = 0;
  while (i < text.length) {
    let q = skipWhile(text, i, isJsWs);
    const quote = text[q];
    if (quote !== '"' && quote !== "'") {break;}
    q++;
    const nameStart = q;
    while (q < text.length && text[q] !== '"' && text[q] !== "'" && text[q] !== '\n') {q++;}
    if (q >= text.length || text[q] === '\n' || q === nameStart) {break;}
    q++;
    q = skipWhile(text, q, isJsWs);
    if (text[q] === ',') {q++;}
    i = q;
    found++;
  }
  if (found === 0) {return null;}
  const group = text.slice(groupStart, i);
  if (text[i] === ')') {i++;}
  return { end: i, group };
}

/** The sub-projects a settings.gradle(.kts) includes, as their folder paths
 *  (`:spring-boot-project:spring-boot` → spring-boot-project/spring-boot).
 *  Walks the text once: a regex with nested `\s*` took seconds on a long
 *  run of spaces after `include`. */
export function gradleIncludes(settings: string): string[] {
  const out: string[] = [];
  const text = scanUpToLast(settings.replace(/\/\/[^\n]*/g, ''), '*/', (t) => t.replace(/\/\*[\s\S]*?\*\//g, ''));
  let i = 0;
  while (i < text.length) {
    const stmt = matchGradleInclude(text, i);
    if (stmt) {
      for (const q of stmt.group.matchAll(/["']([^"'\n]+)["']/g)) {
        const path = q[1].replace(/^:/, '').replace(/:/g, '/');
        if (path) {out.push(path);}
      }
      i = stmt.end;
      if (i < text.length && !isLineBreak(text[i]!) && i > 0 && !isLineBreak(text[i - 1]!)) {
        i = nextLineStart(text, i);
      }
      continue;
    }
    i = nextLineStart(text, i);
  }
  return [...new Set(out)];
}

/** pom.xml: the project's own artifactId and description; Gradle:
 *  `rootProject.name` in settings.gradle(.kts) and a top-level description in
 *  build.gradle(.kts). A Maven parent with modules, or a Gradle root that
 *  includes sub-projects and has no `src/` of its own, is a wrapper. */
function jvmIdentity(dir: string, opts: IdentityOptions): ManifestIdentity | null {
  const pom = readRepoFile(dir, 'pom.xml');
  if (pom !== null) {
    const children = xmlRootChildren(pom);
    const modules = pomModules(children.get('modules'));
    if (xmlText(children.get('packaging'))?.trim() === 'pom' && modules.length > 0) {
      const members = modules.flatMap(rel => {
        const content = readRepoFile(dir, join(rel, 'pom.xml'));
        if (content === null) {return [];}
        const member = pomIdentity(content, `${rel}/pom.xml`);
        // A member that is itself a parent pom describes the parent, not the project
        const kids = xmlRootChildren(content);
        const parent = xmlText(kids.get('packaging'))?.trim() === 'pom' && pomModules(kids.get('modules')).length > 0;
        return [parent ? { ...member, description: null } : member];
      });
      return wrapperIdentity(dir, pomIdentity(pom, 'pom.xml'), members, opts);
    }
    return pomIdentity(pom, 'pom.xml');
  }
  return gradleIdentity(dir, opts);
}

function gradleIdentity(dir: string, opts: IdentityOptions): ManifestIdentity | null {
  const buildOf = (rel: string) => ['build.gradle.kts', 'build.gradle'].map(f => rel ? `${rel}/${f}` : f).find(f => repoExists(dir, f));
  const settingsFile = ['settings.gradle.kts', 'settings.gradle'].find(f => repoExists(dir, f));
  const buildFile = buildOf('');
  if (!settingsFile && !buildFile) {return null;}
  const settings = settingsFile ? readRepoFile(dir, settingsFile) ?? '' : '';
  const name = declaredName(settings.match(/^[^\S\r\n\u2028\u2029]*rootProject\.name\s*=\s*(["'])([^"'\n]+)\1/m)?.[2], 'gradle');
  const description = declaredText(buildFile ? gradleDescription(readRepoFile(dir, buildFile) ?? '') : null);
  const root: ManifestIdentity = {
    name,
    description,
    source: name ? settingsFile as string : (buildFile ?? settingsFile) as string,
    // The description lives in the build script, the name in settings
    ...(name && description && buildFile ? { descriptionSource: buildFile } : {}),
  };
  const includes = gradleIncludes(settings);
  // A strongly marked name (`micronaut-parent`) is a wrapper even with a
  // `src/` (often docs only); a weak one (`jade-data-repo`) is not
  if (includes.length > 0 && (!repoExists(dir, 'src') || stronglyMarked(name))) {
    const members = includes.map(rel => {
      const file = buildOf(rel);
      return {
        name: declaredName(rel.split('/').pop()),
        description: file ? declaredText(gradleDescription(readRepoFile(dir, file) ?? '')) : null,
        source: file ?? rel,
      };
    });
    return wrapperIdentity(dir, root, members, opts, false);
  }
  return root;
}

/** One Ruby string literal at the start of `t`: "…", '…', or %q{…} / %Q(…)
 *  / %(…) with nesting; its text and where it ends. Null for a `#{…}` string. */
function rubyLiteral(t: string): { text: string; end: number } | null {
  const quoted = t.match(/^(["'])((?:[^\\]|\\.)*?)\1/);
  if (quoted) {
    if (quoted[1] === '"' && /#\{/.test(quoted[2])) {return null;}
    const text = quoted[1] === '"'
      ? quoted[2].replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
      : quoted[2].replace(/\\([\\'])/g, '$1');
    return { text, end: quoted[0].length };
  }
  const percent = t.match(/^%[qQ]?([{([<])/);
  if (!percent) {return null;}
  const open = percent[1];
  const close = ({ '{': '}', '(': ')', '[': ']', '<': '>' } as Record<string, string>)[open];
  let depth = 1;
  for (let i = percent[0].length; i < t.length; i++) {
    if (t[i] === '\\') {i++; continue;}
    if (t[i] === open) {depth++;}
    if (t[i] === close && --depth === 0) {return { text: t.slice(percent[0].length, i), end: i + 1 };}
  }
  return null;
}

/** A Ruby string expression: literals joined by `\` line continuations or
 *  `+`, read up to the first thing that is not one (`.freeze` ends it). */
function rubyString(raw: string | undefined): string | null {
  if (raw === undefined) {return null;}
  let rest = raw.trimStart();
  let out = '';
  let any = false;
  for (;;) {
    const lit = rubyLiteral(rest);
    if (!lit) {return any ? out : null;}
    out += lit.text;
    any = true;
    rest = rest.slice(lit.end);
    const joiner = rest.match(/^\s*(?:\\\s*\n|\+)\s*/);
    if (!joiner) {return out;}
    rest = rest.slice(joiner[0].length);
  }
}

/** A root .gemspec: the one named like the folder, else the only one. */
function rootGemspec(dir: string): string | null {
  const specs = (readRepoDir(dir) ?? []).map(e => e.name).filter(f => f.endsWith('.gemspec')).sort();
  return specs.find(f => basename(f, '.gemspec') === basename(dir)) ?? (specs.length === 1 ? specs[0] : null);
}

/** The first `Gem::Specification.new … do |var|` on one line, as the old
 *  regex matched it. Walks the text: nested `\s*` and `[^\n]*?` took
 *  minutes on a long run of spaces after `new`. */
function gemspecHead(content: string): { name: string | null; blockVar: string } | null {
  const key = 'Gem::Specification.new';
  let from = 0;
  while (from < content.length) {
    const at = content.indexOf(key, from);
    if (at < 0) {return null;}
    let i = skipWhile(content, at + key.length, isJsWs);
    if (content[i] === '(') {
      i++;
      i = skipWhile(content, i, isJsWs);
    }
    let name: string | null = null;
    const quote = content[i];
    if (quote === '"' || quote === "'") {
      let j = i + 1;
      while (j < content.length && content[j] !== '"' && content[j] !== "'" && content[j] !== '\n') {j++;}
      if (content[j] === quote && j > i + 1) {
        name = content.slice(i + 1, j);
        i = j + 1;
      }
    }
    const lineEnd = content.indexOf('\n', i);
    const line = content.slice(i, lineEnd < 0 ? content.length : lineEnd);
    const block = /\bdo\s*\|\s*(\w+)\s*\|/.exec(line);
    if (block) {return { name, blockVar: block[1]! };}
    // A later header on this line can match only if `do |` still appears.
    from = /\bdo\s*\|/.test(line) ? at + 1 : (lineEnd < 0 ? content.length : lineEnd + 1);
  }
  return null;
}

/** .gemspec: the spec's `name` (or `Gem::Specification.new 'name'`), and its
 *  `summary`, else its `description`. Only the spec's own block variable
 *  counts (`s.name`, not `author.name`). */
function rubyIdentity(dir: string): ManifestIdentity | null {
  const file = rootGemspec(dir);
  if (file === null) {return null;}
  const content = (readRepoFile(dir, file) ?? '').split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
  const head = gemspecHead(content);
  const v = head?.blockVar ?? '\\w+';
  const field = (key: string) => {
    const at = content.search(new RegExp(`^[^\\S\\r\\n\\u2028\\u2029]*${v}\\.${key}\\s*=`, 'm'));
    return at < 0 ? null : rubyString(content.slice(at).replace(new RegExp(`^\\s*${v}\\.${key}\\s*=`), ''));
  };
  return {
    name: declaredName(field('name') ?? head?.name),
    description: declaredText(field('summary')) ?? declaredText(field('description')),
    source: file,
  };
}

/** Package.swift: `Package(name: "…")`. Swift packages declare no description. */
function swiftIdentity(dir: string): ManifestIdentity | null {
  const content = readRepoFile(dir, 'Package.swift');
  if (content === null) {return null;}
  const name = stripSwiftComments(content).match(/\bPackage\s*\(\s*name\s*:\s*"([^"\\]+)"/)?.[1];
  return { name: declaredName(name), description: null, source: 'Package.swift' };
}

/** build.zig.zon: `.name = .foo` (Zig 0.14+), `.name = "foo"` or `.@"foo"`. */
function zigIdentity(dir: string): ManifestIdentity | null {
  const content = readRepoFile(dir, 'build.zig.zon');
  if (content === null) {return null;}
  const text = content.replace(/\/\/[^\n]*/g, '');
  const m = text.match(/\.name\s*=\s*(?:\.([A-Za-z_]\w*)|\.?@?"([^"\\]+)")/);
  return { name: declaredName(m?.[1] ?? m?.[2]), description: null, source: 'build.zig.zon' };
}

/** Stacks in the type ladder's order: the first manifest at the root that
 *  declares a name or a description speaks for the project. */
const READERS: Array<(dir: string, opts: IdentityOptions) => ManifestIdentity | null> = [
  cargoIdentity,
  dartIdentity,
  goIdentity,
  csharpIdentity,
  jvmIdentity,
  rubyIdentity,
  swiftIdentity,
  zigIdentity,
];

/** The declared identity of a project whose manifest is not package.json or
 *  Python's, or null when none declares a name or a description. */
export function manifestIdentity(dir: string, opts: IdentityOptions = {}): ManifestIdentity | null {
  for (const read of READERS) {
    const id = read(dir, opts);
    if (id?.stop) {return null;}
    if (id && (id.name || id.description)) {
      // A name that is only the folder's or the repo's plus a wrapper ending
      // (`klaxon-root` in klaxon, `NeoForge-Root` in NeoForge) is the wrapper's:
      // the folder or repo names it. Cargo names are left as main read them.
      const stem = id.source.includes('Cargo.toml') ? null : wrapperStem(id.name);
      const wanted = [basename(dir), opts.repoName].filter((n): n is string => Boolean(n)).map(norm);
      if (stem && wanted.includes(norm(stem))) {return null;}
      return id;
    }
  }
  return null;
}
