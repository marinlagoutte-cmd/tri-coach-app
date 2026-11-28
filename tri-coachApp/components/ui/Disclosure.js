// components/ui/Disclosure.js — ligne repliable (<details> natif : clavier, état et lecteur d'écran gratuits).
// Le contenu reste monté quand la ligne est fermée, donc un formulaire à l'intérieur garde sa saisie.
import { ChevronDown } from 'lucide-react';

export default function Disclosure({ title, children, className = '', bodyClassName = 'pb-3' }) {
  return (
    <details className={`group ${className}`}>
      <summary className="flex items-center justify-between gap-3 min-h-[48px] cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="text-[12px] font-extrabold uppercase italic tracking-wide text-ink-200">{title}</span>
        <ChevronDown size={16} className="shrink-0 text-ink-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className={bodyClassName}>{children}</div>
    </details>
  );
}
