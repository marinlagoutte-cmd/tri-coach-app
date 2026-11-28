// components/ui/StickyAnchors.js — barre d'ancres collante sous l'en-tête de l'app (modèle : site mobile UTR),
// pour naviguer dans un écran long. Onglets soulignés d'un parallélogramme comme UnderlineTabs ; l'onglet actif
// suit le défilement (IntersectionObserver), le clic défile en douceur vers la section.
//
// Chaque section ciblée porte un `id` (celui de `items`) et la classe ANCHOR_SECTION, qui lui donne la marge de
// défilement de la pile en-tête + barre (la hauteur réelle de l'en-tête est mesurée ici, encoche comprise).
// La barre suppose les gouttières de 12 px de <main> (-mx-3) ; le pied de page fixe (56 px + zone sûre) est déjà
// réservé par le padding bas de la page.
import { useEffect, useRef, useState } from 'react';

const FALLBACK_HEADER_H = 52; // <header> de pages/index.js : 7 + 36 + 7 px + filet, avant mesure et hors encoche
const BAR_H = 45; // onglets de 44 px + filet
const GAP = 12;
export const ANCHOR_SECTION = 'scroll-mt-[var(--anchor-offset,108px)]';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function StickyAnchors({ items, ariaLabel = 'Sections' }) {
  const [active, setActive] = useState(items[0]?.id);
  const [headerH, setHeaderH] = useState(FALLBACK_HEADER_H);
  const listRef = useRef(null);
  const lockUntil = useRef(0);
  const key = items.map((i) => i.id).join('|');
  const top = headerH - 1; // 1 px sous l'en-tête : jamais de couture entre les deux
  const stackBottom = top + BAR_H;

  // Hauteur réelle de l'en-tête (elle change avec l'encoche) → position de la barre.
  useEffect(() => {
    const header = document.querySelector('header.sticky');
    if (!header) return undefined;
    const measure = () => setHeaderH(Math.round(header.getBoundingClientRect().height));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  // Marge de défilement partagée par les sections (voir ANCHOR_SECTION).
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--anchor-offset', `${stackBottom + GAP}px`);
    return () => root.style.removeProperty('--anchor-offset');
  }, [stackBottom]);

  // Section active = la dernière dont le haut a passé la ligne d'activation, ou la dernière tout en bas de page.
  useEffect(() => {
    const els = key.split('|').map((id) => document.getElementById(id)).filter(Boolean);
    if (!els.length) return undefined;
    const line = stackBottom + Math.round(window.innerHeight * 0.3);
    const atEnd = () => window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    const pick = () => {
      if (performance.now() < lockUntil.current) return; // un clic vient de lancer le défilement
      let cur = els[0];
      els.forEach((el) => { if (el.getBoundingClientRect().top <= line) cur = el; });
      setActive((atEnd() ? els[els.length - 1] : cur).id);
    };
    // La bande sous la barre s'arrête à la ligne : une section y entre quand son haut la franchit.
    const io = new IntersectionObserver(pick, { rootMargin: `-${stackBottom}px 0px -${Math.max(0, window.innerHeight - line)}px 0px` });
    els.forEach((el) => io.observe(el));
    // Une dernière section courte n'atteint jamais la ligne : le bas de page, lui, ne franchit rien, d'où ce repère.
    let wasEnd = false;
    const onScroll = () => { const e = atEnd(); if (e !== wasEnd) { wasEnd = e; pick(); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    pick();
    return () => { io.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, [key, stackBottom]);

  // Garde l'onglet actif visible quand la barre défile à l'horizontale.
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector('[aria-current="location"]');
    if (!el || list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [active]);

  const go = (e, id) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    setActive(id);
    lockUntil.current = performance.now() + 1200;
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  if (items.length < 2) return null;
  return (
    <nav aria-label={ariaLabel} className="sticky z-20 -mx-3 px-3 bg-ink-950 border-b border-ink-800" style={{ top }}>
      <div ref={listRef} className="relative flex overflow-x-auto no-scrollbar">
        {items.map(({ id, label }) => {
          const on = id === active;
          return (
            <a
              key={id}
              href={`#${id}`}
              onClick={(e) => go(e, id)}
              aria-current={on ? 'location' : undefined}
              className={`relative flex-1 min-h-[44px] px-3 flex items-center justify-center text-[12px] uppercase italic tracking-wide whitespace-nowrap transition-colors ${on ? 'text-ink-50 font-extrabold' : 'text-ink-400 font-bold'}`}
            >
              {label}
              <span className={`skew-utr-bg absolute left-3 right-3 bottom-0 h-[3px] transition-opacity ${on ? 'opacity-100' : 'opacity-0'}`} style={{ '--skew-bg': '#307BBF' }} aria-hidden="true" />
            </a>
          );
        })}
      </div>
    </nav>
  );
}
