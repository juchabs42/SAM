-- =============================================================================
-- SAM — modèles maladies : heures d'une station (exécuté le 05/12/2026)
-- -----------------------------------------------------------------------------
-- Utilisé par l'outil Colletotrichum (js/tools/colletotrichum.js) : [heure (epoch), T, pluie, humide]
-- humide = pluie ou capteur d'humectation >= 50 % (sam_private.humectation_horaire), null sans capteur.
-- =============================================================================
create or replace function public.sam_humectation_station(p_station text, p_debut date, p_fin date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not (public.sam_voit_stations() or public.is_sam_admin()) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if p_fin < p_debut or p_fin - p_debut > 400 then raise exception 'Période invalide'; end if;
  return coalesce((select jsonb_agg(jsonb_build_array(extract(epoch from h.heure)::bigint, round(h.t_moy::numeric, 2), round(h.pluie::numeric, 2), h.humide) order by h.heure)
    from sam_private.humectation_horaire(p_station, p_debut::timestamp at time zone 'Europe/Paris', (p_fin + 1)::timestamp at time zone 'Europe/Paris') h), '[]'::jsonb);
end $$;
revoke all on function public.sam_humectation_station(text, date, date) from public, anon;
grant execute on function public.sam_humectation_station(text, date, date) to authenticated;
notify pgrst, 'reload schema';
