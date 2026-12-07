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
 * exiting, and faf reads it after.
 *
 * - The files live in a temp folder faf makes and removes (safe-write's
 *   withChildFiles); on macOS and Linux they are unlinked once open, so a faf
 *   killed mid-run (Ctrl-C acts as it always has) leaves no output on disk.
 *   When no temp folder can be made (an unwritable or missing TMPDIR), the
 *   child runs through pipes, as before.
 * - stdin stays a pipe: `input` is written to it, never to a file (the loss is
 *   on the output side only, and input can be a whole git config).
 * - `maxBuffer` is checked after the child exits: output over it is the same
 *   ENOBUFS result child_process gives (status null, SIGTERM, cut to the
 *   limit). A file cannot stop a child that writes without end; `timeout`
 *   can, and is passed through, as are `killSignal` and `shell`.
 */
import { spawnSync as spawnNode } from 'child_process';
import { withChildFiles } from './safe-write.js';

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Written to the child's stdin; without it stdin is empty. */
  input?: string | Uint8Array;
  encoding?: BufferEncoding | 'buffer';
  /** Output longer than this is an error (ENOBUFS), as in child_process. */
  maxBuffer?: number;
  /** Stop the child after this many milliseconds (ETIMEDOUT), as in child_process. */
  timeout?: number;
  killSignal?: NodeJS.Signals | number;
  shell?: boolean | string;
  /** Only `stdio[0]` is used (`'ignore'`, or the default: a pipe for
   *  `input`). With `execFileSync`, any stdio keeps the child's stderr to
   *  itself; without one, it is passed on to faf's stderr, as child_process does. */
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

const DEFAULT_MAX = 1024 * 1024;

/** stdin as child_process has it: ignored when stdio[0] says so, else a pipe carrying `input`. */
function stdinOf(options: RunOptions): 'ignore' | 'pipe' {
  const first = Array.isArray(options.stdio) ? options.stdio[0] : options.stdio;
  return first === 'ignore' ? 'ignore' : 'pipe';
}

function run(file: string, args: readonly string[], options: RunOptions): RunResult<Buffer> {
  const common = {
    cwd: options.cwd,
    env: options.env,
    input: options.input,
    timeout: options.timeout,
    killSignal: options.killSignal,
    shell: options.shell,
    windowsHide: true,
  };
  const viaFiles = withChildFiles(files =>
    spawnNode(file, [...args], { ...common, stdio: [stdinOf(options), files.stdout, files.stderr] }),
  );
  if (viaFiles === null) {
    // No temp folder: through pipes, exactly as child_process does
    const r = spawnNode(file, [...args], { ...common, stdio: [stdinOf(options), 'pipe', 'pipe'], maxBuffer: options.maxBuffer ?? DEFAULT_MAX });
    const stdout = r.stdout ?? Buffer.alloc(0);
    const stderr = r.stderr ?? Buffer.alloc(0);
    return { pid: r.pid, status: r.status, signal: r.signal, stdout, stderr, output: [null, stdout, stderr], ...(r.error ? { error: r.error } : {}) };
  }
  const { result: r } = viaFiles;
  let { stdout, stderr } = viaFiles;
  let status = r.status;
  let signal = r.signal;
  let error = r.error;
  const max = options.maxBuffer ?? DEFAULT_MAX;
  if (!error && (stdout.length > max || stderr.length > max)) {
    // As child_process: the output cut to the limit, status null, SIGTERM
    stdout = stdout.subarray(0, max);
    stderr = stderr.subarray(0, max);
    status = null;
    signal = 'SIGTERM';
    error = Object.assign(new Error(`spawnSync ${file} ENOBUFS`), { code: 'ENOBUFS', errno: -55, syscall: `spawnSync ${file}`, path: file, spawnargs: [...args] });
  }
  return { pid: r.pid, status, signal, stdout, stderr, output: [null, stdout, stderr], ...(error ? { error } : {}) };
}

const decode = (b: Buffer, encoding: RunOptions['encoding']): string | Buffer =>
  encoding && encoding !== 'buffer' ? b.toString(encoding) : b;

/** child_process.spawnSync, its output through files (see the top of this file). */
export function spawnSync(file: string, args: readonly string[], options: RunOptions & { encoding: BufferEncoding }): RunResult<string>;
export function spawnSync(file: string, args: readonly string[], options?: RunOptions): RunResult<Buffer>;
export function spawnSync(file: string, args: readonly string[], options: RunOptions = {}): RunResult<string | Buffer> {
  const r = run(file, args, options);
  const stdout = decode(r.stdout, options.encoding);
  const stderr = decode(r.stderr, options.encoding);
  return { ...r, stdout, stderr, output: [null, stdout, stderr] };
}

/** child_process.execFileSync, its output through files (see the top of
 *  this file): the child's stdout, or an Error carrying `status`, `signal`,
 *  `stdout`, `stderr`, `output` and `pid` when it could not run or exited
 *  non-zero. As child_process, the message is `Command failed: <command>`
 *  followed by the child's stderr. */
export function execFileSync(file: string, args: readonly string[], options: RunOptions & { encoding: BufferEncoding }): string;
export function execFileSync(file: string, args: readonly string[], options?: RunOptions): Buffer;
export function execFileSync(file: string, args: readonly string[], options: RunOptions = {}): string | Buffer {
  const r = spawnSync(file, args, options);
  if (options.stdio === undefined && r.stderr.length > 0) {
    process.stderr.write(r.stderr);
  }
  if (r.error || r.status !== 0) {
    const stderrText = r.stderr.toString();
    const message = r.error
      ? r.error.message
      : `Command failed: ${[file, ...args].join(' ')}${stderrText ? `\n${stderrText}` : ''}`;
    throw Object.assign(new Error(message, { cause: r.error }), {
      status: r.status,
      signal: r.signal,
      stdout: r.stdout,
      stderr: r.stderr,
      output: r.output,
      pid: r.pid,
      ...(r.error && 'code' in r.error ? { code: (r.error as { code?: unknown }).code } : {}),
    });
  }
  return r.stdout;
}
