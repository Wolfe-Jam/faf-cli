import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { assertProjectRoot } from '../core/cwd-guard.js';
import { aliasKeptNote, findFafFile, readFaf, writeFaf } from '../interop/faf.js';
import { FAF_VERSION } from '../core/version.js';
import { parse } from 'yaml';
import { fafCyan, dim, bold } from '../ui/colors.js';
import type { FafData } from '../core/types.js';

/** Conductor integration — import/export conductor config */
export function conductorCommand(subcommand?: string, path?: string): void {
  if (subcommand === 'import') {
    conductorImport(path);
  } else if (subcommand === 'export') {
    conductorExport();
  } else {
    console.log(`${fafCyan('conductor')} ${dim('— conductor integration')}\n`);
    console.log(`  ${bold('faf conductor import <path>')} ${dim('— import conductor config into .faf')}`);
    console.log(`  ${bold('faf conductor export')} ${dim('— author conductor config from .faf')}`);
  }
}

function conductorImport(configPath?: string): void {
  if (!configPath) {
    console.error('Usage: faf conductor import <path>');
    process.exit(2);
  }

  if (!existsSync(configPath)) {
    console.error(`Error: path not found: ${configPath}`);
    process.exit(2);
  }

  const data: FafData = { faf_version: FAF_VERSION, project: {} };
  // The goal is a human slot: a config description is shown, never written.
  let description: string | undefined;

  // Try to read YAML/JSON files from the config directory or file
  if (existsSync(configPath) && configPath.endsWith('.json')) {
    const raw = JSON.parse(readFileSync(configPath, 'utf-8'));
    if (raw.name) {data.project!.name = raw.name;}
    if (raw.description) {description = raw.description;}
    if (raw.language) {data.project!.main_language = raw.language;}
  } else if (existsSync(configPath) && (configPath.endsWith('.yml') || configPath.endsWith('.yaml'))) {
    const raw = parse(readFileSync(configPath, 'utf-8'));
    if (raw.name) {data.project!.name = raw.name;}
    if (raw.description) {description = raw.description;}
    if (raw.language) {data.project!.main_language = raw.language;}
  } else {
    // Directory: scan for config files
    try {
      const files = readdirSync(configPath);
      for (const file of files) {
        const filePath = join(configPath, file);
        if (file.endsWith('.json')) {
          try {
            const raw = JSON.parse(readFileSync(filePath, 'utf-8'));
            if (raw.name && !data.project!.name) {data.project!.name = raw.name;}
            if (raw.description && !description) {description = raw.description;}
          } catch { /* skip malformed files */ }
        }
      }
    } catch {
      console.error(`Error: could not read directory: ${configPath}`);
      process.exit(2);
    }
  }

  // Merge into existing .faf or create new
  const dir = process.cwd();
  const existing = findFafFile(dir);
  if (existing) {
    const prev = readFaf(existing);
    if (!prev.project) {prev.project = {};}
    if (data.project!.name && !prev.project.name) {prev.project.name = data.project!.name;}
    if (data.project!.main_language && !prev.project.main_language) {prev.project.main_language = data.project!.main_language;}
    writeFaf(existing, prev, { onAliasKept: k => console.log(dim(`  ${aliasKeptNote(k)}`)) });
    console.log(`${fafCyan('◆')} conductor import  merged into ${existing}`);
  } else {
    const outPath = join(dir, 'project.faf');
    assertProjectRoot(dir, 'faf conductor import');
    writeFaf(outPath, data);
    console.log(`${fafCyan('◆')} conductor import  created ${outPath}`);
  }
  if (description) {
    console.log(dim(`  The config's description was not written: the goal is yours to fill: 'faf go', or 'faf edit project.goal "<goal>"'.\n  It said: ${description}`));
  }
}

function conductorExport(): void {
  const fafPath = findFafFile();
  if (!fafPath) {
    console.error("Error: project.faf not found\n\n  Run 'faf init' to create one.");
    process.exit(2);
  }

  const data = readFaf(fafPath);

  const config = {
    name: data.project?.name ?? '',
    description: data.project?.goal ?? '',
    language: data.project?.main_language ?? '',
    stack: data.stack ?? {},
  };

  console.log(JSON.stringify(config, null, 2));
}
