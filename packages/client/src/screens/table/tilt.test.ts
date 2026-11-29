import { describe, expect, it } from 'vitest';
import { makeTilt, project, unproject } from './tilt';

describe('table tilt', () => {
  const t = makeTilt({ w: 1600, h: 850 });

  it('keeps the near edge in place and puts the far edge on the top of the area', () => {
    const near = project(t, 300, t.planeH);
    expect(near.x).toBeCloseTo(300, 6);
    expect(near.y).toBeCloseTo(850, 6);
    const far = project(t, 800, 0);
    expect(far.x).toBeCloseTo(800, 6);
    expect(far.y).toBeCloseTo(0, 6);
    // the far edge is narrower than the near one
    expect(project(t, 0, 0).x).toBeGreaterThan(40);
  });

  it('unproject undoes project', () => {
    for (const [x, y] of [
      [0, 0],
      [1600, 0],
      [123, 456],
      [800, t.planeH / 2],
      [1599, t.planeH],
      [-200, 300],
    ]) {
      const s = project(t, x, y);
      const p = unproject(t, s.x, s.y);
      expect(p.x).toBeCloseTo(x, 6);
      expect(p.y).toBeCloseTo(y, 6);
    }
  });
});
