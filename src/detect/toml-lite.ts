/**
 * A small TOML reader for manifests (pyproject.toml, Pipfile): tables, string
 * values, arrays of strings and the keys of a table. Enough to read declared
 * facts; not a full TOML parser.
 *
 * Read, never judged: a value that is not a plain string (a number, a boolean,
 * `{ workspace = true }`) is kept as its raw text, and readers that want a
 * string get null for it. As in TOML, a dotted key (`scripts.gull = "…"`) and
 * an inline table (`scripts = { gull = "…" }`) also define the sub-table
 * (`project.scripts`), so every spelling of one fact reads the same.
 */

export type TomlValue = string | string[] | { raw: string };

/** Table name (`project`, `tool.uv.workspace`, `''` for the root) → key → value. */
export type TomlTables = Map<string, Map<string, TomlValue>>;

/** The text of a line without a trailing comment (a `#` outside a string). */
function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') {i++; continue;}
      if (c === quote) {quote = null;}
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

/** The parts of a key as written: bare or quoted, split on dots outside quotes. */
function keyParts(raw: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (const c of raw.trim()) {
    if (quote) {
      if (c === quote) {quote = null;} else {cur += c;}
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '.') {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  parts.push(cur.trim());
  return parts;
}

/** A basic string's escapes as characters: `\\n`, `\\t`, `\\"`, `\\\\`, `\\uXXXX`, `\\UXXXXXXXX`. */
function unescapeBasic(s: string): string {
  return s.replace(/\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|["\\nt])/g, (_, c: string) => {
    if (c[0] === 'u' || c[0] === 'U') {
      // An escape outside Unicode (invalid TOML) is kept as written, never a crash
      const code = parseInt(c.slice(1), 16);
      return code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : `\\${c}`;
    }
    return c === 'n' ? '\n' : c === 't' ? '\t' : c;
  });
}

/** A basic or literal string's text, or null when `v` is not one string. */
function stringValue(v: string): string | null {
  const t = v.trim();
  const basic = t.match(/^"((?:[^"\\]|\\.)*)"$/);
  if (basic) {return unescapeBasic(basic[1]);}
  const literal = t.match(/^'([^']*)'$/);
  return literal ? literal[1] : null;
}

/** `body` split at its top-level commas (strings and brackets skipped). */
function topLevelItems(body: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) {
      if (c === '\\' && quote === '"') {cur += c + (body[i + 1] ?? ''); i++; continue;}
      if (c === quote) {quote = null;}
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '[' || c === '{') {
      depth++;
    } else if (c === ']' || c === '}') {
      depth--;
    } else if (c === ',' && depth === 0) {
      items.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) {items.push(cur.trim());}
  return items;
}

/** Brackets still open (strings skipped), counted as the text arrives: each
 *  line of a multi-line array is read once, not the whole value again per line. */
class OpenBrackets {
  depth = 0;
  private quote: string | null = null;
  private skip = false;

  add(text: string): number {
    for (const c of text) {
      if (this.skip) {this.skip = false; continue;}
      if (this.quote) {
        if (c === '\\' && this.quote === '"') {this.skip = true; continue;}
        if (c === this.quote) {this.quote = null;}
        continue;
      }
      if (c === '"' || c === "'") {this.quote = c;}
      else if (c === '[' || c === '{') {this.depth++;}
      else if (c === ']' || c === '}') {this.depth--;}
    }
    return this.depth;
  }
}

/** The table `name`, created when absent. */
function table(tables: TomlTables, name: string): Map<string, TomlValue> {
  let t = tables.get(name);
  if (!t) {
    t = new Map();
    tables.set(name, t);
  }
  return t;
}

/** Set `key` (possibly dotted) to the raw value text `value` in table `base`. */
function setValue(tables: TomlTables, base: string, rawKey: string, value: string): void {
  const parts = keyParts(rawKey);
  const key = parts.pop() ?? '';
  const name = [base, ...parts].filter(Boolean).join('.');
  const t = table(tables, name);
  const v = value.trim();
  if (v.startsWith('[')) {
    t.set(key, topLevelItems(v.slice(1, v.lastIndexOf(']'))).map(stringValue).filter((s): s is string => s !== null));
  } else if (v.startsWith('{')) {
    t.set(key, { raw: v });
    // An inline table is also the sub-table it spells
    const sub = [name, key].filter(Boolean).join('.');
    table(tables, sub);
    for (const item of topLevelItems(v.slice(1, v.lastIndexOf('}')))) {
      const eq = item.indexOf('=');
      if (eq > 0) {setValue(tables, sub, item.slice(0, eq), item.slice(eq + 1));}
    }
  } else {
    t.set(key, stringValue(v) ?? { raw: v });
  }
}

/** Read a TOML document into its tables. Array-of-tables (`[[bin]]`) entries
 *  are not merged into one table: their keys are left out. */
export function readToml(content: string): TomlTables {
  const tables: TomlTables = new Map([['', new Map()]]);
  let current: string | null = '';
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = stripComment(lines[i]).trim();
    if (!line) {continue;}
    if (line.startsWith('[[')) {
      // Array-of-tables entries are not merged; the name is kept as a marker
      // so tomlHas sees that the table is declared (`[[tool.uv.index]]`)
      const name = line.match(/^\[\[([^\]]+)\]\]$/)?.[1];
      if (name) {table(tables, `[[${keyParts(name).join('.')}]]`);}
      current = null;
      continue;
    }
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) {
      current = keyParts(header[1]).join('.');
      table(tables, current);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0) {continue;}
    const rawKey = line.slice(0, eq);
    let value = line.slice(eq + 1).trim();
    // Multi-line basic or literal string, read from the raw line: a `#` or a
    // lone quote inside it is text, not a comment
    const rawValue = lines[i].slice(lines[i].indexOf('=') + 1).trimStart();
    const triple = rawValue.startsWith('"""') ? '"""' : rawValue.startsWith("'''") ? "'''" : null;
    if (triple) {
      let text = rawValue.slice(3);
      // Look for the closer in each new line only (a closer never spans the line break)
      let closed = text.includes(triple);
      while (!closed && i + 1 < lines.length) {
        const next = lines[++i];
        text += `\n${next}`;
        closed = next.includes(triple);
      }
      if (current !== null) {
        const parts = keyParts(rawKey);
        const key = parts.pop() ?? '';
        let body = text.slice(0, text.indexOf(triple)).replace(/^\n/, '');
        // A basic string's line-ending backslash joins the next line, without its leading space
        if (triple === '"""') {body = unescapeBasic(body.replace(/\\[ \t]*\n\s*/g, ''));}
        table(tables, [current, ...parts].filter(Boolean).join('.')).set(key, body);
      }
      continue;
    }
    // Arrays and inline tables can run over several lines
    const brackets = new OpenBrackets();
    brackets.add(value);
    while (brackets.depth > 0 && i + 1 < lines.length) {
      const next = `\n${stripComment(lines[++i])}`;
      value += next;
      brackets.add(next);
    }
    if (current !== null) {setValue(tables, current, rawKey, value);}
  }
  return tables;
}

/** One string field, or null. */
export function tomlString(tables: TomlTables, name: string, key: string): string | null {
  const v = tables.get(name)?.get(key);
  return typeof v === 'string' ? v : null;
}

/** One array-of-strings field, or []. */
export function tomlStrings(tables: TomlTables, name: string, key: string): string[] {
  const v = tables.get(name)?.get(key);
  return Array.isArray(v) ? v : [];
}

/** The keys of a table, or [] when the table is absent. */
export function tomlKeys(tables: TomlTables, name: string): string[] {
  return [...(tables.get(name)?.keys() ?? [])];
}

/** The names of the tables directly under `name` (`[tool.poetry.dependencies.django]` → `django`). */
export function tomlSubtables(tables: TomlTables, name: string): string[] {
  const prefix = `${name}.`;
  return [...new Set([...tables.keys()].filter(t => t.startsWith(prefix)).map(t => t.slice(prefix.length).split('.')[0]))];
}

/** The table exists, or a table under it does (`tool.poetry.dependencies`
 *  without a `[tool.poetry]` header still declares Poetry). */
export function tomlHas(tables: TomlTables, name: string): boolean {
  return tables.has(name) || [...tables.keys()].some(t =>
    t.startsWith(`${name}.`) || t === `[[${name}]]` || t.startsWith(`[[${name}.`));
}
