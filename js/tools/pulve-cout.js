// SAM Pulvérisation — coût de traitement du pulvérisateur (reprise de l'outil de l'ancien SAM, conçu avec
// Christophe Auvergne, Chambre d'agriculture de l'Hérault). Calculs retrouvés sur l'ancien outil :
//   surface couverte par cuve = capacité / mouillage ;
//   temps pour vider la cuve (min) = surface × 600 / (écart entre rangs × vitesse) + demi-tours × 40 s ;
//   temps par cuve = vider + préparation de la bouillie + trajet ; temps par hectare = temps par cuve / surface ;
//   main-d'œuvre et GNR au prorata du temps par hectare ; pulvérisateur = prix / amortissement / (surface × passages).
// Nouveau : l'écart entre rangs se règle (il était fixé à 4 m) ; le coût annuel porte sur la surface traitée.
import { storage, loadCss, escapeHtml } from '../core/util.js';
import { htmlTuiles, htmlInfo } from './maladies-vue.js';

const nf = (v, d = 0) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const nombre = v => { const x = Number(String(v ?? '').trim().replace(',', '.')); return String(v ?? '').trim() === '' || !Number.isFinite(x) ? null : x; };
const duree = min => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`;
const DEFAUT = { surface: '', passages: '', vitesse: '', mouillage: '', ecart: '4', prix: '', amort: '7', capacite: '', prepa: '15', trajet: '5', archi: '25', mo: '17', conso: '8', gnr: '0,8' };
const CHAMPS = [
  ['surface', 'Surface traitée avec ce pulvérisateur', 'ha'], ['passages', 'Nombre de passages par parcelle et par an', ''],
  ['vitesse', 'Vitesse d’avancement', 'km/h'], ['mouillage', 'Mouillage', 'L/ha'], ['ecart', 'Écart entre les rangs', 'm'],
  ['capacite', 'Capacité de la cuve', 'L'], ['prix', 'Prix d’achat du pulvérisateur', '€'], ['amort', 'Durée d’amortissement', 'ans']
];
const RADIOS = [
  ['prepa', 'Temps de préparation de la bouillie', [['5', '5 min'], ['10', '10 min'], ['15', '15 min'], ['20', '20 min']]],
  ['trajet', 'Votre parcellaire', [['5', 'très regroupé'], ['7.5', 'regroupé'], ['10', 'dispersé'], ['12.5', 'très dispersé']]],
  ['archi', 'Forme de vos parcelles', [['37', 'longues'], ['17', 'larges'], ['25', 'carrées']]]
];
const AVANCES = [['mo', 'Coût de la main-d’œuvre', '€/h'], ['conso', 'Consommation de GNR', 'L/h'], ['gnr', 'Prix du GNR', '€/L']];
const champ = ([k, l, u]) => `<label class="pul-champ">${escapeHtml(l)}<span><input type="text" inputmode="decimal" data-c="${k}"> ${escapeHtml(u)}</span></label>`;

const TEMPLATE = `
<div class="tool-main">
  <section class="panel">
    <div class="panel-header"><div><p class="panel-kicker">Pulvérisation · coût</p><h3>Coût de traitement du pulvérisateur</h3></div></div>
    <div class="pul-bloc">
      <h4>Votre parcellaire et votre pulvérisateur</h4>
      <div class="pul-champs">${CHAMPS.map(champ).join('')}</div>
    </div>
    <details class="pul-aide"><summary>Paramètres avancés</summary><div>
      ${RADIOS.map(([k, l, opts]) => `<p><strong>${escapeHtml(l)}</strong></p><div class="pul-radios">${opts.map(([v, t]) => `<label><input type="radio" name="pul-${k}" value="${v}" data-r="${k}"> ${escapeHtml(t)}</label>`).join('')}</div>`).join('')}
      <div class="pul-champs">${AVANCES.map(champ).join('')}</div>
    </div></details>
    <div class="pul-section" id="coutRes"></div>
  </section>
</div>`;

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.classList.add('tool-pulve', 'tool-tavelure');
  ['pulve', 'tavelure', 'maladies-vue'].forEach(f => loadCss(`css/tools/${f}.css${new URL(import.meta.url).search}`).catch(() => {}));
  ctx.filters?.({ location: false, period: false });
  const etat = { ...DEFAUT, ...(storage.get('pulve.cout', null) || {}) };
  root.querySelectorAll('[data-c]').forEach(i => { i.value = etat[i.dataset.c] ?? ''; });
  root.querySelectorAll('[data-r]').forEach(i => { i.checked = String(etat[i.dataset.r]) === i.value; });

  function calculer() {
    const x = Object.fromEntries(Object.keys(DEFAUT).map(k => [k, nombre(etat[k])]));
    const res = root.querySelector('#coutRes');
    const manque = CHAMPS.filter(([k]) => !(x[k] > 0)).map(([, l]) => l.toLowerCase());
    if (manque.length) { res.innerHTML = `<div class="empty-state">Renseignez : ${escapeHtml(manque.join(', '))}.</div>`; return; }
    const sCuve = x.capacite / x.mouillage;
    const vider = sCuve * 600 / (x.ecart * x.vitesse) + x.archi * 2 / 3;
    const parCuve = vider + x.prepa + x.trajet;
    const tHa = parCuve / sCuve;
    const sJour = 480 / parCuve * sCuve;
    const mo = tHa / 60 * x.mo;
    const pulve = x.prix / x.amort / (x.surface * x.passages);
    const gnr = tHa / 60 * x.conso * x.gnr;
    const passage = mo + pulve + gnr;
    res.innerHTML = `<h4>Temps de traitement</h4>
      <div class="mal-tuiles">${htmlTuiles([
        { titre: 'Surface traitée par cuve', valeur: `${nf(sCuve, 2)} ha`, detail: `Cuve vidée en ${nf(vider)} min` },
        { titre: 'Temps par cuve', valeur: duree(parCuve), detail: 'Avec préparation de la bouillie et trajet' },
        { titre: 'En 8 h de travail', valeur: `${nf(sJour, 1)} ha`, detail: `Soit ${nf(tHa, 1)} min par hectare` }
      ])}</div>
      <h4 style="margin-top:16px">Coût</h4>
      <div class="mal-tuiles">${htmlTuiles([
        { titre: 'Par passage', valeur: `${nf(passage, 2)} €/ha`, detail: `Main-d’œuvre ${nf(mo, 2)} € · pulvérisateur ${nf(pulve, 2)} € · GNR ${nf(gnr, 2)} €` },
        { titre: 'Par an', valeur: `${nf(passage * x.passages, 0)} €/ha`, detail: `Hors main-d’œuvre : ${nf((pulve + gnr) * x.passages, 0)} €/ha` },
        { titre: 'Pour l’exploitation', valeur: `${nf(passage * x.passages * x.surface, 0)} € par an`, detail: `${nf(x.surface, 1)} ha traités, ${nf(x.passages)} passages` }
      ])}</div>
      ${htmlInfo('Comment c’est calculé ?', [
        { titre: 'Temps', texte: 'Temps pour vider la cuve = surface couverte par la cuve × 600 / (écart entre rangs × vitesse), plus les demi-tours en bout de rang selon la forme des parcelles. On ajoute la préparation de la bouillie et le trajet, selon le regroupement du parcellaire.' },
        { titre: 'Coût', texte: 'Main-d’œuvre et GNR au prorata du temps passé par hectare ; pulvérisateur : prix d’achat divisé par la durée d’amortissement, réparti sur les hectares traités et les passages de l’année. Ni l’entretien ni les produits ne sont comptés.' },
        { titre: 'À savoir', texte: 'Estimation à partir d’exploitations types : le résultat peut différer selon la taille et la situation de votre parcellaire. Affinez avec les paramètres avancés.' },
        { titre: 'Sources', texte: 'Outil de l’ancien SAM, conçu avec Christophe Auvergne (Chambre d’agriculture de l’Hérault).' }
      ])}`;
  }
  calculer();
  root.addEventListener('input', e => {
    const k = e.target.dataset.c || e.target.dataset.r; if (!k) return;
    etat[k] = e.target.value; storage.set('pulve.cout', etat); calculer();
  });
  return {};
}
