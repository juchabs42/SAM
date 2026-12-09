// SAM Modèles maladies et ravageurs — carpocapse des pommes et des poires : degrés-jours depuis le biofix.
// Biofix : début du vol soutenu, le premier de deux relevés de suite avec des captures dans les pièges
// SudExpé (Suivi SudExpé > Piégeage) ; une autre date peut être saisie.
// Degrés-jours : seuil bas 10 °C, seuil haut 31,1 °C, méthode du sinus simple avec coupure horizontale,
// d'après la minimale et la maximale de chaque jour (modèle de l'université de Californie, UC IPM).
// Repères (°C·j depuis le biofix) : éclosions de la 1re génération à 139 (250 °F·j), 2e vol à 589 (1 060 °F·j),
// éclosions de la 2e génération à 728, 3e vol à 1 267 (+ 1 220 °F·j pour une génération d'été), éclosions à 1 406.
import { todayISO, addDaysISO, diffDaysISO, storage, loadCss, fetchAllRows } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { dessinerCourbes, htmlTuiles, htmlLegendeCourbes, htmlInfo, jourMs, TEINTES } from './maladies-vue.js';
import { meteoPasse, meteoPrevision, heuresStation, stationsProposees, lieuStation, joursTemperature, completer, djSinus, jourParis } from './meteo-modeles.js';

const SEUIL_BAS = 10;
const SEUIL_HAUT = 31.1;
const FIN_SAISON = '09-30';
// Étapes depuis le biofix (°C·j) : vols et débuts d'éclosion
const ETAPES = [
  { dj: 0, nom: 'Début du 1er vol', court: '1er vol', phase: '1er vol en cours', eclosion: false },
  { dj: 139, nom: 'Début des éclosions (1re génération)', court: 'Éclosions 1re gén.', phase: 'Éclosions de la 1re génération', eclosion: true },
  { dj: 589, nom: 'Début du 2e vol', court: '2e vol', phase: '2e vol en cours', eclosion: false },
  { dj: 728, nom: 'Début des éclosions (2e génération)', court: 'Éclosions 2e gén.', phase: 'Éclosions de la 2e génération', eclosion: true },
  { dj: 1267, nom: 'Début du 3e vol', court: '3e vol', phase: '3e vol en cours', eclosion: false },
  { dj: 1406, nom: 'Début des éclosions (3e génération)', court: 'Éclosions 3e gén.', phase: 'Éclosions de la 3e génération', eclosion: true }
];
const COULEUR = '#1f6f4a';
const nf = v => Math.round(v).toLocaleString('fr-FR');
const dj = v => `${nf(v)} °C·j`;
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const dateCourte = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const dateLongue = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="carPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Carpocapse · degrés-jours</p><h3>Vols et éclosions de la saison</h3></div>
    </div>
    <div class="tav-contam-filtres">
      <label>Données<select id="carSource"></select></label>
      <label>Saison<select id="carSaison"></select></label>
      <div class="mal-date">
        <label for="carBiofix">Biofix</label>
        <div class="mal-date-ligne"><input type="date" id="carBiofix"><button type="button" id="carBiofixAuto" class="hidden">Date du piégeage</button></div>
        <small id="carBiofixNote"></small>
      </div>
      <div class="tav-contam-lieu">
        <label for="carLieuQ">Autre lieu</label>
        <div class="tav-contam-lieu-ligne">
          <input type="search" id="carLieuQ" placeholder="Commune…" autocomplete="off">
          <button type="button" class="secondary-button" id="carGps">Ma position</button>
        </div>
        <div class="tav-contam-lieu-res" id="carLieuRes"></div>
      </div>
    </div>
    <div id="carVide" class="empty-state hidden"></div>
    <div id="carGraphe" class="hidden">
      <div class="mal-tuiles" id="carTuiles"></div>
      <div class="mal-legende" id="carLegende" aria-hidden="true"></div>
      <div class="chart-wrap mal-chart is-haut"><canvas id="carChart" aria-label="Degrés-jours depuis le biofix et captures de carpocapse"></canvas></div>
      <div id="carInfo"></div>
    </div>
  </section>
</div>`;

/** Biofix : premier de deux relevés de suite avec des captures. releves : [{ jour, total }] triés. */
export function biofixDe(releves) {
  for (let i = 0; i + 1 < releves.length; i += 1) {
    if (releves[i].total > 0 && releves[i + 1].total > 0) return releves[i].jour;
  }
  return null;
}
const etapeDe = v => [...ETAPES].reverse().find(e => v >= e.dj) || ETAPES[0];
const suivanteDe = v => ETAPES.find(e => e.dj > v) || null;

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
  // Piégeage SudExpé : campagnes carpocapse et relevés (tous pièges additionnés) par année
  const piegeage = new Map(); // année → { campagnes: [noms], pieges, releves: [{ jour, total }] }

  const lieuxProposes = () => {
    const liste = [...places.saved];
    if (places.current && !liste.some(p => p.id === places.current.id)) liste.unshift(places.current);
    return liste;
  };
  function remplirSources() {
    const sel = byId('carSource');
    const opt = (v, t) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`;
    sel.innerHTML = (stations.length ? `<optgroup label="Stations SAM (mesures)">${stations.map(st => opt(`st:${st.id}`, st.nom)).join('')}</optgroup>` : '')
      + `<optgroup label="Lieux (Open-Meteo)">${lieuxProposes().map(p => opt(`lieu:${p.id}`, placeLabel(p))).join('')}</optgroup>`;
    const valeurs = [...sel.options].map(o => o.value);
    const garde = cle || storage.get('carpocapse.source', null) || storage.get('maladies.colSource', null) || storage.get('tavelure.contamSource', null);
    sel.value = valeurs.includes(garde) ? garde : valeurs[0];
    cle = sel.value;
  }

  // Biofix saisi à la main, par année
  const biofixSaisis = () => storage.get('carpocapse.biofix', null) || {};
  function biofixAnnee(annee) {
    const saisi = biofixSaisis()[annee];
    const auto = biofixDe(piegeage.get(annee)?.releves || []);
    return { date: saisi || auto, saisi: Boolean(saisi), auto };
  }
  function majBiofix() {
    const annee = Number(byId('carSaison').value);
    const b = biofixAnnee(annee);
    const p = piegeage.get(annee);
    const input = byId('carBiofix');
    input.min = `${annee}-02-01`; input.max = `${annee}-08-31`;
    input.value = b.date || '';
    byId('carBiofixAuto').classList.toggle('hidden', !(b.saisi && b.auto));
    byId('carBiofixNote').textContent = b.saisi ? 'Date saisie'
      : b.auto ? 'Piégeage SudExpé : 2 relevés de suite avec captures'
        : p ? 'Pas encore de vol soutenu dans les pièges SudExpé' : 'Saisissez la date des premières captures soutenues';
  }

  function vide(msg) {
    byId('carGraphe').classList.add('hidden');
    byId('carVide').textContent = msg;
    byId('carVide').classList.remove('hidden');
    chart?.destroy(); chart = null;
  }

  async function charger() {
    const source = byId('carSource').value;
    const annee = Number(byId('carSaison').value);
    const b = biofixAnnee(annee);
    const encore = () => !ctx.scope.disposed && byId('carSource').value === source && Number(byId('carSaison').value) === annee && byId('carBiofix').value === (b.date || '');
    if (!source) return vide('Choisissez une station ou un lieu.');
    const p = piegeage.get(annee) || null;
    if (!b.date) {
      return vide(p?.releves.length
        ? `Pas encore de vol soutenu dans les pièges SudExpé en ${annee} (il faut des captures à deux relevés de suite). Vous pouvez saisir la date du biofix de vos propres pièges.`
        : `Pas de piégeage SudExpé du carpocapse en ${annee}. Saisissez la date du biofix (premières captures à deux relevés de suite dans vos pièges) pour lancer le calcul.`);
    }
    const auj = todayISO();
    const hier = addDaysISO(auj, -1);
    const finSaison = `${annee}-${FIN_SAISON}`;
    const finMesures = hier < finSaison ? hier : finSaison;
    const enCours = auj >= b.date && auj <= finSaison;
    if (finMesures < b.date && !enCours) return vide(`Le biofix (${dateLongue(b.date)}) est encore à venir.`);
    byId('carVide').textContent = 'Chargement…'; byId('carVide').classList.remove('hidden');

    let lieu;
    let st = null;
    let mesures = null;
    try {
      if (source.startsWith('st:')) {
        st = stations.find(x => `st:${x.id}` === source);
        if (!st) return vide('Station introuvable.');
        lieu = await lieuStation(st);
        if (!lieu) return vide('Position de la station inconnue.');
        mesures = finMesures >= b.date ? await heuresStation(sb, st.id, b.date, finMesures) : [];
      } else {
        lieu = lieuxProposes().find(x => `lieu:${x.id}` === source);
        if (!lieu) return vide('Lieu introuvable.');
      }
    } catch (e) {
      if (!encore()) return;
      return vide(`Données indisponibles : ${e.message}`);
    }
    if (!encore()) return;

    let histo = [];
    let prev = null;
    let prevErreur = null;
    try {
      [histo, prev] = await Promise.all([
        finMesures >= b.date ? meteoPasse(lieu, b.date, finMesures, ['t']) : Promise.resolve([]),
        enCours ? meteoPrevision(lieu, ['t']).catch(e => { prevErreur = e.message; return null; }) : Promise.resolve(null)
      ]);
    } catch (e) {
      if (!encore()) return;
      return vide(`Données Open-Meteo indisponibles : ${e.message}`);
    }
    if (!encore()) return;

    let heures;
    let completes = [];
    if (mesures) {
      const r = completer(mesures, histo, b.date, finMesures);
      heures = r.heures; completes = r.completes;
    } else heures = histo.filter(h => { const j = jourParis(h.ms); return j >= b.date && j <= finMesures; });
    const prevues = (prev || []).filter(h => { const j = jourParis(h.ms); return j >= auj && j <= finSaison; });
    const jours = joursTemperature([...heures, ...prevues]);

    // Axe : du premier relevé (ou quelques jours avant le biofix) à la fin de saison
    const premier = p?.releves[0]?.jour;
    const debut = addDaysISO(premier && premier < b.date ? premier : b.date, -3);
    const dernierPrevu = prevues.length ? jourParis(prevues[prevues.length - 1].ms) : finMesures;
    const fin = [finSaison, dernierPrevu, p?.releves[p.releves.length - 1]?.jour || finSaison].sort().pop();
    const n = diffDaysISO(debut, fin) + 1;
    const valeurs = [];
    let total = 0;
    const atteint = new Map(); // dj de l'étape → jour atteint
    for (let i = 0; i < n; i += 1) {
      const j = addDaysISO(debut, i);
      if (j < b.date || j > (dernierPrevu > finMesures ? dernierPrevu : finMesures)) { valeurs.push(null); continue; }
      const d = jours.get(j);
      total += d ? djSinus(d.tmin, d.tmax, SEUIL_BAS, SEUIL_HAUT) : 0;
      valeurs.push(total);
      ETAPES.forEach(e => { if (total >= e.dj && !atteint.has(e.dj)) atteint.set(e.dj, j); });
    }
    const captures = Array.from({ length: n }, () => null);
    (p?.releves || []).forEach(r => { const i = diffDaysISO(debut, r.jour); if (i >= 0 && i < n) captures[i] = (captures[i] || 0) + r.total; });

    let note = st
      ? (diffDaysISO(b.date, finMesures) + 1 - completes.length <= 0
        ? `Station ${st.nom} : pas de mesures sur cette période, calcul avec les données Open-Meteo de ${placeLabel(lieu)}.`
        : `Mesures de la station ${st.nom}${completes.length ? ` ; ${completes.length} jour${completes.length > 1 ? 's' : ''} sans mesures complètes (du ${dateCourte(completes[0])} au ${dateCourte(completes[completes.length - 1])}) calculé${completes.length > 1 ? 's' : ''} avec Open-Meteo de ${placeLabel(lieu)}` : ''}.`)
      : `${placeLabel(lieu)} : températures heure par heure d’Open-Meteo (modèles météo, pas de mesure sur place).`;
    if (enCours) note += prevErreur ? ' Prévisions indisponibles pour le moment.' : ` Pour les 7 prochains jours : prévisions Open-Meteo de ${placeLabel(lieu)}.`;
    if (p) note += ` Captures : piégeage SudExpé (${p.campagnes.join(', ')}), tous pièges additionnés.`;

    byId('carVide').classList.add('hidden');
    byId('carGraphe').classList.remove('hidden');
    dessiner({ annee, b, p, debut, n, valeurs, captures, atteint, auj, finMesures, finSaison, enCours, prevErreur, aPrevision: prevues.length > 0, lieu, note, jours });
  }

  function dessiner(r) {
    chart?.destroy(); chart = null;
    const iFin = diffDaysISO(r.debut, r.finMesures);
    const actuel = iFin >= 0 && iFin < r.n ? r.valeurs[iFin] ?? 0 : 0;
    const iDernier = r.valeurs.reduce((m, x, i) => (x != null ? i : m), -1);
    const projete = iDernier >= 0 ? r.valeurs[iDernier] : actuel;
    const etape = etapeDe(actuel);
    const suivante = suivanteDe(actuel);
    const atteints = ETAPES.filter(e => e.dj > 0 && r.atteint.has(e.dj) && r.atteint.get(e.dj) <= r.finMesures);
    const biofixTexte = `Biofix le ${dateLongue(r.b.date)}${r.b.saisi ? ' (date saisie)' : ' (piégeage SudExpé)'}`;

    // Tuiles
    const tuiles = [{
      titre: r.enCours ? 'Depuis le biofix' : `Saison ${r.annee}`,
      valeur: dj(actuel),
      detail: r.enCours ? biofixTexte : `Du biofix (${dateCourte(r.b.date)}${r.b.saisi ? ', date saisie' : ''}) au ${dateCourte(r.finMesures)}`
    }];
    tuiles.push({
      titre: r.enCours ? 'Stade estimé' : 'Dernier stade atteint',
      valeur: etape.phase,
      detail: suivante
        ? `${suivante.nom} à ${dj(suivante.dj)}`
        : atteints.length ? `${atteints[atteints.length - 1].nom} le ${dateCourte(r.atteint.get(atteints[atteints.length - 1].dj))}` : '',
      teinte: etape.eclosion ? 'moyen' : null
    });
    if (r.enCours) {
      if (r.prevErreur || !r.aPrevision) {
        tuiles.push({ titre: '7 prochains jours', valeur: 'Prévisions indisponibles', detail: 'Réessayez plus tard' });
      } else {
        const prochaine = ETAPES.find(e => e.dj > actuel && r.atteint.has(e.dj));
        if (prochaine) {
          tuiles.push({ titre: '7 prochains jours', valeur: `${prochaine.nom} vers le ${dateCourte(r.atteint.get(prochaine.dj))}`, detail: `${dj(projete)} prévus le ${dateCourte(addDaysISO(r.debut, iDernier))} · ${placeLabel(r.lieu)}`, teinte: prochaine.eclosion ? 'moyen' : null });
        } else {
          // Rythme des 7 derniers jours pour situer l'étape suivante
          const iSept = Math.max(0, iFin - 7);
          const rythme = iFin > iSept && r.valeurs[iSept] != null ? (actuel - r.valeurs[iSept]) / (iFin - iSept) : null;
          const reste = suivante ? suivante.dj - projete : null;
          tuiles.push({
            titre: '7 prochains jours', valeur: `+${dj(projete - actuel)} prévus`,
            detail: suivante && rythme > 0.5 ? `${suivante.nom} dans ${dj(reste)}, environ ${Math.max(1, Math.round(reste / rythme))} jours au rythme actuel` : `Prévisions ${placeLabel(r.lieu)}`
          });
        }
      }
    } else {
      const totalCaptures = (r.p?.releves || []).reduce((t, x) => t + x.total, 0);
      tuiles.push(r.p
        ? { titre: 'Captures SudExpé', valeur: `${nf(totalCaptures)} papillon${totalCaptures > 1 ? 's' : ''}`, detail: `${r.p.pieges} piège${r.p.pieges > 1 ? 's' : ''} · ${r.p.releves.length} relevés, du ${dateCourte(r.p.releves[0].jour)} au ${dateCourte(r.p.releves[r.p.releves.length - 1].jour)}` }
        : { titre: 'Étapes atteintes', valeur: atteints.length ? `${atteints.length} sur ${ETAPES.length - 1}` : 'Aucune', detail: atteints.map(e => `${e.nom.replace('Début ', '').replace('des éclosions', 'éclosions')} : ${dateCourte(r.atteint.get(e.dj))}`).join(' · ') });
    }
    byId('carTuiles').innerHTML = htmlTuiles(tuiles);
    byId('carLegende').innerHTML = htmlLegendeCourbes([
      { label: 'Degrés-jours depuis le biofix', couleur: COULEUR },
      ...(r.enCours && r.aPrevision ? [{ label: 'Prévision', couleur: COULEUR, trait: 'pointille' }] : []),
      { label: 'Pendant les éclosions', couleur: TEINTES.moyen.plein },
      ...(r.p ? [{ label: 'Captures (tous pièges)', couleur: '#8a5a2b', barre: true }] : [])
    ]);

    // Graphique : degrés-jours, étapes en repère, éclosions en bandes, captures en bas
    const haut = Math.max(projete, (suivanteDe(projete)?.dj ?? projete));
    const iAuj = r.enCours ? diffDaysISO(r.debut, r.auj) : null;
    chart = dessinerCourbes(byId('carChart'), {
      debut: jourMs(r.debut), n: r.n, titreY: 'Degrés-jours (°C·j)', format: dj, ymax: haut, auj: iAuj,
      courbes: [{ label: 'Degrés-jours', valeurs: r.valeurs, couleur: COULEUR, epaisseur: 3, prevueDes: r.enCours && r.aPrevision ? iAuj : null, couleurSelon: v => (v != null && etapeDe(v).eclosion ? TEINTES.moyen.plein : COULEUR) }],
      seuils: ETAPES.filter(e => e.dj > 0).map(e => ({ valeur: e.dj, label: `${e.nom} · ${nf(e.dj)}`, court: `${e.court} · ${nf(e.dj)}`, couleur: e.eclosion ? TEINTES.moyen.plein : '#7b8490', texte: e.eclosion ? TEINTES.moyen.texte : '#3a3f47' })),
      barres: r.p ? { label: 'Captures', titre: 'Captures', valeurs: r.captures, couleur: '#8a5a2b', format: v => `${nf(v)} papillon${v > 1 ? 's' : ''}` } : null
    });

    // Explication (repliée)
    const lignes = ETAPES.filter(e => e.dj > 0).map(e => `<tr><td>${escapeHtml(e.nom)}</td><td>${nf(e.dj)}</td><td>${r.atteint.has(e.dj) ? `${dateCourte(r.atteint.get(e.dj))}${r.atteint.get(e.dj) > r.finMesures ? ' (prévision)' : ''}` : '—'}</td></tr>`).join('');
    byId('carInfo').innerHTML = htmlInfo('Comment lire ce graphique ?', [
      { titre: 'Lecture', texte: `La courbe additionne la chaleur reçue depuis le biofix${r.enCours ? ' ; les 7 prochains jours sont en pointillés (zone bleutée)' : ''}. Les lignes horizontales sont les étapes du cycle ; la courbe passe en orange pendant les éclosions des œufs, quand les jeunes chenilles entrent dans les fruits. En bas, les papillons capturés à chaque relevé. Glissez pour zoomer, double-cliquez pour revenir.` },
      { titre: 'Biofix', texte: `${biofixTexte}. C’est le début du vol soutenu : le premier de deux relevés de suite avec des captures. Vous pouvez saisir la date observée dans vos propres pièges, au-dessus du graphique.` },
      { titre: 'Étapes', html: `<table class="mal-table"><thead><tr><th>Étape</th><th>°C·j depuis le biofix</th><th>${r.annee}</th></tr></thead><tbody>${lignes}</tbody></table>Le 3e vol n’a pas lieu tous les ans ; à confirmer par les captures.` },
      { titre: 'Calcul', texte: `Chaque jour, degrés-jours entre un seuil bas de ${String(SEUIL_BAS)} °C et un seuil haut de 31,1 °C (méthode du sinus simple avec coupure horizontale, à partir de la minimale et de la maximale), additionnés depuis le biofix.` },
      { titre: 'Données', texte: r.note },
      { titre: 'Sources', texte: 'Modèle carpocapse de l’université de Californie (UC IPM) : seuils 10 et 31,1 °C ; éclosions à partir de 250 degrés-jours °F (139 °C·j) après le biofix ; une génération dure 1 060 degrés-jours °F (589 °C·j) au printemps et environ 1 220 (678 °C·j) en été. Washington State University : 250 degrés-jours °F après le biofix = 3 % des œufs éclos.' }
    ]);
  }

  // ---- Piégeage SudExpé
  async function chargerPiegeage() {
    if (!sb) return;
    try {
      const { data: camps, error } = await sb.from('piegeage_campaigns').select('id,name,year,pest_label').or('pest_label.ilike.%carpocapse%,name.ilike.%carpocapse%').is('archived_at', null);
      if (error || !camps?.length) return;
      const ids = camps.map(c => c.id);
      const [{ data: obs }, { data: pieges }] = await Promise.all([
        fetchAllRows(() => sb.from('piegeage_observations_v2').select('campaign_id,trap_id,observed_on,total_captured').in('campaign_id', ids).is('archived_at', null).order('observed_on')),
        fetchAllRows(() => sb.from('piegeage_traps').select('id,campaign_id').in('campaign_id', ids).is('archived_at', null))
      ]);
      const parAnnee = new Map();
      camps.forEach(c => {
        const annee = Number(c.year) || null;
        if (!annee) return;
        const a = parAnnee.get(annee) || { campagnes: [], ids: new Set(), pieges: 0, jours: new Map() };
        a.campagnes.push(c.name); a.ids.add(c.id);
        parAnnee.set(annee, a);
      });
      (pieges || []).forEach(t => { parAnnee.forEach(a => { if (a.ids.has(t.campaign_id)) a.pieges += 1; }); });
      (obs || []).forEach(o => {
        if (o.total_captured == null || !o.observed_on) return;
        parAnnee.forEach(a => { if (a.ids.has(o.campaign_id)) a.jours.set(o.observed_on, (a.jours.get(o.observed_on) || 0) + Number(o.total_captured)); });
      });
      parAnnee.forEach((a, annee) => {
        piegeage.set(annee, { campagnes: a.campagnes, pieges: a.pieges, releves: [...a.jours].sort((x, y) => x[0].localeCompare(y[0])).map(([jour, total]) => ({ jour, total })) });
      });
    } catch (e) { console.warn('Piégeage indisponible', e); }
  }

  function choisirLieu(lieu) {
    places.select(lieu);
    cle = `lieu:${lieu.id}`;
    storage.set('carpocapse.source', cle);
    byId('carLieuQ').value = '';
    byId('carLieuRes').innerHTML = '';
    remplirSources();
    charger();
  }

  [stations] = await Promise.all([stationsProposees(ctx), chargerPiegeage()]);
  if (ctx.scope.disposed) return { unmount() {} };
  // Saisons : années du piégeage, l'année en cours (dès mars) et les 3 précédentes
  const auj = todayISO();
  const anneeCourante = Number(auj.slice(0, 4)) - (auj.slice(5) < '03-01' ? 1 : 0);
  const annees = [...new Set([...piegeage.keys(), anneeCourante, anneeCourante - 1, anneeCourante - 2, anneeCourante - 3])].sort((x, y) => y - x);
  byId('carSaison').innerHTML = annees.map(a => `<option value="${a}">${a}</option>`).join('');
  const parDefaut = annees.find(a => a <= anneeCourante && (biofixAnnee(a).date || a === anneeCourante)) || anneeCourante;
  byId('carSaison').value = String(parDefaut);
  remplirSources();
  majBiofix();

  byId('carSource').addEventListener('change', e => { cle = e.target.value; storage.set('carpocapse.source', cle); charger(); });
  byId('carSaison').addEventListener('change', () => { majBiofix(); charger(); });
  byId('carBiofix').addEventListener('change', e => {
    const annee = Number(byId('carSaison').value);
    const saisis = biofixSaisis();
    const v = e.target.value;
    if (v && v.startsWith(String(annee)) && v !== biofixDe(piegeage.get(annee)?.releves || [])) saisis[annee] = v;
    else delete saisis[annee];
    storage.set('carpocapse.biofix', saisis);
    majBiofix();
    charger();
  });
  byId('carBiofixAuto').addEventListener('click', () => {
    const saisis = biofixSaisis();
    delete saisis[Number(byId('carSaison').value)];
    storage.set('carpocapse.biofix', saisis);
    majBiofix();
    charger();
  });
  const q = byId('carLieuQ');
  const resEl = byId('carLieuRes');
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
  byId('carGps').addEventListener('click', async () => {
    try { choisirLieu(await locateMe()); } catch (e) { ctx.ui?.toast?.(e.message); }
  });
  ctx.scope.add?.(() => chart?.destroy());
  charger();
  return { unmount() { chart?.destroy(); } };
}
