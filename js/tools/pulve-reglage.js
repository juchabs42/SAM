// SAM Pulvérisation — aide au réglage du pulvérisateur (reprise de l'outil de l'ancien SAM, conçu avec
// Renaud Cavalier, Chambre d'agriculture du Gard, et Christophe Auvergne, Chambre d'agriculture de l'Hérault).
// Mouillage (L/ha) = débit total des buses (L/min) × 600 / (vitesse (km/h) × largeur entre rangs (m)).
import { storage, loadCss, escapeHtml } from '../core/util.js';
import { BUSES, debitBuse } from './pulve-buses.js';
import { htmlTuiles, htmlInfo } from './maladies-vue.js';

const nf = (v, d = 0) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const nombre = v => { const x = Number(String(v ?? '').replace(/[^\d,.-]/g, '').replace(',', '.')); return String(v ?? '').trim() === '' || !Number.isFinite(x) ? null : x; };
const GAMMES = [...new Set(BUSES.map(b => b.gamme))];
const OPTIONS = '<option value="">Type de buse…</option>' + GAMMES.map(g => `<optgroup label="${escapeHtml(g)}">${BUSES.filter(b => b.gamme === g).map(b => `<option value="${b.id}">${escapeHtml(`${b.gamme} · ${b.couleur}`)}</option>`).join('')}</optgroup>`).join('');

const TEMPLATE = `
<div class="tool-main">
  <section class="panel">
    <div class="panel-header"><div><p class="panel-kicker">Pulvérisation · réglage</p><h3>Aide au réglage du pulvérisateur</h3></div></div>
    <div class="pul-grille">
      <div class="pul-bloc">
        <h4>Vos buses</h4>
        <p>Indiquez toutes les buses montées sur le pulvérisateur : nombre et type.</p>
        <div id="pulBuses"></div>
        <button type="button" class="pul-lien" id="pulAjout">+ Ajouter un type de buse</button>
      </div>
      <div class="pul-bloc">
        <h4>Votre traitement</h4>
        <p>Mouillage souhaité, vitesse d’avancement et largeur entre les rangs.</p>
        <div class="pul-champs">
          <label class="pul-champ">Mouillage souhaité<span><input type="text" inputmode="decimal" data-p="mouillage"> L/ha</span></label>
          <label class="pul-champ">Vitesse d’avancement<span><input type="text" inputmode="decimal" data-p="vitesse"> km/h</span></label>
          <label class="pul-champ">Largeur entre les rangs<span><input type="text" inputmode="decimal" data-p="largeur"> m</span></label>
        </div>
        <button type="button" class="primary-button pul-voir" id="pulVoir">Voir les résultats</button>
        <details class="pul-aide"><summary>Mesurer ma vitesse réelle</summary><div>
          <p>La vitesse affichée par le tracteur n’est pas toujours juste. Avec un chronomètre :</p>
          <ol><li>Placez deux repères au sol, par exemple à 100 m l’un de l’autre.</li><li>Moteur au régime donnant 540 tr/min à la prise de force, tracteur lancé, déclenchez le chronomètre quand la roue avant passe le premier repère, arrêtez-le au second.</li></ol>
          <div class="pul-calc">
            <label class="pul-champ">Distance<span><input type="text" inputmode="decimal" id="pulDist"> m</span></label>
            <label class="pul-champ">Temps<span><input type="text" inputmode="decimal" id="pulTemps"> s</span></label>
            <output id="pulVit"></output>
            <button type="button" class="secondary-button hidden" id="pulVitOk">Utiliser cette vitesse</button>
          </div>
        </div></details>
        <details class="pul-aide"><summary>Contrôler mon débit</summary><div>
          <ol><li>Remplissez la cuve à ras bord avec de l’eau et faites débiter toutes les buses pendant 3 minutes, à la pression choisie.</li><li>Mesurez le volume d’eau nécessaire pour refaire le plein.</li></ol>
          <div class="pul-calc">
            <label class="pul-champ">Volume rajouté<span><input type="text" inputmode="decimal" id="pulVol"> L</span></label>
            <label class="pul-champ">Temps<span><input type="text" inputmode="decimal" id="pulMin" value="3"> min</span></label>
            <output id="pulDeb"></output>
          </div>
          <p>Si le débit mesuré est loin de celui du tableau à cette pression, vérifiez les buses (bouchage, usure) et le manomètre. Vous pouvez aussi mesurer chaque buse : l’eau recueillie en une minute.</p>
        </div></details>
      </div>
    </div>
    <div class="pul-section" id="pulRes"></div>
  </section>
</div>`;

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.classList.add('tool-pulve', 'tool-tavelure');
  ['pulve', 'tavelure', 'maladies-vue'].forEach(f => loadCss(`css/tools/${f}.css${new URL(import.meta.url).search}`).catch(() => {}));
  ctx.filters?.({ location: false, period: false });
  const $ = id => root.querySelector(`#${id}`);
  const etat = storage.get('pulve.reglage', null) || { buses: [{ n: '', id: '' }], mouillage: '', vitesse: '', largeur: '' };
  const sauver = () => storage.set('pulve.reglage', etat);

  function lignes() {
    $('pulBuses').innerHTML = etat.buses.map((b, i) => `<div class="pul-buse" data-i="${i}">
      <input type="text" inputmode="numeric" placeholder="Nombre" aria-label="Nombre de buses" data-b="n" value="${escapeHtml(b.n)}">
      <select aria-label="Type de buse" data-b="id">${OPTIONS}</select>
      <button type="button" data-suppr aria-label="Retirer cette ligne" title="Retirer">×</button>
    </div>`).join('');
    $('pulBuses').querySelectorAll('.pul-buse').forEach(l => { l.querySelector('select').value = etat.buses[Number(l.dataset.i)].id; });
  }
  root.querySelectorAll('[data-p]').forEach(inp => { inp.value = etat[inp.dataset.p] || ''; });

  function calculer() {
    const choisies = etat.buses.map(b => ({ n: nombre(b.n), buse: BUSES.find(x => x.id === b.id) })).filter(b => b.n > 0 && b.buse);
    const m = nombre(etat.mouillage); const v = nombre(etat.vitesse); const l = nombre(etat.largeur);
    const res = $('pulRes');
    if (!choisies.length || !(v > 0) || !(l > 0)) {
      res.innerHTML = `<div class="empty-state">Pour voir les résultats, il manque : ${[!choisies.length && 'le nombre et le type de vos buses', !(v > 0) && 'la vitesse d’avancement', !(l > 0) && 'la largeur entre les rangs'].filter(Boolean).join(', ')}.</div>`;
      return;
    }
    // Pressions communes à toutes les buses, et plage optimale commune
    const pressions = [...new Set(choisies.flatMap(c => c.buse.points.map(p => p[0])))].sort((a, b) => a - b)
      .filter(p => choisies.every(c => debitBuse(c.buse, p) != null));
    if (!pressions.length) {
      res.innerHTML = '<div class="empty-state">Ces buses n’ont pas de plage de pression commune dans les tables : vérifiez les types choisis.</div>';
      return;
    }
    const optMin = Math.max(...choisies.map(c => c.buse.optMin)); const optMax = Math.min(...choisies.map(c => c.buse.optMax));
    const lignesRes = pressions.map(p => {
      const debit = choisies.reduce((t, c) => t + c.n * debitBuse(c.buse, p), 0);
      const mouillage = debit * 600 / (v * l);
      return { p, debit, mouillage, opt: p >= optMin && p <= optMax, cible: m > 0 && Math.abs(mouillage - m) <= m * 0.1 };
    });
    // Pression conseillée : la plus proche du mouillage souhaité, dans la plage optimale si possible
    const ecart = r => Math.abs(r.mouillage - m);
    const dansOpt = lignesRes.filter(r => r.opt);
    const meilleure = m > 0 ? [...(dansOpt.length ? dansOpt : lignesRes)].sort((a, b) => ecart(a) - ecart(b))[0] : null;
    const ideal = meilleure && meilleure.cible && meilleure.opt;
    const tuile = !meilleure ? '' : `<div class="mal-tuiles">${htmlTuiles([{
      titre: 'Pression conseillée', valeur: `${nf(meilleure.p)} bar`, teinte: ideal ? 'ok' : 'moyen',
      detail: `${nf(meilleure.mouillage)} L/ha, débit total ${nf(meilleure.debit, 1)} L/min${ideal ? '' : meilleure.opt ? '. Mouillage souhaité hors d’atteinte à ±10 % : changez de buses ou de vitesse.' : '. Hors de la plage de pression optimale des buses.'}`
    }])}</div>`;
    res.innerHTML = `<h4>Débit et mouillage selon la pression</h4>${tuile}
      <div class="pul-table-wrap"><table class="pul-table"><thead><tr><th>Pression</th><th>Débit total</th><th>Débit par buse</th><th>Mouillage</th></tr></thead><tbody>
      ${lignesRes.map(r => `<tr class="${r.opt ? 'is-opt' : ''}${r.cible ? ' is-cible' : ''}${r.opt && r.cible ? ' is-ideal' : ''}"><td>${nf(r.p)} bar</td><td>${nf(r.debit, 1)} L/min</td><td>${choisies.length === 1 ? `${nf(debitBuse(choisies[0].buse, r.p), 2)} L/min` : '—'}</td><td>${nf(r.mouillage)} L/ha</td></tr>`).join('')}
      </tbody></table></div>
      <div class="pul-legende"><span><i style="background:#f1f8f1"></i>Pression optimale des buses (${nf(optMin)} à ${nf(optMax)} bar)</span>${m > 0 ? '<span><b>Gras</b> : mouillage souhaité à ±10 %</span><span><i style="background:#dff0df"></i>Plage de travail idéale</span>' : ''}</div>
      ${htmlInfo('Comment c’est calculé ?', [
        { titre: 'Calcul', texte: 'Mouillage (L/ha) = débit total des buses (L/min) × 600 / (vitesse en km/h × largeur entre rangs en m).' },
        { titre: 'Buses', texte: 'Débits et pressions optimales des fabricants, repris de l’outil de l’ancien SAM. Le débit réel dépend de l’usure des buses et de la justesse du manomètre : contrôlez votre pulvérisateur.' },
        { titre: 'Sources', texte: 'Outil conçu avec Renaud Cavalier (Chambre d’agriculture du Gard) et Christophe Auvergne (Chambre d’agriculture de l’Hérault).' }
      ])}`;
  }

  lignes(); calculer();
  $('pulBuses').addEventListener('input', e => {
    const l = e.target.closest('.pul-buse'); if (!l) return;
    etat.buses[Number(l.dataset.i)][e.target.dataset.b] = e.target.value; sauver(); calculer();
  });
  $('pulBuses').addEventListener('change', e => {
    const l = e.target.closest('.pul-buse'); if (!l) return;
    etat.buses[Number(l.dataset.i)][e.target.dataset.b] = e.target.value; sauver(); calculer();
  });
  $('pulBuses').addEventListener('click', e => {
    if (!e.target.closest('[data-suppr]')) return;
    etat.buses.splice(Number(e.target.closest('.pul-buse').dataset.i), 1);
    if (!etat.buses.length) etat.buses.push({ n: '', id: '' });
    sauver(); lignes(); calculer();
  });
  $('pulVoir').addEventListener('click', () => {
    root.querySelectorAll('[data-p]').forEach(inp => { etat[inp.dataset.p] = inp.value; });
    root.querySelectorAll('.pul-buse').forEach(l => { const i = Number(l.dataset.i); etat.buses[i].n = l.querySelector('input').value; etat.buses[i].id = l.querySelector('select').value; });
    sauver(); calculer();
    $('pulRes').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('pulAjout').addEventListener('click', () => { etat.buses.push({ n: '', id: '' }); sauver(); lignes(); $('pulBuses').lastElementChild?.querySelector('input')?.focus(); });
  root.querySelectorAll('[data-p]').forEach(inp => inp.addEventListener('input', () => { etat[inp.dataset.p] = inp.value; sauver(); calculer(); }));
  const vitesse = () => { const d = nombre($('pulDist').value); const t = nombre($('pulTemps').value); return d > 0 && t > 0 ? 3.6 * d / t : null; };
  ['pulDist', 'pulTemps'].forEach(id => $(id).addEventListener('input', () => {
    const v = vitesse();
    $('pulVit').textContent = v ? `Vitesse : ${nf(v, 1)} km/h` : '';
    $('pulVitOk').classList.toggle('hidden', !v);
  }));
  $('pulVitOk').addEventListener('click', () => {
    const v = vitesse(); if (!v) return;
    etat.vitesse = nf(v, 1); root.querySelector('[data-p="vitesse"]').value = etat.vitesse; sauver(); calculer();
  });
  ['pulVol', 'pulMin'].forEach(id => $(id).addEventListener('input', () => {
    const vol = nombre($('pulVol').value); const t = nombre($('pulMin').value);
    $('pulDeb').textContent = vol > 0 && t > 0 ? `Débit mesuré : ${nf(vol / t, 1)} L/min` : '';
  }));
  return {};
}
