// components/routes/RoutesHub.js — outil « Parcours » (28/11/2026) : tracer une trace à la main,
// générer des boucles, retrouver ses parcours et voir sa carte de chaleur personnelle.
import { useState } from 'react';
import UnderlineTabs from '../ui/UnderlineTabs';
import RoutePlanner from '../RoutePlanner';
import RouteBuilder from './RouteBuilder';
import SavedRoutes from './SavedRoutes';
import PersonalHeatmap from './PersonalHeatmap';

const TABS = [
  { id: 'build', label: 'Tracer' },
  { id: 'loops', label: 'Boucles' },
  { id: 'saved', label: 'Mes parcours' },
  { id: 'heat', label: 'Chaleur' },
];

export default function RoutesHub({ session, profile }) {
  const [tab, setTab] = useState('build');
  // Un parcours sauvegardé qu'on rouvre dans l'éditeur : { id, ... } passé à RouteBuilder.
  const [editing, setEditing] = useState(null);
  return (
    <div className="space-y-3">
      <UnderlineTabs ariaLabel="Parcours" value={tab} onChange={setTab} tabs={TABS} scrollable />
      {tab === 'build' && <RouteBuilder session={session} profile={profile} initialRoute={editing} onSaved={() => setEditing(null)} />}
      {tab === 'loops' && <RoutePlanner session={session} />}
      {tab === 'saved' && <SavedRoutes session={session} onOpen={(route) => { setEditing(route); setTab('build'); }} />}
      {tab === 'heat' && <PersonalHeatmap session={session} profile={profile} />}
    </div>
  );
}
