// Animates cards that change zone without being dragged (auto-draw on the turn pass, "To graveyard"
// from a menu, mills, another player's actions …). Each view update is diffed by card id; a moved
// card flies from where it was to where it landed. Piles (library, graveyard, exile, command) are single
// widgets, so a card shrinks into or grows out of its pile.
import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { GameView } from '@aetherhub/shared';
import { SEAT_ZONES } from '@aetherhub/shared';
import { CARD_BACK, imgUrl } from '../../lib/base';

const DURATION = 440;
const STAGGER = 70;
const MAX_FLIGHTS = 10;
/** Zones that draw each card on the table (everything else is a pile widget). */
const RENDERED = new Set(['hand', 'battlefield']);
const PILES = new Set(['library', 'graveyard', 'exile', 'command', 'sideboard']);

interface Loc {
  seat: number;
  zone: string;
}
interface Snapshot {
  gameId: string;
  locs: Map<string, Loc>;
  cards: Map<string, DOMRect>;
  piles: Map<string, DOMRect>;
  at: number;
}

/** Cards the user just dragged themselves: they already landed where they were dropped. */
const dragged = new Map<string, number>();
export function markDragged(ids: string[]) {
  const until = Date.now() + 3000;
  for (const id of ids) dragged.set(id, until);
}
/** A drop that was refused: the card should now fly back instead of being treated as already placed. */
export function unmarkDragged(ids: string[]) {
  for (const id of ids) dragged.delete(id);
}

function locsOf(v: GameView): Map<string, Loc> {
  const m = new Map<string, Loc>();
  v.seats.forEach((s, seat) => {
    for (const z of SEAT_ZONES) for (const iid of s.zones[z] || []) m.set(iid, { seat, zone: z });
  });
  return m;
}

function measure(root: HTMLElement): { cards: Map<string, DOMRect>; piles: Map<string, DOMRect> } {
  const cards = new Map<string, DOMRect>();
  root.querySelectorAll<HTMLElement>('[data-iid]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0) cards.set(el.dataset.iid!, r);
  });
  const piles = new Map<string, DOMRect>();
  root.querySelectorAll<HTMLElement>('[data-seat]').forEach((seatEl) => {
    seatEl.querySelectorAll<HTMLElement>('[data-pile]').forEach((p) => {
      const r = p.getBoundingClientRect();
      if (r.width > 0) piles.set(`${seatEl.dataset.seat}:${p.dataset.pile}`, r);
    });
  });
  return { cards, piles };
}

/** A card-shaped box inside a (wide) pile widget, at its thumbnail end. */
function cardBoxIn(r: DOMRect): { x: number; y: number; w: number; h: number } {
  if (r.width / r.height < 0.9) return { x: r.left, y: r.top, w: r.width, h: r.height };
  const h = r.height * 0.9;
  const w = (h * 63) / 88;
  return { x: r.left + 6, y: r.top + (r.height - h) / 2, w, h };
}

function imageFor(v: GameView, prev: GameView | null, iid: string): string {
  for (const view of [v, prev]) {
    const c = view?.cards[iid];
    const def = c && !c.hidden && !c.faceDown ? view!.defs[c.def] : undefined;
    const ref = def?.img[c!.face] ?? def?.img[0];
    if (ref) return imgUrl(ref) || CARD_BACK;
  }
  const owner = v.cards[iid]?.owner ?? prev?.cards[iid]?.owner;
  const sleeve = owner != null ? v.seats[owner]?.sleeve : null;
  return sleeve ? imgUrl(sleeve) || CARD_BACK : CARD_BACK;
}

/** Flights in the air right now, over every table update: beyond the cap new ones are skipped (the cards just appear). */
let airborne = 0;
const MAX_AIRBORNE = 24;

type Box = { x: number; y: number; w: number; h: number };

/** A short ring that spreads from where a card lands or leaves. */
function ring(at: Box, color: string, delay = 0) {
  const r = document.createElement('div');
  r.setAttribute('aria-hidden', 'true');
  Object.assign(r.style, {
    position: 'fixed',
    left: `${at.x}px`,
    top: `${at.y}px`,
    width: `${at.w}px`,
    height: `${at.h}px`,
    zIndex: '899',
    pointerEvents: 'none',
    borderRadius: `${Math.max(3, at.w * 0.07)}px`,
    boxShadow: `0 0 0 2px ${color}, 0 0 18px 2px ${color}`,
    opacity: '0',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(r);
  const a = r.animate(
    [
      { transform: 'scale(.96)', opacity: 0.85 },
      { transform: 'scale(1.32)', opacity: 0 },
    ],
    { duration: 420, delay, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' },
  );
  a.onfinish = a.oncancel = () => r.remove();
}

/** The card settles with a small bounce where it landed. */
function settle(el: Element | null | undefined) {
  const inner = el?.querySelector(':scope > .tc3') ?? el;
  inner?.animate([{ transform: 'scale(1.1)' }, { transform: 'scale(.985)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
}

/** A pile widget nudges when a card goes into it or comes out of it. */
function bumpPile(root: HTMLElement, seat: number, zone: string, delay: number) {
  root.querySelector(`[data-seat="${seat}"] [data-pile="${zone}"]`)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' }], { duration: 240, delay, easing: 'ease-out' });
}

interface FlyOpts {
  delay: number;
  rotateTo: number;
  intoPile: boolean;
  /** shown first, turning over to `img` on the way (a card drawn or played from a hidden zone) */
  backImg?: string;
  /** colour of the ring where it lands; none when omitted */
  landRing?: string;
  onLand?: () => void;
}

function face(img: string, radius: string, back: boolean): HTMLDivElement {
  const f = document.createElement('div');
  Object.assign(f.style, {
    position: 'absolute',
    inset: '0',
    borderRadius: radius,
    backgroundImage: `url("${img}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundColor: '#15130f',
    backfaceVisibility: 'hidden',
    transform: back ? 'rotateY(180deg)' : 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  return f;
}

/** Flies a copy of the card from `src` to `dst` along an arc: it comes up off the table, leans into the turn, and lands. */
function fly(src: Box, dst: Box, img: string, o: FlyOpts) {
  const radius = `${Math.max(3, dst.w * 0.05)}px`;
  const g = document.createElement('div');
  g.setAttribute('aria-hidden', 'true');
  Object.assign(g.style, {
    position: 'fixed',
    left: `${dst.x}px`,
    top: `${dst.y}px`,
    width: `${dst.w}px`,
    height: `${dst.h}px`,
    zIndex: '900',
    pointerEvents: 'none',
    borderRadius: radius,
    transformOrigin: 'center',
    opacity: '0',
  } satisfies Partial<CSSStyleDeclaration>);
  // the card body turns inside the moving box, so the turn-over is independent of the path
  const body = document.createElement('div');
  Object.assign(body.style, { position: 'absolute', inset: '0', borderRadius: radius, transformStyle: 'preserve-3d' } satisfies Partial<CSSStyleDeclaration>);
  body.appendChild(face(img, radius, false));
  if (o.backImg) body.appendChild(face(o.backImg, radius, true));
  g.appendChild(body);
  document.body.appendChild(g);
  airborne++;

  const dx = src.x + src.w / 2 - (dst.x + dst.w / 2);
  const dy = src.y + src.h / 2 - (dst.y + dst.h / 2);
  const dist = Math.hypot(dx, dy);
  const s = src.w / dst.w;
  // Between two small pile widgets the card would be a speck: let it grow to a readable size mid-flight.
  const mid = Math.max(1 + (s - 1) * 0.4, Math.min(2.4, 70 / dst.w)) * 1.12;
  const arc = Math.min(90, 24 + dist * 0.12);
  const lean = Math.max(-14, Math.min(14, -dx * 0.03));
  const duration = DURATION + Math.min(240, dist * 0.22);
  const low = '0 3px 6px rgba(0,0,0,.5)';
  const high = '0 34px 44px rgba(0,0,0,.5)';
  const a = g.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(0deg)`, opacity: 1, boxShadow: low, easing: 'cubic-bezier(.3,0,.5,1)' },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - arc}px) scale(${mid}) rotate(${lean}deg)`, opacity: 1, boxShadow: high, offset: 0.5, easing: 'cubic-bezier(.4,0,.3,1)' },
      { transform: `translate(0, 0) scale(1) rotate(${o.rotateTo}deg)`, opacity: o.intoPile ? 0.3 : 1, boxShadow: low },
    ],
    { duration, delay: o.delay, fill: 'both' },
  );
  if (o.backImg) body.animate([{ transform: 'perspective(900px) rotateY(180deg)' }, { transform: 'perspective(900px) rotateY(180deg)', offset: 0.15 }, { transform: 'perspective(900px) rotateY(0deg)', offset: 0.7 }, { transform: 'perspective(900px) rotateY(0deg)' }], { duration, delay: o.delay, fill: 'both', easing: 'ease-in-out' });
  const done = () => {
    if (!g.isConnected) return;
    g.remove();
    airborne--;
    if (o.landRing) ring(dst, o.landRing);
    o.onLand?.();
  };
  a.onfinish = done;
  a.oncancel = done;
  return duration + o.delay;
}

/**
 * Call from the table component. Diffs each new view against the last and flies moved cards.
 * `enabled` is false for reduced motion.
 */
export function useCardFlights(v: GameView | null, root: RefObject<HTMLElement | null>, enabled: boolean) {
  const last = useRef<{ snap: Snapshot; view: GameView } | null>(null);

  // Keep a fresh picture of where everything is (throttled), so the next update knows where cards came from.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !v) return;
    const prev = last.current;
    const now = Date.now();
    const viewChanged = !prev || prev.view !== v;
    if (viewChanged && prev && enabled && prev.snap.gameId === v.id && !document.hidden) animate(prev, v, el);
    if (viewChanged || now - (prev?.snap.at ?? 0) > 120) {
      const { cards, piles } = measure(el);
      last.current = { view: v, snap: { gameId: v.id, locs: viewChanged || !prev ? locsOf(v) : prev.snap.locs, cards, piles, at: now } };
    }
  });
}

function animate(prev: { snap: Snapshot; view: GameView }, v: GameView, root: HTMLElement) {
  const next = locsOf(v);
  const old = prev.snap.locs;
  const now = Date.now();
  const moves: { iid: string; from: Loc; to: Loc; fromIid?: string; pop?: boolean }[] = [];
  // face-down placeholders for an opponent's hand: one disappears when they play a card from it
  const gone = [...old].filter(([iid, l]) => l.zone === 'hand' && /^H\d+:/.test(iid) && !next.has(iid));
  for (const [iid, to] of next) {
    const from = old.get(iid);
    if ((dragged.get(iid) ?? 0) > now) continue;
    if (from) {
      if (from.seat === to.seat && from.zone === to.zone) continue;
      moves.push({ iid, from, to });
    } else if (to.zone === 'hand' && old.size) {
      // Library cards get new ids when shuffled (e.g. a mulligan), so a fresh card in hand came from the library.
      moves.push({ iid, from: { seat: to.seat, zone: 'library' }, to });
    } else if (to.zone === 'battlefield' && old.size) {
      // a card that appears on the table: it came out of the opponent's hand if one of their face-down cards just went missing, otherwise it is new (a token)
      const k = gone.findIndex(([id]) => id.startsWith(`H${to.seat}:`));
      if (k >= 0) {
        const [fromIid, fromLoc] = gone.splice(k, 1)[0];
        moves.push({ iid, from: fromLoc, to, fromIid });
      } else moves.push({ iid, from: { seat: to.seat, zone: 'battlefield' }, to, pop: true });
    }
  }
  // Hand cards shuffled away (mulligan) vanish under new ids: send them to their owner's library.
  for (const [iid, from] of old) {
    if (next.has(iid) || from.zone !== 'hand' || (dragged.get(iid) ?? 0) > now) continue;
    if ((v.seats[from.seat]?.zones.library.length ?? 0) > (prev.view.seats[from.seat]?.zones.library.length ?? 0)) moves.push({ iid, from, to: { seat: from.seat, zone: 'library' } });
  }
  for (const [id, until] of dragged) if (until < now) dragged.delete(id);
  if (!moves.length) return;

  const cur = measure(root);
  let n = 0;
  for (const m of moves) {
    if (n >= MAX_FLIGHTS) break;
    const fromRect = RENDERED.has(m.from.zone) ? prev.snap.cards.get(m.fromIid ?? m.iid) : PILES.has(m.from.zone) ? prev.snap.piles.get(`${m.from.seat}:${m.from.zone}`) ?? cur.piles.get(`${m.from.seat}:${m.from.zone}`) : undefined;
    const toEl = RENDERED.has(m.to.zone) ? root.querySelector<HTMLElement>(`[data-iid="${CSS.escape(m.iid)}"]`) : null;
    const toRect = toEl ? toEl.getBoundingClientRect() : PILES.has(m.to.zone) ? cur.piles.get(`${m.to.seat}:${m.to.zone}`) : undefined;
    if ((!fromRect && !m.pop) || !toRect || !toRect.width) continue;
    // a new card (token) grows out of its own spot
    const src = m.pop ? { x: toRect.left + toRect.width * 0.25, y: toRect.top + toRect.height * 0.25, w: toRect.width * 0.5, h: toRect.height * 0.5 } : RENDERED.has(m.from.zone) ? { x: fromRect!.left, y: fromRect!.top, w: fromRect!.width, h: fromRect!.height } : cardBoxIn(fromRect!);
    let dst = toEl ? { x: toRect.left, y: toRect.top, w: toRect.width, h: toRect.height } : cardBoxIn(toRect);
    // A tapped card's box is its rotated footprint: fly an upright card there and turn it on landing.
    const tapped = m.to.zone === 'battlefield' && !!v.cards[m.iid]?.tapped;
    if (tapped) dst = { x: dst.x + (dst.w - dst.h) / 2, y: dst.y + (dst.h - dst.w) / 2, w: dst.h, h: dst.w };
    if (src.w < 4 || dst.w < 4) continue;
    if (airborne >= MAX_AIRBORNE) break;
    const delay = n * STAGGER;
    const img = imageFor(v, prev.view, m.iid);
    // a card that was face down where it came from (a library, another player's hand) turns over on the way
    const owner = v.cards[m.iid]?.owner ?? prev.view.cards[m.iid]?.owner;
    const sleeve = owner != null ? v.seats[owner]?.sleeve : null;
    const back = sleeve ? imgUrl(sleeve) || CARD_BACK : CARD_BACK;
    const wasHidden = m.from.zone === 'library' || !!m.fromIid || !!prev.view.cards[m.iid]?.hidden;
    const backImg = !m.pop && wasHidden && img !== back ? back : undefined;
    const onBf = m.to.zone === 'battlefield';
    const total = fly(src, dst, img, {
      delay,
      rotateTo: tapped ? 90 : 0,
      intoPile: !toEl,
      backImg,
      landRing: m.pop ? 'rgba(255,236,170,.75)' : onBf ? 'rgba(255,255,255,.5)' : m.to.zone === 'graveyard' ? 'rgba(240,110,90,.6)' : m.to.zone === 'exile' ? 'rgba(190,220,255,.7)' : undefined,
      onLand: () => (toEl ? settle(toEl) : undefined),
    });
    // Hide the real card until the flying copy lands on it.
    toEl?.animate([{ opacity: 0 }, { opacity: 0 }], { duration: total, fill: 'none' });
    if (PILES.has(m.from.zone)) bumpPile(root, m.from.seat, m.from.zone, delay);
    // a card leaving the battlefield leaves a mark where it lay: red when it dies, pale when it is exiled
    if (m.from.zone === 'battlefield' && !onBf && (m.to.zone === 'graveyard' || m.to.zone === 'exile')) ring(src, m.to.zone === 'graveyard' ? 'rgba(240,110,90,.7)' : 'rgba(190,220,255,.8)', delay);
    if (!toEl) bumpPile(root, m.to.seat, m.to.zone, total - 60);
    n++;
  }
}
