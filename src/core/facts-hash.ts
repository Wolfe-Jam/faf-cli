/**
 * The facts hash of a .faf: a fingerprint of what the file says about the project,
 * so a new version exists only when a fact changes. fafHub keeps a new version
 * of a listing only when this changes; `faf hash` gives the same value on your
 * machine, so anyone can check a listing against the file.
 *
 * Moved here from MCPaaS (src/facts-hash.ts), unchanged: v1 values are pinned
 * in tests/core/facts-hash.test.ts to the ones MCPaaS pinned.
 *
 * Left out (they change without the project changing):
 *   metadata.stars, metadata.forks, metadata.last_updated,
 *   the shares in metadata.languages (the language names stay in),
 *   generated_by.generated and a top-level `generated` (older files),
 *   and every YAML comment (the Authored header included).
 * Kept in: everything else, description, topics and license among it.
 *   project.main_language is a fact too: when the generator takes it from the
 *   top language by share, a swap at the top is a new version (the file says so).
 * A file that doesn't parse as one YAML mapping is hashed by its text, so there
 * any edit, a comment included, is a new version.
 *
 * The value carries its algorithm version ("v1:<sha256 hex>"). Any change to what
 * is left out, or how the facts are serialised, needs a new version.
 */
import { parse } from 'yaml';

export const FACTS_HASH_VERSION = 'v1';

/** Remove a key from a nested object, if the path exists. */
function drop(doc: Record<string, unknown>, section: string, key: string): void {
  const s = doc[section];
  if (s && typeof s === 'object' && !Array.isArray(s)) {
    delete (s as Record<string, unknown>)[key];
  }
}

/** JSON with keys sorted at every level: the same facts always give the same bytes. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The facts of a .faf as canonical text. Not YAML (or not a mapping): the text itself. */
export function factsOf(content: string): string {
  let doc: unknown;
  try {
    doc = parse(content);
  } catch {
    return content;
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return content;
  }
  const facts = structuredClone(doc) as Record<string, unknown>;

  drop(facts, 'metadata', 'stars');
  drop(facts, 'metadata', 'forks');
  drop(facts, 'metadata', 'last_updated');
  drop(facts, 'generated_by', 'generated');
  delete facts.generated;

  const meta = facts.metadata as Record<string, unknown> | undefined;
  const langs = meta?.languages;
  if (meta && langs && typeof langs === 'object') {
    // Names only, sorted: a shift in the shares (or the order they give) is not a new fact.
    // The generator writes a list of "Name (12.3%)"; a hand-written file may use a mapping of Name: share.
    const names = Array.isArray(langs) ? langs.map((l) => String(l).replace(/\s*\([^()]*%\)\s*$/, '')) : Object.keys(langs);
    meta.languages = [...new Set(names)].sort();
  }
  return canonical(facts);
}

/** `v1:<sha256 hex>` of {@link factsOf}. WebCrypto, so it runs the same in
 *  Node, Bun, a browser and a Cloudflare Worker. Pass the file's text as fafHub
 *  reads it: `new TextDecoder('utf-8').decode(bytes)`, which drops a leading
 *  BOM (`readFileSync(p, 'utf-8')` keeps it, and a file that falls back to its
 *  text would then hash differently). */
export async function factsHash(content: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(factsOf(content)));
  const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${FACTS_HASH_VERSION}:${hex}`;
}
