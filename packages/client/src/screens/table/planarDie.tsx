import { useEffect, useState } from 'react';
import { create } from 'zustand';

export type PlanarFace = 'chaos' | 'planeswalk' | 'blank';

/** The planar die roll being shown: `seq` changes with every roll, so the same face twice in a row still plays. */
export const usePlanarDie = create<{ roll: { face: PlanarFace; by: string; seq: number } | null }>(() => ({ roll: null }));

let seq = 0;
export function showPlanarDie(face: PlanarFace, by: string) {
  usePlanarDie.setState({ roll: { face, by, seq: ++seq } });
}

const LABEL: Record<PlanarFace, string> = { chaos: 'Chaos', planeswalk: 'Planeswalk', blank: 'Blank' };
const TUMBLE = ['blank', 'chaos', 'blank', 'planeswalk', 'blank', 'blank'] as const;

function Glyph({ face, size }: { face: PlanarFace; size: number }) {
  if (face === 'blank') return null;
  if (face === 'chaos')
    // a swirl: chaos ensues
    return (
      <svg viewBox="0 0 48 48" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
        <path d="M24 24c0-3 4-3 4 0s-3 7-8 7-9-5-9-10 6-13 13-13 15 6 15 15-8 17-17 17" />
      </svg>
    );
  // a rising spire with two wings: planeswalk
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} fill="currentColor">
      <path d="M24 3l4 26h-8z" />
      <path d="M20 24c-6 0-11 4-14 10 5-2 9-2 14 0zM28 24c6 0 11 4 14 10-5-2-9-2-14 0z" />
      <path d="M20 31h8l-4 14z" />
    </svg>
  );
}

/** A planar die tumbling onto the table and landing on its face, with who rolled it. */
export function PlanarDieFx() {
  const roll = usePlanarDie((s) => s.roll);
  const [step, setStep] = useState(0);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    if (!roll) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setLanded(!!still);
    setStep(0);
    let i = 0;
    const spin = still ? undefined : setInterval(() => setStep(++i), 85);
    const land = setTimeout(() => {
      if (spin) clearInterval(spin);
      setLanded(true);
    }, still ? 0 : 850);
    const done = setTimeout(() => usePlanarDie.setState((s) => (s.roll?.seq === roll.seq ? { roll: null } : s)), still ? 2200 : 2900);
    return () => {
      if (spin) clearInterval(spin);
      clearTimeout(land);
      clearTimeout(done);
    };
  }, [roll]);
  if (!roll) return null;
  const face = landed ? roll.face : TUMBLE[step % TUMBLE.length];
  const hot = landed && roll.face !== 'blank';
  return (
    <div key={roll.seq} className="planar-die-fx" style={{ position: 'fixed', inset: 0, zIndex: 960, pointerEvents: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ position: 'relative', width: 116, height: 116 }}>
      <div
        className={landed ? 'planar-die landed' : 'planar-die'}
        style={{
          width: 116,
          height: 116,
          borderRadius: 22,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: roll.face === 'chaos' ? '#ffb347' : '#cfe3ff',
          background: 'linear-gradient(145deg, #3a3f4b, #191c23)',
          border: `2px solid ${hot ? (roll.face === 'chaos' ? '#ffb347' : '#8fc1ff') : '#5a606c'}`,
          boxShadow: hot ? `0 0 38px ${roll.face === 'chaos' ? 'rgba(255,170,60,.55)' : 'rgba(120,180,255,.55)'}, 0 16px 34px rgba(0,0,0,.6)` : '0 16px 34px rgba(0,0,0,.6)',
        }}
      >
        <Glyph face={face} size={70} />
      </div>
      {landed && (
        <div className="planar-die-label" style={{ position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: 14, whiteSpace: 'nowrap', background: 'rgba(15,17,22,.88)', border: '1px solid var(--line4)', borderRadius: 10, padding: '7px 16px', textAlign: 'center' }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: hot ? (roll.face === 'chaos' ? '#ffb347' : '#8fc1ff') : 'var(--tx2)' }}>{LABEL[roll.face]}</div>
          <div style={{ fontSize: 12, color: 'var(--mu)' }}>{roll.by} rolled the planar die</div>
        </div>
      )}
      </div>
    </div>
  );
}
