/**
 * `spawnSync` and `execFileSync` for the programs faf runs (git, mostly), with
 * the child's stdout and stderr written to files and read back once it exits,
 * never captured through pipes.
 *
 * Why (#289): under bun, `spawnSync` / `execFileSync` with piped output can
 * lose a child's whole output when the child exits quickly on a loaded
 * machine. It reports exit 0 with empty stdout and stderr and no error. faf
 * then read the empty text as git's answer: `git rev-parse --git-path
 * hooks/pre-commit` became the repo folder ('not a git hook'), and an empty
 * `git config --local --get-all` became 'set outside this repo'. Measured on
 * a loaded 4-core Intel Mac, a fresh bun process running `/bin/echo hello`:
 * piped, 16 of 8000 runs came back empty; to a file, 0 of 8000; node with
 * pipes, 0 of 8000. A file has nothing to lose: the child writes it before
 * exiting, and faf reads it after. The files live in a temp folder faf makes
 * and removes (safe-write's withChildFiles).
 *
 * Only what faf passes is supported: `cwd`, `env`, `input`, `encoding`,
 * `maxBuffer`, and `stdio`, of which only `stdio[0]` is used (`'ignore'` or
 * the default; stdin is `input`, from a file too, or nothing).
 */
import { spawnSync as spawnPiped } from 'child_process';
import { withChildFiles } from './safe-write.js';

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Written to the child's stdin; without it stdin is empty. */
  input?: string | Uint8Array;
  encoding?: BufferEncoding | 'buffer';
  /** Output longer than this is an error (ENOBUFS), as in child_process. */
  maxBuffer?: number;
  /** Accepted for the child_process shape. With `execFileSync`, any stdio
   *  keeps the child's stderr to itself; without one, it is passed on to
   *  faf's stderr after the child exits, as child_process does. */
  stdio?: unknown;
}

export interface RunResult<T extends string | Buffer> {
  pid: number;
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: T;
  stderr: T;
  output: Array<T | null>;
  error?: Error;
}

type Text<O> = O extends { encoding: BufferEncoding } ? string : Buffer;

function run(
  file: string,
  args: readonly string[],
  options: RunOptions,
): RunResult<Buffer> {
  const {
    result: r,
    stdout,
    stderr,
  } = withChildFiles(options.input, (files) =>
    spawnPiped(file, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: [files.stdin ?? 'ignore', files.stdout, files.stderr],
      windowsHide: true,
    }),
  );
  let error = r.error;
  const max = options.maxBuffer ?? 1024 * 1024;
  if (!error && (stdout.length > max || stderr.length > max)) {
    error = Object.assign(
      new Error(`${file}: output over maxBuffer (${max} bytes)`),
      { code: 'ENOBUFS' },
    );
  }
  return {
    pid: r.pid,
    status: r.status,
    signal: r.signal,
    stdout,
    stderr,
    output: [null, stdout, stderr],
    ...(error ? { error } : {}),
  };
}

const decode = (
  b: Buffer,
  encoding: RunOptions['encoding'],
): string | Buffer =>
  encoding && encoding !== 'buffer' ? b.toString(encoding) : b;

/** child_process.spawnSync, its output through files (see the top of this file). */
export function spawnSync<O extends RunOptions>(
  file: string,
  args: readonly string[],
  options?: O,
): RunResult<Text<O>>;
export function spawnSync(
  file: string,
  args: readonly string[],
  options: RunOptions = {},
): RunResult<string | Buffer> {
  const r = run(file, args, options);
  const stdout = decode(r.stdout, options.encoding);
  const stderr = decode(r.stderr, options.encoding);
  return { ...r, stdout, stderr, output: [null, stdout, stderr] };
}

/** child_process.execFileSync, its output through files (see the top of
 *  this file): the child's stdout, or an Error carrying `status`, `signal`,
 *  `stdout` and `stderr` when it could not run or exited non-zero. */
export function execFileSync<O extends RunOptions>(
  file: string,
  args: readonly string[],
  options?: O,
): Text<O>;
export function execFileSync(
  file: string,
  args: readonly string[],
  options: RunOptions = {},
): string | Buffer {
  const r = spawnSync(file, args, options);
  if (options.stdio === undefined && r.stderr.length > 0) {
    process.stderr.write(r.stderr);
  }
  if (r.error || r.status !== 0) {
    const why = r.error
      ? r.error.message
      : r.signal
        ? `killed by ${r.signal}`
        : `exit ${r.status}`;
    throw Object.assign(
      new Error(`Command failed: ${[file, ...args].join(' ')} (${why})`, {
        cause: r.error,
      }),
      {
        status: r.status,
        signal: r.signal,
        stdout: r.stdout,
        stderr: r.stderr,
        ...(r.error && 'code' in r.error
          ? { code: (r.error as { code?: unknown }).code }
          : {}),
      },
    );
  }
  return r.stdout;
}
