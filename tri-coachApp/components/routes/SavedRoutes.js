// components/routes/SavedRoutes.js — « Mes parcours » : liste des parcours enregistrés sur cet appareil (et suivis par la
// synchronisation de l'app une fois connecté), import et export GPX, renommer, dupliquer, supprimer, envoi vers Garmin.
// Toucher une ligne rouvre le parcours dans l'éditeur : onOpen(route).
import { useEffect, useRef, useState } from 'react';
import { Ellipsis, Upload, Pencil, Copy, Download, Trash2 } from 'lucide-react';
import { FilterMenu, EmptyState } from '../progress/kit';
import RouteThumb from './RouteThumb';
import GarminSend from './GarminSend';
import { SPORTS, sportById } from '../../lib/routes/sports';
import { gpxToRecord, routeToGpx, gpxFilename } from '../../lib/routes/model';
import { listRoutes, saveRoute, renameRoute, duplicateRoute, deleteRoute, newId } from '../../lib/routes/store';
import { downloadFile } from '../../lib/routes/client';

const DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const fr = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FULL_MSG = 'Enregistrement impossible : l\'espace de stockage de l\'appareil est plein. Supprime des parcours ou exporte-les en GPX.';

const actionBtn = 'min-h-[44px] px-2 flex items-center justify-center gap-2 border border-ink-700 rounded-md text-[13px] font-semibold text-ink-100';

export default function SavedRoutes({ onOpen }) {
  const [routes, setRoutes] = useState([]);
  const [menuId, setMenuId] = useState(null);
  const [renaming, setRenaming] = useState(null); // { id, value }
  const [confirmId, setConfirmId] = useState(null);
  const [importSport, setImportSport] = useState('road');
  const [msg, setMsg] = useState(null);
  const fileRef = useRef(null);
  useEffect(() => { setRoutes(listRoutes()); }, []);

  const apply = (res) => {
    setRoutes(res.routes);
    setMsg(res.ok ? null : { ok: false, text: FULL_MSG });
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('Fichier trop volumineux (10 Mo au maximum).');
      const rec = gpxToRecord(await file.text(), { id: newId(), sport: importSport });
      if (rec.name === 'Parcours importé') rec.name = file.name.replace(/\.gpx$/i, '') || rec.name;
      const res = saveRoute(rec);
      setRoutes(res.routes);
      setMsg(res.ok ? { ok: true, text: `« ${rec.name} » importé : ${fr(rec.distanceKm, 1)} km.` } : { ok: false, text: FULL_MSG });
    } catch (err) {
      setMsg({ ok: false, text: err?.message || 'Import impossible : ce fichier n\'est pas un GPX lisible.' });
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">Importer un GPX comme</p>
        <FilterMenu groups={[{ id: 'sport', label: 'Sport du fichier importé', value: importSport, options: SPORTS.map((s) => ({ id: s.id, label: s.label })), onChange: setImportSport }]} />
        <button type="button" onClick={() => fileRef.current?.click()} className={`w-full ${actionBtn}`}>
          <Upload size={16} aria-hidden="true" />Choisir un fichier GPX
        </button>
        <input ref={fileRef} type="file" accept=".gpx,application/gpx+xml,text/xml,application/xml" className="hidden" onChange={onFile} />
      </div>

      <div aria-live="polite">
        {msg && <p role="status" className={`text-[13px] leading-snug ${msg.ok ? 'text-foret dark:text-foret-light' : 'text-terrain dark:text-terrain-light'}`}>{msg.text}</p>}
      </div>

      {routes.length === 0 ? (
        <EmptyState>Aucun parcours enregistré. Trace un parcours dans l&apos;onglet Tracer, ou importe un fichier GPX.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {routes.map((r) => {
            const open = menuId === r.id;
            return (
              <li key={r.id} className="bg-ink-900 border border-ink-800 rounded-md">
                <div className="flex items-stretch">
                  <button type="button" onClick={() => onOpen?.(r)} aria-label={`Ouvrir ${r.name}`} className="flex-1 min-w-0 flex items-center gap-3 p-3 text-left">
                    <RouteThumb coordinates={r.coordinates} sport={r.sport} />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-[14px] font-extrabold text-ink-50 truncate">{r.name}</span>
                      <span className="block text-[12px] text-ink-400 truncate">{sportById(r.sport)?.label} · {DAY.format(r.createdAt || Date.now())}{r.demo ? ' · démonstration' : ''}</span>
                      <span className="block text-[13px] text-ink-200 tabular-nums">
                        <b className="font-technor font-bold text-ink-50">{fr(r.distanceKm, 1)}</b> km · D+ <b className="font-technor font-bold text-ink-50">{Number.isFinite(r.ascentM) ? fr(r.ascentM) : '—'}</b> m
                      </span>
                    </span>
                  </button>
                  <button type="button" aria-label={`Actions pour ${r.name}`} aria-expanded={open} onClick={() => { setMenuId(open ? null : r.id); setRenaming(null); setConfirmId(null); }} className="w-11 shrink-0 flex items-center justify-center text-ink-300">
                    <Ellipsis size={20} aria-hidden="true" />
                  </button>
                </div>

                {open && (
                  <div className="border-t border-dashed border-ink-800 p-2.5 space-y-2">
                    {renaming?.id === r.id ? (
                      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (renaming.value.trim()) apply(renameRoute(r.id, renaming.value)); setRenaming(null); }}>
                        <input autoFocus value={renaming.value} maxLength={80} onChange={(e) => setRenaming({ id: r.id, value: e.target.value })} aria-label="Nouveau nom" className="flex-1 min-w-0 min-h-[44px] px-3 bg-ink-950 border border-ink-800 rounded-md text-[15px] text-ink-50" />
                        <button type="submit" className="min-h-[44px] px-4 bg-volt-500 text-white text-[13px] font-extrabold uppercase italic tracking-wide">OK</button>
                        <button type="button" onClick={() => setRenaming(null)} className={actionBtn}>Annuler</button>
                      </form>
                    ) : confirmId === r.id ? (
                      <div className="space-y-2">
                        <p className="text-[13px] text-ink-100 leading-snug">Supprimer « {r.name} » ? Cette action est définitive.</p>
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" onClick={() => { apply(deleteRoute(r.id)); setConfirmId(null); setMenuId(null); }} className={`${actionBtn} text-terrain dark:text-terrain-light`}>Supprimer</button>
                          <button type="button" onClick={() => setConfirmId(null)} className={actionBtn}>Garder</button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => setRenaming({ id: r.id, value: r.name })} className={actionBtn}><Pencil size={15} aria-hidden="true" />Renommer</button>
                        <button type="button" onClick={() => apply(duplicateRoute(r.id))} className={actionBtn}><Copy size={15} aria-hidden="true" />Dupliquer</button>
                        <button type="button" onClick={() => downloadFile(gpxFilename(r.name), routeToGpx(r))} className={actionBtn}><Download size={15} aria-hidden="true" />Fichier GPX</button>
                        <button type="button" onClick={() => setConfirmId(r.id)} className={actionBtn}><Trash2 size={15} aria-hidden="true" />Supprimer</button>
                      </div>
                    )}
                    <GarminSend getGpx={() => routeToGpx(r)} filename={gpxFilename(r.name)} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
