// components/routes/Distribution.js — répartition (surfaces ou pentes) : barre empilée + légende chiffrée.
// N'affiche que ce que le fournisseur de routage a réellement donné ; sans données, rien n'est rendu.
const COLORS = {
  // surfaces
  paved: 'bg-ink-400', cobble: 'bg-terrain', gravel: 'bg-terrain-light', natural: 'bg-foret-light', unknown: 'bg-ink-700',
  // pentes
  'down-steep': 'bg-volt-400', down: 'bg-volt-200', flat: 'bg-ink-600', up: 'bg-terrain-light', 'up-steep': 'bg-terrain', 'up-very': 'bg-terrain-f2',
};

const fr1 = (v) => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 });

export default function Distribution({ title, items }) {
  if (!items?.length) return null;
  return (
    <div className="space-y-2">
      <h4 className="text-[11px] uppercase italic font-semibold tracking-wide text-ink-500">{title}</h4>
      <div className="flex h-2.5 gap-px overflow-hidden rounded-sm" role="img" aria-label={`${title} : ${items.map((i) => `${i.label} ${fr1(i.pct)} %`).join(', ')}`}>
        {items.map((i) => <span key={i.id} style={{ width: `${i.pct}%` }} className={COLORS[i.id] || 'bg-ink-600'} />)}
      </div>
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2 text-[13px] text-ink-200">
            <span className={`w-2.5 h-2.5 shrink-0 rounded-sm ${COLORS[i.id] || 'bg-ink-600'}`} aria-hidden="true" />
            <span className="flex-1 min-w-0 truncate">{i.label}</span>
            <span className="font-technor font-bold text-ink-50 tabular-nums">{fr1(i.pct)} %</span>
            <span className="w-16 text-right text-ink-400 tabular-nums">{fr1(i.km)} km</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
