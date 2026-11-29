import React, { useEffect, useRef, useState } from 'react';
import { impactColor, windArrowDivIcon } from '../lib/windMap';
import { basemapById } from '../lib/mapTiles';

// Couleurs du dessin Leaflet (le DOM de la carte ne lit pas les jetons Tailwind) : bleu Étel d'action
// et forêt de DESIGN.md ; le liseré clair sous le tracé le garde lisible sur tous les fonds de carte.
const ROUTE_COLOR = '#2C73B3';
const ROUTE_CASING = '#FFFFFF';
const START_COLOR = '#566331';

/**
 * Carte du générateur de boucles (components/RoutePlanner.js) — deux rôles sur une seule carte :
 *   1. AVANT génération : un clic place/déplace le marqueur de départ (déplaçable aussi) ;
 *      `onSetStart(lat, lon)` est appelé à chaque changement, RoutePlanner.js géocode à l'envers.
 *   2. APRÈS génération : le tracé du candidat choisi (`routePoints`) est dessiné par-dessus, avec
 *      les flèches de vent (`windSamples`, vélo seulement) — même rendu que pour un GPX importé
 *      dans l'onglet Météo (lib/windMap.js:windArrowDivIcon).
 * `basemap` : id d'un fond de lib/mapTiles.js:BASEMAPS (le choix est fait dans RoutePlanner).
 * Chargée en dynamic(ssr:false) : accès direct à `window`/DOM Leaflet (comme WeatherRadarMap.js).
 */
export default function RoutePlannerMap({ start, onSetStart, routePoints, windSamples, basemap = 'osm' }) {
  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const LRef = useRef(null);
  const tileRef = useRef(null);
  const startMarkerRef = useRef(null);
  const routeLayerRef = useRef(null);
  const windLayerRef = useRef(null);
  const onSetStartRef = useRef(onSetStart);
  onSetStartRef.current = onSetStart; // évite de ré-attacher les listeners à chaque rendu
  // La carte s'initialise après un import dynamique : les effets ci-dessous attendent `ready`.
  const [ready, setReady] = useState(false);

  // Initialisation carte — une seule fois.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !mapElRef.current || mapRef.current) return;
      LRef.current = L;

      const map = L.map(mapElRef.current, { center: [46.6, 2.3], zoom: 6, zoomControl: true, attributionControl: true });
      routeLayerRef.current = L.layerGroup().addTo(map);
      windLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;

      // Un clic place/déplace le départ : choisir le point visuellement plutôt qu'en tapant une ville.
      map.on('click', (e) => onSetStartRef.current?.(e.latlng.lat, e.latlng.lng));
      setReady(true);
    })();
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      setReady(false);
    };
  }, []);

  // Fond de carte (lib/mapTiles.js:BASEMAPS) : remplacé à chaque changement de choix.
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;
    const b = basemapById(basemap);
    if (tileRef.current) map.removeLayer(tileRef.current);
    const layer = L.tileLayer(b.url, { attribution: b.attribution, maxZoom: b.maxZoom || 19, subdomains: b.subdomains || 'abc' }).addTo(map);
    layer.bringToBack();
    tileRef.current = layer;
  }, [ready, basemap]);

  // Marqueur de départ — déplaçable, synchronisé avec `start` (recherche de ville, géolocalisation
  // et clic carte alimentent tous le même état du parent).
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;

    if (!start) {
      if (startMarkerRef.current) {
        startMarkerRef.current.remove();
        startMarkerRef.current = null;
      }
      return;
    }

    if (!startMarkerRef.current) {
      // Zone tactile de 28 px autour d'un point de 18 px : plus facile à saisir au doigt.
      const icon = L.divIcon({
        html: `<div style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;"><div style="width:18px;height:18px;border-radius:50%;background:${START_COLOR};border:3px solid #FFFFFF;box-shadow:0 0 0 1px rgba(20,20,18,0.55);"></div></div>`,
        className: '',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      const marker = L.marker([start.lat, start.lon], { icon, draggable: true }).addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onSetStartRef.current?.(pos.lat, pos.lng);
      });
      startMarkerRef.current = marker;
      map.setView([start.lat, start.lon], 12);
    } else {
      startMarkerRef.current.setLatLng([start.lat, start.lon]);
    }
  }, [ready, start?.lat, start?.lon]);

  // Tracé du candidat choisi — dessiné par-dessus le marqueur de départ.
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!ready || !L || !map || !layer) return;
    layer.clearLayers();
    if (!routePoints?.length) return;

    const latlngs = routePoints.map((p) => [p.lat, p.lon]);
    L.polyline(latlngs, { color: ROUTE_CASING, weight: 8, opacity: 0.85, lineJoin: 'round' }).addTo(layer);
    L.polyline(latlngs, { color: ROUTE_COLOR, weight: 4, opacity: 1, lineJoin: 'round' }).addTo(layer);
    map.fitBounds(L.latLngBounds(latlngs), { padding: [24, 24] });
  }, [ready, routePoints]);

  // Flèches de vent le long du parcours (vélo seulement : `windSamples` est vide pour la course et
  // le trail) : une flèche par échantillon calculé côté serveur (lib/routePlanning.js:scoreRouteWind),
  // tournée vers où le vent SOUFFLE et colorée selon dos/face/travers.
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    const layer = windLayerRef.current;
    if (!ready || !L || !map || !layer) return;
    layer.clearLayers();
    if (!windSamples?.length) return;

    windSamples.forEach((s) => {
      if (!Number.isFinite(s.windDir) || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return;
      const towards = (s.windDir + 180) % 360;
      const icon = windArrowDivIcon(L, { angleTowards: towards, color: impactColor(s.impactType), size: 22, ring: true });
      const marker = L.marker([s.lat, s.lon], { icon });
      const etaLabel = s.eta ? new Date(s.eta).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null;
      marker.bindTooltip(`${s.windSpeed != null ? `${s.windSpeed} km/h` : 'Vent'} · km ${s.distKm}${etaLabel ? `<br/>ETA ${etaLabel}` : ''}`, { direction: 'top' });
      marker.addTo(layer);
    });
  }, [ready, windSamples]);

  return <div ref={mapElRef} className="w-full h-full" />;
}
