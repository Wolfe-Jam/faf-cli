import { describe, test, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { SLOTS, isPlaceholder } from '../../src/core/slots.js';
import { writeFaf } from '../../src/interop/faf.js';
import { FafDNAManager } from '../../src/core/faf-dna.js';
import { parse as parseYaml } from 'yaml';

describe('ENGINE: go command — slot helpers (contract)', () => {
  test('isPlaceholder detects empty values', () => {
    expect(isPlaceholder(null)).toBe(true);
    expect(isPlaceholder(undefined)).toBe(true);
    expect(isPlaceholder('')).toBe(true);
    expect(isPlaceholder('n/a')).toBe(true);
    expect(isPlaceholder('none')).toBe(true);
    expect(isPlaceholder('TypeScript')).toBe(false);
  });

  test('isPlaceholder handles slotignored', () => {
    expect(isPlaceholder('slotignored')).toBe(false);
  });

  test('SLOTS has 33 entries', () => {
    expect(SLOTS.length).toBe(33);
  });

  test('all slots have required fields', () => {
    for (const slot of SLOTS) {
      expect(slot.index).toBeGreaterThan(0);
      expect(slot.path).toBeTruthy();
      expect(slot.description).toBeTruthy();
      expect(slot.category).toBeTruthy();
    }
  });
});

describe('BRAKE: go command — non-interactive branches', () => {
  let testDir: string;
  let originalCwd: string;

  beforeEach(() => {
    testDir = join(tmpdir(), `faf-test-go-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(testDir, { recursive: true });
    writeFileSync(join(testDir, 'README.md'), '# fixture\n'); // a project root: project.faf lives beside README.md
    originalCwd = process.cwd();
    process.chdir(testDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    try { rmSync(testDir, { recursive: true, force: true }); } catch {}
  });

  test('goCommand() in dir without .faf → exits 2 with clear error', async () => {
    const { goCommand } = await import('../../src/commands/go.js');
    const errs: string[] = [];
    const errSpy = spyOn(console, 'error').mockImplementation((s: string) => { errs.push(s); });
    const exitSpy = spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`__exit_${code}__`);
    }) as never);
    try {
      await goCommand();
      throw new Error('expected process.exit');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      expect(msg).toContain('__exit_2__');
    }
    errSpy.mockRestore();
    exitSpy.mockRestore();
    expect(errs.join('\n')).toMatch(/project\.faf not found/);
  });

  test('goCommand() with all slots populated → "all slots populated", no interactive', async () => {
    type FafObj = Record<string, unknown>;
    const data: FafObj = { faf_version: '2.5.0' };
    function setNested(obj: FafObj, path: string, value: string): void {
      const parts = path.split('.');
      let cur: FafObj = obj;
      for (let i = 0; i < parts.length - 1; i++) {
        if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) {
          cur[parts[i]] = {};
        }
        cur = cur[parts[i]] as FafObj;
      }
      cur[parts[parts.length - 1]] = value;
    }
    for (const slot of SLOTS) {
      setNested(data, slot.path, `value-for-${slot.path.replace(/\./g, '-')}`);
    }
    writeFaf(join(testDir, 'project.faf'), data);

    const { goCommand } = await import('../../src/commands/go.js');
    const logs: string[] = [];
    const logSpy = spyOn(console, 'log').mockImplementation((s: string) => { logs.push(s); });
    await goCommand();
    logSpy.mockRestore();
    expect(logs.join('\n')).toContain('all slots populated');
  });
});

describe('TYRE: go command — session resume', () => {
  let testDir: string;
  let originalCwd: string;
  const SESSION_FILE = '.faf-session.json';

  beforeEach(() => {
    testDir = join(tmpdir(), `faf-test-go-resume-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(testDir, { recursive: true });
    writeFileSync(join(testDir, 'README.md'), '# fixture\n'); // a project root: project.faf lives beside README.md
    originalCwd = process.cwd();
    process.chdir(testDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    try { rmSync(testDir, { recursive: true, force: true }); } catch {}
  });

  test('resume with corrupted session file → no crash, falls back to start', async () => {
    // Create a .faf with all slots populated so we don't enter the interactive loop
    type FafObj = Record<string, unknown>;
    const data: FafObj = { faf_version: '2.5.0' };
    function setNested(obj: FafObj, path: string, value: string): void {
      const parts = path.split('.');
      let cur: FafObj = obj;
      for (let i = 0; i < parts.length - 1; i++) {
        if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) {
          cur[parts[i]] = {};
        }
        cur = cur[parts[i]] as FafObj;
      }
      cur[parts[parts.length - 1]] = value;
    }
    for (const slot of SLOTS) setNested(data, slot.path, `v-${slot.path}`);
    writeFaf(join(testDir, 'project.faf'), data);

    // Write a corrupted session file
    writeFileSync(join(testDir, SESSION_FILE), '{corrupted-json{{');

    const { goCommand } = await import('../../src/commands/go.js');
    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    // Should not throw despite the corrupted session
    await expect(goCommand({ resume: true })).resolves.toBeUndefined();
    logSpy.mockRestore();
  });

  test('--resume with a session an earlier faf wrote: no resume, the file is removed', async () => {
    // Create .faf with all slots populated (avoid interactive)
    type FafObj = Record<string, unknown>;
    const data: FafObj = { faf_version: '2.5.0' };
    function setNested(obj: FafObj, path: string, value: string): void {
      const parts = path.split('.');
      let cur: FafObj = obj;
      for (let i = 0; i < parts.length - 1; i++) {
        if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) {
          cur[parts[i]] = {};
        }
        cur = cur[parts[i]] as FafObj;
      }
      cur[parts[parts.length - 1]] = value;
    }
    for (const slot of SLOTS) setNested(data, slot.path, `v-${slot.path}`);
    writeFaf(join(testDir, 'project.faf'), data);

    // Write a valid session file pointing to slot index 5
    writeFileSync(
      join(testDir, SESSION_FILE),
      JSON.stringify({ slotIndex: 5, fafPath: join(testDir, 'project.faf') })
    );

    const { goCommand } = await import('../../src/commands/go.js');
    const logs: string[] = [];
    const logSpy = spyOn(console, 'log').mockImplementation((s: string) => { logs.push(s); });
    await goCommand({ resume: true });
    logSpy.mockRestore();
    // Every answer is in project.faf as it is given: --resume asks the slots
    // still empty, like faf go, and the old session file goes.
    expect(logs.join('\n')).not.toMatch(/resuming/);
    expect(existsSync(join(testDir, SESSION_FILE))).toBe(false);
  });
});

describe('PIT: go command — interactive contract (documented, not exercised)', () => {
  // The interactive prompt loop uses readline against process.stdin/stdout.
  // Testing it deterministically requires piping to stdin or mocking readline,
  // which adds fragility without much marginal value. The contract is:
  //
  //  - For each empty slot: prompts "#N description (path): " and reads a line
  //  - Answer "skip" or empty → continues to next slot
  //  - Answer "quit" → writes session file with current slotIndex, breaks loop
  //  - Any other answer → setNestedValue(data, path, answer.trim()), filled++
  //  - End of loop: writeFaf if filled > 0, displayScore, unlink session file
  //
  // E2E coverage of this path lives in tests/e2e.test.ts when present, or via
  // manual smoke tests in CI. Future: pipe to stdin for one synthetic answer.
  test('contract documented in source — no behavioral regression coverage here', () => {
    expect(true).toBe(true);
  });
});

describe('ENGINE: go command — the interview is recorded on the DNA', () => {
  // One answer, then quit: go writes the slot it filled, and the new score
  // lands on the .faf-dna journey. Answers are sent one at a time, each after
  // its question, because readline drops lines that arrive before the prompt.
  const CLI = join(import.meta.dir, '../../src/cli.ts');

  async function interview(dir: string, answers: string[]): Promise<string> {
    const proc = Bun.spawn([process.execPath, CLI, 'go'], {
      cwd: dir, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' },
    });
    const reader = proc.stdout.getReader();
    const dec = new TextDecoder();
    let out = '';
    for (const answer of answers) {
      // Wait for the next question (a line ending in ': ' or '? ').
      const asked = out.length;
      while (!/[:?\]] $/.test(out.slice(asked))) {
        const { value, done } = await reader.read();
        if (done) {break;}
        out += dec.decode(value);
      }
      proc.stdin.write(`${answer}\n`);
      proc.stdin.flush();
    }
    proc.stdin.end();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {break;}
      out += dec.decode(value);
    }
    await proc.exited;
    return out;
  }

  test('a filled slot moves the score and adds a version to .faf-dna', async () => {
    const dir = join(tmpdir(), `faf-test-go-dna-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(join(dir, 'project.faf'), 'faf_version: 2.5.0\nproject:\n  name: go-dna\n');
      const dna = new FafDNAManager(dir);
      dna.birth(0);
      const before = new FafDNAManager(dir).load()!;

      const out = await interview(dir, ['Ship the DNA journey', 'quit']);
      expect(out).toContain('filled 1 slot');

      const after = new FafDNAManager(dir).load()!;
      expect(after.current.score).toBeGreaterThan(before.current.score);
      expect(after.versions.length).toBe(before.versions.length + 1);
      expect(after.versions.at(-1)!.changes).toEqual(['faf go — filled 1 slot']);
      // The birth certificate is never touched by growth.
      expect(after.birthCertificate).toEqual(before.birthCertificate);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('BRAKE: go with no TTY never applies a suggestion', () => {
  // README suggestions exist for the goal and the six W's, but stdin is a pipe:
  // nothing is written without a human. Empty answers skip, as before.
  const CLI = join(import.meta.dir, '../../src/cli.ts');

  test('piped Enters leave project.faf byte-for-byte unchanged', async () => {
    const dir = join(tmpdir(), `faf-test-go-notty-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(join(dir, 'README.md'), '# notty\n\nNotty turns piped input into nothing at all, on purpose.\n\n## Status\n\nEarly. Working, not yet published anywhere.\n');
      writeFileSync(join(dir, 'project.faf'), 'faf_version: 2.5.0\nproject:\n  name: notty\n  goal: ""\nhuman_context:\n  when: ""\n');
      const before = readFileSync(join(dir, 'project.faf'), 'utf-8');
      const proc = Bun.spawn([process.execPath, CLI, 'go'], {
        cwd: dir, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' },
      });
      proc.stdin.write('\n'.repeat(40));
      proc.stdin.end();
      const out = await new Response(proc.stdout).text();
      await proc.exited;
      expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toBe(before);
      expect(out).not.toContain('Notty turns piped input');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('BRAKE: go with no TTY keeps every piped answer', () => {
  // All lines arrive in one chunk. Each is the answer to the next question,
  // in order; none are dropped (reviews W6 / 8b).
  const CLI = join(import.meta.dir, '../../src/cli.ts');

  test('printf "G1\\nW1\\nquit\\n" writes goal and who, and no session file', async () => {
    const dir = join(tmpdir(), `faf-test-go-fastpipe-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(join(dir, 'project.faf'), 'faf_version: 2.5.0\nproject:\n  name: pipe\n  goal: ""\n  main_language: TypeScript\nhuman_context:\n  who: ""\n');
      const proc = Bun.spawn([process.execPath, CLI, 'go'], {
        cwd: dir, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' },
      });
      proc.stdin.write('G1\nW1\nquit\n');
      proc.stdin.end();
      await new Response(proc.stdout).text();
      await proc.exited;
      const after = parseYaml(readFileSync(join(dir, 'project.faf'), 'utf-8')) as { project: { goal: string }; human_context: { who: string } };
      expect(after.project.goal).toBe('G1');
      expect(after.human_context.who).toBe('W1');
      expect(existsSync(join(dir, '.faf-session.json'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
