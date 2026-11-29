// components/routes/RouteThumb.js — mini-tracé SVG d'un parcours (liste « Mes parcours »). Vélo = terrain, à pied = forêt.
import { useMemo } from 'react';
import { sportById } from '../../lib/routes/sports';

const SIZE = 64;
const PAD = 7;

export default function RouteThumb({ coordinates, sport }) {
  const d = useMemo(() => {
    if (!coordinates?.length) return null;
    const lat0 = coordinates.reduce((a, c) => a + c[1], 0) / coordinates.length;
    const k = Math.cos((lat0 * Math.PI) / 180);
    const xy = coordinates.map((c) => [c[0] * k, -c[1]]);
    const xs = xy.map((p) => p[0]); const ys = xy.map((p) => p[1]);
    const minX = Math.min(...xs); const minY = Math.min(...ys);
    const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1;
    const scale = (SIZE - 2 * PAD) / span;
    const offX = (SIZE - (Math.max(...xs) - minX) * scale) / 2;
    const offY = (SIZE - (Math.max(...ys) - minY) * scale) / 2;
    const step = Math.max(1, Math.floor(xy.length / 150));
    const pts = xy.filter((_, i) => i % step === 0 || i === xy.length - 1).map((p) => [offX + (p[0] - minX) * scale, offY + (p[1] - minY) * scale]);
    return { path: pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(''), start: pts[0] };
  }, [coordinates]);
  const tone = sportById(sport)?.kind === 'foot' ? 'text-foret dark:text-foret-light' : 'text-terrain dark:text-terrain-light';
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} className={`shrink-0 rounded-sm bg-ink-950 border border-ink-800 ${tone}`} aria-hidden="true">
      {d && (
        <>
          <path d={d.path} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={d.start[0]} cy={d.start[1]} r="3" fill="currentColor" />
        </>
      )}
    </svg>
  );
}
