/**
 * Nelly, the elephant `faf` greets you with: the design in
 * FAF-GOLD/archive/nelly-never-forgets/Nelly.png, drawn in the style of "The
 * Best Nelly Ever" (v6.0, 9694e8c3): grey on a dark pad, grass between the
 * feet, a green line underneath. Approved by wolfejam 2026-12-26.
 *
 * Each character holds two pixels, top and bottom (▀ with a foreground and a
 * background colour), so the 10 x 6 grid is 10 characters by 3 lines.
 */

/** # body · + ear (lighter) · o eye · . empty (grass in the bottom two rows,
 *  from the front leg on). */
export const NELLY_GRID = [
  '..###+###.',
  '.##o#+####',
  '.###+#####',
  '.#.######.',
  '##.##..##.',
  '...##..##.',
] as const;

type Rgb = readonly [number, number, number];
export const NELLY_COLOURS = {
  body: [150, 150, 150],
  ear: [200, 200, 200],
  eye: [17, 17, 17], // Nelly.png's black: a shade darker than the pad
  pad: [29, 29, 29],
  grass: [39, 174, 96],
} as const satisfies Record<string, Rgb>;

const fg = (c: Rgb): string => `\x1b[38;2;${c.join(';')}m`;
const bg = (c: Rgb): string => `\x1b[48;2;${c.join(';')}m`;
const RESET = '\x1b[0m';

function pixel(ch: string): Rgb | null {
  if (ch === '#') {return NELLY_COLOURS.body;}
  if (ch === '+') {return NELLY_COLOURS.ear;}
  if (ch === 'o') {return NELLY_COLOURS.eye;}
  return null;
}
const grassAt = (row: number, col: number): boolean => row >= 4 && col >= 2;

function cell(row: number, col: number): string {
  const top = pixel(NELLY_GRID[row][col]);
  const bottom = pixel(NELLY_GRID[row + 1][col]);
  const pad = bg(NELLY_COLOURS.pad);
  if (top && bottom) {return `${fg(top)}${bg(bottom)}▀`;}
  if (top) {return `${fg(top)}${pad}▀`;}
  if (bottom) {return `${fg(bottom)}${pad}▄`;}
  if (grassAt(row, col)) {return `${fg(NELLY_COLOURS.grass)}${pad}░`;}
  return `${pad} `;
}

/** Nelly's lines, in colour: three art lines, then the green ground line. */
export function nellyLines(): string[] {
  const lines: string[] = [];
  for (let row = 0; row < NELLY_GRID.length; row += 2) {
    let line = '';
    for (let col = 0; col < NELLY_GRID[row].length; col++) {line += cell(row, col);}
    lines.push(line + RESET);
  }
  lines.push(`${fg(NELLY_COLOURS.grass)}${'▔'.repeat(NELLY_GRID[0].length)}${RESET}`);
  return lines;
}
