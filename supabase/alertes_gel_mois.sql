-- =============================================================================
-- SAM — alertes gel : mois choisis par chaque compte (exécuté le 09/12/2026)
-- Mon profil > Alertes gel : cases des mois ; par défaut février → avril. Hors de ces mois,
-- ni l'alerte du soir ni l'alerte sur mesure ne partent.
-- =============================================================================
alter table public.profils add column if not exists alertes_gel_mois smallint[] not null default '{2,3,4}';

create or replace function sam_private.gel_mois_ok(p_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select extract(month from now() at time zone 'Europe/Paris')::smallint
    = any (coalesce((select p.alertes_gel_mois from public.profils p where p.id = p_user), '{2,3,4}'::smallint[]));
$$;
-- sam_alertes_gel_mesures() et sam_alertes_gel_prevision() (alertes_gel.sql, formules.sql) :
-- condition ajoutée « and sam_private.gel_mois_ok(a.user_id) ».
