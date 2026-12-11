// SAM Modèles maladies — tavelure : contaminations calculées depuis le biofix (table de Mills révisée),
// d'après les mesures d'une station (capteur d'humectation) ou les données Open-Meteo d'un lieu,
// avec les prévisions à 7 jours.
// Biofix (stade 7 des périthèces) et fin de saison : saisis dans Suivi SudExpé > Tavelure.
import { todayISO, addDaysISO, storage, loadCss } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { dessinerFrise, htmlTuiles, htmlCompteurs, htmlLegende, htmlInfo, jourMs, jourLong, quand } from './maladies-vue.js';

const formatDate = value => (value ? new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR') : '');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));

// ---- Table de Mills révisée (aussi utilisée par la carte des risques)
export const HUMECT_SEUIL = 50;
const MILLS = [
  [1, 40, 69, 93, null], [2, 34, 69, 93, null], [3, 30, 52, 65, null], [4, 27, 42, 57, null],
  [5, 21, 34, 50, null], [6, 18, 27, 44, 17], [7, 15, 23, 37, 17], [8, 13, 21, 34, 17], [9, 12, 17, 27, 17],
  [10, 11, 16, 26, 16], [11, 9, 14, 22, 15], [12, 8, 12, 20, 14], [13, 8, 12, 20, 14], [14, 7, 11, 19, 13],
  [15, 7, 11, 19, 12], [15.5, 6.5, 10, 17, 11], [16, 6, 9, 16, 10], [24, 6, 9, 16, 9], [24.5, 6.5, 9, 16, 9],
  [25, 8, 11, 18, 9], [25.5, 10, 14, 23, 9]
];
const millsSeuils = t => {
  const r = Math.max(1, Math.min(25.5, Math.round(t * 2) / 2));
  const [, legere, moyenne, grave, taches] = [...MILLS].reverse().find(l => l[0] <= r);
  return { legere, moyenne, grave, taches };
};
const jourParis = ms => new Date(ms).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });

// Périodes humides et gravité (table de Mills révisée). Une période qui se termine après maintenant
// repose au moins en partie sur les prévisions : prevision = true.
export function episodesMills(heures, debutMs) {
  const maintenant = Date.now();
  const derniere = heures.length ? heures[heures.length - 1].ms + 3600000 : null;
  const fermeture = derniere ?? debutMs;
  const suite = [...heures, ...Array.from({ length: 8 }, (_, k) => ({ ms: fermeture + k * 3600000, t: null, pluie: 0, lwp: 0 }))];
  const res = [];
  let ep = null;
  let sec = 0;
  for (const h of suite) {
    const humide = h.pluie > 0 || (h.lwp != null && h.lwp >= HUMECT_SEUIL);
    if (humide) {
      if (!ep) ep = { debut: h.ms, heures: 0, pluie: 0, tmin: null, tmax: null };
      ep.heures += 1; sec = 0; ep.fin = h.ms + 3600000; ep.pluie += h.pluie || 0;
      if (h.t != null) { ep.tmin = ep.tmin == null ? h.t : Math.min(ep.tmin, h.t); ep.tmax = ep.tmax == null ? h.t : Math.max(ep.tmax, h.t); }
    } else if (ep) {
      sec += 1;
      if (sec >= 8) {
        if (ep.pluie >= 0.2 && ep.fin >= debutMs && ep.debut >= debutMs) {
          const tm = ep.tmin == null ? null : (ep.tmin + ep.tmax) / 2;
          const s = tm == null ? null : millsSeuils(tm);
          const gravite = !s ? 'aucune' : ep.heures >= s.grave ? 'grave' : ep.heures >= s.moyenne ? 'moyenne' : ep.heures >= s.legere ? 'legere' : 'aucune';
          const prevision = ep.fin > maintenant;
          res.push({
            debut: new Date(ep.debut).toISOString(), fin: new Date(ep.fin).toISOString(), heures_humides: ep.heures,
            pluie: Math.round(ep.pluie * 10) / 10, t_moy: tm == null ? null : Math.round(tm * 10) / 10, gravite,
            taches_vers: gravite !== 'aucune' && s.taches ? addDaysISO(jourParis(ep.debut), s.taches) : null,
            prevision,
            en_cours: !prevision && (derniere == null || derniere < ep.fin + 8 * 3600000)
          });
        }
        ep = null; sec = 0;
      }
    }
  }
  return res;
}

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="contamPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Tavelure · contaminations</p><h3>Contaminations de la saison</h3></div>
    </div>
    <div class="tav-contam-filtres">
      <label>Données<select id="contamStation"></select></label>
      <div class="tav-contam-lieu">
        <label for="contamLieuQ">Autre lieu</label>
        <div class="tav-contam-lieu-ligne">
          <input type="search" id="contamLieuQ" placeholder="Commune…" autocomplete="off">
          <button type="button" class="secondary-button" id="contamGps">Ma position</button>
        </div>
        <div class="tav-contam-lieu-res" id="contamLieuRes"></div>
      </div>
    </div>
    <div id="contamVide" class="empty-state hidden"></div>
    <div id="contamGraphe" class="hidden">
      <div class="mal-tuiles" id="contamTuiles"></div>
      <div class="mal-legende" id="contamLegende" aria-hidden="true"></div>
      <div class="chart-wrap mal-chart"><canvas id="contamChart" aria-label="Périodes de contamination tavelure et pluie par jour depuis le biofix"></canvas></div>
      <div id="contamInfo"></div>
    </div>
  </section>
</div>`;

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  // Même mise en forme que l'outil Tavelure (panneaux, graphique)
  root.classList.add('tool-tavelure');
  loadCss(`css/tools/tavelure.css${new URL(import.meta.url).search}`).catch(() => {});
  loadCss(`css/tools/maladies-vue.css${new URL(import.meta.url).search}`).catch(() => {});
  ctx.filters?.({ location: false, period: false });
  const byId = id => root.querySelector(`#${id}`);
  const supabaseClient = ctx.supabase;
  let stageDates = new Map();
  let monitoring = { suivi_termine: false, date_fin: null };
  const getJ0 = () => stageDates.get(7) || null;

  // ---------------------------------------------------------------------------
  // Contaminations calculées (supabase/tavelure_contaminations.sql)
  // ---------------------------------------------------------------------------
  const GRAVITE = {
    grave: { label: 'Grave', pluriel: 'graves', teinte: 'fort' },
    moyenne: { label: 'Moyenne', pluriel: 'moyennes', teinte: 'moyen' },
    legere: { label: 'Légère', pluriel: 'légères', teinte: 'faible' },
    aucune: { label: 'Humide, sans contamination', teinte: 'aucun' }
  };
  const RANG = { grave: 3, moyenne: 2, legere: 1, aucune: 0 };
  let contamChart = null;
  const nombre = v => String(v).replace('.', ',');
  const plur = (n, s, p) => `${n} ${n > 1 ? p : s}`;

  // Synthèse, frise et explication repliée (affichage commun : maladies-vue.js)
  function dessinerContam(res, info) {
    contamChart?.destroy();
    contamChart = null;
    const episodes = res.episodes || [];
    const prevus = res.previsions || [];
    const avecPrev = res.previsionsSource !== undefined;
    const sansCapteur = res.capteur === false;
    const tousEp = [...episodes, ...prevus];

    // Tuiles
    const risques = prevus.filter(e => e.gravite !== 'aucune').sort((a, b) => RANG[b.gravite] - RANG[a.gravite] || a.debut.localeCompare(b.debut));
    const pire = risques[0];
    const tuilePrev = !avecPrev
      ? { titre: '7 prochains jours', valeur: 'Suivi terminé', detail: `Saison close le ${formatDate(res.fin)}`, teinte: 'aucun' }
      : res.previsionsErreur ? { titre: '7 prochains jours', valeur: 'Prévisions indisponibles', detail: 'Réessayez plus tard', teinte: 'aucun' }
        : pire ? { titre: '7 prochains jours', valeur: `Contamination ${GRAVITE[pire.gravite].label.toLowerCase()} possible`, detail: `${quand(pire.debut)}${risques.length > 1 ? ` · ${plur(risques.length - 1, 'autre période', 'autres périodes')}` : ''}`, teinte: GRAVITE[pire.gravite].teinte }
          : { titre: '7 prochains jours', valeur: 'Pas de contamination prévue', detail: `Prévisions ${res.previsionsSource}`, teinte: 'ok' };
    const n = g => episodes.filter(e => e.gravite === g).length;
    const tuileSaison = sansCapteur
      ? { titre: 'Depuis le biofix', valeur: 'Pas de calcul', detail: 'Station sans capteur d’humectation' }
      : { titre: 'Depuis le biofix', valeurHtml: episodes.some(e => e.gravite !== 'aucune')
        ? htmlCompteurs([{ n: n('grave'), label: n('grave') > 1 ? 'graves' : 'grave', teinte: 'fort' }, { n: n('moyenne'), label: n('moyenne') > 1 ? 'moyennes' : 'moyenne', teinte: 'moyen' }, { n: n('legere'), label: n('legere') > 1 ? 'légères' : 'légère', teinte: 'faible' }])
        : 'Aucune contamination', detail: `Biofix le ${formatDate(res.biofix)}` };
    const derniere = [...episodes].reverse().find(e => e.gravite !== 'aucune');
    const tuileDerniere = derniere
      ? { titre: 'Dernière contamination', valeur: `${GRAVITE[derniere.gravite].label} · ${jourLong(new Date(derniere.debut).getTime())}`, detail: derniere.en_cours ? 'Période humide en cours' : derniere.taches_vers ? `Taches attendues vers le ${formatDate(derniere.taches_vers)}` : '', teinte: GRAVITE[derniere.gravite].teinte }
      : { titre: 'Dernière contamination', valeur: sansCapteur ? '—' : 'Aucune', detail: sansCapteur ? '' : 'depuis le biofix' };
    byId('contamTuiles').innerHTML = htmlTuiles([tuilePrev, tuileSaison, tuileDerniere]);
    byId('contamLegende').innerHTML = htmlLegende(['grave', 'moyenne', 'legere', 'aucune'].map(g => ({ label: g === 'aucune' ? 'Humide sans contamination' : GRAVITE[g].label, teinte: GRAVITE[g].teinte })), avecPrev);

    // Frise
    const debut = jourMs(res.biofix);
    const dernierPrevu = (res.pluiePrevue || []).reduce((m, p) => (p.jour > m ? p.jour : m), res.fin);
    const fin = Math.max(jourMs(res.fin), jourMs(dernierPrevu)) + 86400000;
    const periodes = tousEp.map(e => ({
      debutMs: new Date(e.debut).getTime(), finMs: new Date(e.fin).getTime(), prevision: Boolean(e.prevision),
      teinte: GRAVITE[e.gravite]?.teinte || 'aucun', etiquette: e.gravite === 'aucune' ? '' : GRAVITE[e.gravite].label,
      titre: `${e.prevision ? 'Prévision · ' : ''}${e.gravite === 'aucune' ? 'Humide, sans contamination' : `Contamination ${GRAVITE[e.gravite].label.toLowerCase()}${e.prevision ? ' possible' : ''}`}${e.en_cours ? ' (en cours)' : ''}`,
      lignes: [
        `${quand(e.debut)} → ${quand(e.fin)}`,
        `Feuillage mouillé ${e.heures_humides} h à ${e.t_moy === null ? '—' : `${nombre(e.t_moy)} °C`}`,
        `Pluie : ${nombre(e.pluie)} mm`,
        ...(e.taches_vers ? [`Taches attendues vers le ${formatDate(e.taches_vers)}`] : [])
      ]
    }));
    contamChart = dessinerFrise(byId('contamChart'), {
      debut, fin, periodes, pluie: res.pluie, pluiePrevue: res.pluiePrevue,
      maintenant: avecPrev && !res.previsionsErreur ? Date.now() : null, titreFrise: 'Tavelure'
    });

    // Explication (repliée)
    byId('contamInfo').innerHTML = htmlInfo('Comment lire ce graphique ?', [
      { titre: 'Période', texte: `Du biofix, le ${formatDate(res.biofix)} (stade 7 des périthèces : les spores sont prêtes à être projetées), au ${formatDate(res.fin)}${avecPrev ? ', puis les 7 prochains jours (zone bleutée à droite de la ligne « Aujourd’hui »)' : ''}.` },
      { titre: 'Lecture', texte: 'En haut, chaque bloc est une période où le feuillage est resté mouillé. Sa couleur donne la gravité de la contamination ; hachuré, c’est une prévision. En bas, la pluie de chaque jour. Touchez un bloc pour voir la durée, la température et la date d’apparition des taches. Glissez sur le graphique pour zoomer, double-cliquez pour revenir.' },
      { titre: 'Données', texte: info.donnees },
      { titre: 'Méthode', texte: 'Table de Mills révisée : il y a contamination quand le feuillage reste mouillé assez longtemps pour la température moyenne. Deux périodes humides séparées par moins de 8 h sèches n’en font qu’une ; il faut au moins 0,2 mm de pluie pour libérer les spores.' },
      { titre: 'Sources', texte: 'Mills et LaPlante (1951), table d’origine ; MacHardy et Gadoury, Phytopathology (1989), table révisée ; Stensvand et al., Phytopathology (1997), durées aux basses températures. Seuil de 0,2 mm de pluie pour la projection des ascospores ; données Open-Meteo pour les lieux et les prévisions.' },
      { titre: 'À savoir', texte: 'Le biofix est saisi par l’équipe SudExpé dans Suivi SudExpé > Tavelure. À comparer avec RIMpro et avec vos observations au verger.' }
    ]);
  }

  // ---- Calcul pour un lieu : météo Open-Meteo (même méthode que supabase/tavelure_contaminations.sql)
  // Une heure est humide s'il pleut ou si la probabilité d'humectation du feuillage d'Open-Meteo atteint 50 %.
  const JOURS_PREVISION = 7;

  // Saison : du biofix à la fin du suivi (ou aujourd'hui) ; prévisions seulement si le suivi est en cours
  function periodeSaison() {
    const biofix = getJ0();
    if (!biofix) return null;
    const auj = todayISO();
    const termine = Boolean(monitoring.suivi_termine && monitoring.date_fin && monitoring.date_fin < auj);
    let fin = termine ? monitoring.date_fin : auj;
    if (fin < biofix) fin = biofix;
    return { biofix, fin, prevision: !termine };
  }

  const HOURLY = 'temperature_2m,precipitation,leaf_wetness_probability';
  async function lireHoraire(urls) {
    let derniere = null;
    for (const url of urls) {
      try {
        const r = await fetch(url);
        const j = await r.json();
        if (!r.ok || j.error) throw new Error(j.reason || `Erreur ${r.status}`);
        const h = j.hourly;
        return h.time.map((t, i) => ({ ms: t * 1000, t: h.temperature_2m[i], pluie: h.precipitation[i] ?? 0, lwp: h.leaf_wetness_probability[i] }));
      } catch (e) { derniere = e; }
    }
    throw derniere;
  }
  function meteoHoraire(lieu, debut, fin) {
    const params = new URLSearchParams({ latitude: lieu.latitude, longitude: lieu.longitude, start_date: debut, end_date: fin, hourly: HOURLY, timezone: 'UTC', timeformat: 'unixtime' });
    return lireHoraire([`https://historical-forecast-api.open-meteo.com/v1/forecast?${params}`, `https://api.open-meteo.com/v1/forecast?${params}`]);
  }
  // Prévisions : 2 jours passés (période humide déjà commencée) + aujourd'hui + 7 jours
  function meteoPrevision(lieu) {
    const params = new URLSearchParams({ latitude: lieu.latitude, longitude: lieu.longitude, past_days: 2, forecast_days: JOURS_PREVISION + 1, hourly: HOURLY, timezone: 'UTC', timeformat: 'unixtime' });
    return lireHoraire([`https://api.open-meteo.com/v1/forecast?${params}`]);
  }

  const pluieParJour = (heures, garder) => {
    const m = new Map();
    heures.forEach(h => { if (garder(h)) { const j = jourParis(h.ms); m.set(j, (m.get(j) || 0) + (h.pluie || 0)); } });
    return [...m].map(([jour, mm]) => ({ jour, mm: Math.round(mm * 10) / 10 }));
  };

  async function saisonLieu(lieu) {
    const p = periodeSaison();
    if (!p) return { biofix: null };
    const maintenant = Date.now();
    const [histo, prev] = await Promise.all([
      meteoHoraire(lieu, addDaysISO(p.biofix, -2), p.fin),
      p.prevision ? meteoPrevision(lieu).catch(e => ({ erreur: e.message })) : Promise.resolve(null)
    ]);
    const prevOk = Array.isArray(prev);
    const passees = histo.filter(h => h.ms + 3600000 <= maintenant);
    const heures = prevOk ? [...passees, ...prev.filter(h => h.ms + 3600000 > maintenant)] : passees;
    const debutMs = new Date(`${p.biofix}T00:00:00`).getTime();
    const tous = episodesMills(heures, debutMs);
    return {
      biofix: p.biofix, fin: p.fin, capteur: true,
      episodes: tous.filter(e => !e.prevision),
      previsions: tous.filter(e => e.prevision),
      previsionsSource: p.prevision ? placeLabel(lieu) : undefined,
      previsionsErreur: prev && !prevOk ? prev.erreur : null,
      pluie: pluieParJour(passees, h => { const j = jourParis(h.ms); return j >= p.biofix && j <= p.fin; }),
      pluiePrevue: prevOk ? pluieParJour(prev, h => h.ms + 3600000 > maintenant) : []
    };
  }

  // Prévisions pour une station : Open-Meteo sur la commune de la station
  // (commune la plus proche de la station portant ce nom ; à défaut, position de la station).
  const communes = new Map();
  async function lieuStation(st) {
    if (communes.has(st.id)) return communes.get(st.id);
    let lieu = null;
    if (st.commune) {
      try {
        const liste = await searchPlaces(st.commune);
        const d = pl => (st.latitude == null ? 0 : (pl.latitude - st.latitude) ** 2 + (pl.longitude - st.longitude) ** 2);
        lieu = liste.sort((a, b) => d(a) - d(b))[0] || null;
        if (lieu && st.latitude != null && d(lieu) > 0.25) lieu = null; // homonyme lointain
      } catch { /* position de la station */ }
    }
    if (!lieu && st.latitude != null) lieu = { name: st.commune || st.nom, latitude: st.latitude, longitude: st.longitude };
    communes.set(st.id, lieu);
    return lieu;
  }

  async function previsionsStation(st, data) {
    const p = periodeSaison();
    if (!p?.prevision) return;
    const lieu = await lieuStation(st);
    if (!lieu) { data.previsionsSource = ''; data.previsionsErreur = 'position de la station inconnue'; return; }
    data.previsionsSource = placeLabel(lieu);
    try {
      const maintenant = Date.now();
      const heures = await meteoPrevision(lieu);
      data.previsions = episodesMills(heures, new Date(`${p.biofix}T00:00:00`).getTime()).filter(e => e.prevision);
      data.pluiePrevue = pluieParJour(heures, h => h.ms + 3600000 > maintenant);
    } catch (e) { data.previsionsErreur = e.message; }
  }

  // ---- Source des données : station SAM (comptes qui voient les stations) ou lieu
  let contamStations = [];
  let contamCle = null;
  const lieuxProposes = () => {
    const liste = [...places.saved];
    if (places.current && !liste.some(p => p.id === places.current.id)) liste.unshift(places.current);
    return liste;
  };
  function remplirSources() {
    const sel = byId('contamStation');
    const opt = (v, t) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`;
    sel.innerHTML = (contamStations.length ? `<optgroup label="Stations SAM (mesures)">${contamStations.map(st => opt(`st:${st.id}`, st.nom)).join('')}</optgroup>` : '')
      + `<optgroup label="Lieux (Open-Meteo)">${lieuxProposes().map(p => opt(`lieu:${p.id}`, placeLabel(p))).join('')}</optgroup>`;
    const valeurs = [...sel.options].map(o => o.value);
    const garde = contamCle || storage.get('tavelure.contamSource', null);
    sel.value = valeurs.includes(garde) ? garde : valeurs[0];
    contamCle = sel.value;
  }

  async function chargerContam() {
    const cle = byId('contamStation').value || '';
    const vide = msg => { byId('contamGraphe').classList.add('hidden'); byId('contamVide').textContent = msg; byId('contamVide').classList.remove('hidden'); contamChart?.destroy(); contamChart = null; };
    if (!cle) return vide('Choisissez une station ou un lieu.');
    let data;
    let note;
    if (cle.startsWith('st:')) {
      const { data: d, error } = await supabaseClient.rpc('sam_tavelure_saison', { p_station: cle.slice(3) });
      if (ctx.scope.disposed || byId('contamStation').value !== cle) return;
      if (error) return vide(`Calcul indisponible : ${error.message}`);
      data = d;
      const st = contamStations.find(x => `st:${x.id}` === cle);
      if (data?.biofix && st) await previsionsStation(st, data);
      if (ctx.scope.disposed || byId('contamStation').value !== cle) return;
      if (data?.biofix && data.capteur === false && !data.previsionsSource) {
        return vide('Cette station n’a pas de capteur d’humectation du feuillage : le calcul n’est pas possible avec ses mesures. Choisissez plutôt le lieu de la parcelle (données Open-Meteo).');
      }
      note = data?.capteur === false
        ? `Station ${st?.nom || ''} : pas de capteur d’humectation du feuillage, donc pas de calcul sur ses mesures passées (choisissez le lieu de la parcelle pour un calcul Open-Meteo).`
        : `Mesures de la station ${st?.nom || ''} : feuillage mouillé quand le capteur d’humectation dépasse ${HUMECT_SEUIL} % ou qu’il pleut.`;
      if (data?.previsionsSource) note += ` Pour les 7 prochains jours : prévisions Open-Meteo de ${data.previsionsSource}.`;
    } else {
      const lieu = lieuxProposes().find(p => `lieu:${p.id}` === cle);
      if (!lieu) return vide('Lieu introuvable.');
      if (getJ0()) { byId('contamVide').textContent = 'Chargement des données Open-Meteo…'; byId('contamVide').classList.remove('hidden'); }
      try { data = await saisonLieu(lieu); } catch (e) {
        if (ctx.scope.disposed) return;
        return vide(`Données Open-Meteo indisponibles : ${e.message}`);
      }
      if (ctx.scope.disposed || byId('contamStation').value !== cle) return;
      note = `${placeLabel(lieu)} : données heure par heure d’Open-Meteo (modèles météo, pas de mesure sur place), passé et prévisions. Feuillage mouillé quand la probabilité d’humectation dépasse ${HUMECT_SEUIL} % ou qu’il pleut.`;
    }
    if (!data?.biofix) {
      return vide(ctx.isAdmin
        ? 'Le calcul démarrera au biofix : renseignez la date du stade 7 des périthèces (spores prêtes à être projetées) dans Suivi SudExpé > Tavelure.'
        : 'Le calcul démarrera au biofix : le stade 7 des périthèces (spores prêtes à être projetées), observé et renseigné par SudExpé en début de saison.');
    }
    byId('contamVide').classList.add('hidden');
    byId('contamGraphe').classList.remove('hidden');
    dessinerContam(data, { donnees: note });
  }

  function choisirLieu(lieu) {
    places.select(lieu);
    contamCle = `lieu:${lieu.id}`;
    storage.set('tavelure.contamSource', contamCle);
    byId('contamLieuQ').value = '';
    byId('contamLieuRes').innerHTML = '';
    remplirSources();
    chargerContam();
  }

  async function initContam() {
    const sel = byId('contamStation');
    if (ctx.voitStations || ctx.isAdmin) {
      const { data, error } = await supabaseClient.rpc('sam_tavelure_stations');
      if (ctx.scope.disposed) return;
      if (!error && data?.length) contamStations = data;
    }
    remplirSources();
    sel.addEventListener('change', () => { contamCle = sel.value; storage.set('tavelure.contamSource', sel.value); chargerContam(); });

    const q = byId('contamLieuQ');
    const res = byId('contamLieuRes');
    let minuterie = null;
    q.addEventListener('input', () => {
      clearTimeout(minuterie);
      const texte = q.value.trim();
      if (texte.length < 2) { res.innerHTML = ''; return; }
      minuterie = setTimeout(async () => {
        try {
          const liste = await searchPlaces(texte);
          if (ctx.scope.disposed) return;
          res.innerHTML = liste.length
            ? liste.map((pl, i) => `<button type="button" data-i="${i}">${escapeHtml(pl.name)} <small>${escapeHtml([pl.postcode, pl.admin2].filter(Boolean).join(' · '))}</small></button>`).join('')
            : '<span class="tav-contam-muet">Aucun lieu trouvé.</span>';
          res.querySelectorAll('button').forEach(b => b.addEventListener('click', () => choisirLieu(liste[Number(b.dataset.i)])));
        } catch { res.innerHTML = '<span class="tav-contam-muet">Recherche indisponible.</span>'; }
      }, 300);
    });
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); res.querySelector('button')?.click(); } });
    byId('contamGps').addEventListener('click', async () => {
      try { choisirLieu(await locateMe()); } catch (e) { ctx.ui?.toast?.(e.message); }
    });
    chargerContam();
  }
  ctx.scope.add?.(() => contamChart?.destroy());


  if (!supabaseClient) {
    byId('contamVide').textContent = 'Connexion à la base indisponible.';
    byId('contamVide').classList.remove('hidden');
    return { unmount() {} };
  }
  const [stades, parametres] = await Promise.all([
    supabaseClient.from('tavelure_peritheces').select('stade,date_obs'),
    supabaseClient.from('tavelure_parametres').select('suivi_termine,date_fin').eq('id', 1).maybeSingle()
  ]);
  if (ctx.scope.disposed) return { unmount() {} };
  (stades.data || []).forEach(row => { if (row.date_obs) stageDates.set(Number(row.stade), row.date_obs); });
  if (parametres.data) monitoring = { suivi_termine: Boolean(parametres.data.suivi_termine), date_fin: parametres.data.date_fin };
  await initContam();
  return { unmount() { contamChart?.destroy(); } };
}
