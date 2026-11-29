// components/routes/GarminSend.js — « Envoyer vers Garmin ». L'API Garmin d'envoi de parcours n'est pas ouverte aux
// particuliers : on télécharge le GPX et on affiche les trois gestes à faire dans Garmin Connect. Rien de plus.
import { useState } from 'react';
import { Watch } from 'lucide-react';
import { downloadFile } from '../../lib/routes/client';

export default function GarminSend({ getGpx, filename, disabled }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => { downloadFile(filename, getGpx()); setShown(true); }}
        className="w-full min-h-[44px] px-3 flex items-center justify-center gap-2 border border-ink-700 rounded-md text-[14px] font-semibold text-ink-100 disabled:opacity-40"
      >
        <Watch size={17} aria-hidden="true" />
        Envoyer vers Garmin
      </button>
      {shown && (
        <div className="text-[13px] text-ink-300 leading-snug space-y-1.5" role="status">
          <p className="text-ink-100">Le fichier GPX est téléchargé. Il reste trois gestes :</p>
          <ol className="list-decimal pl-5 space-y-1">
            <li>Dans Garmin Connect : Entraînement → Parcours.</li>
            <li>Importer, puis choisis le fichier GPX téléchargé.</li>
            <li>Synchronise ta montre : le parcours y apparaît.</li>
          </ol>
          <p className="text-[12px] text-ink-400">Garmin n&apos;autorise pas l&apos;envoi direct depuis une application personnelle.</p>
        </div>
      )}
    </div>
  );
}
