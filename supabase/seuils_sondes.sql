-- SAM · Seuils personnels des sondes de sol (tensiomètres, sondes capacitives), par compte et par station.
-- Chaque compte ne voit et ne modifie que ses propres seuils : un autre compte qui consulte la même
-- station ne les voit pas.
create table if not exists public.seuils_sondes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  station_id text not null,
  graphique text not null check (graphique in ('tensio-surface', 'tensio-profondeur', 'capa')),
  seuil_sec real,
  seuil_humide real,
  updated_at timestamptz not null default now(),
  primary key (user_id, station_id, graphique)
);
alter table public.seuils_sondes enable row level security;
drop policy if exists "seuils_sondes du compte" on public.seuils_sondes;
create policy "seuils_sondes du compte" on public.seuils_sondes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.seuils_sondes to authenticated;
