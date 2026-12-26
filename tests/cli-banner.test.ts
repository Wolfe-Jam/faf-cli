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
import { readFileSync } from 'fs';
import { join } from 'path';
import { nellyLines, NELLY_COLOURS } from '../src/ui/nelly.js';

const APPROVED = [
  '..###+###.',
  '.##o#+####',
  '.###+#####',
  '.#.######.',
  '##.##..##.',
  '...##..##.',
];

type Rgb = readonly number[];
const same = (a: Rgb, b: Rgb) => a.join() === b.join();
function letter(c: Rgb): string {
  if (same(c, NELLY_COLOURS.body)) {return '#';}
  if (same(c, NELLY_COLOURS.ear)) {return '+';}
  if (same(c, NELLY_COLOURS.eye)) {return 'o';}
  return '?';
}

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[(38|48);2;(\\d+);(\\d+);(\\d+)m|${ESC}\\[0m|([^${ESC}])`, 'g');

/** Each printed character back into its top and bottom pixel. */
function decode(line: string): { top: string; bottom: string; chars: string } {
  let top = '', bottom = '', chars = '';
  let fgc: Rgb = [], bgc: Rgb = [];
  for (const m of line.matchAll(ANSI)) {
    if (m[1] === '38') {fgc = [+m[2], +m[3], +m[4]];}
    else if (m[1] === '48') {bgc = [+m[2], +m[3], +m[4]];}
    else if (m[5]) {
      const ch = m[5];
      chars += ch;
      const pad = same(bgc, NELLY_COLOURS.pad);
      if (ch === '▀') {top += letter(fgc); bottom += pad ? '.' : letter(bgc);}
      else if (ch === '▄') {top += '.'; bottom += letter(fgc);}
      else {top += '.'; bottom += '.';}
    }
  }
  return { top, bottom, chars };
}

describe('WJTTC BRAKE: Nelly is the approved design (2026-12-26)', () => {
  const lines = nellyLines();

  test('three art lines and a ground line', () => {
    expect(lines).toHaveLength(4);
  });

  test('the art decodes to the approved 10 x 6 grid, pixel for pixel', () => {
    const rows: string[] = [];
    for (const line of lines.slice(0, 3)) {
      const { top, bottom } = decode(line);
      rows.push(top, bottom);
    }
    expect(rows).toEqual(APPROVED);
  });

  test('every line is 10 characters wide, block characters only (no narrower ASCII)', () => {
    for (const line of lines.slice(0, 3)) {
      const { chars } = decode(line);
      expect(chars).toHaveLength(10);
      expect(chars).toMatch(/^[▀▄░ ]+$/);
    }
  });

  test('grass grows only in the bottom line, between and beside the feet', () => {
    const grassy = lines.map(l => decode(l).chars.includes('░'));
    expect(grassy).toEqual([false, false, true, false]);
    expect(decode(lines[2]).chars).toBe('▀▀░▀▀░░▀▀░');
  });

  test('the ground line is ten green ▔', () => {
    expect(lines[3]).toBe(`\x1b[38;2;${NELLY_COLOURS.grass.join(';')}m${'▔'.repeat(10)}\x1b[0m`);
  });

  test('the bare-faf banner draws Nelly from src/ui/nelly.ts, with the name beside her', () => {
    const cli = readFileSync(join(__dirname, '../src/cli.ts'), 'utf-8');
    expect(cli).toContain("const [back, body, feet, ground] = nellyLines();");
    expect(cli).toContain("console.log(`${feet}  ${dim('Nelly Never Forgets')}`);");
  });
});
