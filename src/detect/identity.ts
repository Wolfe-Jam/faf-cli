import { basename, join } from 'path';
import { parse as parseYaml } from 'yaml';
import { readRepoDir, readRepoFile, repoExists } from '../core/safe-write.js';
import { cargoField, commonPrefix, crateSource, expandMember, mainCrate } from './cargo.js';
import { detectCsharpProject, listRootCsprojs } from './csharp.js';
import { stripSwiftComments } from './swift.js';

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
}

/** One line: runs of whitespace as one space. */
function oneLine(text: string | null | undefined): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t || null;
}

/** A declared value: not empty and not built from a variable. */
function declared(text: string | null | undefined): string | null {
  const t = oneLine(text);
  return t && !/\$\{|\$\(/.test(t) ? t : null;
}

/** Cargo.toml: the crate that names the project (root, or the workspace
 *  member chosen by decision 3), with a `description.workspace = true`
 *  member reading the root's `[workspace.package]` description. */
function cargoIdentity(dir: string): ManifestIdentity | null {
  const crate = mainCrate(dir);
  if (crate === null) {return null;}
  const inherits = crate.rel !== '' && /^\s*description\s*=\s*\{\s*workspace\s*=\s*true\s*\}/m.test(crate.content);
  const description = inherits
    ? cargoField(readRepoFile(dir, 'Cargo.toml') ?? '', 'description', 'workspace.package')
    : cargoField(crate.content, 'description');
  return {
    name: declared(crate.name),
    description: declared(description),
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

/** The member named like the folder, else the only one, else the one the
 *  common prefix names (decision 3, as Cargo picks a workspace member). */
function pickNamed<T extends { name: string | null }>(dir: string, members: T[]): T | null {
  const named = members.filter(m => m.name);
  const prefix = commonPrefix(named.map(m => m.name as string));
  return named.find(m => m.name === basename(dir))
    ?? (named.length === 1 ? named[0] : named.find(m => m.name === prefix))
    ?? null;
}

/** pubspec.yaml: `name` and `description`. A pub workspace root that is not
 *  a package of its own (`workspace:` with `publish_to: none`, whose `name` is
 *  only the shell's) is named by its member package, as decision 3 says. */
function dartIdentity(dir: string): ManifestIdentity | null {
  const doc = yamlMapping(readRepoFile(dir, 'pubspec.yaml'));
  if (doc === null) {return null;}
  const read = (d: Record<string, unknown>, source: string): ManifestIdentity => ({
    name: typeof d.name === 'string' ? declared(d.name) : null,
    description: typeof d.description === 'string' ? declared(d.description) : null,
    source,
  });
  if (Array.isArray(doc.workspace) && doc.publish_to === 'none') {
    const members: Array<ManifestIdentity & { rel: string }> = [];
    for (const pattern of doc.workspace) {
      if (typeof pattern !== 'string') {continue;}
      for (const rel of expandMember(dir, pattern)) {
        const member = yamlMapping(readRepoFile(dir, join(rel, 'pubspec.yaml')));
        if (member !== null) {members.push({ ...read(member, `${rel}/pubspec.yaml`), rel });}
      }
    }
    const picked = pickNamed(dir, members);
    if (picked) {return { name: picked.name, description: picked.description, source: `${picked.source} (workspace member ${picked.name})`, descriptionSource: picked.source };}
  }
  return read(doc, 'pubspec.yaml');
}

/** go.mod: the module path's last element (`github.com/spf13/cobra` →
 *  cobra), past a major-version suffix (`…/redis/v9` → redis). go.mod
 *  declares no description. */
export function goModuleName(modulePath: string): string | null {
  const parts = modulePath.replace(/^"|"$/g, '').split('/').filter(Boolean);
  let last = parts.pop();
  if (last && /^v\d+$/.test(last) && parts.length > 0) {last = parts.pop();}
  return declared(last);
}

function goIdentity(dir: string): ManifestIdentity | null {
  const content = readRepoFile(dir, 'go.mod');
  if (content === null) {return null;}
  const mod = content.match(/^\s*module\s+(\S+)/m)?.[1];
  return { name: mod ? goModuleName(mod) : null, description: null, source: 'go.mod' };
}

/** The text of an MSBuild property (`<PackageId>…</PackageId>`), or null. */
function msbuildProperty(content: string, prop: string): string | null {
  return content.match(new RegExp(`<${prop}(?:\\s[^>]*)?>([^<]*)</${prop}>`))?.[1] ?? null;
}

/** .csproj: the project the C# detector picks; its PackageId, else its
 *  AssemblyName, else the project file's own name. */
function csharpIdentity(dir: string): ManifestIdentity | null {
  const project = detectCsharpProject(dir);
  if (project === null) {return null;}
  const file = listRootCsprojs(dir).find(f => basename(f, '.csproj') === project.projectName);
  const content = file ? readRepoFile(dir, file) ?? '' : '';
  const name = declared(msbuildProperty(content, 'PackageId'))
    ?? declared(msbuildProperty(content, 'AssemblyName'))
    ?? declared(project.projectName);
  return { name, description: declared(msbuildProperty(content, 'Description')), source: file ?? `${project.projectName}.csproj` };
}

/** The text of each direct child of the root element (`<project>`), comments
 *  skipped: a `<parent>`'s or a dependency's artifactId is not the project's. */
export function xmlRootChildren(content: string): Map<string, string> {
  const text = content.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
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

/** Entities in XML text as characters. */
function xmlText(text: string | undefined): string | null {
  if (text === undefined || text.includes('<')) {return null;}
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** pom.xml: the project's own artifactId and description; Gradle:
 *  `rootProject.name` in settings.gradle(.kts) and a top-level
 *  `description = "…"` in build.gradle(.kts). */
function jvmIdentity(dir: string): ManifestIdentity | null {
  const pom = readRepoFile(dir, 'pom.xml');
  if (pom !== null) {
    const children = xmlRootChildren(pom);
    return {
      name: declared(xmlText(children.get('artifactId'))),
      description: declared(xmlText(children.get('description'))),
      source: 'pom.xml',
    };
  }
  const settingsFile = ['settings.gradle.kts', 'settings.gradle'].find(f => repoExists(dir, f));
  const buildFile = ['build.gradle.kts', 'build.gradle'].find(f => repoExists(dir, f));
  if (!settingsFile && !buildFile) {return null;}
  const settings = settingsFile ? readRepoFile(dir, settingsFile) ?? '' : '';
  const build = buildFile ? readRepoFile(dir, buildFile) ?? '' : '';
  const name = settings.match(/^\s*rootProject\.name\s*=\s*(["'])([^"'\n]+)\1/m)?.[2];
  // Top level only (no indent): a `description` inside a subprojects block is a member's
  const description = build.match(/^(?:project\.)?description\s*=\s*(["'])([^"'\n]+)\1/m)?.[2];
  return {
    name: declared(name),
    description: declared(description),
    source: name ? settingsFile as string : (buildFile ?? settingsFile) as string,
    // The description lives in the build script, the name in settings
    ...(name && description && buildFile ? { descriptionSource: buildFile } : {}),
  };
}

/** A Ruby string literal's text: "…", '…', %q{…} / %Q(…) / %(…) on one line. */
function rubyString(raw: string | undefined): string | null {
  if (raw === undefined) {return null;}
  const t = raw.trim();
  const quoted = t.match(/^(["'])((?:[^\\]|\\.)*?)\1/);
  if (quoted) {return quoted[1] === '"' && /#\{/.test(quoted[2]) ? null : quoted[2].replace(/\\(.)/g, '$1');}
  const percent = t.match(/^%[qQ]?([{([<])/);
  if (percent) {
    const closer = { '{': '}', '(': ')', '[': ']', '<': '>' }[percent[1] as '{' | '(' | '[' | '<'];
    const end = t.indexOf(closer, percent[0].length);
    return end > 0 ? t.slice(percent[0].length, end) : null;
  }
  return null;
}

/** A root .gemspec: the one named like the folder, else the only one. */
function rootGemspec(dir: string): string | null {
  const specs = (readRepoDir(dir) ?? []).map(e => e.name).filter(f => f.endsWith('.gemspec')).sort();
  return specs.find(f => basename(f, '.gemspec') === basename(dir)) ?? (specs.length === 1 ? specs[0] : null);
}

/** .gemspec: `spec.name`, and `spec.summary` (one line), else `spec.description`. */
function rubyIdentity(dir: string): ManifestIdentity | null {
  const file = rootGemspec(dir);
  if (file === null) {return null;}
  const content = (readRepoFile(dir, file) ?? '').split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
  const field = (key: string) => rubyString(content.match(new RegExp(`^\\s*\\w+\\.${key}\\s*=\\s*(.+)$`, 'm'))?.[1]);
  return {
    name: declared(field('name')),
    description: declared(field('summary')) ?? declared(field('description')),
    source: file,
  };
}

/** Package.swift: `Package(name: "…")`. Swift packages declare no description. */
function swiftIdentity(dir: string): ManifestIdentity | null {
  const content = readRepoFile(dir, 'Package.swift');
  if (content === null) {return null;}
  const name = stripSwiftComments(content).match(/\bPackage\s*\(\s*name\s*:\s*"([^"\\]+)"/)?.[1];
  return { name: declared(name), description: null, source: 'Package.swift' };
}

/** build.zig.zon: `.name = .foo` (Zig 0.14+), `.name = "foo"` or `.@"foo"`. */
function zigIdentity(dir: string): ManifestIdentity | null {
  const content = readRepoFile(dir, 'build.zig.zon');
  if (content === null) {return null;}
  const text = content.replace(/\/\/[^\n]*/g, '');
  const m = text.match(/\.name\s*=\s*(?:\.([A-Za-z_]\w*)|\.?@?"([^"\\]+)")/);
  return { name: declared(m?.[1] ?? m?.[2]), description: null, source: 'build.zig.zon' };
}

/** Stacks in the type ladder's order: the first manifest at the root that
 *  declares a name or a description speaks for the project. */
const READERS: Array<(dir: string) => ManifestIdentity | null> = [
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
export function manifestIdentity(dir: string): ManifestIdentity | null {
  for (const read of READERS) {
    const id = read(dir);
    if (id && (id.name || id.description)) {return id;}
  }
  return null;
}
