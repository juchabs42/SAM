// Modèles maladies et ravageurs, sommes de froid et de chaleur — données communes :
// heures Open-Meteo d'un lieu (passé et prévisions), mesures heure par heure d'une station,
// commune d'une station (prévisions et compléments Open-Meteo), températures du jour, degrés-jours.
// Humectation : station = capteur d'humectation (≥ 50 %) ou pluie ; lieu = probabilité d'humectation
// Open-Meteo (≥ 50 %) ou pluie. Jamais d'humectation estimée à partir de l'humidité de l'air.
import { addDaysISO, storage } from '../core/util.js';
import { searchPlaces } from '../core/places.js';

export const HUMECT_SEUIL = 50;
export const JOURS_PREVISION = 7;
const HEURE = 3600000;
export const jourParis = ms => new Date(ms).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });

// ---------------------------------------------------------------------------
// Open-Meteo
// ---------------------------------------------------------------------------
const VARIABLES = { t: 'temperature_2m', pluie: 'precipitation', lwp: 'leaf_wetness_probability' };
const cache = new Map();

function heuresDe(hourly, champs) {
  return hourly.time.map((t, i) => {
    const h = { ms: t * 1000 };
    champs.forEach(c => { h[c] = hourly[VARIABLES[c]]?.[i] ?? null; });
    if (champs.includes('pluie')) h.pluie = h.pluie ?? 0;
    return h;
  });
}
async function lireJson(urls) {
  let derniere = null;
  for (const url of urls) {
    try {
      const r = await fetch(url);
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.reason || `Erreur ${r.status}`);
      return j;
    } catch (e) { derniere = e; }
  }
  throw derniere;
}
const memoriser = (cle, promesse) => {
  if (!cache.has(cle)) cache.set(cle, promesse().catch(e => { cache.delete(cle); throw e; }));
  return cache.get(cle);
};
const coord = v => Number(v).toFixed(4);

/**
 * Heures passées d'un lieu (archives des prévisions Open-Meteo), en temps universel : de la veille de `debut`
 * (pour avoir le jour `debut` entier à l'heure de Paris) au jour `fin`. Les jours se lisent avec jourParis.
 */
export function meteoPasse(lieu, debut, fin, champs = ['t']) {
  const params = new URLSearchParams({ latitude: coord(lieu.latitude), longitude: coord(lieu.longitude), start_date: addDaysISO(debut, -1), end_date: fin, hourly: champs.map(c => VARIABLES[c]).join(','), timezone: 'UTC', timeformat: 'unixtime' });
  return memoriser(`p|${params}`, async () => heuresDe((await lireJson([
    `https://historical-forecast-api.open-meteo.com/v1/forecast?${params}`,
    `https://api.open-meteo.com/v1/forecast?${params}`
  ])).hourly, champs));
}

/** Prévisions d'un lieu : 2 jours passés, aujourd'hui et les 7 prochains jours (gardées 30 min). */
export function meteoPrevision(lieu, champs = ['t']) {
  const params = new URLSearchParams({ latitude: coord(lieu.latitude), longitude: coord(lieu.longitude), past_days: 2, forecast_days: JOURS_PREVISION + 1, hourly: champs.map(c => VARIABLES[c]).join(','), timezone: 'UTC', timeformat: 'unixtime' });
  return memoriser(`f|${params}|${Math.floor(Date.now() / 1800000)}`, async () => heuresDe((await lireJson([`https://api.open-meteo.com/v1/forecast?${params}`])).hourly, champs));
}

/** Prévisions de plusieurs lieux en une seule requête : un tableau d'heures par lieu, dans l'ordre. */
export async function meteoPrevisionLieux(lieux, champs = ['t']) {
  if (!lieux.length) return [];
  const params = new URLSearchParams({
    latitude: lieux.map(l => coord(l.latitude)).join(','), longitude: lieux.map(l => coord(l.longitude)).join(','),
    past_days: 2, forecast_days: JOURS_PREVISION + 1, hourly: champs.map(c => VARIABLES[c]).join(','), timezone: 'UTC', timeformat: 'unixtime'
  });
  const j = await memoriser(`f|${params}|${Math.floor(Date.now() / 1800000)}`, () => lireJson([`https://api.open-meteo.com/v1/forecast?${params}`]));
  return (Array.isArray(j) ? j : [j]).map(r => heuresDe(r.hourly, champs));
}

// ---------------------------------------------------------------------------
// Stations
// ---------------------------------------------------------------------------
/** Mesures heure par heure d'une station : [{ ms, t, pluie, humide }] (humide = null sans capteur ni pluie). */
export async function heuresStation(sb, station, debut, fin) {
  const res = [];
  for (let d = debut; d <= fin; d = addDaysISO(d, 400)) {
    const f = addDaysISO(d, 399) < fin ? addDaysISO(d, 399) : fin;
    const { data, error } = await sb.rpc('sam_humectation_station', { p_station: station, p_debut: d, p_fin: f });
    if (error) throw new Error(error.message);
    (data || []).forEach(([e, t, pluie, humide]) => res.push({ ms: e * 1000, t: t == null ? null : Number(t), pluie: Number(pluie) || 0, humide }));
  }
  return res;
}

/** Stations proposées (comptes qui voient les stations) : [{ id, nom, commune, latitude, longitude }]. */
export async function stationsProposees(ctx) {
  if (!ctx.supabase || !(ctx.voitStations || ctx.isAdmin)) return [];
  const { data, error } = await ctx.supabase.rpc('sam_tavelure_stations');
  return !error && data?.length ? data : [];
}

/**
 * Commune d'une station, pour ses prévisions et pour compléter ses mesures : la commune de ce nom
 * la plus proche de la station (homonyme lointain écarté), sinon la position de la station.
 * Gardée d'une visite à l'autre.
 */
export async function lieuStation(st) {
  const memo = storage.get('meteo.communes', null) || {};
  const cle = `${st.id}|${st.commune || ''}|${st.latitude},${st.longitude}`;
  if (memo[cle]) return memo[cle];
  let lieu = null;
  const nom = String(st.commune || '').replace(/\s*\(\d{2,3}\)\s*$/, '').trim();
  if (nom) {
    try {
      const d = pl => (st.latitude == null ? 0 : (pl.latitude - st.latitude) ** 2 + (pl.longitude - st.longitude) ** 2);
      lieu = (await searchPlaces(nom)).sort((a, b) => d(a) - d(b))[0] || null;
      if (lieu && st.latitude != null && d(lieu) > 0.25) lieu = null;
    } catch { /* position de la station */ }
  }
  if (!lieu && st.latitude != null) lieu = { name: nom || st.nom, latitude: st.latitude, longitude: st.longitude };
  if (lieu) {
    lieu = { id: lieu.id || `st-${st.id}`, name: lieu.name, admin2: lieu.admin2 || '', latitude: Number(lieu.latitude), longitude: Number(lieu.longitude) };
    memo[cle] = lieu;
    storage.set('meteo.communes', memo);
  }
  return lieu;
}

// ---------------------------------------------------------------------------
// Températures
// ---------------------------------------------------------------------------
/** Jours (Europe/Paris) d'une série horaire : Map jour → { tmin, tmax, n, froid (heures < 7,2 °C) }. */
export function joursTemperature(heures, seuilFroid = 7.2) {
  const jours = new Map();
  heures.forEach(h => {
    if (h.t == null || !Number.isFinite(h.t)) return;
    const j = jourParis(h.ms);
    const d = jours.get(j) || { tmin: h.t, tmax: h.t, n: 0, froid: 0 };
    d.tmin = Math.min(d.tmin, h.t); d.tmax = Math.max(d.tmax, h.t); d.n += 1;
    if (h.t < seuilFroid) d.froid += 1;
    jours.set(j, d);
  });
  return jours;
}

/**
 * Série horaire d'une station complétée par Open-Meteo : chaque jour où la station a moins de 20 heures
 * de température est remplacé par les heures Open-Meteo de sa commune. Renvoie { heures, completes: [jours] }.
 */
export function completer(mesures, secours, debut, fin) {
  const nParJour = new Map();
  mesures.forEach(h => { if (h.t != null) { const j = jourParis(h.ms); nParJour.set(j, (nParJour.get(j) || 0) + 1); } });
  const garde = j => (nParJour.get(j) || 0) >= 20;
  const completes = new Set();
  const heures = [
    ...mesures.filter(h => { const j = jourParis(h.ms); return j >= debut && j <= fin && garde(j); }),
    ...secours.filter(h => { const j = jourParis(h.ms); const ok = j >= debut && j <= fin && !garde(j); if (ok) completes.add(j); return ok; })
  ].sort((a, b) => a.ms - b.ms);
  return { heures, completes: [...completes].sort() };
}

/**
 * Degrés-jours d'une journée, méthode du sinus simple avec coupure horizontale
 * (seuil bas `bas`, seuil haut `haut`), d'après les températures minimale et maximale.
 */
export function djSinus(tmin, tmax, bas, haut = Infinity) {
  if (tmin == null || tmax == null) return 0;
  if (tmax < tmin) [tmin, tmax] = [tmax, tmin];
  if (tmax <= bas) return 0;
  if (tmin >= haut) return haut - bas;
  const moy = (tmax + tmin) / 2;
  if (tmin >= bas && tmax <= haut) return moy - bas;
  const a = (tmax - tmin) / 2;
  const t1 = tmin < bas ? Math.asin((bas - moy) / a) : -Math.PI / 2;
  if (tmax <= haut) return ((moy - bas) * (Math.PI / 2 - t1) + a * Math.cos(t1)) / Math.PI;
  const t2 = Math.asin((haut - moy) / a);
  return ((moy - bas) * (t2 - t1) + a * (Math.cos(t1) - Math.cos(t2)) + (haut - bas) * (Math.PI / 2 - t2)) / Math.PI;
}

/** Heures passées (terminées avant maintenant) puis heures prévues, sans doublon. */
export function passeEtPrevu(passees, prevues, maintenant = Date.now()) {
  return [
    ...passees.filter(h => h.ms + HEURE <= maintenant),
    ...(prevues || []).filter(h => h.ms + HEURE > maintenant)
  ];
}
