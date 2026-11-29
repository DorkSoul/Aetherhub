// The 3D table: the play area is a plane hinged on the bottom edge of the screen and leaning away from the viewer, seen
// through a CSS perspective whose vanishing point is the middle of the area's top edge. The plane is taller than the
// area by 1 / cos(angle), so its far edge lands exactly on the area's top edge. These helpers convert between a point
// on the screen (relative to the area's top-left) and the same point on the plane.

export interface Tilt {
  /** how far the plane leans back, in degrees */
  deg: number;
  /** CSS perspective distance, px */
  persp: number;
  /** area (screen) size */
  w: number;
  h: number;
  /** plane height: h / cos(deg) */
  planeH: number;
}

export const TILT_DEG = 15;
/** perspective distance as a multiple of the area's height, so the table has the same shape at every window size */
const PERSP_PER_H = 2.2;

export function makeTilt(size: { w: number; h: number }, deg = TILT_DEG): Tilt {
  const rad = (deg * Math.PI) / 180;
  return { deg, persp: Math.max(600, size.h * PERSP_PER_H), w: size.w, h: size.h, planeH: size.h / Math.cos(rad) };
}

/** Plane point → screen point. */
export function project(t: Tilt, x: number, y: number): { x: number; y: number } {
  const rad = (t.deg * Math.PI) / 180;
  const yr = y - t.planeH;
  const s = t.persp / (t.persp - yr * Math.sin(rad));
  return { x: t.w / 2 + (x - t.w / 2) * s, y: (t.h + yr * Math.cos(rad)) * s };
}

/** Screen point → plane point. */
export function unproject(t: Tilt, sx: number, sy: number): { x: number; y: number } {
  const rad = (t.deg * Math.PI) / 180;
  const yr = (t.persp * (sy - t.h)) / (t.persp * Math.cos(rad) + sy * Math.sin(rad));
  const s = t.persp / (t.persp - yr * Math.sin(rad));
  return { x: t.w / 2 + (sx - t.w / 2) / s, y: yr + t.planeH };
}

/** How much smaller things at plane height y are drawn than things at the near edge. */
export function depthScale(t: Tilt, y: number): number {
  const rad = (t.deg * Math.PI) / 180;
  return t.persp / (t.persp - (y - t.planeH) * Math.sin(rad));
}
