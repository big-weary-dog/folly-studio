// The library's directions (SPEC "Directions"): what a `direction` choice names, and how far a pixel is along one.
import type { Pixel } from './pixel.ts';
import { settle } from './place.ts';

/** The library's directions: the options of every `direction` choice param, in this order. */
export const DIRECTIONS = Object.freeze(['up', 'down', 'right', 'left', 'back', 'front', 'out', 'in', 'clockwise',
  'counterclockwise', 'along', 'petal', 'ring'] as const);
/** Directions saved before today's words, still read but never offered: round is clockwise. */
export const OLD_DIRECTIONS = Object.freeze(['round'] as const);
export type Direction = (typeof DIRECTIONS)[number] | (typeof OLD_DIRECTIONS)[number];
type Placed = { lx: number, ly: number, lz: number, a: number, r: number, u: number, sector?: number, ring?: number,
  due?: number };
/** toward(p, direction): how far p is along a direction, 0..1 across the layer: up ly, down 1 − ly, right lz (the
 * viewer's right), left 1 − lz, back lx (front to back), front 1 − lx, out r, in 1 − r, clockwise a (as seen from the
 * front; round, saved before, too), counterclockwise 1 − a, along
 * u (each strand from its start), petal (sector + 0.5) / 16 and ring (ring − 0.5) / 7 on the rose (a step a petal,
 * clockwise, or a ring, heart to rim; round and out off it); anything else, up. */
export function toward(p: Placed, direction: string) {
  if (p.due && (direction === 'along' || direction === 'petal' || direction === 'ring')) settle(p as Pixel);
  switch (direction) {
    case 'down': return 1 - p.ly;
    case 'right': return p.lz;
    case 'left': return 1 - p.lz;
    case 'back': return p.lx;
    case 'front': return 1 - p.lx;
    case 'out': return p.r;
    case 'in': return 1 - p.r;
    case 'clockwise': case 'round': return p.a;
    case 'counterclockwise': return 1 - p.a;
    case 'along': return p.u;
    case 'petal': return p.sector! >= 0 ? (p.sector! + 0.5) / 16 : p.a;
    case 'ring': return p.ring! > 0 ? (p.ring! - 0.5) / 7 : p.r;
    default: return p.ly;
  }
}
