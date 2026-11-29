// components/weather/Legend.js — légende UNIQUE de la carte : intensité de la pluie (mm/h, de la
// bruine à la forte pluie) et lecture des flèches de vent.
import React from 'react';
import { RAIN_CLASSES, rainColor } from '../../lib/forecast';

// Intensité représentative de chaque classe, pour sa pastille de couleur (opaque, lisible sur carte et sur carte claire).
const SAMPLE_MMH = [0.3, 1.2, 4, 12];
const solid = (mmh) => {
  const [r, g, b] = rainColor(mmh);
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
};

export default function Legend() {
  return (
    <div className="space-y-2">
      <div>
        <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 mb-1">Pluie (mm/h)</p>
        <ul className="grid grid-cols-4 gap-1.5">
          {RAIN_CLASSES.map((c, i) => (
            <li key={c.label}>
              <span className="block h-2 rounded-sm" style={{ backgroundColor: solid(SAMPLE_MMH[i]) }} aria-hidden="true" />
              <span className="block text-[11px] font-bold text-ink-200 mt-1 leading-tight">{c.label}</span>
              <span className="block text-[10px] font-mono text-ink-400 leading-tight">{c.range}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="flex items-center gap-2 text-[11px] text-ink-400">
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <path d="M12 1.5 L19 15 L12 11 L5 15 Z" fill="#F5F1EA" stroke="#0B0C0D" strokeWidth="1.2" />
        </svg>
        <span>Flèche = vers où souffle le vent ; plus elle est grande, plus il est fort. Chiffre = km/h.</span>
      </p>
    </div>
  );
}
