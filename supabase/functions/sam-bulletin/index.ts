// =============================================================================
// SAM · Fonction Supabase « sam-bulletin » : bulletin hebdomadaire des conseillers
// -----------------------------------------------------------------------------
// - Tâche automatique (supabase/bulletin.sql), le lundi : mode « hebdo », clé x-sam-cle.
//   Envoi à 7 h (heure de Paris) aux conseillers et admins abonnés, une fois par lundi.
// - Site (compte connecté) : action « exemple » : le bulletin du compte, envoyé à son adresse,
//   avec tous les blocs choisis, même hors saison.
// Contenu (réglages du conseiller, Mon profil > Bulletin hebdomadaire) :
//   1. semaine passée par station : T min, T max, pluie (mesures), ETP (Open-Meteo),
//      heures sous le seuil (mesures, moyenne horaire) ;
//   2. 7 jours à venir par station (Open-Meteo au point de la station) ;
//   3. phénologie : derniers stades des parcelles SudExpé des variétés choisies, écart à N-1 ;
//   4. maladies, 7 jours à venir, par lieu : tavelure (table de Mills révisée) et
//      Colletotrichum (VDS de Katsurayama et Boneti, somme sur 3 jours).
// Blocs saisonniers (gel, etp, pheno, tavelure, colletotrichum) : mois réglés par SudExpé
// (Administration > Bulletin, table bulletin_reglages), comme le seuil des heures froides.
// Déploiement : « Verify JWT » désactivé (la fonction vérifie elle-même l'appelant).
// =============================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
// deno-lint-ignore no-explicit-any
type Any = any;
const SITE = 'https://sam.juju-chabat42.workers.dev';
const ROUGE = '#a20117';

function adminKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
  const first = Object.values(keys)[0];
  if (typeof first === 'string') return first;
  throw new Error('Clé d\'administration Supabase introuvable.');
}
const reglage = async (admin: Any, cle: string): Promise<string | null> => {
  const { data, error } = await admin.rpc('sam_alertes_reglage', { p_cle: cle });
  if (error) throw error;
  return data ?? null;
};

// ---- Dates (heure de Paris)
const JOUR = 86400000;
const jourParis = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const ajoute = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * JOUR).toISOString().slice(0, 10);
const jourSemaine = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = dimanche
const dateLongue = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateCourte = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const jourCourt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const quand = (ms: number) => `${new Date(ms).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric' })}, ${new Date(ms).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit' }).replace(/\s?h?$/, '')} h`;
const fr = (n: number | null | undefined, d = 1) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−'));
const echappe = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

// ---- Open-Meteo
const cacheMeteo = new Map<string, Promise<Any>>();
function meteoStation(lat: number, lon: number) {
  const cle = `s:${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (!cacheMeteo.has(cle)) {
    const p = new URLSearchParams({ latitude: String(lat), longitude: String(lon), timezone: 'Europe/Paris', past_days: '10', forecast_days: '8',
      daily: 'temperature_2m_min,temperature_2m_max,precipitation_sum,et0_fao_evapotranspiration', hourly: 'temperature_2m' });
    cacheMeteo.set(cle, fetch(`https://api.open-meteo.com/v1/forecast?${p}`).then(r => r.json()));
  }
  return cacheMeteo.get(cle) as Promise<Any>;
}
function meteoMaladies(lat: number, lon: number) {
  const cle = `m:${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (!cacheMeteo.has(cle)) {
    const p = new URLSearchParams({ latitude: String(lat), longitude: String(lon), timezone: 'UTC', timeformat: 'unixtime', past_days: '3', forecast_days: '8',
      hourly: 'temperature_2m,precipitation,leaf_wetness_probability' });
    cacheMeteo.set(cle, fetch(`https://api.open-meteo.com/v1/forecast?${p}`).then(r => r.json()));
  }
  return cacheMeteo.get(cle) as Promise<Any>;
}

// ---- Tavelure : table de Mills révisée (comme js/tools/maladies.js)
const MILLS = [
  [1, 40, 69, 93, null], [2, 34, 69, 93, null], [3, 30, 52, 65, null], [4, 27, 42, 57, null],
  [5, 21, 34, 50, null], [6, 18, 27, 44, 17], [7, 15, 23, 37, 17], [8, 13, 21, 34, 17], [9, 12, 17, 27, 17],
  [10, 11, 16, 26, 16], [11, 9, 14, 22, 15], [12, 8, 12, 20, 14], [13, 8, 12, 20, 14], [14, 7, 11, 19, 13],
  [15, 7, 11, 19, 12], [15.5, 6.5, 10, 17, 11], [16, 6, 9, 16, 10], [24, 6, 9, 16, 9], [24.5, 6.5, 9, 16, 9],
  [25, 8, 11, 18, 9], [25.5, 10, 14, 23, 9]
] as const;
function mills(t: number) {
  const r = Math.max(1, Math.min(25.5, Math.round(t * 2) / 2));
  const l = [...MILLS].reverse().find(x => x[0] <= r)!;
  return { legere: l[1], moyenne: l[2], grave: l[3] };
}
type Heure = { ms: number; t: number | null; pluie: number; lwp: number | null };
const humide = (h: Heure) => h.pluie > 0 || (h.lwp != null && h.lwp >= 50);
function heuresMaladies(j: Any): Heure[] {
  const h = j?.hourly;
  if (!h?.time) return [];
  return h.time.map((t: number, i: number) => ({ ms: t * 1000, t: h.temperature_2m[i], pluie: h.precipitation[i] ?? 0, lwp: h.leaf_wetness_probability[i] }));
}
/** Pire contamination de tavelure annoncée (période humide qui se termine après maintenant). */
function tavelurePrevue(heures: Heure[]) {
  const maintenant = Date.now();
  const fin = (heures.at(-1)?.ms ?? 0) + 3600000;
  const suite = [...heures, ...Array.from({ length: 8 }, (_, k) => ({ ms: fin + k * 3600000, t: null, pluie: 0, lwp: 0 }))];
  const RANG: Record<string, number> = { grave: 3, moyenne: 2, legere: 1 };
  let pire: { gravite: string; debut: number } | null = null;
  let ep: Any = null;
  let sec = 0;
  for (const h of suite) {
    if (humide(h)) {
      if (!ep) ep = { debut: h.ms, heures: 0, pluie: 0, tmin: null, tmax: null };
      ep.heures++; sec = 0; ep.fin = h.ms + 3600000; ep.pluie += h.pluie || 0;
      if (h.t != null) { ep.tmin = ep.tmin == null ? h.t : Math.min(ep.tmin, h.t); ep.tmax = ep.tmax == null ? h.t : Math.max(ep.tmax, h.t); }
    } else if (ep && ++sec >= 8) {
      if (ep.pluie >= 0.2 && ep.fin > maintenant && ep.tmin != null) {
        const s = mills((ep.tmin + ep.tmax) / 2);
        const g = ep.heures >= s.grave ? 'grave' : ep.heures >= s.moyenne ? 'moyenne' : ep.heures >= s.legere ? 'legere' : '';
        if (g && (!pire || RANG[g] > RANG[pire.gravite])) pire = { gravite: g, debut: ep.debut };
      }
      ep = null; sec = 0;
    }
  }
  return pire;
}
// ---- Colletotrichum : VDS (Katsurayama et Boneti 2006), somme sur 3 jours (comme js/tools/colletotrichum.js)
function vds(heures: number, t: number | null) {
  if (t == null || heures < 10 || t < 8) return 0;
  const ligne = t > 18 ? 3 : t > 15 ? 2 : t > 12 ? 1 : 0;
  return [[0, 0.5], [0.5, 1], [1, 1.5], [1.5, 2]][ligne][heures > 20 ? 1 : 0];
}
/** Pire niveau des 7 prochains jours et premier jour où il est atteint. */
function colletoPrevu(heures: Heure[], aujourdhui: string) {
  const parJour = new Map<string, number>();
  let ep: Any = null;
  let sec = 0;
  const fermer = () => {
    if (ep && ep.pluie >= 0.2) {
      const j = jourParis(ep.debut);
      parJour.set(j, Math.max(parJour.get(j) || 0, vds(ep.heures, ep.n ? ep.somme / ep.n : null)));
    }
    ep = null; sec = 0;
  };
  for (const h of heures) {
    if (humide(h)) {
      if (!ep) ep = { debut: h.ms, heures: 0, pluie: 0, somme: 0, n: 0 };
      ep.heures++; sec = 0; ep.pluie += h.pluie || 0;
      if (h.t != null) { ep.somme += h.t; ep.n++; }
    } else if (ep && ++sec > 4) fermer();
  }
  fermer();
  let pire: { niveau: string; jour: string } | null = null;
  for (let k = 0; k < 7; k++) {
    const j = ajoute(aujourdhui, k);
    const s = [0, 1, 2].reduce((t, d) => t + (parJour.get(ajoute(j, -d)) || 0), 0);
    const n = s >= 2.5 ? 'critique' : s >= 0.5 ? 'vigilance' : '';
    if (n && (!pire || (n === 'critique' && pire.niveau !== 'critique'))) pire = { niveau: n, jour: j };
  }
  return pire;
}

// ---- Phénologie
const STADES = ['C', 'C3', 'D', 'E', 'E2', 'F', 'F2', 'G', 'H', 'I', 'J'];
const STADE_LABEL: Record<string, string> = {
  C: 'C — éclatement des bourgeons', C3: 'C3 — oreille de souris', D: 'D — bouton vert', E: 'E — bouton rose', E2: 'E2 — ballonnets',
  F: 'F — début floraison', F2: 'F2 — pleine floraison', G: 'G — floraison déclinante', H: 'H — fin floraison', I: 'I — nouaison', J: 'J — taille noisette'
};
export const VARIETES: Record<string, string> = { gala: 'Gala', golden: 'Golden Delicious', pinklady: 'Cripps Pink / Pink Lady', joya: 'Joya', reine: 'Reine des reinettes', granny: 'Granny Smith', ariane: 'Ariane', dalinette: 'Dalinette', opal: 'Opal' };
const cleVariete = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const nomVariete = (p: Any) => (p.variety === 'other' ? (p.custom_variety_name || '') : (VARIETES[p.variety] || p.variety || '')).trim();

async function phenologie(admin: Any, varietes: string[], annee: number) {
  if (!varietes.length) return [];
  const voulues = new Set(varietes.map(cleVariete));
  const { data: parcelles } = await admin.from('pheno_parcels').select('id,exploitation,name,variety,custom_variety_name').ilike('exploitation', 'SudExp%');
  const retenues = (parcelles ?? []).filter((p: Any) => voulues.has(cleVariete(nomVariete(p))));
  if (!retenues.length) return [];
  const { data: obs } = await admin.from('pheno_observations').select('parcel_id,obs_date,stage,bud_percentage')
    .in('parcel_id', retenues.map((p: Any) => p.id)).gte('obs_date', `${annee - 1}-01-01`);
  const lignes = [];
  for (const p of retenues) {
    const toutes = (obs ?? []).filter((o: Any) => o.parcel_id === p.id).sort((a: Any, b: Any) => a.obs_date.localeCompare(b.obs_date));
    const cette = toutes.filter((o: Any) => o.obs_date.startsWith(String(annee)));
    if (!cette.length) continue;
    const rang = (o: Any) => STADES.indexOf(o.stage) * 100 + Number(o.bud_percentage || 50);
    const derniere = [...cette].sort((a: Any, b: Any) => rang(b) - rang(a) || b.obs_date.localeCompare(a.obs_date))[0];
    const cle = (o: Any) => `${o.stage}|${Number(o.bud_percentage || 50)}`;
    const avant = toutes.find((o: Any) => o.obs_date.startsWith(String(annee - 1)) && cle(o) === cle(derniere));
    const premier = cette.find((o: Any) => cle(o) === cle(derniere));
    const doy = (iso: string) => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.UTC(Number(iso.slice(0, 4)), 0, 1)) / JOUR);
    lignes.push({
      variete: nomVariete(p), parcelle: p.name, stade: STADE_LABEL[derniere.stage] || derniere.stage,
      pct: Number(derniere.bud_percentage || 50), date: derniere.obs_date,
      ecart: avant && premier ? doy(avant.obs_date) - doy(premier.obs_date) : null
    });
  }
  return lignes.sort((a, b) => a.variete.localeCompare(b.variete, 'fr') || a.parcelle.localeCompare(b.parcelle, 'fr'));
}

// ---- Construction du bulletin
type Reglages = { seuil_gel: number; calendrier: Record<string, number[]> };
async function construire(admin: Any, d: Any, reg: Reglages, tout: boolean) {
  const aujourdhui = jourParis(Date.now());
  const mois = Number(aujourdhui.slice(5, 7));
  const enSaison = (bloc: string) => tout || (reg.calendrier?.[bloc] || []).includes(mois);
  // Semaine passée : du lundi au dimanche précédents
  const decal = (jourSemaine(aujourdhui) + 6) % 7; // jours depuis lundi
  const lundi = ajoute(aujourdhui, -decal - 7);
  const dimanche = ajoute(lundi, 6);
  const seuil = Number(reg.seuil_gel ?? 0);
  const seuilTxt = `${fr(seuil, seuil % 1 ? 1 : 0)} °C`;
  const v = new Set<string>(d.valeurs || []);
  const cols = [
    v.has('tmin') && 'tmin', v.has('tmax') && 'tmax', v.has('pluie') && 'pluie',
    v.has('etp') && enSaison('etp') && 'etp', v.has('gel') && enSaison('gel') && 'gel'
  ].filter(Boolean) as string[];
  const TITRES: Record<string, string> = { tmin: 'T min', tmax: 'T max', pluie: 'Pluie', etp: 'ETP', gel: `Heures &lt; ${echappe(seuilTxt)}` };
  const stations: Any[] = d.stations || [];

  // Mesures de la semaine et prévisions
  const { data: semaine } = stations.length
    ? await admin.rpc('sam_bulletin_semaine', { p_stations: stations.map(s => s.id), p_debut: lundi, p_fin: dimanche, p_seuil: seuil })
    : { data: [] };
  const passe: Any[] = [];
  const prev: Any[] = [];
  for (const s of stations) {
    const m = (semaine ?? []).find((x: Any) => x.station_id === s.id) || {};
    let om: Any = null;
    if (s.latitude != null && s.longitude != null) om = await meteoStation(s.latitude, s.longitude).catch(() => null);
    const jours: string[] = om?.daily?.time ?? [];
    const somme = (cle: string, a: string, b: string) => {
      let t = 0; let n = 0;
      jours.forEach((j, i) => { const x = om.daily[cle][i]; if (j >= a && j <= b && Number.isFinite(x)) { t += x; n++; } });
      return n ? t : null;
    };
    passe.push({ nom: s.nom, tmin: m.t_min ?? null, tmax: m.t_max ?? null, pluie: m.pluie ?? null, etp: somme('et0_fao_evapotranspiration', lundi, dimanche), gel: m.t_min == null ? null : m.heures_gel ?? 0 });
    // 7 jours à venir : aujourd'hui → J+6
    const finPrev = ajoute(aujourdhui, 6);
    let tmin: number | null = null; let jourMin = ''; let tmax: number | null = null;
    jours.forEach((j, i) => {
      if (j < aujourdhui || j > finPrev) return;
      const a = om.daily.temperature_2m_min[i]; const b = om.daily.temperature_2m_max[i];
      if (Number.isFinite(a) && (tmin == null || a < tmin)) { tmin = a; jourMin = j; }
      if (Number.isFinite(b) && (tmax == null || b > tmax)) tmax = b;
    });
    let gel: number | null = null;
    if (om?.hourly?.time) {
      gel = 0;
      om.hourly.time.forEach((t: string, i: number) => { const x = om.hourly.temperature_2m[i]; if (t.slice(0, 10) >= aujourdhui && t.slice(0, 10) <= finPrev && Number.isFinite(x) && x < seuil) gel!++; });
    }
    prev.push({ nom: s.nom, tmin, jourMin, tmax, pluie: om ? somme('precipitation_sum', aujourdhui, finPrev) : null, etp: om ? somme('et0_fao_evapotranspiration', aujourdhui, finPrev) : null, gel: om ? gel : null });
  }

  const pheno = enSaison('pheno') ? await phenologie(admin, d.varietes || [], Number(aujourdhui.slice(0, 4))) : [];
  const maladiesVoulues = (d.maladies || []).filter((m: string) => enSaison(m));
  const lieux: Any[] = Array.isArray(d.lieux) ? d.lieux : [];
  const maladies: Any[] = [];
  if (maladiesVoulues.length) {
    for (const l of lieux) {
      const h = heuresMaladies(await meteoMaladies(l.latitude, l.longitude).catch(() => null));
      maladies.push({ nom: l.nom, tavelure: maladiesVoulues.includes('tavelure') ? (h.length ? tavelurePrevue(h) ?? 'aucun' : null) : undefined,
        colletotrichum: maladiesVoulues.includes('colletotrichum') ? (h.length ? colletoPrevu(h, aujourdhui) ?? 'aucun' : null) : undefined });
    }
  }
  return { aujourdhui, lundi, dimanche, cols, TITRES, passe, prev, pheno, maladiesVoulues, maladies, tout };
}

// ---- Mail HTML (tables, styles en ligne)
const pill = (t: string, fond: string, texte: string) => `<span style="display:inline-block;background:${fond};color:${texte};font-weight:bold;padding:2px 9px;border-radius:999px;font-size:12px;white-space:nowrap">${echappe(t)}</span>`;
const TEINTES: Record<string, [string, string]> = { fort: ['#fde3e1', '#8f1115'], moyen: ['#fdebd3', '#8a4a00'], faible: ['#fdf4cf', '#6b5300'], ok: ['#e6f4e6', '#1f5f22'], gris: ['#eef0f3', '#4b5058'] };
const p = (k: string, t: string) => pill(t, TEINTES[k][0], TEINTES[k][1]);
const th = (t: string, gauche = false) => `<th style="font-weight:600;padding:6px 8px;border-bottom:1px solid #dde1e6;color:#52606d;font-size:12px;text-align:${gauche ? 'left' : 'right'}">${t}</th>`;
const td = (t: string, opts: { gauche?: boolean; gras?: boolean; froid?: boolean } = {}) =>
  `<td style="padding:7px 8px;font-size:13px;text-align:${opts.gauche ? 'left' : 'right'};${opts.gras ? 'font-weight:600;' : ''}${opts.froid ? 'color:#1d4ed8;font-weight:bold;' : ''}">${t}</td>`;
const table = (tete: string, lignes: string[]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%"><thead><tr>${tete}</tr></thead><tbody>${lignes.map((l, i) => `<tr style="${i % 2 ? 'background:#fafbfc' : ''}">${l}</tr>`).join('')}</tbody></table>`;
const bloc = (n: number, kicker: string, titre: string, contenu: string, note = '') => `
  <tr><td style="padding:20px 32px;border-top:1px solid #e4e7eb">
    <div style="font-size:11px;font-weight:bold;letter-spacing:1px;color:${ROUGE};text-transform:uppercase">${n} · ${echappe(kicker)}</div>
    <div style="margin:2px 0 12px;font-size:18px;font-weight:bold;color:#1f2933">${echappe(titre)}</div>
    ${contenu}
    ${note ? `<p style="margin:10px 0 0;font-size:12px;color:#52606d">${echappe(note)}</p>` : ''}
  </td></tr>`;

function html(d: Any, b: Any) {
  const sujet = `Bulletin SAM du ${dateLongue(b.aujourdhui)}`;
  const valeur = (c: string, x: Any, prevision = false) => {
    if (c === 'tmin') return td(x.tmin == null ? '—' : `${fr(x.tmin)} °C${prevision && x.jourMin ? ` <span style="color:#52606d;font-weight:normal">${echappe(jourCourt(x.jourMin))}</span>` : ''}`, { froid: x.tmin != null && x.tmin < 0 });
    if (c === 'tmax') return td(x.tmax == null ? '—' : `${fr(x.tmax)} °C`);
    if (c === 'pluie') return td(x.pluie == null ? '—' : `${fr(x.pluie)} mm`);
    if (c === 'etp') return td(x.etp == null ? '—' : `${fr(x.etp, 0)} mm`);
    return td(x.gel == null ? '—' : `${x.gel} h`, { froid: x.gel > 0 });
  };
  const tete = th('Station', true) + b.cols.map((c: string) => th(b.TITRES[c])).join('');
  const blocs: string[] = [];
  let n = 0;
  if (b.passe.length && b.cols.length) {
    blocs.push(bloc(++n, 'La semaine passée', `Mesures du ${dateCourte(b.lundi)} au ${dateCourte(b.dimanche)}`,
      table(tete, b.passe.map((x: Any) => td(echappe(x.nom), { gauche: true, gras: true }) + b.cols.map((c: string) => valeur(c, x)).join(''))),
      b.cols.includes('etp') ? 'ETP : évapotranspiration de référence calculée par Open-Meteo au point de la station.' : ''));
    blocs.push(bloc(++n, 'Les 7 jours à venir', `Prévisions du ${dateCourte(b.aujourdhui)} au ${dateCourte(ajoute(b.aujourdhui, 6))}`,
      table(tete, b.prev.map((x: Any) => td(echappe(x.nom), { gauche: true, gras: true }) + b.cols.map((c: string) => valeur(c, x, true)).join(''))),
      'Prévisions Open-Meteo au point de chaque station. T min : la nuit la plus froide de la semaine.'));
  }
  if (b.pheno.length) {
    blocs.push(bloc(++n, 'Phénologie', 'Derniers stades observés par SudExpé',
      table(th('Variété', true) + th('Parcelle SudExpé', true) + th('Stade', true) + th('Observé le', true) + th('Par rapport à l’an dernier', true),
        b.pheno.map((x: Any) => td(echappe(x.variete), { gauche: true, gras: true }) + td(echappe(x.parcelle), { gauche: true })
          + td(`${echappe(x.stade)}${x.pct !== 50 ? ` (${x.pct} %)` : ''}`, { gauche: true }) + td(echappe(dateCourte(x.date)), { gauche: true })
          + td(x.ecart == null ? '<span style="color:#52606d">—</span>' : x.ecart === 0 ? p('gris', 'même date') : x.ecart > 0 ? p('ok', `${x.ecart} jour${x.ecart > 1 ? 's' : ''} d’avance`) : p('fort', `${-x.ecart} jour${x.ecart < -1 ? 's' : ''} de retard`), { gauche: true }))),
      'Comparaison avec la date du même stade sur la même parcelle l’an dernier.'));
  }
  if (b.maladies.length) {
    const tav = (x: Any) => x === null ? '<span style="color:#52606d">indisponible</span>' : x === 'aucun' ? p('ok', 'Pas de contamination prévue')
      : p(x.gravite === 'grave' ? 'fort' : x.gravite === 'moyenne' ? 'moyen' : 'faible', `${x.gravite === 'grave' ? 'Grave' : x.gravite === 'moyenne' ? 'Moyenne' : 'Légère'} possible · ${quand(x.debut)}`);
    const col = (x: Any) => x === null ? '<span style="color:#52606d">indisponible</span>' : x === 'aucun' ? p('ok', 'Pas de risque prévu')
      : p(x.niveau === 'critique' ? 'fort' : 'moyen', `${x.niveau === 'critique' ? 'Période critique' : 'Vigilance'} · à partir du ${jourCourt(x.jour)}`);
    const avecT = b.maladiesVoulues.includes('tavelure');
    const avecC = b.maladiesVoulues.includes('colletotrichum');
    blocs.push(bloc(++n, 'Maladies · 7 jours à venir', 'Risques prévus pour vos lieux',
      table(th('Lieu', true) + (avecT ? th('Tavelure', true) : '') + (avecC ? th('Colletotrichum', true) : ''),
        b.maladies.map((x: Any) => td(echappe(x.nom), { gauche: true, gras: true }) + (avecT ? td(tav(x.tavelure), { gauche: true }) : '') + (avecC ? td(col(x.colletotrichum), { gauche: true }) : ''))),
      `${avecT ? 'Tavelure : table de Mills. ' : ''}${avecC ? 'Colletotrichum : somme des valeurs de sévérité sur 3 jours. ' : ''}Calculés avec les prévisions Open-Meteo ; le détail est dans Maladies et ravageurs.`));
  }
  const resume = [b.passe.length && `${b.passe.length} station${b.passe.length > 1 ? 's' : ''}`, b.pheno.length && `${new Set(b.pheno.map((x: Any) => x.variete)).size} variété${new Set(b.pheno.map((x: Any) => x.variete)).size > 1 ? 's' : ''}`, b.maladies.length && `${b.maladies.length} lieu${b.maladies.length > 1 ? 'x' : ''}`].filter(Boolean).join(', ');
  const corps = `<!doctype html><html lang="fr"><body style="margin:0;background:#eef0f3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f3"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="680" cellpadding="0" cellspacing="0" style="width:100%;max-width:680px;background:#ffffff;border:1px solid #dde1e6;border-radius:14px;font-family:Arial,Helvetica,sans-serif;color:#1f2933">
<tr><td style="background:${ROUGE};color:#ffffff;padding:26px 32px 22px;border-radius:13px 13px 0 0">
  <div style="font-size:24px;font-weight:bold;letter-spacing:.5px">SAM <span style="font-size:13px;font-weight:normal;opacity:.9">· Sud Agro Météo · SudExpé</span></div>
  <div style="margin-top:10px;font-size:22px;font-weight:bold">${echappe(sujet)}</div>
  ${resume ? `<div style="margin-top:4px;font-size:14px;opacity:.92">${echappe(resume)} suivis</div>` : ''}
</td></tr>
${b.tout ? '<tr><td style="background:#fff7e0;color:#6b4e00;padding:10px 32px;font-size:12px;font-weight:bold">Exemple : tous les blocs que vous avez choisis, même ceux qui ne paraissent pas en cette saison.</td></tr>' : ''}
<tr><td style="padding:22px 32px 6px;font-size:15px;line-height:1.55">Bonjour${d.prenom ? ` ${echappe(d.prenom)}` : ''}, voici votre bulletin de la semaine, avec les stations, les variétés et les lieux que vous avez choisis dans votre profil SAM.</td></tr>
${blocs.join('') || '<tr><td style="padding:20px 32px;font-size:14px;color:#52606d">Rien à afficher : choisissez des stations, des variétés ou des lieux dans votre profil SAM.</td></tr>'}
<tr><td align="center" style="padding:10px 32px 26px"><a href="${SITE}/" style="display:inline-block;background:${ROUGE};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 28px;border-radius:10px">Ouvrir SAM</a></td></tr>
<tr><td style="background:#f6f7f9;padding:18px 32px;font-size:12px;color:#52606d;line-height:1.5;border-radius:0 0 13px 13px">
  <p style="margin:0 0 6px;font-weight:bold;color:#323f4b">Informations issues des mesures des stations et des prévisions météo. Elles ne constituent pas un conseil.</p>
  <p style="margin:0 0 6px">Vous recevez ce bulletin car vous l’avez activé dans votre profil SAM. <a href="${SITE}/#/profil" style="color:${ROUGE}">Personnaliser mon bulletin</a> · <a href="${SITE}/#/profil" style="color:${ROUGE}">Ne plus le recevoir</a></p>
  <p style="margin:0">SAM — Sud Agro Météo · SudExpé, Marsillargues</p>
</td></tr>
</table></td></tr></table></body></html>`;
  return { sujet, corps };
}

async function envoyer(to: string, sujet: string, corps: string, expediteur: string | null) {
  const cle = Deno.env.get('BREVO_CLE');
  if (!cle || !expediteur || !to) return false;
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': cle, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'SAM — Sud Agro Météo', email: expediteur }, to: [{ email: to }], subject: sujet, htmlContent: corps })
  });
  if (!res.ok) console.error('mail', res.status, await res.text());
  return res.ok;
}

async function reglages(admin: Any): Promise<Reglages> {
  const { data } = await admin.from('bulletin_reglages').select('seuil_gel,calendrier').eq('id', 1).maybeSingle();
  return data ?? { seuil_gel: 0, calendrier: {} };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL') as string, adminKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json().catch(() => ({}));
    const expediteur = await reglage(admin, 'mail_expediteur');
    const mailDisponible = Boolean(Deno.env.get('BREVO_CLE') && expediteur);

    // Tâche automatique du lundi
    const cle = await reglage(admin, 'alertes_cle');
    const recue = req.headers.get('x-sam-cle');
    if (cle && recue && recue === cle) {
      if (body?.mode !== 'hebdo') return reply({ error: 'Mode inconnu.' }, 400);
      const aujourdhui = jourParis(Date.now());
      const heureParis = Number(new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).slice(11, 13));
      if (jourSemaine(aujourdhui) !== 1 || heureParis < 7) return reply({ envoyes: 0, raison: 'pas lundi 7 h' });
      if (!mailDisponible) return reply({ envoyes: 0, raison: 'clé Brevo absente' });
      const reg = await reglages(admin);
      const { data, error } = await admin.rpc('sam_bulletin_destinataires', {});
      if (error) throw error;
      const faits: string[] = [];
      for (const d of data ?? []) {
        if (d.dernier_envoi === aujourdhui) continue;
        try {
          const { sujet, corps } = html(d, await construire(admin, d, reg, false));
          if (await envoyer(d.email, sujet, corps, expediteur)) faits.push(d.user_id);
        } catch (e) { console.error('bulletin', d.email, (e as Error).message); }
      }
      if (faits.length) await admin.rpc('sam_bulletin_marquer', { p_ids: faits, p_jour: aujourdhui });
      return reply({ destinataires: (data ?? []).length, envoyes: faits.length });
    }

    // Site : exemple pour le compte connecté
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: who } = await admin.auth.getUser(jwt);
    const me = who?.user;
    if (!me?.email) return reply({ error: 'Connexion requise.' }, 401);
    if (body?.action !== 'exemple' && body?.action !== 'apercu') return reply({ error: 'Action inconnue.' }, 400);
    const { data, error } = await admin.rpc('sam_bulletin_destinataires', { p_user: me.id });
    if (error) throw error;
    const d = (data ?? [])[0];
    if (!d) return reply({ error: 'Enregistrez d’abord votre bulletin (réservé aux conseillers).' }, 403);
    const { sujet, corps } = html(d, await construire(admin, d, await reglages(admin), true));
    if (body.action === 'apercu') return reply({ sujet, html: corps });
    const mail = await envoyer(d.email, `Exemple — ${sujet}`, corps, expediteur);
    return reply({ ok: true, mail, mailDisponible, email: d.email });
  } catch (error) {
    return reply({ error: (error as Error)?.message ?? String(error) }, 500);
  }
});
