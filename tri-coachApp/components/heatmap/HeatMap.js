// components/heatmap/HeatMap.js — carte Leaflet de la carte de chaleur personnelle : fond au choix, couche publique
// facultative (Waymarked Trails), puis la couche de chaleur (lib/heatmap/layer.js) par-dessus.
// Chargée en dynamic(ssr:false) par PersonalHeatmap : accès direct à window/DOM Leaflet.
import { useEffect, useRef, useState } from 'react';
import { createHeatLayer } from '../../lib/heatmap/layer';
import { mercator } from '../../lib/heatmap/grid';

const latLngs = (rec) => {
  const cuts = [0, ...(rec.cuts || []), rec.pts.length / 2];
  const lines = [];
  for (let s = 0; s + 1 < cuts.length; s++) {
    const line = [];
    for (let i = cuts[s]; i < cuts[s + 1]; i++) line.push([rec.pts[2 * i] / 1e6, rec.pts[2 * i + 1] / 1e6]);
    lines.push(line);
  }
  return lines;
};

/**
 * @param {object} p
 * @param {Array} p.tracks activités visibles (sorties de toTrack)
 * @param {Uint32Array} p.lut palette (buildLut)
 * @param {number} p.gain intensité
 * @param {object} p.basemap entrée de BASEMAPS
 * @param {object|null} p.overlay entrée de OVERLAYS
 * @param {{south,west,north,east}|null} p.bounds cadrage à appliquer quand fitKey change
 * @param {{lat,lon}|null} p.marker point touché (cercle de la zone de tolérance)
 * @param {object|null} p.highlight activité à surligner (enregistrement stocké)
 * @param {string} p.accent couleur du marqueur et du surlignage
 * @param {(tap:{lat,lon,ux,uy,z})=>void} p.onTap
 */
export default function HeatMap({ tracks, lut, gain, basemap, overlay, bounds, fitKey, marker, highlight, accent, tolPx = 22, onTap, className = '' }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const LRef = useRef(null);
  const heatRef = useRef(null);
  const baseRef = useRef(null);
  const overRef = useRef(null);
  const markRef = useRef(null);
  const hiRef = useRef(null);
  const [ready, setReady] = useState(false);
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !elRef.current || mapRef.current) return;
      LRef.current = L;
      const map = L.map(elRef.current, { center: [46.6, 2.3], zoom: 5, maxZoom: 19, zoomControl: true, attributionControl: true });
      heatRef.current = createHeatLayer(L).addTo(map);
      map.on('click', (e) => {
        const { lat, lng } = e.latlng;
        const [ux, uy] = mercator(lat, lng);
        onTapRef.current?.({ lat, lon: lng, ux, uy, z: Math.round(map.getZoom()) });
      });
      mapRef.current = map;
      setReady(true);
    })();
    return () => {
      cancelled = true;
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
      heatRef.current = null; baseRef.current = null; overRef.current = null; markRef.current = null; hiRef.current = null;
      setReady(false);
    };
  }, []);

  // Fond de carte
  useEffect(() => {
    if (!ready) return;
    const L = LRef.current;
    if (baseRef.current) baseRef.current.remove();
    baseRef.current = L.tileLayer(basemap.url, {
      attribution: basemap.attribution, subdomains: basemap.subdomains || 'abc', maxNativeZoom: basemap.maxZoom, maxZoom: 19, zIndex: 1,
    }).addTo(mapRef.current);
  }, [ready, basemap]);

  // Couche publique (au-dessus du fond, sous la chaleur)
  useEffect(() => {
    if (!ready) return;
    const L = LRef.current;
    if (overRef.current) { overRef.current.remove(); overRef.current = null; }
    if (overlay) {
      overRef.current = L.tileLayer(overlay.url, { attribution: overlay.attribution, maxNativeZoom: overlay.maxZoom, maxZoom: 19, opacity: 0.85, zIndex: 2 }).addTo(mapRef.current);
    }
  }, [ready, overlay]);

  useEffect(() => { if (ready) heatRef.current.setStyle({ gain, lut }); }, [ready, gain, lut]);
  useEffect(() => { if (ready) heatRef.current.setTracks(tracks); }, [ready, tracks]);

  // Cadrage initial (et après un import)
  useEffect(() => {
    if (!ready || !bounds) return;
    mapRef.current.fitBounds([[bounds.south, bounds.west], [bounds.north, bounds.east]], { padding: [24, 24], maxZoom: 15, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);

  // Zone touchée : un cercle du rayon de tolérance
  useEffect(() => {
    if (!ready) return;
    const L = LRef.current;
    if (markRef.current) { markRef.current.remove(); markRef.current = null; }
    if (marker) {
      markRef.current = L.circleMarker([marker.lat, marker.lon], { radius: tolPx, color: accent, weight: 2, fillColor: accent, fillOpacity: 0.12, interactive: false }).addTo(mapRef.current);
    }
  }, [ready, marker, accent, tolPx]);

  // Activité choisie dans la feuille : surlignée
  useEffect(() => {
    if (!ready) return;
    const L = LRef.current;
    if (hiRef.current) { hiRef.current.remove(); hiRef.current = null; }
    if (highlight) {
      hiRef.current = L.polyline(latLngs(highlight), { color: accent, weight: 4, opacity: 0.95, interactive: false }).addTo(mapRef.current);
    }
  }, [ready, highlight, accent]);

  return (
    <div
      ref={elRef}
      role="application"
      aria-label="Carte de chaleur personnelle : touche une zone pour voir les activités qui y sont passées"
      className={className}
      style={{ background: 'rgb(var(--ink-950))' }}
    />
  );
}
