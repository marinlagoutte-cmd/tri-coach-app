// components/weather/ForecastChart.js — graphique combiné compact : barres de pluie (mm/h, échelle
// à gauche) + courbe du vent et pointillés des rafales (km/h, échelle à droite). Le curseur vertical
// suit celui de la carte ; toucher ou glisser sur le graphique déplace ce curseur.
// Les couleurs de texte passent par les classes du thème (text-ink-*, text-sky-*, text-volt-*) pour
// rester lisibles en clair comme en sombre.
import React from 'react';
import { rainColor, chartScales, axisTicks, fmtNum } from '../../lib/forecast';

const W = 360;
const H = 124;
const PAD = { l: 30, r: 30, t: 14, b: 20 };
const PLOT_W = W - PAD.l - PAD.r;
const PLOT_H = H - PAD.t - PAD.b;

// Barres opaques : on remonte les très faibles intensités sur la teinte « faible » pour qu'elles se voient.
const barColor = (rate) => {
  const [r, g, b] = rainColor(Math.max(rate, 0.5));
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
};

export default function ForecastChart({ steps, mode, index, onIndexChange, ariaLabel }) {
  if (!steps?.length) return null;
  const n = steps.length;
  const { rainMax, windMax } = chartScales(steps);
  const cw = PLOT_W / n;
  const xAt = (i) => PAD.l + cw * (i + 0.5);
  const yWind = (v) => PAD.t + PLOT_H - (Math.min(v, windMax) / windMax) * PLOT_H;
  const line = (key) => steps.map((s, i) => (s[key] != null ? `${xAt(i).toFixed(1)},${yWind(s[key]).toFixed(1)}` : null)).filter(Boolean).join(' ');
  const ticks = axisTicks(steps, mode);
  const cur = Math.min(n - 1, Math.max(0, index));

  const pick = (e) => {
    if (!onIndexChange) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W; // x en unités du viewBox
    onIndexChange(Math.min(n - 1, Math.max(0, Math.floor((x - PAD.l) / cw))));
  };

  return (
    <div
      className="relative select-none"
      style={{ touchAction: 'pan-y' }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); pick(e); }}
      onPointerMove={(e) => { if (e.buttons || e.pointerType === 'touch') pick(e); }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="w-full h-auto block">
        {/* Graduations horizontales (0, milieu, max) */}
        {[0, 0.5, 1].map((k) => (
          <line key={k} x1={PAD.l} x2={W - PAD.r} y1={PAD.t + PLOT_H * (1 - k)} y2={PAD.t + PLOT_H * (1 - k)} stroke="rgb(var(--ink-700))" strokeWidth="1" strokeDasharray={k === 0 ? undefined : '2 3'} />
        ))}
        {/* Échelles : pluie à gauche, vent à droite */}
        <g className="text-sky-400" fill="currentColor" fontSize="9" fontWeight="700">
          <text x={PAD.l - 4} y={PAD.t + 3} textAnchor="end">{fmtNum(rainMax)}</text>
          <text x={PAD.l - 4} y={PAD.t + PLOT_H + 3} textAnchor="end">0</text>
          <text x={PAD.l - 4} y={PAD.t - 5} textAnchor="end" fontSize="8">mm/h</text>
        </g>
        <g className="text-volt-500" fill="currentColor" fontSize="9" fontWeight="700">
          <text x={W - PAD.r + 4} y={PAD.t + 3}>{windMax}</text>
          <text x={W - PAD.r + 4} y={PAD.t + PLOT_H + 3}>0</text>
          <text x={W - PAD.r + 4} y={PAD.t - 5} fontSize="8">km/h</text>
        </g>

        {/* Pluie : une barre par étape */}
        {steps.map((s, i) => {
          if (!(s.rate >= 0.1)) return null;
          const h = Math.max(2, (Math.min(s.rate, rainMax) / rainMax) * PLOT_H);
          return <rect key={s.t} x={PAD.l + cw * i + 1} y={PAD.t + PLOT_H - h} width={Math.max(1, cw - 2)} height={h} rx="1" fill={barColor(s.rate)} />;
        })}

        {/* Vent (trait plein) et rafales (pointillés) */}
        <g className="text-volt-500" fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
          <polyline points={line('gust')} strokeWidth="1.5" strokeDasharray="3 3" opacity="0.65" />
          <polyline points={line('wind')} strokeWidth="2.25" />
        </g>

        {/* Axe des temps */}
        <g className="text-ink-400" fill="currentColor" fontSize="9" fontWeight="600">
          {ticks.map((t) => (
            <text key={t.index} x={xAt(t.index)} y={H - 5} textAnchor="middle">{t.label}</text>
          ))}
        </g>

        {/* Curseur synchronisé avec la carte */}
        <line x1={xAt(cur)} x2={xAt(cur)} y1={PAD.t} y2={PAD.t + PLOT_H} stroke="rgb(var(--ink-50))" strokeWidth="1.5" />
        {steps[cur].wind != null && <circle cx={xAt(cur)} cy={yWind(steps[cur].wind)} r="3.5" fill="rgb(var(--ink-50))" />}
      </svg>
    </div>
  );
}
