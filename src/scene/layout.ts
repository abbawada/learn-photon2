// World coordinates: 1 unit = one breadboard pitch (0.1 in / 2.54 mm). x runs along columns 1→30,
// z runs from row J (back) to row A (front), y is up. Positions match the TAC 348 Fritzing diagrams.
import type { Hole } from '../sim/circuit';

export const BB = { x0: -16.2, x1: 16.2, z0: -10.5, z1: 10.6, h: 3.4 };
export const TOP = BB.h;

export const ROW_Z: Record<string, number> = {
  J: -5.5, I: -4.5, H: -3.5, G: -2.5, F: -1.5,
  E: 1.5, D: 2.5, C: 3.5, B: 4.5, A: 5.5,
};
export const RAIL_Z: Record<string, number> = { 'T-': -9.5, 'T+': -8.45, 'B-': 8.55, 'B+': 9.55 };

export const colX = (c: number) => c - 15.5;
export const railX = (k: number) => {
  const g = Math.floor((k - 1) / 5);
  const i = (k - 1) % 5;
  return -14 + g * 6 + i;
};

/** Rail hole index (1..25) nearest to a column. */
export function railNear(col: number): number {
  const x = colX(col);
  let best = 1;
  let bd = Infinity;
  for (let k = 1; k <= 25; k++) {
    const d = Math.abs(railX(k) - x);
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

export function holeXZ(h: Hole): [number, number] {
  const rail = /^([TB][+-])(\d+)$/.exec(h);
  if (rail) return [railX(Number(rail[2])), RAIL_Z[rail[1]]];
  const m = /^([A-J])(\d+)$/.exec(h);
  if (!m) throw new Error(`bad hole ${h}`);
  return [colX(Number(m[2])), ROW_Z[m[1]]];
}

export function holeV(h: Hole, y = TOP): [number, number, number] {
  const [x, z] = holeXZ(h);
  return [x, y, z];
}

// Photon 2 placement: 16-pin header in row C cols 1-16, 12-pin header in row I cols 5-16.
export const BOARD = {
  cx: -7, // header center x
  cz: -0.5,
  len: 20,
  wid: 9,
  bottom: TOP + 1.0, // PCB bottom (header spacer is 2.5 mm)
  thick: 0.63,
};
export const BOARD_TOP = BOARD.bottom + BOARD.thick;

export const WIRE_COLORS: Record<string, string> = {
  red: '#d9302c',
  black: '#262b30',
  blue: '#2f6fd6',
  green: '#26a85a',
  yellow: '#f2c22e',
  orange: '#ef7b22',
  white: '#e9ecef',
  purple: '#8a4fd8',
  magenta: '#d63fbf',
  gray: '#8d969e',
};
