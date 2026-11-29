// components/heatmap/ImportPanel.js — dépôt de fichiers (sélecteur multiple + glisser-déposer, dossiers compris),
// progression, compte rendu, et les étapes pour obtenir l'archive Strava ou l'export Garmin.
// Tout reste dans le navigateur : rien n'est envoyé à un serveur.
import { useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import Disclosure from '../ui/Disclosure';
import { importFiles, filesFromDataTransfer } from '../../lib/heatmap/import';
import { requestPersistence, MAX_ACTIVITIES } from '../../lib/heatmap/store';

const n = (v) => v.toLocaleString('fr-FR');

/** Compte rendu d'un import (le parent le garde : il survit au passage de l'écran vide à la carte). */
export function Report({ r, onClose }) {
  const lines = [
    r.duplicates && `${n(r.duplicates)} déjà présente${r.duplicates > 1 ? 's' : ''} (doublon${r.duplicates > 1 ? 's' : ''} ignoré${r.duplicates > 1 ? 's' : ''})`,
    r.indoor && `${n(r.indoor)} en salle ou sans GPS, ignorée${r.indoor > 1 ? 's' : ''}`,
    r.overQuota && `${n(r.overQuota)} refusée${r.overQuota > 1 ? 's' : ''} : le maximum de ${n(MAX_ACTIVITIES)} activités est atteint`,
  ].filter(Boolean);
  return (
    <div role="status" aria-live="polite" className="text-[13px] text-ink-300 space-y-1.5 leading-snug">
      <div className="flex items-start justify-between gap-2">
        <p className="text-ink-50 pt-1">
          <span className="font-technor font-bold text-[20px] tabular-nums">{n(r.added)}</span>{' '}
          activité{r.added > 1 ? 's' : ''} ajoutée{r.added > 1 ? 's' : ''} sur {n(r.total)} fichier{r.total > 1 ? 's' : ''} lu{r.total > 1 ? 's' : ''}.
        </p>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Fermer le compte rendu" className="shrink-0 w-[44px] h-[44px] -mr-2 -mt-1 flex items-center justify-center text-ink-300">
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {lines.map((l) => <p key={l}>{l}</p>)}
      {r.failed.length > 0 && (
        <details>
          <summary className="min-h-[44px] flex items-center cursor-pointer text-ink-200 font-semibold">
            {n(r.failed.length)} fichier{r.failed.length > 1 ? 's' : ''} illisible{r.failed.length > 1 ? 's' : ''}
          </summary>
          <ul className="space-y-1 pb-2 max-h-48 overflow-y-auto">
            {r.failed.slice(0, 100).map((f, i) => (
              <li key={`${f.name}-${i}`} className="text-[12px] break-words"><span className="text-ink-100">{f.name}</span> : {f.reason}</li>
            ))}
            {r.failed.length > 100 && <li className="text-[12px] text-ink-400">… et {n(r.failed.length - 100)} autres.</li>}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * @param {{onDone?:(report:object)=>void, compact?:boolean}} props `compact` : sans le texte d'accueil ni les étapes (carte déjà remplie).
 */
export default function ImportPanel({ onDone, compact = false }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(null);

  const run = async (files) => {
    if (!files.length || busy) return;
    setBusy(true); setError(null); setProgress({ phase: 'scan', done: 0, total: 0, added: 0 });
    try {
      const r = await importFiles(files, { onProgress: setProgress });
      requestPersistence();
      onDone?.(r);
    } catch (e) {
      setError(e.message || 'Import impossible.');
    } finally {
      setBusy(false); setProgress(null);
    }
  };

  const onPick = (e) => { const f = Array.from(e.target.files || []); e.target.value = ''; run(f); };
  const onDrop = async (e) => {
    e.preventDefault(); setDragging(false);
    run(await filesFromDataTransfer(e.dataTransfer));
  };
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`px-4 py-5 text-center space-y-3 border border-dashed rounded-md ${dragging ? 'border-volt-500 bg-volt-500/10' : 'border-ink-700'}`}
      >
        {!compact && (
          <>
            <h3 className="text-[20px] text-ink-50">Ma carte de chaleur</h3>
            <p className="text-[14px] text-ink-200 leading-snug">Dépose ton archive Strava, tes exports Garmin ou tes fichiers GPX / TCX / FIT</p>
          </>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="min-h-[44px] px-5 inline-flex items-center justify-center gap-2 bg-volt-500 text-white text-[13px] font-extrabold uppercase italic tracking-wide disabled:opacity-40"
        >
          <Upload size={16} aria-hidden="true" />
          Choisir des fichiers
        </button>
        <input ref={inputRef} type="file" multiple accept=".gpx,.tcx,.fit,.gz,.zip,.csv" onChange={onPick} className="sr-only" tabIndex={-1} aria-hidden="true" />
        <p className="text-[12px] text-ink-400 leading-snug">
          {compact ? 'Ou glisse-les ici. ' : 'Ou glisse-les ici, dossiers compris. '}
          Tout reste dans ton navigateur : rien n&apos;est envoyé à un serveur.
        </p>
      </div>

      {busy && progress && (
        <div role="status" aria-live="polite" className="space-y-1.5">
          <p className="text-[13px] text-ink-200">
            {progress.phase === 'scan' ? 'Ouverture des fichiers…' : (
              <>Lecture {n(progress.done)} / {n(progress.total)} · <span className="font-technor font-bold tabular-nums">{n(progress.added)}</span> ajoutée{progress.added > 1 ? 's' : ''}</>
            )}
          </p>
          <div className="h-1.5 bg-ink-800 rounded-sm overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="h-full bg-volt-500 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-ink-50">{error}</p>}

      {!compact && (
        <div className="divide-y divide-dashed divide-ink-700 border-y border-dashed border-ink-700">
          <Disclosure title="Obtenir mon archive Strava">
            <ol className="list-decimal pl-5 space-y-1.5 text-[13px] text-ink-300 leading-snug">
              <li>Sur strava.com : Réglages → Mon compte → Télécharger ou supprimer votre compte → Demander votre archive.</li>
              <li>Strava t&apos;envoie un e-mail avec un lien. Télécharge le fichier ZIP.</li>
              <li>Dépose ce ZIP ici tel quel, sans le décompresser : le dossier « activities » et le fichier activities.csv (sport, nom) sont lus.</li>
            </ol>
          </Disclosure>
          <Disclosure title="Exporter depuis Garmin Connect">
            <ol className="list-decimal pl-5 space-y-1.5 text-[13px] text-ink-300 leading-snug">
              <li>Sur connect.garmin.com (ordinateur), ouvre une activité, puis la roue dentée en haut à droite.</li>
              <li>Choisis « Exporter l&apos;original » : tu obtiens un ZIP contenant un fichier .fit. « Exporter au format GPX » ou « TCX » marche aussi.</li>
              <li>Dépose les ZIP (autant que tu veux à la fois) ici, sans les ouvrir.</li>
            </ol>
          </Disclosure>
          <p className="py-3 text-[12px] text-ink-400 leading-snug">
            Les sorties en salle (sans GPS) sont ignorées. Jusqu&apos;à {n(MAX_ACTIVITIES)} activités sont gardées.
          </p>
        </div>
      )}
    </div>
  );
}
