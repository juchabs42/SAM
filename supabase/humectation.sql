-- =============================================================================
-- SAM — humectation foliaire heure par heure (mis à jour le 05/12/2026)
-- -----------------------------------------------------------------------------
-- Plus d'humectation estimée à partir de l'humidité de l'air : une heure est humide s'il pleut
-- ou si le capteur d'humectation du feuillage de la station (code 'hum', %) atteint 50 %.
-- Sans capteur, l'heure n'est pas qualifiée (null) et aucune contamination n'est calculée.
-- =============================================================================
create or replace function sam_private.humectation_horaire(p_station text, p_debut timestamptz, p_fin timestamptz, p_seuil real default 50)
returns table (heure timestamptz, t_moy real, hr_moy real, pluie real, humide boolean, capteur real)
language sql stable security definer set search_path = ''
as $$
  select date_trunc('hour', m.mesure_le) as heure,
         avg(m.t_air)::real,
         avg(m.hr)::real,
         sum(coalesce(m.pluie, 0))::real,
         case when sum(coalesce(m.pluie, 0)) > 0 then true
              when avg((m.autres ->> 'hum')::real) is null then null
              else avg((m.autres ->> 'hum')::real) >= p_seuil end,
         avg((m.autres ->> 'hum')::real)::real
  from public.station_mesures m
  where m.station_id = p_station and m.mesure_le >= p_debut and m.mesure_le < p_fin
  group by 1
  order by 1;
$$;
revoke all on function sam_private.humectation_horaire(text, timestamptz, timestamptz, real) from public, anon, authenticated;
