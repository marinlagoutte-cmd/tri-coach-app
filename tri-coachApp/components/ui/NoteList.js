// components/ui/NoteList.js — affiche la sortie de lib/notesFormat.js : une puce par note, étiquette en gras
// avant « : », sous-puces pour les détails découpés au « ; ». Une note seule s'affiche en paragraphe, sans puce.
const Bullet = ({ small = false }) => (
  <span
    aria-hidden="true"
    className={`shrink-0 rounded-full ${small ? 'mt-[0.62em] w-[3px] h-[3px] bg-ink-600' : 'mt-[0.55em] w-1 h-1 bg-ink-500'}`}
  />
);

function Line({ item }) {
  return (
    <>
      {item.label && <span className="font-bold text-ink-50">{item.label}&nbsp;:{item.text ? ' ' : ''}</span>}
      {item.text}
    </>
  );
}

export default function NoteList({ items, bullets = 'auto', size = 'md', tone = 'text-ink-200', className = '' }) {
  if (!items?.length) return null;
  const base = `${size === 'sm' ? 'text-[12px]' : 'text-[13px]'} leading-snug ${tone} ${className}`;
  const asList = bullets === true || (bullets === 'auto' && (items.length > 1 || items[0].parts.length > 0));
  if (!asList) {
    return (
      <div className={`space-y-1 ${base}`}>
        {items.map((it, i) => <p key={i}><Line item={it} /></p>)}
      </div>
    );
  }
  return (
    <ul className={`space-y-1.5 ${base}`}>
      {items.map((it, i) => (
        <li key={i} className="flex gap-2">
          <Bullet />
          <div className="min-w-0 flex-1">
            <p><Line item={it} /></p>
            {it.parts.length > 0 && (
              <ul className="mt-1 space-y-1">
                {it.parts.map((p, j) => (
                  <li key={j} className="flex gap-2"><Bullet small /><span className="min-w-0 flex-1">{p}</span></li>
                ))}
              </ul>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
