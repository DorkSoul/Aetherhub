// Pointer-driven card motion on the table. Nothing here goes through React state: the styles in fx.css read the
// custom properties set on the elements.
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { GameView, Rect } from '@aetherhub/shared';
import { attachLean } from '../../lib/lean';

/**
 * The card under the pointer leans towards it, and a light follows the pointer across its face: the card's box is
 * `[data-lift]` and the properties go on its inner `.tc3` element (see lib/lean.ts).
 */
export function useCardLean(area: HTMLElement | null, enabled: boolean) {
  useEffect(() => {
    if (!area || !enabled) return;
    return attachLean(area, '[data-lift]', { deg: 11, inner: (box) => box.querySelector<HTMLElement>(':scope > .tc3') });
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

// ------------------------------------------------------------------ things that happen in the game

/** A life change in flight over a seat's life total; changes that follow quickly add up in the same number. */
interface Floater {
  el: HTMLDivElement;
  sum: number;
  at: number;
}

function lifeFloater(box: HTMLElement, seat: number, delta: number, live: Map<number, Floater>) {
  const now = Date.now();
  const cur = live.get(seat);
  const sum = cur && now - cur.at < 700 && cur.el.isConnected ? cur.sum + delta : delta;
  if (cur) cur.el.remove();
  if (!sum) return live.delete(seat);
  const r = box.getBoundingClientRect();
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.textContent = (sum > 0 ? '+' : '−') + Math.abs(sum);
  Object.assign(el.style, {
    position: 'fixed',
    left: `${r.right - 6}px`,
    top: `${r.top + r.height / 2 - 18}px`,
    zIndex: '880',
    pointerEvents: 'none',
    font: '700 28px/1 var(--display)',
    color: sum > 0 ? '#8fe3a8' : '#ff8a78',
    textShadow: '0 2px 0 rgba(0,0,0,.75), 0 0 14px rgba(0,0,0,.8)',
    whiteSpace: 'nowrap',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(el);
  const a = el.animate(
    [
      { transform: 'translate(0, 6px) scale(.6)', opacity: 0 },
      { transform: 'translate(8px, -6px) scale(1.25)', opacity: 1, offset: 0.18 },
      { transform: 'translate(10px, -14px) scale(1)', opacity: 1, offset: 0.7 },
      { transform: 'translate(12px, -34px) scale(.95)', opacity: 0 },
    ],
    { duration: 1300, easing: 'ease-out', fill: 'both' },
  );
  a.onfinish = a.oncancel = () => {
    el.remove();
    if (live.get(seat)?.el === el) live.delete(seat);
  };
  live.set(seat, { el, sum, at: now });
}

/** The part of the play area the battlefields on screen cover together (the whole area when none is in view). */
function battlefieldsBox(area: HTMLElement): { left: number; top: number; width: number; height: number } {
  const a = area.getBoundingClientRect();
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  area.querySelectorAll('[data-bf]').forEach((bf) => {
    const q = bf.getBoundingClientRect();
    const x0 = Math.max(q.left, a.left), y0 = Math.max(q.top, a.top), x1 = Math.min(q.right, a.right), y1 = Math.min(q.bottom, a.bottom);
    if (x1 <= x0 || y1 <= y0) return;
    l = Math.min(l, x0);
    t = Math.min(t, y0);
    r = Math.max(r, x1);
    b = Math.max(b, y1);
  });
  return r > l && b > t ? { left: l, top: t, width: r - l, height: b - t } : { left: a.left, top: a.top, width: a.width, height: a.height };
}

/** A band over the middle of the battlefields naming whose turn has started. It never takes the pointer, and a newer
 *  band takes the place of one still showing at once (without unfolding again). */
function turnBanner(area: HTMLElement, title: string, sub: string, color: string, mine: boolean) {
  const old = document.querySelectorAll('.turnbanner');
  const replacing = old.length > 0;
  old.forEach((b) => b.remove());
  const r = battlefieldsBox(area);
  const el = document.createElement('div');
  el.className = 'turnbanner';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    left: `${r.left}px`,
    top: `${r.top + r.height / 2}px`,
    translate: '0 -50%',
    width: `${r.width}px`,
    zIndex: '890',
    pointerEvents: 'none',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '4px',
    padding: mine ? '16px 0 18px' : '10px 0 12px',
    color: '#f3f0ea',
    background: `linear-gradient(90deg, transparent 0%, rgba(9,10,13,.86) 24%, rgba(9,10,13,.86) 76%, transparent 100%)`,
    borderTop: '1px solid transparent',
    borderBottom: '1px solid transparent',
    borderImage: `linear-gradient(90deg, transparent 8%, ${color} 35%, ${color} 65%, transparent 92%) 1`,
    textShadow: '0 2px 10px rgba(0,0,0,.8)',
  } satisfies Partial<CSSStyleDeclaration>);
  const small = document.createElement('div');
  small.textContent = sub;
  Object.assign(small.style, { font: '600 11px/1 var(--font)', letterSpacing: '3px', textTransform: 'uppercase', color } satisfies Partial<CSSStyleDeclaration>);
  const big = document.createElement('div');
  big.textContent = title;
  Object.assign(big.style, { font: `600 ${mine ? 40 : 26}px/1.1 var(--display)`, maxWidth: '80%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } satisfies Partial<CSSStyleDeclaration>);
  el.append(small, big);
  document.body.appendChild(el);
  const total = mine ? 3200 : 2600;
  const a = el.animate(
    [
      replacing ? { opacity: 1, transform: 'scaleY(1)', letterSpacing: '0px' } : { opacity: 0, transform: 'scaleY(.2)', letterSpacing: '6px' },
      { opacity: 1, transform: 'scaleY(1)', letterSpacing: '0px', offset: 240 / total },
      { opacity: 1, transform: 'scaleY(1)', letterSpacing: '0.5px', offset: 1 - 450 / total },
      { opacity: 0, transform: 'scaleY(.6)', letterSpacing: '2px' },
    ],
    { duration: total, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' },
  );
  a.onfinish = a.oncancel = () => el.remove();
}

/**
 * Shows what just happened in the game, from one table update to the next: a life change floats up from the life total
 * (its box jolts and, on a loss, the battlefield flashes red), and a band names the player whose turn has started.
 * Nothing waits for these and nothing here takes input. `enabled` is false for reduced motion.
 */
export function useTableFx(v: GameView | null, root: RefObject<HTMLElement | null>, enabled: boolean, me: number | null) {
  const last = useRef<GameView | null>(null);
  const floaters = useRef(new Map<number, Floater>());
  useEffect(() => {
    const prev = last.current;
    last.current = v;
    const area = root.current;
    if (!enabled || !v || !prev || prev === v || prev.id !== v.id || !area || document.hidden) return;
    v.seats.forEach((s, i) => {
      const before = prev.seats[i];
      if (!before || before.life === s.life) return;
      const d = s.life - before.life;
      const box = area.querySelector<HTMLElement>(`[data-seat="${i}"] [data-life]`);
      if (!box) return;
      lifeFloater(box, i, d, floaters.current);
      box.animate(
        d < 0
          ? [{ transform: 'translateX(0) scale(1)' }, { transform: 'translateX(-4px) scale(1.1)' }, { transform: 'translateX(4px) scale(1.1)' }, { transform: 'translateX(-2px) scale(1.04)' }, { transform: 'translateX(0) scale(1)' }]
          : [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
        { duration: 340, easing: 'ease-out' },
      );
      if (d < 0)
        area.querySelector(`[data-seat="${i}"] [data-bf]`)?.animate([{ boxShadow: 'inset 0 0 0 0 rgba(255,70,60,0)' }, { boxShadow: 'inset 0 0 80px 8px rgba(255,70,60,.42)', offset: 0.22 }, { boxShadow: 'inset 0 0 0 0 rgba(255,70,60,0)' }], { duration: 560, easing: 'ease-out' });
    });
    if (v.stage !== 'ended' && (v.turn.active !== prev.turn.active || v.turn.n !== prev.turn.n)) {
      // turns can fly by (a fast AI): the band always names the turn that is on now
      const mine = v.turn.active === me;
      const p = v.seats[v.turn.active];
      if (p) turnBanner(area, mine ? 'Your turn' : `${p.name}’s turn`, `Turn ${v.turn.n}`, p.color, mine);
    }
  }, [v, enabled, me, root]);
  useEffect(
    () => () => {
      document.querySelectorAll('.turnbanner').forEach((b) => b.remove());
      for (const f of floaters.current.values()) f.el.remove();
    },
    [],
  );
}
