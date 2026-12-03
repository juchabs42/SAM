-- =============================================================================
-- SAM — groupes de comptes (Administration > Comptes)
-- -----------------------------------------------------------------------------
-- À coller dans Supabase > SQL Editor > New query, puis Run (relançable).
-- Exécuté le 03/12/2026.
--
-- Classement des comptes par structure (Cofruid'oc, SICA des Vergers de Mauguio…),
-- pour savoir à quelle structure chaque compte est rattaché. Un compte appartient
-- au plus à un groupe. Rattachement par adresse mail (possible dès l'invitation).
-- Lecture et écriture réservées aux full admins ; sans effet sur les droits d'accès.
-- =============================================================================

create table if not exists public.sam_groupes_comptes (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (char_length(btrim(nom)) between 1 and 80),
  cree_le timestamptz not null default now()
);
create unique index if not exists sam_groupes_comptes_nom_idx on public.sam_groupes_comptes (lower(btrim(nom)));

create table if not exists public.sam_groupe_membres (
  email text primary key check (email = lower(email)),
  groupe_id uuid not null references public.sam_groupes_comptes (id) on delete cascade,
  maj_le timestamptz not null default now()
);
create index if not exists sam_groupe_membres_groupe_idx on public.sam_groupe_membres (groupe_id);

alter table public.sam_groupes_comptes enable row level security;
alter table public.sam_groupe_membres enable row level security;
drop policy if exists sam_groupes_comptes_full on public.sam_groupes_comptes;
create policy sam_groupes_comptes_full on public.sam_groupes_comptes
  for all to authenticated using ((select public.is_sam_full_admin())) with check ((select public.is_sam_full_admin()));
drop policy if exists sam_groupe_membres_full on public.sam_groupe_membres;
create policy sam_groupe_membres_full on public.sam_groupe_membres
  for all to authenticated using ((select public.is_sam_full_admin())) with check ((select public.is_sam_full_admin()));
revoke all on public.sam_groupes_comptes, public.sam_groupe_membres from anon;
grant select, insert, update, delete on public.sam_groupes_comptes, public.sam_groupe_membres to authenticated;

notify pgrst, 'reload schema';
