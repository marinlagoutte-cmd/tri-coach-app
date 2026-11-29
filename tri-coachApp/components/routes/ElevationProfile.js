// components/routes/ElevationProfile.js — profil d'altitude (chart.js). Toucher ou glisser sur le graphe place un repère
// sur la carte (`onCursor([lon, lat])`) et affiche km, altitude et pente locale.
import { useEffect, useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Filler } from 'chart.js';
import { useChartTheme, baseChartOptions, cursorPlugin } from '../progress/kit';
import { resampleProfile, gradeAt } from '../../lib/routes/geometry';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler);

const fr = (v, d = 1) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

export default function ElevationProfile({ coordinates, demo, onCursor }) {
  const theme = useChartTheme();
  const profile = useMemo(() => resampleProfile(coordinates || [], 240), [coordinates]);
  const known = useMemo(() => profile.map((p) => p.ele).filter(Number.isFinite), [profile]);
  const [idx, setIdx] = useState(null);
  // Un nouveau tracé efface le repère précédent.
  useEffect(() => { setIdx(null); onCursor?.(null); }, [coordinates]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(() => {
    const o = baseChartOptions(theme, {
      onActiveIndex: (i) => { setIdx(i); onCursor?.(profile[i] ? [profile[i].lon, profile[i].lat] : null); },
    });
    o.scales.y.ticks.callback = (v) => `${v} m`;
    o.scales.y.grace = '8%';
    o.scales.x.title = { display: true, text: 'km', color: theme.faint, font: { size: 11, family: theme.font } };
    o.plugins.cursor = { index: idx, color: theme.text };
    return o;
  }, [theme, profile, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  if (known.length < 2) {
    return <p className="text-[13px] text-ink-400 leading-snug">Altitude indisponible pour ce tracé (segments en ligne droite ou fournisseur sans altitude).</p>;
  }
  const data = {
    labels: profile.map((p) => fr(p.distKm)),
    datasets: [{ data: profile.map((p) => p.ele), borderColor: theme.accent, backgroundColor: `${theme.accent}33`, fill: true, borderWidth: 2, pointRadius: 0, pointHoverRadius: 0, tension: 0.15, spanGaps: false }],
  };
  const at = idx != null ? profile[idx] : null;
  const grade = at ? gradeAt(profile, idx) : null;
  return (
    <div className="space-y-2">
      {demo && <p className="text-[12px] font-semibold text-terrain dark:text-terrain-light">Altitude de démonstration : synthétique, pas la vraie.</p>}
      <p className="min-h-[20px] text-[13px] text-ink-300 tabular-nums" aria-live="polite">
        {at
          ? <>km <b className="font-technor text-ink-50">{fr(at.distKm)}</b> · <b className="font-technor text-ink-50">{Number.isFinite(at.ele) ? `${Math.round(at.ele)} m` : '—'}</b>{grade != null ? <> · pente <b className="font-technor text-ink-50">{grade > 0 ? '+' : grade < 0 ? '−' : ''}{fr(Math.abs(grade))} %</b></> : null}</>
          : <>Point haut <b className="font-technor text-ink-50">{Math.round(Math.max(...known))} m</b> · point bas <b className="font-technor text-ink-50">{Math.round(Math.min(...known))} m</b>. Touche le profil pour repérer un point sur la carte.</>}
      </p>
      <div className="h-[150px]">
        <Line data={data} options={options} plugins={[cursorPlugin]} aria-label="Profil d'altitude du parcours" role="img" />
      </div>
    </div>
  );
}
