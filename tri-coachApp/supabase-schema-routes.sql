-- Tri Coach — table "routes" (parcours tracés ou importés), pour une synchronisation future.
-- NE PAS EXÉCUTER MAINTENANT : aujourd'hui les parcours vivent dans le localStorage (lib/routes/store.js,
-- clé tri_saved_routes) et suivent le snapshot cloud de l'app (lib/cloudSync.js) comme les autres données.
-- À exécuter UNE FOIS, le jour où l'on passe à une vraie table : Supabase → SQL Editor → New query → Run.
--
-- Format aligné sur le parcours enregistré (lib/routes/model.js) :
--   points            [[lon, lat], …]        points de passage posés par l'athlète
--   straight_segments [bool, …]              un booléen par segment (vrai = ligne droite)
--   coordinates       [[lon, lat, ele?], …]  géométrie finale simplifiée (≈ 1 200 points au plus)
--   segments          [{from, to, straight}] tronçons de `coordinates` (pour dessiner les lignes droites en pointillé)

create table if not exists public.routes (
  id                text primary key,                 -- identifiant généré par l'app (« r_… »)
  user_id           uuid not null references auth.users(id) on delete cascade,
  name              text not null,
  sport             text not null check (sport in ('road', 'gravel', 'mtb', 'run', 'trail')),
  loop              text not null default 'none' check (loop in ('none', 'return', 'mirror')),
  points            jsonb not null,
  straight_segments jsonb not null default '[]'::jsonb,
  coordinates       jsonb not null,
  segments          jsonb,
  distance_km       double precision not null,
  ascent_m          integer,                          -- null = altitude inconnue (segments en ligne droite)
  descent_m         integer,
  surfaces          jsonb,                            -- répartition fournie par le routeur, sinon null
  slopes            jsonb,
  basemap           text,
  demo              boolean not null default false,   -- tracé du mode démonstration (altitude synthétique)
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists routes_user_created_idx on public.routes(user_id, created_at desc);

alter table public.routes enable row level security;

drop policy if exists "own routes" on public.routes;
create policy "own routes"
  on public.routes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
