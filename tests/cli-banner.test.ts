/**
 * WJTTC BRAKE — Nelly banner guard
 *
 * Nelly is the welcome moment of the cli, and she has regressed silently
 * before (grass between the feet added in 9694e8c, taken out in fa74012,
 * the shape re-drifted in 1b2c20b). This test decodes what `faf` prints back
 * into pixels and compares it with the approved design, so any change to her
 * must change this test on purpose.
 *
 * Approved design (wolfejam 2026-12-26, "2 is the best one"): the 10 x 6 grid
 * of FAF-GOLD/archive/nelly-never-forgets/Nelly.png, in the style of "The
 * Best Nelly Ever" (v6.0): grey on a dark pad, grass between the feet, a green
 * ground line. To change her: get wolfejam's approval of a rendered picture
 * first, then update APPROVED below.
 */
import { describe, test, expect } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { nellyLines } from '../src/ui/nelly.js';

/** The approved grid: # body · + ear · o eye · . empty. */
const APPROVED = [
  '..###+###.',
  '.##o#+####',
  '.###+#####',
  '.#.######.',
  '##.##..##.',
  '...##..##.',
];
/** The approved colours, written here so a change in the code can't move them. */
const BODY = '150;150;150', EAR = '200;200;200', EYE = '17;17;17', PAD = '29;29;29', GRASS = '39;174;96';
const PIXEL: Record<string, string> = { '#': BODY, '+': EAR, 'o': EYE };

const ESC = String.fromCharCode(27);
const RESET = `${ESC}[0m`;
const TOKEN = new RegExp(`${ESC}\\[(38|48);2;(\\d+;\\d+;\\d+)m|${ESC}\\[0m|([^${ESC}])`, 'g');

/** Each printed character with the colours it is drawn in, and whether the line ends in a reset. */
function cells(line: string): { cells: string[]; endsReset: boolean } {
  let fg = '', bg = '';
  const out: string[] = [];
  for (const m of line.matchAll(TOKEN)) {
    if (m[1] === '38') {fg = m[2];}
    else if (m[1] === '48') {bg = m[2];}
    else if (m[3]) {out.push(m[3] === ' ' ? ` bg=${bg}` : `${m[3]} fg=${fg} bg=${bg}`);}
    else {fg = ''; bg = '';}
  }
  return { cells: out, endsReset: line.endsWith(RESET) };
}

/** What each character must be, from the approved grid and colours. */
function expected(lineNo: number): string[] {
  const top = APPROVED[lineNo * 2], bottom = APPROVED[lineNo * 2 + 1];
  return [...top].map((t, col) => {
    const tp = PIXEL[t], bp = PIXEL[bottom[col]];
    if (tp && bp) {return `▀ fg=${tp} bg=${bp}`;}
    if (tp) {return `▀ fg=${tp} bg=${PAD}`;}
    if (bp) {return `▄ fg=${bp} bg=${PAD}`;}
    if (lineNo === 2 && col >= 2) {return `░ fg=${GRASS} bg=${PAD}`;}
    return ` bg=${PAD}`;
  });
}

const lines = nellyLines();

describe('WJTTC BRAKE: Nelly is the approved design (2026-12-26)', () => {

  test('three art lines and a ground line', () => {
    expect(lines).toHaveLength(4);
  });

  test('every character of the art is the approved shape, in the approved colours, on the pad', () => {
    for (let n = 0; n < 3; n++) {expect(cells(lines[n]).cells).toEqual(expected(n));}
  });

  test('every line ends in a reset, so no colour reaches the text beside her or the lines after', () => {
    for (const line of lines) {expect(cells(line).endsReset).toBe(true);}
  });

  test('the ground line is ten green ▔', () => {
    expect(lines[3]).toBe(`${ESC}[38;2;${GRASS}m${'▔'.repeat(10)}${RESET}`);
  });
});

describe('WJTTC BRAKE: bare faf draws her, in colour', () => {
  test('her four lines in order, the version beside the middle one and the name beside the feet', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'faf-nelly-')));
    try {
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo' }));
      const cli = join(import.meta.dir, '../src/cli.ts');
      const env = { ...process.env, HOME: dir, FORCE_COLOR: '1' };
      delete env.NO_COLOR;
      const out = spawnSync('bun', [cli], { cwd: dir, encoding: 'utf-8', env }).stdout.split('\n');
      const at = out.indexOf(lines[0]);
      expect(at).toBeGreaterThan(-1);
      expect(out[at + 1].startsWith(`${lines[1]}  `)).toBe(true);
      expect(out[at + 1]).toContain('faf');
      expect(out[at + 2].startsWith(`${lines[2]}  `)).toBe(true);
      expect(out[at + 2]).toContain('Nelly Never Forgets');
      expect(out[at + 3]).toBe(lines[3]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
