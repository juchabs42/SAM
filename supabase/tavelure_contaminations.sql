-- =============================================================================
-- SAM — contaminations tavelure calculées à partir des mesures des stations
-- -----------------------------------------------------------------------------
-- Exécuté le 04/12/2026. À relancer sans risque (create or replace).
--
-- Méthode : table de Mills révisée (MacHardy & Gadoury 1989, Phytopathology 79:304 ;
-- Stensvand et al. 1997, Phytopathology 87:1046), telle que publiée par l'OMAFRA :
--   - humectation estimée heure par heure : humide si pluie > 0 ou HR >= 90 %
--     (sam_private.humectation_horaire, Sentelhas et al. 2008) ;
--   - une période humide commence à la première heure humide et se termine quand l'air
--     redevient sec ; deux périodes séparées de moins de 8 h sèches n'en font qu'une
--     (les heures sèches ne comptent pas) ;
--   - seules comptent les périodes avec au moins 0,2 mm de pluie (projection des ascospores) ;
--   - température de la période = (T min + T max) / 2 pendant les heures humides ;
--   - gravité selon les heures humides requises à cette température (légère, moyenne, grave),
--     et date probable d'apparition des taches.
-- =============================================================================

-- Seuils (ascospores) : température arrondie au demi-degré
create or replace function sam_private.mills_seuils(p_t real)
returns table (legere real, moyenne real, grave real, taches_jours int)
language sql immutable set search_path = ''
as $$
  select * from (values
    (1, 40::real, 69::real, 93::real, null::int), (2, 34, 69, 93, null), (3, 30, 52, 65, null), (4, 27, 42, 57, null),
    (5, 21, 34, 50, null), (6, 18, 27, 44, 17), (7, 15, 23, 37, 17), (8, 13, 21, 34, 17), (9, 12, 17, 27, 17),
    (10, 11, 16, 26, 16), (11, 9, 14, 22, 15), (12, 8, 12, 20, 14), (13, 8, 12, 20, 14), (14, 7, 11, 19, 13),
    (15, 7, 11, 19, 12), (15.5, 6.5, 10, 17, 11), (16, 6, 9, 16, 10), (24, 6, 9, 16, 9), (24.5, 6.5, 9, 16, 9),
    (25, 8, 11, 18, 9), (25.5, 10, 14, 23, 9)
  ) as t(temp, legere, moyenne, grave, taches)
  where t.temp <= greatest(1, least(25.5, round(p_t * 2) / 2))
  order by t.temp desc
  limit 1;
$$;

create or replace function sam_private.tavelure_episodes(p_station text, p_debut timestamptz, p_fin timestamptz)
returns table (debut timestamptz, fin timestamptz, heures_humides int, pluie real, t_moy real,
               gravite text, taches_vers date, en_cours boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  h record;
  v_debut timestamptz; v_fin timestamptz; v_heures int := 0; v_pluie real := 0;
  v_tmin real; v_tmax real; v_sec int := 0; v_derniere timestamptz;
  s record;
begin
  select max(m.mesure_le) into v_derniere from public.station_mesures m where m.station_id = p_station;
  for h in
    select x.* from (
      select * from sam_private.humectation_horaire(p_station, p_debut - interval '2 days', least(p_fin, now()))
      union all  -- 8 heures sèches fictives après la fin : clôturent la dernière période
      select date_trunc('hour', least(p_fin, now())) + k * interval '1 hour', null::real, null::real, 0::real, false, null::real
      from generate_series(1, 8) k
    ) x order by x.heure
  loop
    if h.humide then
      if v_debut is null then v_debut := h.heure; v_heures := 0; v_pluie := 0; v_tmin := null; v_tmax := null; end if;
      v_heures := v_heures + 1; v_sec := 0; v_fin := h.heure + interval '1 hour';
      v_pluie := v_pluie + coalesce(h.pluie, 0);
      if h.t_moy is not null then v_tmin := least(coalesce(v_tmin, h.t_moy), h.t_moy); v_tmax := greatest(coalesce(v_tmax, h.t_moy), h.t_moy); end if;
    elsif v_debut is not null then
      v_sec := v_sec + 1;
      if v_sec >= 8 then
        if v_pluie >= 0.2 and v_fin >= p_debut then
          select * into s from sam_private.mills_seuils(((v_tmin + v_tmax) / 2)::real);
          debut := v_debut; fin := v_fin; heures_humides := v_heures; pluie := round(v_pluie::numeric, 1)::real;
          t_moy := round(((v_tmin + v_tmax) / 2)::numeric, 1)::real;
          gravite := case when v_heures >= s.grave then 'grave' when v_heures >= s.moyenne then 'moyenne'
                          when v_heures >= s.legere then 'legere' else 'aucune' end;
          taches_vers := case when gravite <> 'aucune' and s.taches_jours is not null
                              then ((v_debut at time zone 'Europe/Paris')::date + s.taches_jours) end;
          -- Période encore ouverte : la station n'a pas encore 8 h sèches mesurées après elle
          en_cours := v_derniere is null or v_derniere < v_fin + interval '8 hours';
          return next;
        end if;
        v_debut := null; v_sec := 0;
      end if;
    end if;
  end loop;
end $$;
revoke all on function sam_private.mills_seuils(real) from public, anon, authenticated;
revoke all on function sam_private.tavelure_episodes(text, timestamptz, timestamptz) from public, anon, authenticated;

-- Pour le site : comptes qui voient les Outils SAM (outil Tavelure) ou administrateurs
create or replace function public.sam_tavelure_contaminations(p_station text, p_debut date, p_fin date)
returns table (debut timestamptz, fin timestamptz, heures_humides int, pluie real, t_moy real,
               gravite text, taches_vers date, en_cours boolean)
language sql stable security definer set search_path = ''
as $$
  select e.* from sam_private.tavelure_episodes(p_station,
      (p_debut::timestamp at time zone 'Europe/Paris'), ((p_fin + 1)::timestamp at time zone 'Europe/Paris')) e
  where auth.uid() is not null and (public.sam_voit_outils() or public.is_sam_admin())
    and exists (select 1 from public.stations s where s.id = p_station and s.installee);
$$;
revoke all on function public.sam_tavelure_contaminations(text, date, date) from public, anon;
grant execute on function public.sam_tavelure_contaminations(text, date, date) to authenticated;

-- Stations proposées dans l'outil (nom seulement, sans les mesures)
create or replace function public.sam_tavelure_stations()
returns table (id text, nom text)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.nom from public.stations s
  where auth.uid() is not null and (public.sam_voit_outils() or public.is_sam_admin())
    and s.installee and s.active
  order by s.nom;
$$;
revoke all on function public.sam_tavelure_stations() from public, anon;
grant execute on function public.sam_tavelure_stations() to authenticated;

notify pgrst, 'reload schema';
