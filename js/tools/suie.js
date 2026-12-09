// SAM Modèles maladies et ravageurs — maladie de la suie et des crottes de mouche (pommier).
// Heures d'humectation du feuillage additionnées à partir de la première pluie tombée au moins 10 jours
// après la chute des pétales ; seules comptent les périodes humides d'au moins 4 h (Brown et Sutton, 1995).
// Seuil de 175 h, pour les capteurs électroniques actuels (Babadoost et al., 2004 ; Duttweiler et al., 2008).
// Chute des pétales : stade H le plus précoce des parcelles suivies par SudExpé (Suivi SudExpé > Phénologie),
// ou date saisie. Humectation : station = capteur (≥ 50 %) ou pluie ; lieu = probabilité Open-Meteo (≥ 50 %) ou pluie.
import { todayISO, addDaysISO, diffDaysISO, storage, loadCss } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { dessinerCourbes, htmlTuiles, htmlLegendeCourbes, htmlInfo, jourMs, TEINTES } from './maladies-vue.js';
import { HUMECT_SEUIL, meteoPasse, meteoPrevision, heuresStation, stationsProposees, lieuStation, passeEtPrevu, jourParis } from './meteo-modeles.js';

const SEUIL = 175;
const DUREE_MIN = 4;
const DELAI = 10;
const FIN_SAISON = '10-31';
const HEURE = 3600000;
const COULEUR = '#2f5f8a';
const NIVEAUX = {
  atteint: { label: 'Seuil atteint', teinte: 'fort' },
  vigilance: { label: 'Vigilance', teinte: 'moyen' },
  aucun: { label: 'Pas encore de risque', teinte: 'ok' }
};
const nf = v => Math.round(v).toLocaleString('fr-FR');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const dateCourte = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const dateLongue = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/**
 * Heures d'humectation comptées : départ à la première période humide avec au moins 0,2 mm de pluie
 * commencée à partir de debutMs ; ensuite, chaque période d'au moins 4 h humides de suite compte toutes ses heures.
 * heures : [{ ms, humide, pluie }] triées. Renvoie { depart (ms|null), parJour: Map(jour → heures), periodes }.
 */
export function heuresSuie(heures, debutMs) {
  let depart = null;
  const parJour = new Map();
  const periodes = [];
  let ep = null;
  const fermer = () => {
    if (ep) {
      if (depart == null && ep.pluie >= 0.2) depart = ep.debut;
      if (depart != null && ep.liste.length >= DUREE_MIN) {
        periodes.push({ debut: ep.debut, fin: ep.liste[ep.liste.length - 1] + HEURE, heures: ep.liste.length });
        ep.liste.forEach(ms => { const j = jourParis(ms); parJour.set(j, (parJour.get(j) || 0) + 1); });
      }
    }
    ep = null;
  };
  for (const h of heures) {
    if (h.ms < debutMs) continue;
    if (h.humide) {
      if (!ep) ep = { debut: h.ms, pluie: 0, liste: [] };
      ep.liste.push(h.ms); ep.pluie += h.pluie || 0;
    } else fermer();
  }
  fermer();
  return { depart, parJour, periodes };
}

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="suiPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Suie et crottes de mouche · humectation</p><h3>Humectation cumulée depuis la chute des pétales</h3></div>
    </div>
    <div class="tav-contam-filtres">
      <label>Données<select id="suiSource"></select></label>
      <label>Saison<select id="suiSaison"></select></label>
      <div class="mal-date">
        <label for="suiChute">Chute des pétales</label>
        <div class="mal-date-ligne"><input type="date" id="suiChute"><button type="button" id="suiChuteAuto" class="hidden">Date SudExpé</button></div>
        <small id="suiChuteNote"></small>
      </div>
      <div class="tav-contam-lieu">
        <label for="suiLieuQ">Autre lieu</label>
        <div class="tav-contam-lieu-ligne">
          <input type="search" id="suiLieuQ" placeholder="Commune…" autocomplete="off">
          <button type="button" class="secondary-button" id="suiGps">Ma position</button>
        </div>
        <div class="tav-contam-lieu-res" id="suiLieuRes"></div>
      </div>
    </div>
    <div id="suiVide" class="empty-state hidden"></div>
    <div id="suiGraphe" class="hidden">
      <div class="mal-tuiles" id="suiTuiles"></div>
      <div class="mal-legende" id="suiLegende" aria-hidden="true"></div>
      <div class="chart-wrap mal-chart is-haut"><canvas id="suiChart" aria-label="Heures d’humectation cumulées pour la suie et les crottes de mouche"></canvas></div>
      <div id="suiInfo"></div>
    </div>
  </section>
</div>`;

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
  const chutesSudExpe = new Map(); // année → premier stade H observé

  const lieuxProposes = () => {
    const liste = [...places.saved];
    if (places.current && !liste.some(p => p.id === places.current.id)) liste.unshift(places.current);
    return liste;
  };
  function remplirSources() {
    const sel = byId('suiSource');
    const opt = (v, t) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`;
    sel.innerHTML = (stations.length ? `<optgroup label="Stations SAM (mesures)">${stations.map(st => opt(`st:${st.id}`, st.nom)).join('')}</optgroup>` : '')
      + `<optgroup label="Lieux (Open-Meteo)">${lieuxProposes().map(p => opt(`lieu:${p.id}`, placeLabel(p))).join('')}</optgroup>`;
    const valeurs = [...sel.options].map(o => o.value);
    const garde = cle || storage.get('suie.source', null) || storage.get('maladies.colSource', null) || storage.get('tavelure.contamSource', null);
    sel.value = valeurs.includes(garde) ? garde : valeurs[0];
    cle = sel.value;
  }

  const chutesSaisies = () => storage.get('suie.chute', null) || {};
  function chuteAnnee(annee) {
    const saisie = chutesSaisies()[annee];
    const auto = chutesSudExpe.get(annee) || null;
    return { date: saisie || auto, saisie: Boolean(saisie), auto };
  }
  function majChute() {
    const annee = Number(byId('suiSaison').value);
    const c = chuteAnnee(annee);
    const input = byId('suiChute');
    input.min = `${annee}-03-01`; input.max = `${annee}-06-30`;
    input.value = c.date || '';
    byId('suiChuteAuto').classList.toggle('hidden', !(c.saisie && c.auto));
    byId('suiChuteNote').textContent = c.saisie ? 'Date saisie' : c.auto ? 'Stade H SudExpé (première parcelle)' : 'Saisissez la date de chute des pétales';
  }

  function vide(msg) {
    byId('suiGraphe').classList.add('hidden');
    byId('suiVide').textContent = msg;
    byId('suiVide').classList.remove('hidden');
    chart?.destroy(); chart = null;
  }

  async function charger() {
    const source = byId('suiSource').value;
    const annee = Number(byId('suiSaison').value);
    const c = chuteAnnee(annee);
    const encore = () => !ctx.scope.disposed && byId('suiSource').value === source && Number(byId('suiSaison').value) === annee && byId('suiChute').value === (c.date || '');
    if (!source) return vide('Choisissez une station ou un lieu.');
    if (!c.date) return vide(`Pas encore de date de chute des pétales pour ${annee} (stade H du suivi SudExpé). Saisissez-la pour lancer le calcul.`);
    const auj = todayISO();
    const hier = addDaysISO(auj, -1);
    const finSaison = `${annee}-${FIN_SAISON}`;
    const finMesures = hier < finSaison ? hier : finSaison;
    const enCours = auj >= c.date && auj <= finSaison;
    const debutCumul = addDaysISO(c.date, DELAI);
    if (auj < c.date) return vide(`La chute des pétales (${dateLongue(c.date)}) est encore à venir.`);
    byId('suiVide').textContent = 'Chargement…'; byId('suiVide').classList.remove('hidden');
    const maintenant = Date.now();

    let passees = [];
    let lieuPrev = null;
    let note;
    let st = null;
    try {
      if (source.startsWith('st:')) {
        st = stations.find(x => `st:${x.id}` === source);
        if (!st) return vide('Station introuvable.');
        const mesures = finMesures >= c.date ? await heuresStation(sb, st.id, c.date, finMesures) : [];
        if (!encore()) return;
        const sansCapteur = !mesures.some(h => h.humide !== null && !(h.pluie > 0));
        if (sansCapteur) {
          return vide(`Station ${st.nom} : pas de capteur d’humectation du feuillage, donc pas de calcul sur ses mesures. Choisissez plutôt le lieu de la parcelle (données Open-Meteo).`);
        }
        const premiere = mesures.length ? jourParis(mesures[0].ms) : null;
        if (!premiere || premiere > debutCumul) {
          return vide(`La station ${st.nom} mesure depuis le ${premiere ? dateLongue(premiere) : '—'} : il manque le début de la saison ${annee}. Choisissez plutôt le lieu de la parcelle (données Open-Meteo).`);
        }
        passees = mesures.map(h => ({ ms: h.ms, humide: Boolean(h.humide), pluie: h.pluie }));
        if (enCours) lieuPrev = await lieuStation(st);
        note = `Mesures de la station ${st.nom} : feuillage mouillé quand le capteur d’humectation dépasse ${HUMECT_SEUIL} % ou qu’il pleut.`;
      } else {
        const lieu = lieuxProposes().find(p => `lieu:${p.id}` === source);
        if (!lieu) return vide('Lieu introuvable.');
        const brutes = finMesures >= c.date ? await meteoPasse(lieu, c.date, finMesures, ['t', 'pluie', 'lwp']) : [];
        passees = brutes.map(h => ({ ms: h.ms, humide: h.pluie > 0 || (h.lwp != null && h.lwp >= HUMECT_SEUIL), pluie: h.pluie }));
        if (enCours) lieuPrev = lieu;
        note = `${placeLabel(lieu)} : données heure par heure d’Open-Meteo (modèles météo, pas de mesure sur place). Feuillage mouillé quand la probabilité d’humectation dépasse ${HUMECT_SEUIL} % ou qu’il pleut. Les heures humides estimées par un modèle météo s’additionnent plus vite que celles d’un capteur placé dans le verger : le seuil peut être atteint plus tôt qu’avec une station équipée.`;
      }
    } catch (e) {
      if (!encore()) return;
      return vide(`Données indisponibles : ${e.message}`);
    }
    if (!encore()) return;

    let prevues = [];
    let prevErreur = null;
    if (lieuPrev) {
      try {
        prevues = (await meteoPrevision(lieuPrev, ['t', 'pluie', 'lwp'])).map(h => ({ ms: h.ms, humide: h.pluie > 0 || (h.lwp != null && h.lwp >= HUMECT_SEUIL), pluie: h.pluie }));
      } catch (e) { prevErreur = e.message; }
      if (!encore()) return;
      note += prevErreur ? ' Prévisions indisponibles pour le moment.' : ` Pour les 7 prochains jours : prévisions Open-Meteo de ${placeLabel(lieuPrev)}.`;
    }
    const heures = passeEtPrevu(passees, prevues.filter(h => jourParis(h.ms) <= finSaison), maintenant);
    const calcul = heuresSuie(heures, jourMs(debutCumul));

    // Cumul jour par jour, de la chute des pétales à la fin de saison
    const debut = c.date;
    const dernierPrevu = prevues.length ? jourParis(Math.min(prevues[prevues.length - 1].ms, jourMs(finSaison))) : finMesures;
    const dernier = dernierPrevu > finMesures ? dernierPrevu : finMesures;
    const n = diffDaysISO(debut, finSaison) + 1;
    const jourDepart = calcul.depart != null ? jourParis(calcul.depart) : null;
    const cumul = [];
    const parJour = [];
    let total = 0;
    let jourSeuil = null;
    for (let i = 0; i < n; i += 1) {
      const j = addDaysISO(debut, i);
      if (j > dernier) { cumul.push(null); parJour.push(null); continue; }
      const h = calcul.parJour.get(j) || 0;
      total += h;
      cumul.push(jourDepart && j >= jourDepart ? total : null);
      parJour.push(h || null);
      if (!jourSeuil && total >= SEUIL) jourSeuil = j;
    }
    byId('suiVide').classList.add('hidden');
    byId('suiGraphe').classList.remove('hidden');
    dessiner({ annee, c, debut, n, cumul, parJour, total, jourDepart, jourSeuil, auj, finMesures, finSaison, enCours, prevErreur, aPrevision: prevues.length > 0, lieuPrev, note, periodes: calcul.periodes });
  }

  function dessiner(r) {
    chart?.destroy(); chart = null;
    const iFin = diffDaysISO(r.debut, r.finMesures);
    const actuel = iFin >= 0 ? (r.cumul.slice(0, iFin + 1).filter(v => v != null).pop() ?? 0) : 0;
    const seuilPasse = r.jourSeuil && r.jourSeuil <= r.finMesures;
    const seuilPrevu = r.jourSeuil && r.jourSeuil > r.finMesures;
    const niveau = seuilPasse ? 'atteint' : seuilPrevu ? 'vigilance' : 'aucun';
    const chuteTexte = `Chute des pétales le ${dateLongue(r.c.date)}${r.c.saisie ? ' (date saisie)' : ' (stade H SudExpé)'}`;

    // Tuiles
    const tuiles = [];
    if (r.enCours) {
      tuiles.push({ titre: 'Aujourd’hui', valeur: NIVEAUX[niveau].label, detail: r.jourDepart ? `Cumul : ${nf(actuel)} h sur ${SEUIL} h` : 'Le cumul démarre à la première pluie', teinte: NIVEAUX[niveau].teinte });
      tuiles.push(r.prevErreur || !r.aPrevision
        ? { titre: '7 prochains jours', valeur: 'Prévisions indisponibles', detail: 'Réessayez plus tard' }
        : seuilPasse ? { titre: '7 prochains jours', valeur: `Seuil dépassé depuis le ${dateCourte(r.jourSeuil)}`, detail: 'Protection conseillée', teinte: 'fort' }
          : seuilPrevu ? { titre: '7 prochains jours', valeur: `Seuil atteint vers le ${dateCourte(r.jourSeuil)}`, detail: 'Prévoir la protection', teinte: 'moyen' }
            : { titre: '7 prochains jours', valeur: 'Seuil non atteint', detail: `Cumul prévu le ${dateCourte(r.cumul.reduce((m, v, i) => (v != null ? addDaysISO(r.debut, i) : m), r.finMesures))} : ${nf(r.total)} h sur ${SEUIL} h`, teinte: 'ok' });
    } else {
      tuiles.push(seuilPasse
        ? { titre: `Saison ${r.annee}`, valeur: `Seuil atteint le ${dateCourte(r.jourSeuil)}`, detail: `Cumul au ${dateCourte(r.finMesures)} : ${nf(actuel)} h`, teinte: 'fort' }
        : { titre: `Saison ${r.annee}`, valeur: 'Seuil non atteint', detail: `Cumul au ${dateCourte(r.finMesures)} : ${nf(actuel)} h sur ${SEUIL} h`, teinte: 'ok' });
      tuiles.push({ titre: 'Périodes humides comptées', valeur: `${r.periodes.length}`, detail: `D’au moins ${DUREE_MIN} h de suite, depuis le départ du cumul` });
    }
    tuiles.push({ titre: 'Départ du cumul', valeur: r.jourDepart ? `Première pluie le ${dateCourte(r.jourDepart)}` : 'Pas encore de pluie', detail: `${chuteTexte.replace(' (stade H SudExpé)', '').replace(' (date saisie)', '')} + ${DELAI} jours` });
    byId('suiTuiles').innerHTML = htmlTuiles(tuiles);
    byId('suiLegende').innerHTML = htmlLegendeCourbes([
      { label: 'Heures d’humectation cumulées', couleur: COULEUR },
      ...(r.enCours && r.aPrevision ? [{ label: 'Prévision', couleur: COULEUR, trait: 'pointille' }] : []),
      { label: 'Heures comptées par jour', couleur: '#8fb3d6', barre: true }
    ]);

    const iAuj = r.enCours ? diffDaysISO(r.debut, r.auj) : null;
    chart = dessinerCourbes(byId('suiChart'), {
      debut: jourMs(r.debut), n: r.n, titreY: 'Heures cumulées', format: v => `${nf(v)} h`, ymax: SEUIL * 1.15, auj: iAuj,
      courbes: [{ label: 'Humectation cumulée', valeurs: r.cumul, couleur: COULEUR, epaisseur: 3, prevueDes: r.enCours && r.aPrevision ? iAuj : null }],
      seuils: [{ valeur: SEUIL, label: `Seuil d’intervention · ${SEUIL} h`, couleur: TEINTES.fort.plein, texte: TEINTES.fort.texte }],
      barres: { label: 'Heures comptées', titre: 'h / jour', valeurs: r.parJour, couleur: '#8fb3d6', format: v => `${nf(v)} h` }
    });

    byId('suiInfo').innerHTML = htmlInfo('Comment lire ce graphique ?', [
      { titre: 'Lecture', texte: `La courbe additionne les heures où le feuillage est resté mouillé${r.enCours ? ' ; les 7 prochains jours sont en pointillés (zone bleutée)' : ''}. Quand elle atteint la ligne rouge (${SEUIL} h), les premières taches de suie et de crottes de mouche peuvent apparaître sur les fruits non protégés : une protection est conseillée. En bas, les heures comptées chaque jour. Glissez pour zoomer, double-cliquez pour revenir.` },
      { titre: 'Calcul', texte: `Départ à la première pluie (au moins 0,2 mm) tombée ${DELAI} jours ou plus après la chute des pétales. Ensuite, seules les périodes où le feuillage reste mouillé au moins ${DUREE_MIN} h de suite comptent, avec toutes leurs heures. Le cumul ne repart pas de zéro dans la saison.` },
      { titre: 'Chute des pétales', texte: `${chuteTexte}. Par défaut, le premier stade H (fin de la chute des pétales) noté dans les parcelles suivies par SudExpé ; saisissez la date de votre verger au-dessus du graphique.` },
      { titre: 'Données', texte: r.note },
      { titre: 'Seuil', texte: `Le modèle d’origine (Brown et Sutton, 1995) voyait apparaître les premiers symptômes après 273 h en moyenne, mesurées avec des enregistreurs anciens qui sèchent lentement ; avec les capteurs électroniques actuels, cela correspond à environ 175 à 185 h. SAM retient ${SEUIL} h, le seuil utilisé pour déclencher la protection dans les essais du Midwest américain.` },
      { titre: 'Sources', texte: 'Brown et Sutton, « An empirical model for predicting the first symptoms of sooty blotch and flyspeck of apples », Plant Disease (1995) ; Babadoost et al. (2004) ; Duttweiler et al., Plant Disease (2008).' }
    ]);
  }

  async function chargerChutes() {
    if (!sb) return;
    try {
      const { data, error } = await sb.from('pheno_observations').select('obs_date').eq('stage', 'H').order('obs_date');
      if (error) return;
      (data || []).forEach(o => {
        const a = Number(String(o.obs_date).slice(0, 4));
        if (a && !chutesSudExpe.has(a)) chutesSudExpe.set(a, o.obs_date);
      });
    } catch (e) { console.warn('Phénologie indisponible', e); }
  }

  function choisirLieu(lieu) {
    places.select(lieu);
    cle = `lieu:${lieu.id}`;
    storage.set('suie.source', cle);
    byId('suiLieuQ').value = '';
    byId('suiLieuRes').innerHTML = '';
    remplirSources();
    charger();
  }

  [stations] = await Promise.all([stationsProposees(ctx), chargerChutes()]);
  if (ctx.scope.disposed) return { unmount() {} };
  const auj = todayISO();
  const anneeCourante = Number(auj.slice(0, 4)) - (auj.slice(5) < '04-01' ? 1 : 0);
  byId('suiSaison').innerHTML = [0, 1, 2, 3].map(k => `<option value="${anneeCourante - k}">${anneeCourante - k}</option>`).join('');
  remplirSources();
  majChute();

  byId('suiSource').addEventListener('change', e => { cle = e.target.value; storage.set('suie.source', cle); charger(); });
  byId('suiSaison').addEventListener('change', () => { majChute(); charger(); });
  byId('suiChute').addEventListener('change', e => {
    const annee = Number(byId('suiSaison').value);
    const saisies = chutesSaisies();
    const v = e.target.value;
    if (v && v.startsWith(String(annee)) && v !== chutesSudExpe.get(annee)) saisies[annee] = v;
    else delete saisies[annee];
    storage.set('suie.chute', saisies);
    majChute();
    charger();
  });
  byId('suiChuteAuto').addEventListener('click', () => {
    const saisies = chutesSaisies();
    delete saisies[Number(byId('suiSaison').value)];
    storage.set('suie.chute', saisies);
    majChute();
    charger();
  });
  const q = byId('suiLieuQ');
  const resEl = byId('suiLieuRes');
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
  byId('suiGps').addEventListener('click', async () => {
    try { choisirLieu(await locateMe()); } catch (e) { ctx.ui?.toast?.(e.message); }
  });
  ctx.scope.add?.(() => chart?.destroy());
  charger();
  return { unmount() { chart?.destroy(); } };
}
