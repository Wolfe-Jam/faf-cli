/**
 * A small TOML reader for manifests (pyproject.toml, Pipfile, setup.cfg's
 * cousin formats): tables, string values, arrays of strings and the keys of
 * a table. Enough to read declared facts; not a full TOML parser.
 *
 * Read, never judged: a value that is not a plain string (a number, an inline
 * table, `{ workspace = true }`) is kept as its raw text, and readers that want
 * a string get null for it.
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
      if (c === "\\" && quote === '"') {
        i++;
        continue;
      }
      if (c === quote) {
        quote = null;
      }
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

/** A key as written: bare, or quoted (`"my-key"`). Dotted keys stay dotted. */
function keyName(raw: string): string {
  return raw
    .trim()
    .split(".")
    .map((p) => p.trim().replace(/^"(.*)"$|^'(.*)'$/, "$1$2"))
    .join(".");
}

/** A basic or literal string's text, or null when `v` is not one string. */
function stringValue(v: string): string | null {
  const t = v.trim();
  const basic = t.match(/^"((?:[^"\\]|\\.)*)"$/);
  if (basic) {
    return basic[1].replace(/\\(["\\nt])/g, (_, c: string) =>
      c === "n" ? "\n" : c === "t" ? "\t" : c,
    );
  }
  const literal = t.match(/^'([^']*)'$/);
  return literal ? literal[1] : null;
}

/** The strings at the top level of an array's text (`["a", 'b', { x = 1 }]`);
 *  inline tables and nested arrays are skipped. */
function arrayStrings(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "{" || c === "[") {
      depth++;
      continue;
    }
    if (c === "}" || c === "]") {
      depth--;
      continue;
    }
    if (c !== '"' && c !== "'") {
      continue;
    }
    let j = i + 1;
    let s = "";
    while (j < body.length && body[j] !== c) {
      if (c === '"' && body[j] === "\\") {
        s += body[j + 1] ?? "";
        j += 2;
        continue;
      }
      s += body[j++];
    }
    if (depth === 0) {
      out.push(s);
    }
    i = j;
  }
  return out;
}

/** Brackets still open in `text` (strings skipped). */
function openBrackets(text: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\" && quote === '"') {
        i++;
        continue;
      }
      if (c === quote) {
        quote = null;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
    } else if (c === "[" || c === "{") {
      depth++;
    } else if (c === "]" || c === "}") {
      depth--;
    }
  }
  return depth;
}

/** Read a TOML document into its tables. Array-of-tables (`[[bin]]`) entries
 *  are not merged into one table: their keys are left out. */
export function readToml(content: string): TomlTables {
  const tables: TomlTables = new Map([["", new Map()]]);
  let current: Map<string, TomlValue> | null = tables.get("") ?? null;
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = stripComment(lines[i]).trim();
    if (!line) {
      continue;
    }
    if (line.startsWith("[[")) {
      current = null;
      continue;
    }
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) {
      const name = keyName(header[1]);
      if (!tables.has(name)) {
        tables.set(name, new Map());
      }
      current = tables.get(name) ?? null;
      continue;
    }
    const eq = line.indexOf("=");
    if (eq <= 0) {
      continue;
    }
    const key = keyName(line.slice(0, eq));
    let value = line.slice(eq + 1).trim();
    // Multi-line basic or literal string
    const triple = value.startsWith('"""')
      ? '"""'
      : value.startsWith("'''")
        ? "'''"
        : null;
    if (triple) {
      let text = value.slice(3);
      while (!text.includes(triple) && i + 1 < lines.length) {
        text += `\n${lines[++i]}`;
      }
      if (current) {
        current.set(
          key,
          text.slice(0, text.indexOf(triple)).replace(/^\n/, ""),
        );
      }
      continue;
    }
    // Arrays and inline tables can run over several lines
    while (openBrackets(value) > 0 && i + 1 < lines.length) {
      value += `\n${stripComment(lines[++i])}`;
    }
    if (!current) {
      continue;
    }
    if (value.startsWith("[")) {
      current.set(key, arrayStrings(value.slice(1, value.lastIndexOf("]"))));
    } else {
      const s = stringValue(value);
      current.set(key, s ?? { raw: value });
    }
  }
  return tables;
}

/** One string field, or null. */
export function tomlString(
  tables: TomlTables,
  table: string,
  key: string,
): string | null {
  const v = tables.get(table)?.get(key);
  return typeof v === "string" ? v : null;
}

/** One array-of-strings field, or []. */
export function tomlStrings(
  tables: TomlTables,
  table: string,
  key: string,
): string[] {
  const v = tables.get(table)?.get(key);
  return Array.isArray(v) ? v : [];
}

/** The keys of a table, or [] when the table is absent. */
export function tomlKeys(tables: TomlTables, table: string): string[] {
  return [...(tables.get(table)?.keys() ?? [])];
}
