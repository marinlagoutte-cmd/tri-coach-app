// components/ui/BottomNav.js — barre du bas pleine largeur (noire en sombre, crème en clair), façon barre
// d'inscription du site UTR : onglet actif repéré par un parallélogramme incliné de 10° au-dessus de l'icône,
// libellés en italique capitales, bouton central d'actions rapides en parallélogramme bleu Étel.
import { House, CalendarDays, Target, TrendingUp, Wrench, X } from 'lucide-react';

// Le Coach (chat) n'est plus dans la barre : il s'ouvre par la bulle de l'en-tête (pages/index.js).
const ITEMS = {
  today: { Icon: House, key: 'today' },
  calendar: { Icon: CalendarDays, key: 'calendar' },
  objective: { Icon: Target, key: 'objective' },
  progress: { Icon: TrendingUp, key: 'progress' },
};

function NavItem({ id, label, active, onClick }) {
  const { Icon } = ITEMS[id];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative flex-1 min-w-0 min-h-[56px] px-0 flex flex-col items-center justify-center gap-1 transition-colors ${active ? 'text-ink-50' : 'text-ink-400'}`}
    >
      <span aria-hidden="true" className={`skew-utr-bg absolute top-0 h-[3px] w-8 transition-opacity ${active ? 'opacity-100' : 'opacity-0'}`} style={{ '--skew-bg': '#307BBF' }} />
      <Icon size={19} strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
      <span className={`max-w-full whitespace-nowrap text-[9px] leading-none tracking-tighter uppercase italic ${active ? 'font-extrabold' : 'font-bold'}`}>{label}</span>
    </button>
  );
}

export default function BottomNav({ activeTab, onChange, labels, actionsOpen, onToggleActions }) {
  return (
    <nav aria-label="Navigation principale" className="fixed bottom-0 inset-x-0 z-40 bg-ink-900 border-t border-ink-800 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-md flex items-center px-1 h-[56px]">
        <NavItem id="today" label={labels.today} active={activeTab === 'today'} onClick={() => onChange('today')} />
        <NavItem id="calendar" label={labels.calendar} active={activeTab === 'calendar'} onClick={() => onChange('calendar')} />
        <div className="w-[64px] flex justify-center shrink-0">
          <button
            type="button"
            onClick={onToggleActions}
            aria-expanded={actionsOpen}
            aria-label={actionsOpen ? 'Fermer les outils' : 'Outils'}
            className="skew-utr-bg -mt-5 w-[52px] h-[44px] flex items-center justify-center text-white active:scale-95 transition-transform shadow-glow"
            style={{ '--skew-bg': '#2C73B3' }}
          >
            {actionsOpen
              ? <X size={22} strokeWidth={2.6} aria-hidden="true" />
              : <Wrench size={22} strokeWidth={2.4} aria-hidden="true" />}
          </button>
        </div>
        <NavItem id="objective" label={labels.objective} active={activeTab === 'objective'} onClick={() => onChange('objective')} />
        <NavItem id="progress" label={labels.progress} active={activeTab === 'progress'} onClick={() => onChange('progress')} />
      </div>
    </nav>
  );
}
