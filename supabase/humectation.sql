-- =============================================================================
-- SAM — humectation foliaire estimée (exécuté le 04/12/2026)
-- -----------------------------------------------------------------------------
-- Une heure est comptée humide si l'humidité de l'air atteint 90 % ou s'il pleut
-- (seuil constant HR >= 90 %, Sentelhas et al. 2008, Agric. For. Meteorol. 148 : 392-400 ;
-- erreur moyenne de 1,2 à 1,9 h par jour). Le site fait le même calcul (Données > Météo).
-- Cette fonction servira aux détections de contamination côté serveur (alertes).
-- =============================================================================
create or replace function sam_private.humectation_horaire(p_station text, p_debut timestamptz, p_fin timestamptz, p_seuil real default 90)
returns table (heure timestamptz, t_moy real, hr_moy real, pluie real, humide boolean, capteur real)
language sql stable security definer set search_path = ''
as $$
  select date_trunc('hour', m.mesure_le) as heure,
         avg(m.t_air)::real,
         avg(m.hr)::real,
         sum(coalesce(m.pluie, 0))::real,
         case when sum(coalesce(m.pluie, 0)) > 0 then true
              when avg(m.hr) is null then null
              else avg(m.hr) >= p_seuil end,
         avg((m.autres ->> 'hum')::real)::real
  from public.station_mesures m
  where m.station_id = p_station and m.mesure_le >= p_debut and m.mesure_le < p_fin
  group by 1
  order by 1;
$$;
revoke all on function sam_private.humectation_horaire(text, timestamptz, timestamptz, real) from public, anon, authenticated;
