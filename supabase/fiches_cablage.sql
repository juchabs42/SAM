-- =============================================================================
-- SAM — fiches de câblage des dataloggers Comsag SILO V4 (Administration → Fiche)
-- -----------------------------------------------------------------------------
-- Récapitulatif, station par station, de ce qui est branché sur la carte (bornes SND,
-- DEC, EXT, TMP/HYG, SENTEK) et de la position des switchs DEC1 à DEC3.
-- Indépendant de la table stations : une fiche peut exister avant que la station
-- soit déclarée, ou ne jamais l'être. Lecture et écriture : full admin seulement.
-- À coller dans Supabase > SQL Editor (relançable). Exécuté le 01/12/2026.
-- =============================================================================

create table if not exists public.fiches_cablage (
  id uuid primary key default gen_random_uuid(),
  nom text not null default '',
  code text,
  site text,
  parcelle text,
  culture text,
  gps text,
  date_pose date default current_date,
  installateur text,
  serie text,                                   -- n° de série du datalogger
  notes text,
  branchements jsonb not null default '{}',     -- { "SND1": {"o":"tensio","i":"30 cm"}, ... }
  switchs jsonb not null default '{}',          -- { "DEC2": "HBH" } seulement si différent du schéma
  verifs jsonb not null default '{}',           -- { "bat": true, "tx": false, ... }
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now(),
  modifie_par text default (auth.jwt() ->> 'email')
);

create or replace function public.fiches_cablage_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.modifie_le := now();
  new.modifie_par := coalesce(auth.jwt() ->> 'email', new.modifie_par);
  return new;
end $$;

drop trigger if exists fiches_cablage_touch on public.fiches_cablage;
create trigger fiches_cablage_touch before update on public.fiches_cablage
  for each row execute function public.fiches_cablage_touch();

alter table public.fiches_cablage enable row level security;
revoke all on public.fiches_cablage from anon;
grant select, insert, update, delete on public.fiches_cablage to authenticated;

drop policy if exists fiches_cablage_full_admin on public.fiches_cablage;
create policy fiches_cablage_full_admin on public.fiches_cablage for all to authenticated
  using (public.is_sam_full_admin()) with check (public.is_sam_full_admin());
