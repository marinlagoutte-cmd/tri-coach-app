// components/FuelUi.js — petits éléments d'interface partagés par les planificateurs de nutrition
// de course (TrailFuelPlanner, TriFuelBags) : sélecteur incliné, champ numérique, puce, alerte, liste de sac.
import React, { useEffect, useRef, useState } from 'react';
import { BAG_PRODUCTS, bundleTotals } from '../lib/trailFuel';

const LABEL = 'text-[11px] uppercase italic font-semibold tracking-wide text-ink-500';
const FIELD = 'bg-ink-950 border border-ink-800 rounded min-h-[44px] px-2.5 text-ink-50 focus-within:border-volt-500';

/** Sélecteur segmenté (parallélogrammes inclinés de 10°, actif bleu plein). */
export function Seg({ options, value, onChange, ariaLabel, className = '' }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`flex gap-1.5 ${className}`}>
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.id)}
            className="flex-1 min-w-0 min-h-[44px] flex items-center"
          >
            <span
              className={`skew-utr-bg flex items-center justify-center w-full min-h-[40px] px-2 text-[12px] uppercase italic font-extrabold tracking-wide ${active ? 'text-white' : 'text-ink-300'}`}
              style={{ '--skew-bg': active ? '#2C73B3' : 'rgb(var(--ink-800))' }}
            >
              {o.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const parseNum = (t) => {
  const s = String(t).trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

/** Champ numérique (clavier décimal), virgule ou point, vide = null. */
export function Num({ label, value, onChange, unit, hint, placeholder = '', ariaLabel }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value == null ? '' : String(value));
  }, [value]);
  return (
    <label className="block min-w-0">
      {label && <span className={LABEL}>{label}</span>}
      <span className={`mt-1 flex items-center ${FIELD}`}>
        <input
          inputMode="decimal"
          value={text}
          placeholder={placeholder}
          aria-label={ariaLabel || label}
          onFocus={() => { focused.current = true; }}
          onBlur={() => { focused.current = false; setText(value == null ? '' : String(value)); }}
          onChange={(e) => {
            setText(e.target.value);
            const n = parseNum(e.target.value);
            if (n !== undefined) onChange(n);
          }}
          className="w-full min-w-0 bg-transparent outline-none font-technor text-[14px] tabular-nums placeholder-ink-600"
        />
        {unit && <span className="ml-1 shrink-0 text-[11px] text-ink-500">{unit}</span>}
      </span>
      {hint && <span className="block mt-0.5 text-[11px] leading-snug text-ink-500">{hint}</span>}
    </label>
  );
}

/** Champ texte ou heure, même gabarit que Num. */
export function Txt({ label, value, onChange, type = 'text', placeholder = '', maxLength }) {
  return (
    <label className="block min-w-0">
      {label && <span className={LABEL}>{label}</span>}
      <span className={`mt-1 flex items-center ${FIELD}`}>
        <input
          type={type}
          value={value ?? ''}
          placeholder={placeholder}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-w-0 bg-transparent outline-none text-[14px] placeholder-ink-600"
        />
      </span>
    </label>
  );
}

export function Pick({ label, value, onChange, children }) {
  return (
    <label className="block min-w-0">
      {label && <span className={LABEL}>{label}</span>}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full bg-ink-950 border border-ink-800 rounded min-h-[44px] px-2 text-[14px] text-ink-50 focus:border-volt-500 focus:outline-none"
      >
        {children}
      </select>
    </label>
  );
}

/** Puce à bascule (nourriture présente, options). */
export function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-[44px] px-3 rounded border text-[13px] font-semibold ${active ? 'border-volt-500 bg-volt-500/15 text-ink-50' : 'border-ink-700 text-ink-300'}`}
    >
      {children}
    </button>
  );
}

/** Alerte douce (terrain) ou forte, couleurs sémantiques des deux thèmes. */
export function Alert({ level = 'warn', children }) {
  const v = level === 'danger' ? '--c-bad' : '--c-warn';
  return (
    <p
      role="status"
      className="text-[12px] leading-snug px-2.5 py-1.5 rounded"
      style={{ color: `rgb(var(${v}))`, background: `rgb(var(${v}) / 0.12)`, border: `1px solid rgb(var(${v}) / 0.4)` }}
    >
      {children}
    </p>
  );
}

export const fmtInt = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR');

export function totalsLine(items) {
  const t = bundleTotals(items);
  const parts = [];
  if (t.gels) parts.push(`${t.gels} gel${t.gels > 1 ? 's' : ''}`);
  parts.push(`${fmtInt(t.carbs)} g glucides`);
  if (t.fluid) parts.push(`${fmtInt(t.fluid)} ml`);
  if (t.sodium) parts.push(`${fmtInt(t.sodium)} mg sodium`);
  return parts.join(' · ');
}

/**
 * Liste de produits d'un sac ou d'une poche : quantités modifiables, ajout depuis le catalogue, retour au calcul.
 * `items` = liste affichée ; `edited` = vrai si elle a été modifiée à la main ; `onChange(liste | null)`
 * (null = revenir à la liste calculée).
 */
export function BundleEditor({ items, edited, onChange, emptyText = 'Rien à emporter.' }) {
  const [add, setAdd] = useState(BAG_PRODUCTS[0].id);
  const setQty = (idx, qty) => onChange(items.map((it, i) => (i === idx ? { ...it, qty: Math.max(0, qty) } : it)).filter((it) => it.qty > 0));
  const addItem = () => {
    const p = BAG_PRODUCTS.find((x) => x.id === add);
    if (!p) return;
    const at = items.findIndex((i) => i.id === p.id);
    if (at >= 0) onChange(items.map((it, i) => (i === at ? { ...it, qty: it.qty + 1 } : it)));
    else onChange([...items, { id: p.id, name: p.name, category: p.category, qty: 1, carbs: p.carbs, sodium: p.sodium, fluid: p.fluid }]);
  };
  return (
    <div>
      {items.length === 0 ? (
        <p className="text-[12px] text-ink-500 py-1">{emptyText}</p>
      ) : (
        <ul>
          {items.map((it, i) => (
            <li key={it.id} className="flex items-center gap-1 min-h-[44px] border-b border-dashed border-ink-700 last:border-b-0">
              <span className="flex-1 min-w-0 text-[13px] text-ink-100 leading-snug">
                {it.name}
                <span className="block text-[11px] text-ink-500">{it.carbs ? `${it.carbs} g glu` : ''}{it.carbs && it.fluid ? ' · ' : ''}{it.fluid ? `${it.fluid} ml` : ''}</span>
              </span>
              <button type="button" aria-label={`Retirer un ${it.name}`} onClick={() => setQty(i, it.qty - 1)} className="w-10 min-h-[44px] text-[20px] text-ink-300">−</button>
              <span className="w-7 text-center font-technor text-[20px] tabular-nums text-ink-50">{it.qty}</span>
              <button type="button" aria-label={`Ajouter un ${it.name}`} onClick={() => setQty(i, it.qty + 1)} className="w-10 min-h-[44px] text-[20px] text-ink-300">+</button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[12px] font-semibold text-ink-200 tabular-nums">{totalsLine(items)}</p>
      <div className="mt-2 flex gap-1.5">
        <select
          aria-label="Produit à ajouter"
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          className="flex-1 min-w-0 bg-ink-950 border border-ink-800 rounded min-h-[44px] px-2 text-[13px] text-ink-50 focus:border-volt-500 focus:outline-none"
        >
          {BAG_PRODUCTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button type="button" onClick={addItem} className="shrink-0 min-h-[44px] px-3 rounded border border-volt-500 text-[12px] font-extrabold uppercase italic text-volt-500">
          Ajouter
        </button>
      </div>
      {edited && (
        <button type="button" onClick={() => onChange(null)} className="mt-1 min-h-[44px] text-[12px] font-semibold text-ink-300 underline underline-offset-2">
          Revenir à la liste calculée
        </button>
      )}
    </div>
  );
}
