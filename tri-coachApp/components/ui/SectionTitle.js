// components/ui/SectionTitle.js — titre de section : Inter 800 italique capitales (titres d'UTR), filet en
// pointillés dessous, action facultative à droite.
export default function SectionTitle({ children, right = null, id }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-1 pb-1.5 border-b border-dashed border-ink-700">
      <h3 id={id} className="text-[14px] text-ink-50">{children}</h3>
      {right}
    </div>
  );
}
