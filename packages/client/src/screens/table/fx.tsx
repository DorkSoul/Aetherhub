// Pointer-driven card motion for the 3D table. Nothing here goes through React state: the styles in fx.css read the
// custom properties set on the elements.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { Rect } from '@aetherhub/shared';

const LEAN_DEG = 11;

/**
 * The card under the pointer leans towards it, and a light follows the pointer across its face. One listener on the
 * play area finds the card (`[data-lift]`) and sets `--rx`, `--ry`, `--gx` and `--gy` on its inner `.tc3` element.
 */
export function useCardLean(area: HTMLElement | null, enabled: boolean) {
  useEffect(() => {
    if (!area || !enabled) return;
    let cur: HTMLElement | null = null;
    let raf = 0;
    let last: PointerEvent | null = null;
    const clear = () => {
      if (!cur) return;
      for (const k of ['--rx', '--ry', '--gx', '--gy']) cur.style.removeProperty(k);
      cur = null;
    };
    const apply = () => {
      raf = 0;
      const e = last;
      if (!e || e.pointerType === 'touch') return clear();
      const box = (e.target as HTMLElement | null)?.closest?.('[data-lift]') as HTMLElement | null;
      const inner = box?.querySelector<HTMLElement>(':scope > .tc3') ?? null;
      if (inner !== cur) clear();
      if (!box || !inner) return;
      cur = inner;
      const r = box.getBoundingClientRect();
      // pointer offset from the middle of the card, -1 … 1 across its drawn footprint
      let nx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width / 2)));
      let ny = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height / 2)));
      // a turned card (tapped, upside down) leans about its own axes
      const rot = (Number(box.dataset.rot || 0) * Math.PI) / 180;
      if (rot) [nx, ny] = [nx * Math.cos(rot) + ny * Math.sin(rot), -nx * Math.sin(rot) + ny * Math.cos(rot)];
      inner.style.setProperty('--ry', `${(nx * LEAN_DEG).toFixed(2)}deg`);
      inner.style.setProperty('--rx', `${(-ny * LEAN_DEG).toFixed(2)}deg`);
      inner.style.setProperty('--gx', `${((nx + 1) * 50).toFixed(1)}%`);
      inner.style.setProperty('--gy', `${((ny + 1) * 50).toFixed(1)}%`);
    };
    const move = (e: PointerEvent) => {
      last = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const leave = () => {
      last = null;
      clear();
    };
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerleave', leave);
    return () => {
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerleave', leave);
      cancelAnimationFrame(raf);
      clear();
    };
  }, [area, enabled]);
}

/**
 * The card being dragged, drawn at `r` (table coordinates). With `spring` it trails the pointer slightly and swings
 * with its speed, like a card held by one corner; without it the card sits exactly at `r`.
 */
export function DragGhost({ r, rot, spring, children }: { r: Rect; rot: number; spring: boolean; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const goal = useRef({ x: r.x, y: r.y, rot });
  goal.current = { x: r.x, y: r.y, rot };
  const at = useRef({ x: r.x, y: r.y, swing: 0, pitch: 0 });
  useLayoutEffect(() => {
    if (spring || !el.current) return;
    el.current.style.transform = `translate(${r.x}px, ${r.y}px)${rot ? ` rotate(${rot}deg)` : ''}`;
  });
  useEffect(() => {
    if (!spring) return;
    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = Math.max(0.001, Math.min(0.032, (t - last) / 1000));
      last = t;
      const a = at.current;
      const g = goal.current;
      const k = 1 - Math.exp(-dt * 30);
      const nx = a.x + (g.x - a.x) * k;
      const ny = a.y + (g.y - a.y) * k;
      const ease = 1 - Math.exp(-dt * 12);
      a.swing += (Math.max(-18, Math.min(18, ((nx - a.x) / dt) * 0.02)) - a.swing) * ease;
      a.pitch += (Math.max(-14, Math.min(14, ((ny - a.y) / dt) * -0.016)) - a.pitch) * ease;
      a.x = nx;
      a.y = ny;
      if (el.current) el.current.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px) perspective(700px) rotateX(${a.pitch.toFixed(2)}deg) rotate(${(g.rot + a.swing).toFixed(2)}deg) scale(1.06)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spring]);
  return (
    <div ref={el} className="dragghost" style={{ position: 'absolute', left: 0, top: 0, width: r.w, height: r.h, zIndex: 650, pointerEvents: 'none', borderRadius: 6, boxShadow: spring ? '0 2px 0 rgba(0,0,0,.7), 0 26px 30px rgba(0,0,0,.5), 0 44px 60px rgba(0,0,0,.35)' : '0 14px 30px rgba(0,0,0,.6)', transition: 'width .08s, height .08s', willChange: 'transform' }}>
      {children}
    </div>
  );
}
