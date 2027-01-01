import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { offerInterview, saysYes, type OfferIO } from '../../src/commands/interview';

// `faf` / `faf auto` offers the rest of the way to 100% — only to a person at
// a terminal (design: FAF/DRAFTS/design-faf-interview-8-19-0-2026-12-26.md).
const ROOT = join(import.meta.dir, '../..');
const CLI = join(ROOT, 'src/cli.ts');
const OFFER = "Would you like to take this project's context score to 100%?";

let dirs: string[] = [];
afterEach(() => { for (const d of dirs) {rmSync(d, { recursive: true, force: true });} dirs = []; });
const temp = (prefix: string): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(d);
  return d;
};

/** A project with a project.faf: `faf auto` on a package.json, or the text given. */
function project(faf?: string): string {
  const dir = temp('interview-');
  if (faf === undefined) {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', main: 'index.js' }));
    const r = spawnSync('bun', [CLI, 'auto'], { cwd: dir, encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1', HOME: temp('home-') } });
    expect(r.status).toBe(0);
  } else {
    writeFileSync(join(dir, 'project.faf'), faf);
  }
  return dir;
}

/** faf-cli's own project.faf: ✪ Trophy 100%. */
const TROPHY = readFileSync(join(ROOT, 'project.faf'), 'utf-8');

/** A terminal that answers the offer with `answer` and records what happened. */
function fakeTTY(answer: string | null): OfferIO & { asked: string[]; interviewed: number } {
  const io = {
    tty: true, asked: [] as string[], interviewed: 0,
    ask: async (q: string) => { io.asked.push(q); return answer; },
    interview: async () => { io.interviewed++; },
  };
  return io;
}

/** Run the offer in a child, as a terminal that says `answer`, with `lines`
 *  piped to the interview. Returns stdout. */
function runOffer(dir: string, answer: string, lines: string[]): string {
  const script = join(temp('offer-'), 'offer.ts');
  writeFileSync(script, [
    `import { offerInterview } from ${JSON.stringify(join(ROOT, 'src/commands/interview.ts'))};`,
    `import { goCommand } from ${JSON.stringify(join(ROOT, 'src/commands/go.ts'))};`,
    `await offerInterview(process.cwd(), { tty: true, ask: async (q) => { console.log(q); return ${JSON.stringify(answer)}; }, interview: () => goCommand({ interview: true }) });`,
  ].join('\n'));
  const r = spawnSync('bun', [script], { cwd: dir, input: lines.map(l => `${l}\n`).join(''), encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1' } });
  expect(r.stderr).toBe('');
  return r.stdout;
}

const session = (dir: string): string | null =>
  existsSync(join(dir, '.faf-session.json')) ? readFileSync(join(dir, '.faf-session.json'), 'utf-8') : null;

describe('BRAKE: no terminal, no question', () => {
  test('without a terminal nothing is asked and the interview never starts', async () => {
    const dir = project();
    const io = { ...fakeTTY(''), tty: false };
    await offerInterview(dir, io);
    expect(io.asked).toEqual([]);
    expect(io.interviewed).toBe(0);
  });

  test('faf auto with no terminal finishes without asking', () => {
    const dir = project();
    const r = spawnSync('bun', [CLI, 'auto'], { cwd: dir, encoding: 'utf-8', timeout: 60_000, env: { ...process.env, NO_COLOR: '1', HOME: temp('home-') } });
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain(OFFER);
  });
});

describe('ENGINE: the offer', () => {
  test('under 100%: the offer, in its words', async () => {
    const dir = project();
    const io = fakeTTY('');
    await offerInterview(dir, io);
    expect(io.asked).toHaveLength(1);
    expect(io.asked[0]).toContain(OFFER);
    expect(io.asked[0]).toContain('[Y/n]');
    expect(io.interviewed).toBe(1);
  });

  test('Enter, y and yes mean yes; n, no and Ctrl-C mean no', () => {
    for (const a of ['', ' ', 'y', 'Y', 'yes', 'YES']) {expect(saysYes(a)).toBe(true);}
    for (const a of ['n', 'no', 'N', 'nope', null]) {expect(saysYes(a)).toBe(false);}
  });

  test('no: nothing more is written, and faf says how to come back', async () => {
    const dir = project();
    const before = readFileSync(join(dir, 'project.faf'), 'utf-8');
    const io = fakeTTY('n');
    const logs: string[] = [];
    const log = console.log;
    console.log = (...a: unknown[]) => { logs.push(a.join(' ')); };
    try { await offerInterview(dir, io); } finally { console.log = log; }
    expect(io.interviewed).toBe(0);
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toBe(before);
    expect(session(dir)).toBeNull();
    expect(logs.join('\n')).toContain('Any time: faf go');
  });

  test('at 100%: no offer', async () => {
    const dir = project(TROPHY);
    const io = fakeTTY('');
    await offerInterview(dir, io);
    expect(io.asked).toEqual([]);
    expect(io.interviewed).toBe(0);
  });

  test('typed words in the goal are no cap: the offer is made', async () => {
    const dir = project(TROPHY.replace(/^ {2}goal: .*$/m, '  goal: TBD'));
    const io = fakeTTY('');
    await offerInterview(dir, io);
    expect(io.asked).toHaveLength(1);
  });

  test('100% out of reach (a typed None in a tech slot): no offer of 100%', async () => {
    const dir = project(TROPHY.replace(/^ {2}build: Bun.*$/m, '  build: None'));
    const io = fakeTTY('');
    await offerInterview(dir, io);
    expect(io.asked).toEqual([]);
    expect(io.interviewed).toBe(0);
  });

  test('the offer is asked once per run, and a no is taken: the next run asks once again', async () => {
    const dir = project();
    const first = fakeTTY('n');
    await offerInterview(dir, first);
    expect(first.asked).toHaveLength(1);
    const second = fakeTTY('n');
    await offerInterview(dir, second);
    expect(second.asked).toHaveLength(1);
    expect(session(dir)).toBeNull();
  });
});

describe('ENGINE: yes starts the interview', () => {
  test('the goal and the six W\'s come before the stack', () => {
    const out = runOffer(project(), '', ['quit']);
    expect(out).toContain(OFFER);
    const first = out.split('\n').find(l => /^\s+#\d+ /.test(l)) ?? '';
    expect(first).toContain('(project.goal)');
  });

  test('only stack slots empty: the offer, then those questions', () => {
    const dir = project(TROPHY.replace(/^ {2}build: Bun.*$/m, '  build: ""'));
    const out = runOffer(dir, '', ['quit']);
    expect(out).toContain(OFFER);
    expect(out).toContain('(stack.build)');
  });

  test('each answer shows the score, and the read-back uses the words as typed', () => {
    const dir = project();
    const out = runOffer(dir, '', ['Sell plain things', 'Shoppers', 'quit']);
    expect(out).toMatch(/\n\s+\d+%\n/);
    expect(out).toContain('Your project, in your words');
    expect(out).toContain('Sell plain things');
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toContain('Shoppers');
  });

  test('the score is the memory: after a quit, the next yes goes on to the slots still empty', () => {
    const dir = project();
    runOffer(dir, '', ['Sell plain things', 'quit']);
    expect(session(dir)).toBeNull();
    const out = runOffer(dir, '', ['Shoppers', 'quit']);
    expect(out).toContain(OFFER);
    expect(out).not.toContain('(project.goal)');
    const first = out.split('\n').find(l => /^\s+#\d+ /.test(l)) ?? '';
    expect(first).toContain('(human_context.who)');
    const faf = readFileSync(join(dir, 'project.faf'), 'utf-8');
    expect(faf).toContain('Sell plain things');
    expect(faf).toContain('Shoppers');
  });

  test('a killed interview keeps every answer given before the kill', async () => {
    const dir = project();
    const script = join(temp('offer-'), 'offer.ts');
    writeFileSync(script, [
      `import { offerInterview } from ${JSON.stringify(join(ROOT, 'src/commands/interview.ts'))};`,
      `import { goCommand } from ${JSON.stringify(join(ROOT, 'src/commands/go.ts'))};`,
      `await offerInterview(process.cwd(), { tty: true, ask: async () => '', interview: () => goCommand({ interview: true }) });`,
    ].join('\n'));
    const proc = Bun.spawn(['bun', script], { cwd: dir, stdin: 'pipe', stdout: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
    proc.stdin.write('Sell plain things\n');
    proc.stdin.flush();
    const reader = proc.stdout.getReader();
    let out = '';
    while (!/\n\s+\d+%\n/.test(out)) {
      const { value, done } = await reader.read();
      if (done) {break;}
      out += new TextDecoder().decode(value);
    }
    proc.kill('SIGKILL');
    await proc.exited;
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toContain('Sell plain things');
  });
});

describe('ENGINE: a type faf does not know', () => {
  /** A repo no named type matches: faf auto writes `base`. */
  const based = (): string => {
    const dir = temp('base-');
    writeFileSync(join(dir, 'notes.txt'), 'hi');
    const r = spawnSync('bun', [CLI, 'auto'], { cwd: dir, encoding: 'utf-8', env: { ...process.env, NO_COLOR: '1', HOME: temp('home-') } });
    expect(r.status).toBe(0);
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toMatch(/^\s+type: base$/m);
    return dir;
  };
  /** The same file as an older faf-cli wrote it: `library` with its note. */
  const fallback = (): string => {
    const dir = based();
    const path = join(dir, 'project.faf');
    writeFileSync(path, readFileSync(path, 'utf-8').replace(/^(\s+)type: base$/m, '$1type: library  # found: no classifying signals — fallback'));
    return dir;
  };

  test('Enter keeps base, the type line says so, and the question is not asked again', () => {
    const dir = based();
    expect(runOffer(dir, '', ['', 'quit'])).toContain('Enter keeps base');
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toMatch(/^\s+type: base {2}# kept by the person in faf go$/m);
    expect(runOffer(dir, '', ['quit'])).not.toContain('What kind of app is it?');
  });

  test('Enter keeps custom after its closest note', () => {
    const dir = based();
    const path = join(dir, 'project.faf');
    writeFileSync(path, readFileSync(path, 'utf-8').replace(/^(\s+)type: base$/m, '$1type: custom  # closest: backend'));
    runOffer(dir, '', ['', 'quit']);
    expect(readFileSync(path, 'utf-8')).toMatch(/^\s+type: custom {2}# closest: backend; kept by the person in faf go$/m);
    expect(runOffer(dir, '', ['quit'])).not.toContain('What kind of app is it?');
  });

  test('an answer of base on a repo with a database says what was written: custom', () => {
    const dir = based();
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'jobs', dependencies: { pg: '^8.0.0' } }));
    const out = runOffer(dir, '', ['base', 'quit']);
    expect(out).toContain('project.type → custom');
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).toMatch(/^\s+type: custom/m);
  });

  test('the question never says faf fell back or couldn\'t tell', () => {
    const out = runOffer(based(), '', ['quit']);
    expect(out).toContain('What kind of app is it?');
    expect(out).not.toMatch(/couldn.t tell|fallback|guess/i);
  });

  test('an unknown type gets the invitation; nothing is sent, and the interview carries on', () => {
    const dir = based();
    const out = runOffer(dir, '', ['robot-arm', 'quit']);
    expect(out).toContain("This looks like an app type faf doesn't detail yet.");
    expect(out.match(/doesn't detail yet/g)).toHaveLength(1);
    expect(out).toContain('team@faf.one');
    expect(out).toContain('(project.goal)');
  });

  test('an older faf-cli\'s library: Enter keeps it, its note goes, and the question is not asked again', () => {
    const dir = fallback();
    runOffer(dir, '', ['', 'quit']);
    const faf = readFileSync(join(dir, 'project.faf'), 'utf-8');
    expect(faf).toMatch(/^\s+type: library {2}# found: kept by the person in faf go$/m);
    expect(faf).not.toContain('no classifying signals');
    expect(runOffer(dir, '', ['quit'])).not.toContain('What kind of app is it?');
  });

  test('an older faf-cli\'s library: Enter keeps it when the note has a hint in front of it', () => {
    const dir = fallback();
    const path = join(dir, 'project.faf');
    writeFileSync(path, readFileSync(path, 'utf-8').replace('# found: no classifying signals', '# found: build.zig + no classifying signals'));
    runOffer(dir, '', ['', 'quit']);
    expect(readFileSync(path, 'utf-8')).toMatch(/^\s+type: library {2}# found: kept by the person in faf go$/m);
    expect(runOffer(dir, '', ['quit'])).not.toContain('What kind of app is it?');
  });

  test('a name from Object.prototype is not a type', () => {
    const dir = based();
    const out = runOffer(dir, '', ['constructor', 'quit']);
    expect(out).toContain("doesn't detail yet");
    expect(readFileSync(join(dir, 'project.faf'), 'utf-8')).not.toContain('constructor');
  });

  test('a known type is written, with its slots', () => {
    const dir = based();
    const out = runOffer(dir, '', ['cli', 'quit']);
    expect(out).not.toContain("doesn't detail yet");
    const faf = readFileSync(join(dir, 'project.faf'), 'utf-8');
    expect(faf).toMatch(/^\s+type: cli$/m);
  });
});
