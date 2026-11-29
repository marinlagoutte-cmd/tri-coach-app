// components/routes/RouteBuilderMap.js — carte Leaflet du créateur de traces (chargée en dynamic ssr:false par RouteBuilder).
// Toucher la carte = ajouter un point ; glisser un repère = le déplacer ; appui long sur un repère = le supprimer
// (événement « contextmenu » de Leaflet, aussi émis par l'appui long tactile) ; toucher un repère = le sélectionner.
import { useEffect, useRef, useState } from 'react';
import { BASEMAPS, OVERLAYS } from '../../lib/mapTiles';
import { boundsOf } from '../../lib/routes/geometry';

// Couleurs de marque (DESIGN.md) : départ forêt, arrivée terrain, étapes bleu d'action ; liseré blanc pour tout fond de carte.
const COLORS = { start: '#566331', end: '#6E3D25', via: '#2C73B3', straight: '#6E3D25', line: '#2C73B3' };

function pointIcon(L, i, n, selected) {
  const bg = i === 0 ? COLORS.start : i === n - 1 ? COLORS.end : COLORS.via;
  const ring = selected ? 'box-shadow:0 0 0 2px #141412;transform:scale(1.25);border-color:#F5F1EA;' : '';
  return L.divIcon({
    className: '',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    // Zone tactile de 44 px, pastille visible de 26 px.
    html: `<div style="width:44px;height:44px;display:flex;align-items:center;justify-content:center"><div style="width:26px;height:26px;border-radius:50%;background:${bg};border:2px solid #fff;color:#fff;font:700 12px/22px Technor,Inter,sans-serif;text-align:center;${ring}">${i + 1}</div></div>`,
  });
}

export default function RouteBuilderMap({
  points, selected, onAdd, onMove, onRemove, onSelect, line, cursor, basemap, overlay, fit, focus, onCenter, initialView,
}) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const LRef = useRef(null);
  const baseRef = useRef(null);
  const overlayRef = useRef(null);
  const markersRef = useRef(null);
  const lineRef = useRef(null);
  const cursorRef = useRef(null);
  const [ready, setReady] = useState(false);
  // Les rappels changent à chaque rendu du parent : on lit toujours la dernière version sans ré-attacher d'écouteurs.
  const cb = useRef({});
  cb.current = { onAdd, onMove, onRemove, onSelect, onCenter };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !elRef.current || mapRef.current) return;
      LRef.current = L;
      // Pas de zoom au double toucher : il ajouterait deux points par accident.
      const map = L.map(elRef.current, { center: [initialView.lat, initialView.lon], zoom: initialView.zoom, maxZoom: 19, doubleClickZoom: false });
      markersRef.current = L.layerGroup().addTo(map);
      lineRef.current = L.layerGroup().addTo(map);
      cursorRef.current = L.layerGroup().addTo(map);
      map.on('click', (e) => cb.current.onAdd?.(e.latlng.lat, e.latlng.lng));
      map.on('moveend', () => { const c = map.getCenter(); cb.current.onCenter?.(c.lat, c.lng); });
      mapRef.current = map;
      cb.current.onCenter?.(initialView.lat, initialView.lon);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fond de carte.
  useEffect(() => {
    const L = LRef.current; const map = mapRef.current;
    if (!ready || !L || !map) return;
    if (baseRef.current) map.removeLayer(baseRef.current);
    const b = BASEMAPS.find((x) => x.id === basemap) || BASEMAPS[0];
    baseRef.current = L.tileLayer(b.url, { attribution: b.attribution, maxZoom: 19, maxNativeZoom: Math.min(b.maxZoom || 19, 19), subdomains: b.subdomains || 'abc' }).addTo(map);
    baseRef.current.bringToBack();
  }, [ready, basemap]);

  // Couche optionnelle (sentiers balisés, itinéraires vélo).
  useEffect(() => {
    const L = LRef.current; const map = mapRef.current;
    if (!ready || !L || !map) return;
    if (overlayRef.current) { map.removeLayer(overlayRef.current); overlayRef.current = null; }
    const o = OVERLAYS.find((x) => x.id === overlay);
    if (o) overlayRef.current = L.tileLayer(o.url, { attribution: o.attribution, maxZoom: 19, maxNativeZoom: Math.min(o.maxZoom || 18, 19), opacity: 0.85 }).addTo(map);
  }, [ready, overlay]);

  // Repères des points de passage.
  useEffect(() => {
    const L = LRef.current;
    if (!ready || !L) return;
    const g = markersRef.current;
    g.clearLayers();
    points.forEach((p, i) => {
      const m = L.marker([p.lat, p.lon], { icon: pointIcon(L, i, points.length, selected === i), draggable: true, keyboard: false, bubblingMouseEvents: false });
      m.on('dragend', () => { const c = m.getLatLng(); cb.current.onMove?.(i, c.lat, c.lng); });
      m.on('click', () => cb.current.onSelect?.(i));
      m.on('contextmenu', () => cb.current.onRemove?.(i));
      m.addTo(g);
    });
  }, [ready, points, selected]);

  // Tracé : un trait plein par tronçon suivi, pointillé terrain pour une ligne droite ; liseré blanc dessous.
  // Sans résultat (calcul en cours ou premier point), on montre seulement la ligne droite entre les points, en gris.
  useEffect(() => {
    const L = LRef.current;
    if (!ready || !L) return;
    const g = lineRef.current;
    g.clearLayers();
    if (line?.coordinates?.length > 1) {
      const segs = line.segments?.length ? line.segments : [{ from: 0, to: line.coordinates.length - 1, straight: false }];
      const parts = segs.map((s) => ({ s, ll: line.coordinates.slice(s.from, s.to + 1).map((c) => [c[1], c[0]]) })).filter((x) => x.ll.length > 1);
      parts.forEach(({ ll }) => L.polyline(ll, { color: '#fff', weight: 7, opacity: 0.85, interactive: false, lineCap: 'round' }).addTo(g));
      parts.forEach(({ s, ll }) => L.polyline(ll, { color: s.straight ? COLORS.straight : COLORS.line, weight: 4, dashArray: s.straight ? '2 9' : null, interactive: false, lineCap: 'round' }).addTo(g));
    } else if (points.length > 1) {
      L.polyline(points.map((p) => [p.lat, p.lon]), { color: COLORS.straight, weight: 2, dashArray: '4 8', interactive: false }).addTo(g);
    }
  }, [ready, line, points]);

  // Repère posé en touchant le profil d'altitude.
  useEffect(() => {
    const L = LRef.current;
    if (!ready || !L) return;
    cursorRef.current.clearLayers();
    if (cursor) L.circleMarker([cursor[1], cursor[0]], { radius: 8, color: '#141412', weight: 2, fillColor: '#F5F1EA', fillOpacity: 1, interactive: false }).addTo(cursorRef.current);
  }, [ready, cursor]);

  // Cadrage demandé par le parent (ouverture d'un parcours enregistré) ou déplacement vers « ma position ».
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !fit?.key || !fit.coords?.length) return;
    const b = boundsOf(fit.coords);
    map.fitBounds([[b.minLat, b.minLon], [b.maxLat, b.maxLon]], { padding: [28, 28] });
  }, [ready, fit?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (ready && map && focus?.key) map.setView([focus.lat, focus.lon], focus.zoom || 14);
  }, [ready, focus?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={elRef} className="w-full h-full" role="application" aria-label="Carte du tracé : touche pour ajouter un point" />;
}
