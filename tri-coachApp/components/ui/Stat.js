// components/ui/Stat.js — valeur en Technor (chiffres d'UTR) au-dessus du libellé.
export default function Stat({ value, label, size = 'md', align = 'left' }) {
  const v = size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-xl';
  // Une valeur courte (durée, watts, zone) se lit en grand Technor ; un texte long (allure détaillée) reste en Inter.
  const long = String(value ?? '').length > 9;
  return (
    <div className={align === 'center' ? 'text-center' : ''}>
      <p className={long ? 'text-[13px] font-semibold text-ink-50 leading-snug' : `${v} font-technor font-bold text-ink-50 leading-none tabular-nums`}>{value ?? '—'}</p>
      <p className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500 mt-1">{label}</p>
    </div>
  );
}
