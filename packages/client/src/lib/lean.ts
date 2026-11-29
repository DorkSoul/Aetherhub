// Things that lean towards the pointer. One listener on a root element finds the box under the pointer and sets four
// custom properties on it (or on an inner element): `--rx` / `--ry` (degrees to turn about the horizontal / vertical
// axis) and `--gx` / `--gy` (where the pointer is across the box, 0% … 100%). The styles decide what to do with them.

export interface LeanOptions {
  /** the most a box turns, at its edge */
  deg: number;
  /** the element that receives the properties (default: the box itself) */
  inner?: (box: HTMLElement) => HTMLElement | null;
}

const PROPS = ['--rx', '--ry', '--gx', '--gy'];
/** the system's reduced-motion setting: nothing leans */
const reduced = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

/** Starts following the pointer over every `selector` box inside `root`; returns the function that stops it. */
export function attachLean(root: HTMLElement | Document, selector: string, opts: LeanOptions): () => void {
  let cur: HTMLElement | null = null;
  let raf = 0;
  let last: PointerEvent | null = null;
  const clear = () => {
    if (!cur) return;
    for (const k of PROPS) cur.style.removeProperty(k);
    cur = null;
  };
  const apply = () => {
    raf = 0;
    const e = last;
    if (!e || e.pointerType === 'touch' || document.documentElement.classList.contains('reduce-motion') || reduced.matches) return clear();
    const box = (e.target as HTMLElement | null)?.closest?.(selector) as HTMLElement | null;
    const inner = box ? (opts.inner ? opts.inner(box) : box) : null;
    if (inner !== cur) clear();
    if (!box || !inner) return;
    cur = inner;
    const r = box.getBoundingClientRect();
    // pointer offset from the middle of the box, -1 … 1 across its drawn footprint
    let nx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width / 2)));
    let ny = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height / 2)));
    // a box that is itself turned (`data-rot`, degrees) leans about its own axes
    const rot = (Number(box.dataset.rot || 0) * Math.PI) / 180;
    if (rot) [nx, ny] = [nx * Math.cos(rot) + ny * Math.sin(rot), -nx * Math.sin(rot) + ny * Math.cos(rot)];
    inner.style.setProperty('--ry', `${(nx * opts.deg).toFixed(2)}deg`);
    inner.style.setProperty('--rx', `${(-ny * opts.deg).toFixed(2)}deg`);
    inner.style.setProperty('--gx', `${((nx + 1) * 50).toFixed(1)}%`);
    inner.style.setProperty('--gy', `${((ny + 1) * 50).toFixed(1)}%`);
  };
  const move = (e: Event) => {
    last = e as PointerEvent;
    if (!raf) raf = requestAnimationFrame(apply);
  };
  const leave = () => {
    last = null;
    clear();
  };
  root.addEventListener('pointermove', move, { passive: true });
  root.addEventListener('pointerleave', leave);
  return () => {
    root.removeEventListener('pointermove', move);
    root.removeEventListener('pointerleave', leave);
    cancelAnimationFrame(raf);
    clear();
  };
}
