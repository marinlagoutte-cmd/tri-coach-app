// lib/heatmap/layer.js — couche Leaflet de la carte de chaleur : une L.GridLayer dont chaque tuile est un canvas
// calculé à partir des passages accumulés (lib/heatmap/grid.js). Leaflet est passé en paramètre (import dynamique côté
// composant) pour que ce module reste sans effet de bord au rendu serveur.
//
// Performance : une tuile n'est calculée qu'à son apparition (updateWhenIdle : rien ne se redessine pendant le glisser),
// ses compteurs sont gardés en mémoire (48 tuiles) pour qu'un changement d'intensité ou de thème ne refasse que la
// palette, et les points trop serrés pour le zoom courant sont sautés (voir accumulateTile).
import { TILE, accumulateTile, colorize, zoomGain } from './grid';

const CACHE_MAX = 48;

export function createHeatLayer(L, options = {}) {
  const Heat = L.GridLayer.extend({
    initialize(opts) {
      L.GridLayer.prototype.initialize.call(this, opts);
      this._cache = new Map();
      this._tracks = [];
      this._gain = 1;
      this._lut = null;
    },

    /** Nouveau jeu d'activités (filtres, import) : on repart de zéro. */
    setTracks(tracks) {
      this._tracks = tracks;
      this._cache.clear();
      this.redraw();
    },

    /** Intensité ou palette : les compteurs en cache sont réutilisés. */
    setStyle({ gain, lut }) {
      this._gain = gain;
      this._lut = lut;
      this.redraw();
    },

    createTile(coords, done) {
      const tile = L.DomUtil.create('canvas', 'leaflet-tile');
      const scale = (window.devicePixelRatio || 1) >= 1.5 ? 2 : 1;
      const size = TILE * scale;
      tile.width = size;
      tile.height = size;
      const { x, y, z } = coords;
      setTimeout(() => {
        if (x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z || !this._lut) { done(null, tile); return; }
        const key = `${z}/${x}/${y}/${scale}`;
        let counts = this._cache.get(key);
        if (counts) this._cache.delete(key);
        else counts = accumulateTile(this._tracks, z, x, y, { scale });
        this._cache.set(key, counts); // renvoyé en fin de file : les plus anciennes partent en premier
        if (this._cache.size > CACHE_MAX) this._cache.delete(this._cache.keys().next().value);
        const px = colorize(counts, { scale, gain: this._gain * zoomGain(z), lut: this._lut });
        const ctx = tile.getContext('2d');
        const img = ctx.createImageData(size, size);
        new Uint32Array(img.data.buffer).set(px);
        ctx.putImageData(img, 0, 0);
        done(null, tile);
      }, 0);
      return tile;
    },
  });
  return new Heat({ tileSize: TILE, noWrap: true, updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 2, zIndex: 5, maxZoom: 19, ...options });
}
