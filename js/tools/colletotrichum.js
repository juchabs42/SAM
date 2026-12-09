// SAM Modèles maladies — Colletotrichum (tache foliaire de Glomerella, pommier).
// 1) Périodes humides commencées par la pluie (≥ 0,2 mm ; coupures de moins de 5 h sèches ignorées).
// 2) Valeur de sévérité de chaque période (VDS, 0 à 2 par pas de 0,5) selon sa durée et sa température
//    moyenne : table de Katsurayama et Boneti (Epagri, 2006), système d'avertissement de la tache de Gala.
// 3) Chaque jour, somme des VDS des 3 derniers jours (SVDS) : 0,5 à 2 = vigilance, ≥ 2,5 = période critique.
// Sévérité estimée de chaque période, pour le détail : Crusius et al. (Fitopatologia Brasileira, 2002)
//   Y = 0,00145 · (T − 13)^1,78 · (34,01 − T)^1,09 · 25 / (1 + 14 · e^(−0,137 · W)).
// Humectation : station = capteur d'humectation (≥ 50 %) ou pluie ; lieu = probabilité d'humectation
// Open-Meteo (≥ 50 %) ou pluie. Pas d'humectation estimée à partir de l'humidité de l'air.
import { todayISO, addDaysISO, storage, loadCss } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { dessinerFrise, htmlTuiles, htmlCompteurs, htmlLegende, htmlInfo, jourLong, quand as quandVue } from './maladies-vue.js';

const HUMECT_SEUIL = 50;
const COUPURE_MAX = 4; // heures sèches qui n'interrompent pas une période humide
const JOURS_PREVISION = 7;
// Niveaux d'alerte du jour (somme des 3 derniers jours)
export const NIVEAUX = {
  critique: { label: 'Période critique', court: 'Critique', teinte: 'fort', rang: 2 },
  vigilance: { label: 'Vigilance', court: 'Vigilance', teinte: 'moyen', rang: 1 },
  aucun: { label: 'Pas de risque', court: '', teinte: 'ok', rang: 0 }
};
const niveauDe = svds => (svds >= 2.5 ? 'critique' : svds >= 0.5 ? 'vigilance' : 'aucun');
/** Valeur de sévérité d'une période (Katsurayama et Boneti 2006) : durée d'humectation (h) × température moyenne (°C). */
export function vds(heures, t) {
  if (t == null || heures < 10 || t < 8) return 0;
  const col = heures > 20 ? 1 : 0;
  const ligne = t > 18 ? 3 : t > 15 ? 2 : t > 12 ? 1 : 0;
  return [[0, 0.5], [0.5, 1], [1, 1.5], [1.5, 2]][ligne][col];
}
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
      <div><p class="panel-kicker">Colletotrichum · tache foliaire</p><h3>Risque d’infection de la saison</h3></div>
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

/** Périodes humides commencées par la pluie (coupures de moins de COUPURE_MAX + 1 h sèches ignorées), VDS et sévérité estimée. */
export function periodes(heures, debutMs) {
  const maintenant = Date.now();
  const res = [];
  let ep = null;
  let sec = 0;
  const fermer = () => {
    if (ep && ep.debut >= debutMs && ep.pluie >= 0.2) {
      const t = ep.n ? ep.somme / ep.n : null;
      res.push({ debut: ep.debut, fin: ep.fin, jour: jourParis(ep.debut), heures: ep.heures, pluie: Math.round(ep.pluie * 10) / 10,
        t: t == null ? null : Math.round(t * 10) / 10, y: Math.round(severite(t, ep.heures) * 10) / 10, vds: vds(ep.heures, t), prevision: ep.fin > maintenant });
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
/** Niveau d'alerte de chaque jour : somme des VDS du jour et des 2 jours précédents (VDS compté le jour où la période commence). */
export function joursAlerte(liste, debut, fin) {
  const parJour = new Map();
  liste.forEach(p => parJour.set(p.jour, Math.max(parJour.get(p.jour) || 0, p.vds)));
  const jours = [];
  for (let j = debut; j <= fin; j = addDaysISO(j, 1)) {
    const svds = [0, 1, 2].reduce((t, k) => t + (parJour.get(addDaysISO(j, -k)) || 0), 0);
    jours.push({ jour: j, svds, niveau: niveauDe(svds) });
  }
  return jours;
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
    const dernierJour = futures.length ? jourParis(futures[futures.length - 1].ms) : s.fin;
    const res = {
      debut: s.debut, fin: s.fin,
      periodes: tous,
      jours: joursAlerte(tous, s.debut, dernierJour > s.fin ? dernierJour : s.fin),
      aujourdhui: jourParis(maintenant),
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
    const auj = res.aujourdhui;
    const passes = res.jours.filter(j => j.jour <= auj && j.jour <= res.fin);
    const avenir = res.jours.filter(j => j.jour > auj);
    const pire = list => list.reduce((m, j) => (!m || NIVEAUX[j.niveau].rang > NIVEAUX[m.niveau].rang ? j : m), null);
    const fmtJour = iso => jourLong(new Date(`${iso}T12:00:00`).getTime());
    const fmt = v => nombre(Math.round(v * 10) / 10);

    // Tuiles : aujourd'hui, 7 prochains jours, saison
    const jAuj = res.jours.find(j => j.jour === auj);
    const tuileAuj = !res.lieuPrev && !jAuj
      ? { titre: 'Aujourd’hui', valeur: 'Hors saison', detail: 'Suivi du 1er mai au 31 octobre', teinte: 'aucun' }
      : res.sansCapteur ? { titre: 'Aujourd’hui', valeur: 'Pas de calcul', detail: 'Station sans capteur d’humectation', teinte: 'aucun' }
        : { titre: 'Aujourd’hui', valeur: NIVEAUX[jAuj?.niveau || 'aucun'].label, detail: `Somme des 3 derniers jours : ${fmt(jAuj?.svds || 0)}`, teinte: NIVEAUX[jAuj?.niveau || 'aucun'].teinte };
    const pAvenir = pire(avenir.filter(j => j.niveau !== 'aucun'));
    const dernierRisque = [...passes].reverse().find(j => j.niveau !== 'aucun');
    const tuilePrev = !res.lieuPrev
      ? (dernierRisque && !res.sansCapteur
        ? { titre: 'Dernier jour à risque', valeur: `${NIVEAUX[dernierRisque.niveau].label} · ${fmtJour(dernierRisque.jour)}`, detail: `Somme des 3 derniers jours : ${fmt(dernierRisque.svds)}`, teinte: NIVEAUX[dernierRisque.niveau].teinte }
        : { titre: 'Dernier jour à risque', valeur: res.sansCapteur ? '—' : 'Aucun', detail: res.sansCapteur ? '' : 'sur la saison' })
      : res.prevErreur ? { titre: '7 prochains jours', valeur: 'Prévisions indisponibles', detail: 'Réessayez plus tard', teinte: 'aucun' }
        : pAvenir ? { titre: '7 prochains jours', valeur: `${NIVEAUX[pAvenir.niveau].label} possible`, detail: `À partir du ${fmtJour(avenir.find(j => j.niveau === pAvenir.niveau).jour)}`, teinte: NIVEAUX[pAvenir.niveau].teinte }
          : { titre: '7 prochains jours', valeur: 'Pas de risque prévu', detail: `Prévisions ${placeLabel(res.lieuPrev)}`, teinte: 'ok' };
    const nb = niv => passes.filter(j => j.niveau === niv).length;
    const tuileSaison = res.sansCapteur
      ? { titre: `Saison ${res.annee}`, valeur: 'Pas de calcul', detail: 'Station sans capteur d’humectation' }
      : { titre: `Saison ${res.annee}`, valeurHtml: nb('critique') + nb('vigilance')
        ? htmlCompteurs([{ n: nb('critique'), label: nb('critique') > 1 ? 'jours critiques' : 'jour critique', teinte: 'fort' }, { n: nb('vigilance'), label: nb('vigilance') > 1 ? 'jours de vigilance' : 'jour de vigilance', teinte: 'moyen' }])
        : 'Aucun jour à risque', detail: `Du ${formatDate(res.debut)} au ${formatDate(passes.length ? passes[passes.length - 1].jour : res.fin)}` };
    byId('colTuiles').innerHTML = htmlTuiles([tuileAuj, tuilePrev, tuileSaison]);
    byId('colLegende').innerHTML = htmlLegende([{ label: 'Période critique', teinte: 'fort' }, { label: 'Vigilance', teinte: 'moyen' }], Boolean(res.lieuPrev));

    // Frise : jours consécutifs de même niveau regroupés (passé et prévisions séparés)
    const blocs = [];
    res.jours.forEach(j => {
      if (j.niveau === 'aucun' || (res.sansCapteur && j.jour <= auj)) return;
      const prevision = j.jour > auj;
      const dernier = blocs[blocs.length - 1];
      if (dernier && dernier.niveau === j.niveau && dernier.prevision === prevision && addDaysISO(dernier.fin, 1) === j.jour) {
        dernier.fin = j.jour; dernier.max = Math.max(dernier.max, j.svds);
      } else blocs.push({ niveau: j.niveau, debut: j.jour, fin: j.jour, max: j.svds, prevision });
    });
    const periodesDe = b => res.periodes.filter(p => p.vds > 0 && p.jour >= addDaysISO(b.debut, -2) && p.jour <= b.fin);
    const debut = jourMs(res.debut);
    const dernierJour = res.jours.length ? res.jours[res.jours.length - 1].jour : res.fin;
    chart = dessinerFrise(byId('colChart'), {
      debut, fin: jourMs(dernierJour) + 86400000, pluie: res.pluie, pluiePrevue: res.pluiePrevue, titreFrise: 'Colleto',
      maintenant: res.lieuPrev && !res.prevErreur ? Date.now() : null,
      periodes: blocs.map(b => ({
        debutMs: jourMs(b.debut), finMs: jourMs(b.fin) + 86400000, prevision: b.prevision,
        teinte: NIVEAUX[b.niveau].teinte, etiquette: NIVEAUX[b.niveau].court,
        titre: `${b.prevision ? 'Prévision · ' : ''}${NIVEAUX[b.niveau].label}`,
        lignes: [
          b.debut === b.fin ? fmtJour(b.debut) : `Du ${fmtJour(b.debut)} au ${fmtJour(b.fin)}`,
          `Somme des 3 derniers jours : jusqu’à ${fmt(b.max)}`,
          ...periodesDe(b).slice(-3).map(p => `${fmtJour(p.jour)} : mouillé ${p.heures} h à ${p.t == null ? '—' : `${nombre(p.t)} °C`} → valeur ${fmt(p.vds)} (sévérité estimée ${nombre(p.y)} %)`)
        ]
      }))
    });

    // Explication (repliée)
    byId('colInfo').innerHTML = htmlInfo('Comment lire ce graphique ?', [
      { titre: 'Période', texte: `Saison ${res.annee} : du ${formatDate(res.debut)} au ${formatDate(res.fin)}${res.lieuPrev ? ', puis les 7 prochains jours (zone bleutée à droite de la ligne « Aujourd’hui »)' : ''}. Les saisons précédentes se choisissent au-dessus du graphique.` },
      { titre: 'Lecture', texte: 'En haut, le niveau de risque de chaque jour : orange, vigilance ; rouge, période critique, où une protection est conseillée. Hachuré, c’est une prévision. En bas, la pluie de chaque jour. Glissez sur le graphique pour zoomer, double-cliquez pour revenir. Touchez un bloc pour le détail.' },
      { titre: 'Données', texte: res.note },
      { titre: 'Méthode', html: `Chaque période où le feuillage reste mouillé après une pluie (au moins 0,2 mm ; les coupures de moins de ${COUPURE_MAX + 1} h sèches sont ignorées) reçoit une valeur de sévérité selon sa durée et sa température moyenne :
        <table class="mal-table"><thead><tr><th>Température moyenne</th><th>10 à 20 h mouillé</th><th>plus de 20 h</th></tr></thead>
        <tbody><tr><td>8 à 12 °C</td><td>0</td><td>0,5</td></tr><tr><td>12 à 15 °C</td><td>0,5</td><td>1</td></tr><tr><td>15 à 18 °C</td><td>1</td><td>1,5</td></tr><tr><td>plus de 18 °C</td><td>1,5</td><td>2</td></tr></tbody></table>
        Moins de 10 h mouillé ou moins de 8 °C : 0. Chaque jour, SAM additionne les valeurs des 3 derniers jours.` },
      { titre: 'Seuils', texte: 'Somme de 0,5 à 2 : vigilance. Somme de 2,5 ou plus : période critique, une protection est conseillée. C’est le système d’avertissement utilisé pour les vergers de Gala du sud du Brésil (Agroalertas, Epagri).' },
      { titre: 'Repères', html: `L’infection est possible de 14 à 32 °C, avec un optimum vers 24 °C ; il faut environ 2 h de feuillage mouillé à 30 °C et 32 h à 16 °C. Pour chaque période, le détail donne aussi la sévérité estimée :<span class="mal-formule">Y = 0,00145 · (T − 13)<sup>1,78</sup> · (34,01 − T)<sup>1,09</sup> · 25 / (1 + 14 · e<sup>−0,137 · W</sup>)</span>T : température moyenne pendant l’humectation (°C) ; W : durée d’humectation (h).` },
      { titre: 'Sources', texte: 'Katsurayama et Boneti (Epagri, 2006), système de prévision de la tache foliaire de Gala ; Crusius et al., « Epidemiology of apple leaf spot », Fitopatologia Brasileira (2002).' }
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
