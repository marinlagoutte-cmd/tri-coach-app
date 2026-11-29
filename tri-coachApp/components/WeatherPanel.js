import React from 'react';
import dynamic from 'next/dynamic';

// La carte utilise Leaflet (accès direct à `window`) : chargement client-only,
// impossible/inutile de la faire passer par le rendu serveur Next.js.
const WeatherRadarMap = dynamic(() => import('./WeatherRadarMap'), {
  ssr: false,
  loading: () => <p className="text-xs text-ink-500 animate-pulse text-center py-8">Chargement de la carte…</p>,
});

// Une seule vue « Vent & pluie » : un horizon (24 h ou 2 h), un curseur, un calque, une légende.
export default function WeatherPanel() {
  return (
    <div className="space-y-3">
      <h2 className="text-[17px] text-ink-50">Vent &amp; pluie</h2>
      <WeatherRadarMap />
    </div>
  );
}
