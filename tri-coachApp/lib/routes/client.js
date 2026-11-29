// lib/routes/client.js — côté navigateur : appel du proxy de routage et téléchargement de fichiers.

/** Appelle /api/route-build. Lève une Error (message en français, `.code`) ; une annulation lève l'AbortError d'origine. */
export async function requestRoute(payload, signal) {
  const res = await fetch('/api/route-build', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  let data = null;
  try { data = await res.json(); } catch { /* corps non JSON */ }
  if (!res.ok) {
    const err = new Error(data?.error || `Le calcul a échoué (erreur ${res.status}).`);
    err.code = data?.code;
    throw err;
  }
  return data;
}

export function downloadFile(filename, text, mime = 'application/gpx+xml') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
