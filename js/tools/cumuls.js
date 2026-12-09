// SAM Indicateurs — sommes de froid et de chaleur d'une station ou d'un lieu, comparées aux 3 saisons
// précédentes, avec les prévisions à 7 jours.
// Froid : heures sous 7,2 °C depuis le 1er octobre (jusqu'au 31 mars).
// Chaleur : degrés-jours base 10 °C depuis le 1er mars (jusqu'au 31 octobre) : chaque jour,
//   (minimale + maximale) / 2 − 10 °C quand c'est positif.
// Station : ses mesures ; les jours sans mesures complètes et les saisons précédentes viennent
// d'Open-Meteo sur sa commune (signalé dans l'explication).
import { todayISO, addDaysISO, diffDaysISO, storage, loadCss } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { dessinerCourbes, htmlTuiles, htmlLegendeCourbes, htmlInfo, jourMs } from './maladies-vue.js';
import { meteoPasse, meteoPrevision, heuresStation, stationsProposees, lieuStation, joursTemperature, completer, jourParis } from './meteo-modeles.js';

const SAISONS_AVANT = 3;
const GRIS = ['#7d8691', '#a3aab3', '#c3c8cf'];
const nf = v => Math.round(v).toLocaleString('fr-FR');
const signe = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(Math.abs(v))}`;
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const dateCourte = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const dateLongue = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

const VUES = {
  froid: {
    nom: 'Somme de froid', bouton: 'Froid', unite: 'h', couleur: '#2b6cb0',
    titreY: 'Heures sous 7,2 °C', depuis: '1er octobre',
    // Saison qui commence l'année a : 1er octobre → 31 mars suivant
    saison: a => ({ debut: `${a}-10-01`, fin: `${a + 1}-03-31`, label: `${a}-${String(a + 1).slice(2)}` }),
    anneeCourante: iso => Number(iso.slice(0, 4)) - (iso.slice(5) < '10-01' ? 1 : 0),
    valeur: d => d.froid,
    texte: v => `${nf(v)} h`
  },
  chaleur: {
    nom: 'Somme de chaleur', bouton: 'Chaleur', unite: '°C·j', couleur: '#c2410c',
    titreY: 'Degrés-jours (base 10 °C)', depuis: '1er mars',
    saison: a => ({ debut: `${a}-03-01`, fin: `${a}-10-31`, label: String(a) }),
    anneeCourante: iso => Number(iso.slice(0, 4)) - (iso.slice(5) < '03-01' ? 1 : 0),
    valeur: d => (d.n ? Math.max(0, (d.tmin + d.tmax) / 2 - 10) : null),
    texte: v => `${nf(v)} °C·j`
  }
};
// Vue choisie gardée le temps de la session ; sinon selon la saison (froid d'octobre à février)
let vueChoisie = null;
const vueParDefaut = () => { const m = Number(todayISO().slice(5, 7)); return m >= 10 || m <= 2 ? 'froid' : 'chaleur'; };

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="cumPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Froid de l’hiver · chaleur de la saison</p><h3>Sommes de froid et de chaleur</h3></div>
    </div>
    <div class="tav-contam-filtres">
      <label>Données<select id="cumSource"></select></label>
      <div class="tav-contam-lieu">
        <label for="cumLieuQ">Autre lieu</label>
        <div class="tav-contam-lieu-ligne">
          <input type="search" id="cumLieuQ" placeholder="Commune…" autocomplete="off">
          <button type="button" class="secondary-button" id="cumGps">Ma position</button>
        </div>
        <div class="tav-contam-lieu-res" id="cumLieuRes"></div>
      </div>
    </div>
    <div class="mal-choix" role="tablist" aria-label="Somme affichée">
      <button type="button" role="tab" data-vue="froid">Somme de froid</button>
      <button type="button" role="tab" data-vue="chaleur">Somme de chaleur</button>
    </div>
    <div id="cumVide" class="empty-state hidden"></div>
    <div id="cumGraphe" class="hidden">
      <div class="mal-tuiles" id="cumTuiles"></div>
      <div class="mal-legende" id="cumLegende" aria-hidden="true"></div>
      <div class="chart-wrap mal-chart"><canvas id="cumChart" aria-label="Sommes cumulées de la saison et des saisons précédentes"></canvas></div>
      <div id="cumInfo"></div>
    </div>
  </section>
</div>`;

/** Valeurs cumulées jour par jour d'une saison : [cumul|null] (null après le dernier jour connu). */
function cumuls(jours, vue, s, n, dernierJour) {
  const res = [];
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const j = addDaysISO(s.debut, i);
    if (j > dernierJour || j > s.fin) { res.push(null); continue; }
    const d = jours.get(j);
    const v = d ? vue.valeur(d) : null;
    total += v || 0;
    res.push(total);
  }
  return res;
}

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.classList.add('tool-tavelure');
  loadCss(`css/tools/tavelure.css${new URL(import.meta.url).search}`).catch(() => {});
  loadCss(`css/tools/maladies-vue.css${new URL(import.meta.url).search}`).catch(() => {});
  ctx.filters?.({ location: false, period: false });
  const byId = id => root.querySelector(`#${id}`);
  let chart = null;
  let stations = [];
  let cle = null;
  let vue = vueChoisie || vueParDefaut();

  const lieuxProposes = () => {
    const liste = [...places.saved];
    if (places.current && !liste.some(p => p.id === places.current.id)) liste.unshift(places.current);
    return liste;
  };
  function remplirSources() {
    const sel = byId('cumSource');
    const opt = (v, t) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`;
    sel.innerHTML = (stations.length ? `<optgroup label="Stations SAM (mesures)">${stations.map(st => opt(`st:${st.id}`, st.nom)).join('')}</optgroup>` : '')
      + `<optgroup label="Lieux (Open-Meteo)">${lieuxProposes().map(p => opt(`lieu:${p.id}`, placeLabel(p))).join('')}</optgroup>`;
    const valeurs = [...sel.options].map(o => o.value);
    const garde = cle || storage.get('cumuls.source', null) || storage.get('maladies.colSource', null) || storage.get('tavelure.contamSource', null);
    sel.value = valeurs.includes(garde) ? garde : valeurs[0];
    cle = sel.value;
  }
  function majChoix() {
    root.querySelectorAll('.mal-choix button').forEach(b => {
      const on = b.dataset.vue === vue;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function vide(msg) {
    byId('cumGraphe').classList.add('hidden');
    byId('cumVide').textContent = msg;
    byId('cumVide').classList.remove('hidden');
    chart?.destroy(); chart = null;
  }

  async function charger() {
    const source = byId('cumSource').value;
    const v = VUES[vue];
    const nomVue = vue;
    const encore = () => !ctx.scope.disposed && byId('cumSource').value === source && vue === nomVue;
    if (!source) return vide('Choisissez une station ou un lieu.');
    byId('cumVide').textContent = 'Chargement…'; byId('cumVide').classList.remove('hidden');
    const auj = todayISO();
    const hier = addDaysISO(auj, -1);
    const a = v.anneeCourante(auj);
    const saisons = Array.from({ length: SAISONS_AVANT + 1 }, (_, k) => v.saison(a - k));
    const s = saisons[0];
    const n = diffDaysISO(s.debut, s.fin) + 1;
    const enSaison = auj >= s.debut && auj <= s.fin;
    const finMesures = hier < s.fin ? hier : s.fin;
    let lieu;
    let st = null;
    let mesures = null;
    let note;
    try {
      if (source.startsWith('st:')) {
        st = stations.find(x => `st:${x.id}` === source);
        if (!st) return vide('Station introuvable.');
        lieu = await lieuStation(st);
        if (!lieu) return vide('Position de la station inconnue.');
        mesures = finMesures >= s.debut ? await heuresStation(ctx.supabase, st.id, s.debut, finMesures) : [];
      } else {
        lieu = lieuxProposes().find(p => `lieu:${p.id}` === source);
        if (!lieu) return vide('Lieu introuvable.');
      }
    } catch (e) {
      if (!encore()) return;
      return vide(`Données indisponibles : ${e.message}`);
    }
    if (!encore()) return;

    // Open-Meteo : les saisons précédentes et, pour une station, de quoi compléter ses mesures
    // (même période pour le froid et la chaleur : changer d'onglet ne recharge rien)
    const debutHisto = Object.values(VUES).map(x => x.saison(x.anneeCourante(auj) - SAISONS_AVANT).debut).sort()[0];
    let histo;
    let prev = null;
    let prevErreur = null;
    try {
      [histo, prev] = await Promise.all([
        meteoPasse(lieu, debutHisto, hier, ['t']),
        enSaison ? meteoPrevision(lieu, ['t']).catch(e => { prevErreur = e.message; return null; }) : Promise.resolve(null)
      ]);
    } catch (e) {
      if (!encore()) return;
      return vide(`Données Open-Meteo indisponibles : ${e.message}`);
    }
    if (!encore()) return;

    // Saison en cours : mesures (ou Open-Meteo) jusqu'à hier, puis prévisions à partir d'aujourd'hui
    let heures;
    let completes = [];
    if (mesures) {
      const r = completer(mesures, histo, s.debut, finMesures);
      heures = r.heures;
      completes = r.completes;
    } else {
      heures = histo.filter(h => { const j = jourParis(h.ms); return j >= s.debut && j <= finMesures; });
    }
    const prevues = (prev || []).filter(h => { const j = jourParis(h.ms); return j >= auj && j <= s.fin; });
    const joursCourants = joursTemperature([...heures, ...prevues]);
    const dernierPrevu = prevues.length ? jourParis(prevues[prevues.length - 1].ms) : finMesures;
    const courante = cumuls(joursCourants, v, s, n, dernierPrevu > finMesures ? dernierPrevu : finMesures);
    const joursHisto = joursTemperature(histo);
    const precedentes = saisons.slice(1).map(sp => ({ ...sp, valeurs: cumuls(joursHisto, v, sp, n, finMesures) }));

    // Note sur l'origine des données
    if (st) {
      const nMesures = diffDaysISO(s.debut, finMesures) + 1 - completes.length;
      note = nMesures <= 0
        ? `Station ${st.nom} : pas de mesures sur cette saison, calcul avec les données Open-Meteo de ${placeLabel(lieu)}.`
        : `Mesures de la station ${st.nom}${completes.length ? ` ; ${completes.length} jour${completes.length > 1 ? 's' : ''} sans mesures complètes (du ${dateCourte(completes[0])} au ${dateCourte(completes[completes.length - 1])}) calculé${completes.length > 1 ? 's' : ''} avec Open-Meteo de ${placeLabel(lieu)}` : ''}. Saisons précédentes : Open-Meteo de ${placeLabel(lieu)}.`;
    } else {
      note = `${placeLabel(lieu)} : données heure par heure d’Open-Meteo (modèles météo, pas de mesure sur place).`;
    }
    if (enSaison) note += prevErreur ? ' Prévisions indisponibles pour le moment.' : ` Pour les 7 prochains jours : prévisions Open-Meteo de ${placeLabel(lieu)}.`;

    byId('cumVide').classList.add('hidden');
    byId('cumGraphe').classList.remove('hidden');
    dessiner({ v, s, n, auj, hier, finMesures, enSaison, courante, precedentes, lieu, prevErreur, note, aPrevision: prevues.length > 0 });
  }

  function dessiner(r) {
    chart?.destroy(); chart = null;
    const { v, s, n } = r;
    const iFin = Math.min(n - 1, diffDaysISO(s.debut, r.finMesures));
    const valeurA = (vals, i) => (i >= 0 && i < vals.length ? vals[i] : null);
    const actuel = iFin >= 0 ? valeurA(r.courante, iFin) : 0;
    const anciennes = r.precedentes.map(p => valeurA(p.valeurs, iFin)).filter(x => x != null);
    const moyenne = anciennes.length ? anciennes.reduce((t, x) => t + x, 0) / anciennes.length : null;

    // Tuiles
    const tuiles = [];
    if (iFin < 0) {
      tuiles.push({ titre: v.nom, valeur: 'Pas encore commencée', detail: `Calcul à partir du ${v.depuis}` });
    } else {
      tuiles.push({ titre: r.enSaison ? v.nom : `${v.nom} ${s.label}`, valeur: v.texte(actuel), detail: `${vue === 'froid' ? 'Sous 7,2 °C' : 'Base 10 °C'}, du ${dateCourte(s.debut)} au ${dateCourte(r.finMesures)}` });
    }
    if (moyenne != null && iFin >= 0) {
      const ecart = actuel - moyenne;
      tuiles.push({
        titre: r.enSaison ? 'Par rapport aux 3 saisons précédentes' : 'Par rapport aux 3 saisons d’avant',
        valeur: `${signe(ecart)} ${v.unite}${moyenne > 0 ? ` (${signe(ecart / moyenne * 100)} %)` : ''}`,
        detail: `Moyenne ${r.enSaison ? 'à la même date' : 'de la saison'} : ${v.texte(moyenne)} (${r.precedentes.map(p => p.label).reverse().join(', ')})`
      });
    }
    if (r.enSaison) {
      const iDernier = r.courante.reduce((m, x, i) => (x != null ? i : m), -1);
      tuiles.push(r.prevErreur || !r.aPrevision
        ? { titre: '7 prochains jours', valeur: 'Prévisions indisponibles', detail: 'Réessayez plus tard' }
        : { titre: '7 prochains jours', valeur: `${signe(r.courante[iDernier] - (actuel || 0))} ${v.unite} prévu${vue === 'froid' ? 'es' : 's'}`, detail: `Soit ${v.texte(r.courante[iDernier])} le ${dateCourte(addDaysISO(s.debut, iDernier))} · ${placeLabel(r.lieu)}` });
    } else {
      const prochaine = v.saison(v.anneeCourante(r.auj) + 1).debut;
      tuiles.push({ titre: 'Prochaine saison', valeur: `À partir du ${dateLongue(prochaine)}`, detail: vue === 'froid' ? 'Heures sous 7,2 °C' : 'Degrés-jours base 10 °C' });
    }
    byId('cumTuiles').innerHTML = htmlTuiles(tuiles);
    byId('cumLegende').innerHTML = htmlLegendeCourbes([
      { label: `Saison ${s.label}`, couleur: v.couleur },
      ...(r.enSaison && r.aPrevision ? [{ label: 'Prévision', couleur: v.couleur, trait: 'pointille' }] : []),
      ...r.precedentes.map((p, k) => ({ label: p.label, couleur: GRIS[k], trait: 'fin' }))
    ]);

    // Graphique
    const iAuj = r.enSaison ? diffDaysISO(s.debut, r.auj) : null;
    chart = dessinerCourbes(byId('cumChart'), {
      debut: jourMs(s.debut), n, titreY: v.titreY,
      format: v.texte,
      auj: iAuj,
      courbes: [
        ...r.precedentes.map((p, k) => ({ label: p.label, valeurs: p.valeurs, couleur: GRIS[k], epaisseur: 1.5, etiquette: p.label, couleurEtiquette: '#5f6670' })),
        { label: s.label, valeurs: r.courante, couleur: v.couleur, epaisseur: 3, etiquette: s.label, couleurEtiquette: v.couleur, prevueDes: r.enSaison && r.aPrevision ? iAuj : null }
      ]
    });

    // Explication (repliée)
    byId('cumInfo').innerHTML = htmlInfo('Comment lire ce graphique ?', [
      { titre: 'Période', texte: vue === 'froid'
        ? `Du 1er octobre au 31 mars : la saison ${s.label} jusqu’à hier${r.enSaison ? ', puis les 7 prochains jours en pointillés (zone bleutée)' : ''}, et les 3 saisons précédentes en traits fins pour comparer à la même date.`
        : `Du 1er mars au 31 octobre : la saison ${s.label} jusqu’à hier${r.enSaison ? ', puis les 7 prochains jours en pointillés (zone bleutée)' : ''}, et les 3 saisons précédentes en traits fins pour comparer à la même date.` },
      { titre: 'Calcul', texte: vue === 'froid'
        ? 'Chaque heure où la température de l’air est sous 7,2 °C compte pour 1 ; les heures sont additionnées depuis le 1er octobre (modèle de Weinberger).'
        : 'Chaque jour, la température moyenne, (minimale + maximale) / 2, moins 10 °C quand elle dépasse 10 °C ; les jours sont additionnés depuis le 1er mars.' },
      { titre: 'Données', texte: r.note },
      { titre: 'Lecture', texte: 'Survolez ou touchez le graphique pour lire les valeurs de chaque saison au même jour. Glissez pour zoomer, double-cliquez pour revenir.' },
      { titre: 'À savoir', texte: vue === 'froid'
        ? 'Le besoin en froid pour lever la dormance des bourgeons dépend de l’espèce et de la variété. Cette somme sert surtout à comparer les hivers entre eux.'
        : 'Les degrés-jours base 10 °C suivent la chaleur reçue par la culture et les ravageurs depuis le printemps ; ils servent à comparer les saisons entre elles.' }
    ]);
  }

  function choisirLieu(lieu) {
    places.select(lieu);
    cle = `lieu:${lieu.id}`;
    storage.set('cumuls.source', cle);
    byId('cumLieuQ').value = '';
    byId('cumLieuRes').innerHTML = '';
    remplirSources();
    charger();
  }

  stations = await stationsProposees(ctx);
  if (ctx.scope.disposed) return { unmount() {} };
  remplirSources();
  majChoix();
  byId('cumSource').addEventListener('change', e => { cle = e.target.value; storage.set('cumuls.source', cle); charger(); });
  root.querySelectorAll('.mal-choix button').forEach(b => b.addEventListener('click', () => {
    if (vue === b.dataset.vue) return;
    vue = b.dataset.vue; vueChoisie = vue;
    majChoix();
    charger();
  }));
  const q = byId('cumLieuQ');
  const resEl = byId('cumLieuRes');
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
  byId('cumGps').addEventListener('click', async () => {
    try { choisirLieu(await locateMe()); } catch (e) { ctx.ui?.toast?.(e.message); }
  });
  ctx.scope.add?.(() => chart?.destroy());
  charger();
  return { unmount() { chart?.destroy(); } };
}
