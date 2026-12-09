-- =============================================================================
-- SAM — bulletin hebdomadaire des conseillers (exécuté le 09/12/2026)
-- -----------------------------------------------------------------------------
-- bulletin_reglages : réglages SudExpé (full admin) — seuil des heures froides, et mois
--   où chaque bloc saisonnier paraît (gel, etp, pheno, tavelure, colletotrichum).
-- bulletin_abonnements : le bulletin de chaque conseiller (ou admin) : stations, valeurs,
--   variétés SudExpé, lieux et maladies. Envoi : fonction sam-bulletin, lundi 7 h.
-- =============================================================================
create table if not exists public.bulletin_reglages (
  id int primary key default 1 check (id = 1),
  seuil_gel real not null default 0 check (seuil_gel between -10 and 10),
  calendrier jsonb not null default '{"gel":[2,3,4],"etp":[4,5,6,7,8,9],"pheno":[3,4,5,6],"tavelure":[3,4,5,6],"colletotrichum":[5,6,7,8,9,10]}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.bulletin_reglages (id) values (1) on conflict do nothing;
alter table public.bulletin_reglages enable row level security;
drop policy if exists bulletin_reglages_lecture on public.bulletin_reglages;
create policy bulletin_reglages_lecture on public.bulletin_reglages for select to authenticated using (true);
drop policy if exists bulletin_reglages_full on public.bulletin_reglages;
create policy bulletin_reglages_full on public.bulletin_reglages for update to authenticated
  using ((select public.is_sam_full_admin())) with check ((select public.is_sam_full_admin()));
revoke all on public.bulletin_reglages from anon;
grant select, update on public.bulletin_reglages to authenticated;

create table if not exists public.bulletin_abonnements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  actif boolean not null default true,
  stations text[] not null default '{}',
  valeurs text[] not null default '{tmin,tmax,pluie,etp,gel}',
  varietes text[] not null default '{}',
  lieux jsonb not null default '[]'::jsonb,
  maladies text[] not null default '{tavelure,colletotrichum}',
  dernier_envoi date,
  updated_at timestamptz not null default now()
);
alter table public.bulletin_abonnements enable row level security;
drop policy if exists bulletin_abonnements_moi on public.bulletin_abonnements;
create policy bulletin_abonnements_moi on public.bulletin_abonnements for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select public.sam_role()) in ('conseiller', 'admin', 'full'));
revoke all on public.bulletin_abonnements from anon;
grant select, insert, update, delete on public.bulletin_abonnements to authenticated;

-- Destinataires (clé de service seulement) : conseillers et admins abonnés ; stations limitées
-- à celles dont ils voient la température. p_user : un seul compte (exemple), même inactif.
create or replace function public.sam_bulletin_destinataires(p_user uuid default null)
returns table (user_id uuid, email text, prenom text, stations jsonb, valeurs text[], varietes text[],
               lieux jsonb, maladies text[], dernier_envoi date)
language sql stable security definer set search_path = ''
as $$
  select b.user_id, u.email::text, p.prenom,
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nom', s.nom, 'latitude', s.latitude, 'longitude', s.longitude) order by s.nom)
              from public.stations s where s.id = any (b.stations) and s.installee
                and sam_private.voit_meteo(b.user_id, s.id)), '[]'::jsonb),
    b.valeurs, b.varietes, b.lieux, b.maladies, b.dernier_envoi
  from public.bulletin_abonnements b
  join auth.users u on u.id = b.user_id and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until < now())
  left join public.profils p on p.id = b.user_id
  where ((p_user is null and b.actif) or b.user_id = p_user)
    and (exists (select 1 from public.sam_conseillers c where c.email = lower(u.email))
      or exists (select 1 from public.sam_admins a where a.email = lower(u.email)));
$$;
revoke all on function public.sam_bulletin_destinataires(uuid) from public, anon, authenticated;

-- Semaine passée par station : T min, T max, pluie, heures (moyenne horaire) sous le seuil
create or replace function public.sam_bulletin_semaine(p_stations text[], p_debut date, p_fin date, p_seuil real)
returns table (station_id text, t_min real, t_max real, pluie real, heures_gel int)
language sql stable security definer set search_path = ''
as $$
  with m as (
    select x.station_id, x.mesure_le, x.t_air, x.pluie from public.station_mesures x
    where x.station_id = any (p_stations)
      and x.mesure_le >= p_debut::timestamp at time zone 'Europe/Paris'
      and x.mesure_le < (p_fin + 1)::timestamp at time zone 'Europe/Paris'
  ), h as (
    select m.station_id, date_trunc('hour', m.mesure_le) heure, avg(m.t_air) t from m group by 1, 2
  )
  select m.station_id, min(m.t_air)::real, max(m.t_air)::real, round(sum(coalesce(m.pluie, 0))::numeric, 1)::real,
    (select count(*)::int from h where h.station_id = m.station_id and h.t is not null and h.t < p_seuil)
  from m group by m.station_id;
$$;
revoke all on function public.sam_bulletin_semaine(text[], date, date, real) from public, anon, authenticated;

create or replace function public.sam_bulletin_marquer(p_ids uuid[], p_jour date)
returns void language sql security definer set search_path = ''
as $$ update public.bulletin_abonnements set dernier_envoi = p_jour where user_id = any (p_ids); $$;
revoke all on function public.sam_bulletin_marquer(uuid[], date) from public, anon, authenticated;
notify pgrst, 'reload schema';

-- Envoi du lundi : appels à 5 h 05 et 6 h 05 UTC (7 h de Paris en été et en hiver) ;
-- la fonction sam-bulletin n'envoie qu'à partir de 7 h de Paris, une fois par lundi.
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'sam-bulletin-lundi';
end $$;
select cron.schedule('sam-bulletin-lundi', '5 5,6 * * 1', $job$
  select net.http_post(
    url := 'https://kaenkiakgrkucdxticze.supabase.co/functions/v1/sam-bulletin',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-sam-cle', (select valeur from sam_private.reglages where cle = 'alertes_cle')),
    body := '{"mode":"hebdo"}'::jsonb,
    timeout_milliseconds := 120000
  );
$job$);
