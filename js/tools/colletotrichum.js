// SAM Modèles maladies — Colletotrichum (EN TEST).
// Modèle publié et libre (tache foliaire du pommier, « Epidemiology of apple leaf spot », Fitopatologia Brasileira) :
//   Y = 0,00145 · (T − 13)^1,78 · (34,01 − T)^1,09 · 25 / (1 + 14 · e^(−0,137 · W))
//   Y : sévérité prédite (%), T : température moyenne pendant l'humectation (°C), W : durée d'humectation (h).
// Humectation : station = capteur d'humectation (≥ 50 %) ou pluie ; lieu = probabilité d'humectation
// Open-Meteo (≥ 50 %) ou pluie. Pas d'humectation estimée à partir de l'humidité de l'air.
// Seuils de risque PROVISOIRES (à caler avec les observations) : voir CLASSES.
import { todayISO, addDaysISO, storage, loadCss } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { dessinerFrise, htmlTuiles, htmlCompteurs, htmlLegende, htmlInfo, jourLong, quand as quandVue } from './maladies-vue.js';

const HUMECT_SEUIL = 50;
const COUPURE_MAX = 4; // heures sèches qui n'interrompent pas une période humide
const JOURS_PREVISION = 7;
const CLASSES = [
  { id: 'fort', teinte: 'fort', court: 'Fort', min: 15, label: 'Risque fort', fond: 'rgba(200, 30, 36, .28)', trait: '#a8141f' },
  { id: 'moyen', teinte: 'moyen', court: 'Moyen', min: 5, label: 'Risque moyen', fond: 'rgba(230, 126, 0, .26)', trait: '#a86d00' },
  { id: 'faible', teinte: 'faible', court: 'Faible', min: 2, label: 'Risque faible', fond: 'rgba(240, 200, 0, .30)', trait: '#8a7000' },
  { id: 'aucun', teinte: 'aucun', court: '', min: -1, label: 'Humide, pas de risque', fond: 'rgba(120, 128, 140, .16)', trait: '#6b7280' }
];
const classe = y => CLASSES.find(c => y >= c.min);
const formatDate = value => (value ? new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR') : '');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const nombre = v => String(v).replace('.', ',');
const jourParis = ms => new Date(ms).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const jourMs = iso => new Date(`${iso}T00:00:00`).getTime();

/** Sévérité prédite (%) pour une température moyenne T et W heures d'humectation. */
export function severite(T, W) {
  if (T == null || T <= 13 || T >= 34.01 || W <= 0) return 0;
  return 0.00145 * ((T - 13) ** 1.78) * ((34.01 - T) ** 1.09) * 25 / (1 + 14 * Math.exp(-0.137 * W));
}

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="colPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Colletotrichum · en test</p><h3>Risque d’infection de la saison</h3></div>
    </div>
    <div class="tav-contam-filtres">
      <label>Données<select id="colSource"></select></label>
      <label>Saison<select id="colSaison"></select></label>
      <div class="tav-contam-lieu">
        <label for="colLieuQ">Autre lieu</label>
        <div class="tav-contam-lieu-ligne">
          <input type="search" id="colLieuQ" placeholder="Commune…" autocomplete="off">
          <button type="button" class="secondary-button" id="colGps">Ma position</button>
        </div>
        <div class="tav-contam-lieu-res" id="colLieuRes"></div>
      </div>
    </div>
    <div id="colVide" class="empty-state hidden"></div>
    <div id="colGraphe" class="hidden">
      <div class="mal-tuiles" id="colTuiles"></div>
      <div class="mal-legende" id="colLegende" aria-hidden="true"></div>
      <div class="chart-wrap mal-chart"><canvas id="colChart" aria-label="Périodes à risque Colletotrichum et pluie par jour"></canvas></div>
      <div id="colInfo"></div>
    </div>
  </section>
</div>`;

// ---- Données Open-Meteo
const HOURLY = 'temperature_2m,precipitation,leaf_wetness_probability';
async function lireHoraire(urls) {
  let derniere = null;
  for (const url of urls) {
    try {
      const r = await fetch(url);
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.reason || `Erreur ${r.status}`);
      const h = j.hourly;
      return h.time.map((t, i) => {
        const pluie = h.precipitation[i] ?? 0;
        const lwp = h.leaf_wetness_probability[i];
        return { ms: t * 1000, t: h.temperature_2m[i], pluie, humide: pluie > 0 || (lwp != null && lwp >= HUMECT_SEUIL) };
      });
    } catch (e) { derniere = e; }
  }
  throw derniere;
}
function meteoHoraire(lieu, debut, fin) {
  const params = new URLSearchParams({ latitude: lieu.latitude, longitude: lieu.longitude, start_date: debut, end_date: fin, hourly: HOURLY, timezone: 'UTC', timeformat: 'unixtime' });
  return lireHoraire([`https://historical-forecast-api.open-meteo.com/v1/forecast?${params}`, `https://api.open-meteo.com/v1/forecast?${params}`]);
}
function meteoPrevision(lieu) {
  const params = new URLSearchParams({ latitude: lieu.latitude, longitude: lieu.longitude, past_days: 2, forecast_days: JOURS_PREVISION + 1, hourly: HOURLY, timezone: 'UTC', timeformat: 'unixtime' });
  return lireHoraire([`https://api.open-meteo.com/v1/forecast?${params}`]);
}

/** Périodes humides (coupures de moins de COUPURE_MAX h sèches ignorées) et sévérité prédite. */
function periodes(heures, debutMs) {
  const maintenant = Date.now();
  const res = [];
  let ep = null;
  let sec = 0;
  const fermer = () => {
    if (ep && ep.debut >= debutMs) {
      const t = ep.n ? ep.somme / ep.n : null;
      const y = severite(t, ep.heures);
      res.push({ debut: new Date(ep.debut).toISOString(), fin: new Date(ep.fin).toISOString(), heures: ep.heures, pluie: Math.round(ep.pluie * 10) / 10,
        t: t == null ? null : Math.round(t * 10) / 10, y: Math.round(y * 10) / 10, classe: classe(y).id, prevision: ep.fin > maintenant });
    }
    ep = null; sec = 0;
  };
  for (const h of heures) {
    if (h.humide) {
      if (!ep) ep = { debut: h.ms, heures: 0, pluie: 0, somme: 0, n: 0 };
      ep.heures += 1; sec = 0; ep.fin = h.ms + 3600000; ep.pluie += h.pluie || 0;
      if (h.t != null) { ep.somme += h.t; ep.n += 1; }
    } else if (ep && ++sec > COUPURE_MAX) fermer();
  }
  fermer();
  return res;
}
const pluieParJour = (heures, garder) => {
  const m = new Map();
  heures.forEach(h => { if (garder(h)) { const j = jourParis(h.ms); m.set(j, (m.get(j) || 0) + (h.pluie || 0)); } });
  return [...m].map(([jour, mm]) => ({ jour, mm: Math.round(mm * 10) / 10 }));
};

// Saison de suivi : 1er mai → 31 octobre
const saisonDe = annee => {
  const auj = todayISO();
  const debut = `${annee}-05-01`;
  const finSaison = `${annee}-10-31`;
  const fin = auj < finSaison ? auj : finSaison;
  return { debut, fin, prevision: auj >= debut && auj <= finSaison };
};

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.classList.add('tool-tavelure');
  loadCss(`css/tools/tavelure.css${new URL(import.meta.url).search}`).catch(() => {});
  loadCss(`css/tools/maladies-vue.css${new URL(import.meta.url).search}`).catch(() => {});
  ctx.filters?.({ location: false, period: false });
  const byId = id => root.querySelector(`#${id}`);
  const sb = ctx.supabase;
  let chart = null;
  let stations = [];
  let cle = null;

  // Saisons proposées : de l'année en cours (si mai est passé) aux 3 précédentes
  const auj = todayISO();
  const anneeCourante = Number(auj.slice(0, 4)) - (auj.slice(5) < '05-01' ? 1 : 0);
  byId('colSaison').innerHTML = [0, 1, 2, 3].map(k => `<option value="${anneeCourante - k}">${anneeCourante - k}</option>`).join('');

  const lieuxProposes = () => {
    const liste = [...places.saved];
    if (places.current && !liste.some(p => p.id === places.current.id)) liste.unshift(places.current);
    return liste;
  };
  function remplirSources() {
    const sel = byId('colSource');
    const opt = (v, t) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`;
    sel.innerHTML = (stations.length ? `<optgroup label="Stations SAM (mesures)">${stations.map(st => opt(`st:${st.id}`, st.nom)).join('')}</optgroup>` : '')
      + `<optgroup label="Lieux (Open-Meteo)">${lieuxProposes().map(p => opt(`lieu:${p.id}`, placeLabel(p))).join('')}</optgroup>`;
    const valeurs = [...sel.options].map(o => o.value);
    const garde = cle || storage.get('maladies.colSource', null) || storage.get('tavelure.contamSource', null);
    sel.value = valeurs.includes(garde) ? garde : valeurs[0];
    cle = sel.value;
  }

  // Prévisions d'une station : commune de la station (homonyme lointain écarté), sinon sa position
  const communes = new Map();
  async function lieuStation(st) {
    if (communes.has(st.id)) return communes.get(st.id);
    let lieu = null;
    if (st.commune) {
      try {
        const liste = await searchPlaces(st.commune);
        const d = pl => (st.latitude == null ? 0 : (pl.latitude - st.latitude) ** 2 + (pl.longitude - st.longitude) ** 2);
        lieu = liste.sort((a, b) => d(a) - d(b))[0] || null;
        if (lieu && st.latitude != null && d(lieu) > 0.25) lieu = null;
      } catch { /* position de la station */ }
    }
    if (!lieu && st.latitude != null) lieu = { name: st.commune || st.nom, latitude: st.latitude, longitude: st.longitude };
    communes.set(st.id, lieu);
    return lieu;
  }

  function vide(msg) {
    byId('colGraphe').classList.add('hidden');
    byId('colVide').textContent = msg;
    byId('colVide').classList.remove('hidden');
    chart?.destroy(); chart = null;
  }

  async function charger() {
    const source = byId('colSource').value;
    const annee = Number(byId('colSaison').value);
    const s = saisonDe(annee);
    const encore = () => !ctx.scope.disposed && byId('colSource').value === source && Number(byId('colSaison').value) === annee;
    if (!source) return vide('Choisissez une station ou un lieu.');
    byId('colVide').textContent = 'Chargement…'; byId('colVide').classList.remove('hidden');
    const maintenant = Date.now();
    const debutMs = jourMs(s.debut);
    let mesurees = [];
    let lieuPrev = null;
    let sansCapteur = false;
    let note;
    try {
      if (source.startsWith('st:')) {
        const st = stations.find(x => `st:${x.id}` === source);
        const { data, error } = await sb.rpc('sam_humectation_station', { p_station: st.id, p_debut: addDaysISO(s.debut, -1), p_fin: s.fin });
        if (error) throw new Error(error.message);
        mesurees = (data || []).map(([e, t, pluie, humide]) => ({ ms: e * 1000, t: t == null ? null : Number(t), pluie: Number(pluie) || 0, humide }));
        sansCapteur = !mesurees.some(h => h.humide !== null && !(h.pluie > 0));
        mesurees.forEach(h => { h.humide = Boolean(h.humide); });
        if (s.prevision) lieuPrev = await lieuStation(st);
        note = sansCapteur
          ? `Station ${st.nom} : pas de capteur d’humectation du feuillage, donc pas de calcul sur ses mesures passées (choisissez le lieu de la parcelle pour un calcul Open-Meteo).`
          : `Mesures de la station ${st.nom} : feuillage mouillé quand le capteur d’humectation dépasse ${HUMECT_SEUIL} % ou qu’il pleut.`;
      } else {
        const lieu = lieuxProposes().find(p => `lieu:${p.id}` === source);
        if (!lieu) return vide('Lieu introuvable.');
        mesurees = (await meteoHoraire(lieu, addDaysISO(s.debut, -1), s.fin)).filter(h => h.ms + 3600000 <= maintenant);
        if (s.prevision) lieuPrev = lieu;
        note = `${placeLabel(lieu)} : données heure par heure d’Open-Meteo (modèles météo, pas de mesure sur place). Feuillage mouillé quand la probabilité d’humectation dépasse ${HUMECT_SEUIL} % ou qu’il pleut.`;
      }
    } catch (e) {
      if (!encore()) return;
      return vide(`Données indisponibles : ${e.message}`);
    }
    if (!encore()) return;

    let prev = null;
    let prevErreur = null;
    if (lieuPrev) {
      try { prev = await meteoPrevision(lieuPrev); } catch (e) { prevErreur = e.message; }
      if (!encore()) return;
    }
    if (sansCapteur && !lieuPrev) return vide(note);

    // Passé (mesures) puis prévisions à la suite ; une station sans capteur : prévisions seules
    const passees = mesurees.filter(h => h.ms + 3600000 <= maintenant);
    const futures = prev ? prev.filter(h => h.ms + 3600000 > maintenant) : [];
    const tous = periodes([...(sansCapteur ? [] : passees), ...futures], debutMs);
    const res = {
      debut: s.debut, fin: s.fin,
      periodes: tous.filter(p => !p.prevision),
      previsions: tous.filter(p => p.prevision),
      pluie: pluieParJour(passees, h => { const j = jourParis(h.ms); return j >= s.debut && j <= s.fin; }),
      pluiePrevue: pluieParJour(futures, () => true),
      sansCapteur, prevErreur, lieuPrev
    };
    if (lieuPrev) note += ` Pour les 7 prochains jours : prévisions Open-Meteo de ${placeLabel(lieuPrev)}.`;
    res.note = note;
    res.annee = annee;
    byId('colVide').classList.add('hidden');
    byId('colGraphe').classList.remove('hidden');
    dessiner(res);
  }

  function dessiner(res) {
    chart?.destroy(); chart = null;
    const tousP = [...res.periodes, ...res.previsions];
    const cl = id => CLASSES.find(k => k.id === id);
    const plur = (n, a, b) => (n > 1 ? b : a);

    // Tuiles
    const RANG = { fort: 3, moyen: 2, faible: 1, aucun: 0 };
    const risques = res.previsions.filter(p => p.classe !== 'aucun').sort((a, b) => RANG[b.classe] - RANG[a.classe] || a.debut.localeCompare(b.debut));
    const pire = risques[0];
    const tuilePrev = !res.lieuPrev
      ? { titre: '7 prochains jours', valeur: 'Hors saison', detail: 'Suivi du 1er mai au 31 octobre', teinte: 'aucun' }
      : res.prevErreur ? { titre: '7 prochains jours', valeur: 'Prévisions indisponibles', detail: 'Réessayez plus tard', teinte: 'aucun' }
        : pire ? { titre: '7 prochains jours', valeur: `${cl(pire.classe).label} possible`, detail: `${quandVue(pire.debut)}${risques.length > 1 ? ` · ${risques.length - 1} ${plur(risques.length - 1, 'autre période', 'autres périodes')}` : ''}`, teinte: cl(pire.classe).teinte }
          : { titre: '7 prochains jours', valeur: 'Pas de risque prévu', detail: `Prévisions ${placeLabel(res.lieuPrev)}`, teinte: 'ok' };
    const n = id => res.periodes.filter(p => p.classe === id).length;
    const tuileSaison = res.sansCapteur
      ? { titre: `Saison ${res.annee}`, valeur: 'Pas de calcul', detail: 'Station sans capteur d’humectation' }
      : { titre: `Saison ${res.annee}`, valeurHtml: res.periodes.some(p => p.classe !== 'aucun')
        ? htmlCompteurs([{ n: n('fort'), label: plur(n('fort'), 'fort', 'forts'), teinte: 'fort' }, { n: n('moyen'), label: plur(n('moyen'), 'moyen', 'moyens'), teinte: 'moyen' }, { n: n('faible'), label: plur(n('faible'), 'faible', 'faibles'), teinte: 'faible' }])
        : 'Aucun risque', detail: `Du ${formatDate(res.debut)} au ${formatDate(res.fin)}` };
    const dernier = [...res.periodes].reverse().find(p => p.classe !== 'aucun');
    const tuileDernier = dernier
      ? { titre: 'Dernier risque', valeur: `${cl(dernier.classe).court} · ${jourLong(new Date(dernier.debut).getTime())}`, detail: `Feuillage mouillé ${dernier.heures} h à ${dernier.t == null ? '—' : `${nombre(dernier.t)} °C`}`, teinte: cl(dernier.classe).teinte }
      : { titre: 'Dernier risque', valeur: res.sansCapteur ? '—' : 'Aucun', detail: res.sansCapteur ? '' : 'sur la saison' };
    byId('colTuiles').innerHTML = htmlTuiles([tuilePrev, tuileSaison, tuileDernier]);
    byId('colLegende').innerHTML = htmlLegende(CLASSES.map(k => ({ label: k.id === 'aucun' ? 'Humide sans risque' : k.court, teinte: k.teinte })), Boolean(res.lieuPrev));

    // Frise
    const debut = jourMs(res.debut);
    const dernierPrevu = res.pluiePrevue.reduce((m, p) => (p.jour > m ? p.jour : m), res.fin);
    const fin = Math.max(jourMs(res.fin), jourMs(dernierPrevu)) + 86400000;
    chart = dessinerFrise(byId('colChart'), {
      debut, fin, pluie: res.pluie, pluiePrevue: res.pluiePrevue, titreFrise: 'Colleto',
      maintenant: res.lieuPrev && !res.prevErreur ? Date.now() : null,
      periodes: tousP.map(p => ({
        debutMs: new Date(p.debut).getTime(), finMs: new Date(p.fin).getTime(), prevision: p.prevision,
        teinte: cl(p.classe).teinte, etiquette: cl(p.classe).court,
        titre: `${p.prevision ? 'Prévision · ' : ''}${cl(p.classe).label}${p.prevision && p.classe !== 'aucun' ? ' possible' : ''}`,
        lignes: [
          `${quandVue(p.debut)} → ${quandVue(p.fin)}`,
          `Feuillage mouillé ${p.heures} h à ${p.t == null ? '—' : `${nombre(p.t)} °C`}`,
          `Indice de risque : ${nombre(p.y)}`,
          `Pluie : ${nombre(p.pluie)} mm`
        ]
      }))
    });

    // Explication (repliée)
    byId('colInfo').innerHTML = htmlInfo('Comment lire ce graphique ?', [
      { titre: 'Modèle en test', texte: 'Les seuils de risque sont provisoires et seront ajustés avec les observations de terrain. Ce calcul ne remplace pas votre conseiller.' },
      { titre: 'Période', texte: `Saison ${res.annee} : du ${formatDate(res.debut)} au ${formatDate(res.fin)}${res.lieuPrev ? ', puis les 7 prochains jours (zone bleutée à droite de la ligne « Aujourd’hui »)' : ''}. Les saisons précédentes se choisissent au-dessus du graphique.` },
      { titre: 'Lecture', texte: 'En haut, chaque bloc est une période où le feuillage est resté mouillé. Sa couleur donne le niveau de risque ; hachuré, c’est une prévision. En bas, la pluie de chaque jour. Touchez un bloc pour voir la durée, la température et l’indice de risque.' },
      { titre: 'Données', texte: res.note },
      { titre: 'Méthode', html: `Pour chaque période humide (les coupures de moins de ${COUPURE_MAX + 1} h sèches sont ignorées), SAM calcule un indice de risque, la sévérité prédite de la maladie :<br><span class="mal-formule">Y = 0,00145 · (T − 13)<sup>1,78</sup> · (34,01 − T)<sup>1,09</sup> · 25 / (1 + 14 · e<sup>−0,137 · W</sup>)</span>T : température moyenne pendant l’humectation (°C) ; W : durée d’humectation (h). Modèle publié et libre (« Epidemiology of apple leaf spot », Fitopatologia Brasileira), utilisé par le CRIIAM Sud.` },
      { titre: 'Seuils provisoires', texte: 'Faible à partir de 2, moyen à partir de 5, fort à partir de 15. Repère : une infection demande environ 2 h d’humectation à 30 °C et 32 h à 16 °C, soit un indice de 2 à 5.' }
    ]);
  }

  function choisirLieu(lieu) {
    places.select(lieu);
    cle = `lieu:${lieu.id}`;
    storage.set('maladies.colSource', cle);
    byId('colLieuQ').value = '';
    byId('colLieuRes').innerHTML = '';
    remplirSources();
    charger();
  }

  if (sb && (ctx.voitStations || ctx.isAdmin)) {
    const { data, error } = await sb.rpc('sam_tavelure_stations');
    if (ctx.scope.disposed) return { unmount() {} };
    if (!error && data?.length) stations = data;
  }
  remplirSources();
  byId('colSource').addEventListener('change', e => { cle = e.target.value; storage.set('maladies.colSource', cle); charger(); });
  byId('colSaison').addEventListener('change', charger);
  const q = byId('colLieuQ');
  const resEl = byId('colLieuRes');
  let minuterie = null;
  q.addEventListener('input', () => {
    clearTimeout(minuterie);
    const texte = q.value.trim();
    if (texte.length < 2) { resEl.innerHTML = ''; return; }
    minuterie = setTimeout(async () => {
      try {
        const liste = await searchPlaces(texte);
        if (ctx.scope.disposed) return;
        resEl.innerHTML = liste.length
          ? liste.map((pl, i) => `<button type="button" data-i="${i}">${escapeHtml(pl.name)} <small>${escapeHtml([pl.postcode, pl.admin2].filter(Boolean).join(' · '))}</small></button>`).join('')
          : '<span class="tav-contam-muet">Aucun lieu trouvé.</span>';
        resEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => choisirLieu(liste[Number(b.dataset.i)])));
      } catch { resEl.innerHTML = '<span class="tav-contam-muet">Recherche indisponible.</span>'; }
    }, 300);
  });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); resEl.querySelector('button')?.click(); } });
  byId('colGps').addEventListener('click', async () => {
    try { choisirLieu(await locateMe()); } catch (e) { ctx.ui?.toast?.(e.message); }
  });
  ctx.scope.add?.(() => chart?.destroy());
  charger();
  return { unmount() { chart?.destroy(); } };
}
