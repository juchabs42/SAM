// SAM Pulvérisation — conditions d'application des traitements sur 7 jours, par tranches de 3 heures,
// à partir des prévisions Open-Meteo d'un lieu ou de la commune d'une station.
// Repères (sources dans l'explication de l'outil) :
//   vent : interdiction au-delà de 19 km/h (3 Beaufort, arrêté du 4 mai 2017, art. 2) ; conseillé 10 km/h au plus ;
//   température : 12 à 20 °C conseillé ; ne pas traiter sous 10 °C ni au-dessus de 28 °C ;
//   hygrométrie : plus de 60 % conseillé ; pluie : pas de pluie (lessivage).
import { loadCss, escapeHtml, storage } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { htmlInfo } from './maladies-vue.js';
import { stationsProposees, lieuStation } from './meteo-modeles.js';

const TRANCHES = [1, 4, 7, 10, 13, 16, 19, 22];
const niveau = {
  vent: v => (v > 19 ? 'fort' : v > 10 ? 'moyen' : 'ok'),
  t: t => (t < 10 || t > 28 ? 'fort' : t < 12 || t > 20 ? 'moyen' : 'ok'),
  hr: h => (h < 60 ? 'moyen' : 'ok'),
  pluie: p => (p >= 1 ? 'fort' : p > 0.1 ? 'moyen' : 'ok')
};
const RANG = { ok: 0, moyen: 1, fort: 2 };
const LIBELLE = { ok: 'Conditions favorables', moyen: 'Conditions moyennes', fort: 'À éviter' };
const nf = (v, d = 0) => (v == null || !Number.isFinite(v) ? '—' : (Math.abs(v) < 0.5 / 10 ** d ? 0 : v).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }));

const TEMPLATE = `
<div class="tool-main">
  <section class="panel">
    <div class="panel-header"><div><p class="panel-kicker">Pulvérisation · météo</p><h3>Conditions d’application des traitements</h3></div></div>
    <div class="tav-contam-filtres">
      <label>Lieu<select id="condSource"></select></label>
      <div class="tav-contam-lieu">
        <label for="condLieuQ">Autre lieu</label>
        <div class="tav-contam-lieu-ligne">
          <input type="search" id="condLieuQ" placeholder="Commune…" autocomplete="off">
          <button type="button" class="secondary-button" id="condGps">Ma position</button>
        </div>
        <div class="tav-contam-lieu-res" id="condLieuRes"></div>
      </div>
    </div>
    <div class="mal-legende" aria-hidden="true">
      <span><i style="background:#9fd8a3"></i>Favorable</span><span><i style="background:#ffbf73"></i>Moyen</span><span><i style="background:#f2827a"></i>À éviter</span>
    </div>
    <div id="condVide" class="empty-state hidden"></div>
    <div id="condJours"></div>
    <div id="condInfo"></div>
  </section>
</div>`;

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.classList.add('tool-pulve', 'tool-tavelure');
  ['pulve', 'tavelure', 'maladies-vue'].forEach(f => loadCss(`css/tools/${f}.css${new URL(import.meta.url).search}`).catch(() => {}));
  ctx.filters?.({ location: false, period: false });
  const $ = id => root.querySelector(`#${id}`);
  let stations = [];
  let cle = null;
  const lieux = () => { const l = [...places.saved]; if (places.current && !l.some(p => p.id === places.current.id)) l.unshift(places.current); return l; };
  function remplir() {
    const opt = (v, t) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`;
    $('condSource').innerHTML = `<optgroup label="Lieux">${lieux().map(p => opt(`lieu:${p.id}`, placeLabel(p))).join('')}</optgroup>`
      + (stations.length ? `<optgroup label="Commune d’une station SAM">${stations.map(s => opt(`st:${s.id}`, s.nom)).join('')}</optgroup>` : '');
    const vals = [...$('condSource').options].map(o => o.value);
    const garde = cle || storage.get('pulve.conditions', null);
    $('condSource').value = vals.includes(garde) ? garde : vals[0];
    cle = $('condSource').value;
  }
  const vide = msg => { $('condJours').innerHTML = ''; $('condVide').textContent = msg; $('condVide').classList.toggle('hidden', !msg); };

  async function charger() {
    const source = $('condSource').value;
    let lieu = null;
    if (source.startsWith('st:')) { const st = stations.find(s => `st:${s.id}` === source); lieu = st ? await lieuStation(st) : null; }
    else lieu = lieux().find(p => `lieu:${p.id}` === source);
    if (!lieu) return vide('Choisissez un lieu.');
    vide('Chargement des prévisions…');
    const params = new URLSearchParams({ latitude: lieu.latitude, longitude: lieu.longitude, hourly: 'temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation', forecast_days: 7, timezone: 'Europe/Paris', wind_speed_unit: 'kmh' });
    let j;
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
      j = await r.json();
      if (!r.ok || j.error) throw new Error(j.reason || `Erreur ${r.status}`);
    } catch (e) { if (!ctx.scope.disposed) vide(`Prévisions indisponibles : ${e.message}`); return; }
    if (ctx.scope.disposed || $('condSource').value !== source) return;
    vide('');
    const h = j.hourly;
    const maintenant = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 13).replace(' ', 'T');
    const jours = [...new Set(h.time.map(t => t.slice(0, 10)))];
    $('condJours').innerHTML = jours.map(jour => {
      const cases = TRANCHES.map(debut => {
        const idx = h.time.map((t, i) => [t, i]).filter(([t]) => t.slice(0, 10) === jour && Number(t.slice(11, 13)) >= debut - 1 && Number(t.slice(11, 13)) < debut + 2).map(([, i]) => i);
        if (!idx.length) return null;
        const moy = k => idx.reduce((s, i) => s + (h[k][i] ?? 0), 0) / idx.length;
        const passe = h.time[idx[idx.length - 1]] < maintenant;
        const v = { t: moy('temperature_2m'), hr: moy('relative_humidity_2m'), vent: Math.max(...idx.map(i => h.wind_speed_10m[i] ?? 0)), pluie: idx.reduce((s, i) => s + (h.precipitation[i] ?? 0), 0) };
        const n = { t: niveau.t(v.t), hr: niveau.hr(v.hr), vent: niveau.vent(v.vent), pluie: niveau.pluie(v.pluie) };
        const synthese = Object.values(n).reduce((m, x) => (RANG[x] > RANG[m] ? x : m), 'ok');
        return { debut, v, n, synthese, passe };
      });
      const cel = (c, k, txt) => (c ? `<td class="${c.passe ? 'n-passe' : `n-${c.n[k]}`}">${txt}</td>` : '<td></td>');
      const titre = new Date(`${jour}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      return `<div class="pul-jour"><h4>${escapeHtml(titre)}</h4><div class="pul-table-wrap"><table class="pul-cond">
        <thead><tr><th></th>${TRANCHES.map(t => `<th>${String(t).padStart(2, '0')}h</th>`).join('')}</tr></thead><tbody>
        <tr class="pul-synthese"><td>Bilan</td>${cases.map(c => (c ? `<td class="${c.passe ? 'n-passe' : `n-${c.synthese}`}" title="${c.passe ? 'Passé' : LIBELLE[c.synthese]}"></td>` : '<td></td>')).join('')}</tr>
        <tr><td>Vent<small> km/h</small></td>${cases.map(c => cel(c, 'vent', c ? nf(c.v.vent) : '')).join('')}</tr>
        <tr><td>Temp.<small> °C</small></td>${cases.map(c => cel(c, 't', c ? nf(c.v.t) : '')).join('')}</tr>
        <tr><td>Hum.<small> %</small></td>${cases.map(c => cel(c, 'hr', c ? nf(c.v.hr) : '')).join('')}</tr>
        <tr><td>Pluie<small> mm</small></td>${cases.map(c => cel(c, 'pluie', c ? nf(c.v.pluie, 1) : '')).join('')}</tr>
      </tbody></table></div></div>`;
    }).join('');
    $('condInfo').innerHTML = htmlInfo('Comment lire ce tableau ?', [
      { titre: 'Lecture', texte: `Chaque colonne couvre 3 heures (01h : de minuit à 3 h). Unités : vent en km/h, température en °C, humidité de l’air en %, pluie en mm. Vent : vent moyen le plus fort de la tranche ; température et humidité : moyennes ; pluie : cumul. La ligne Bilan prend la plus mauvaise des quatre couleurs. Prévisions Open-Meteo de ${placeLabel(lieu)}.` },
      { titre: 'Vent', texte: 'Interdit au-delà de 19 km/h (3 sur l’échelle de Beaufort). Conseillé : 10 km/h au plus, pour limiter la dérive et le dessèchement des gouttes.' },
      { titre: 'Température', texte: 'Conseillé entre 12 et 20 °C. À éviter sous 10 °C ou au-dessus de 28 °C : l’action des produits systémiques et pénétrants est limitée.' },
      { titre: 'Humidité de l’air', texte: 'Plus de 60 % conseillé : une humidité faible accélère l’évaporation des gouttes à la sortie de la buse et sur le feuillage.' },
      { titre: 'Pluie', texte: 'Une pluie pendant ou juste après le traitement peut lessiver le produit (orange dès 0,1 mm sur 3 h, rouge à partir de 1 mm).' },
      { titre: 'Sources', texte: 'Arrêté du 4 mai 2017 relatif à l’utilisation des produits phytopharmaceutiques, article 2 (vent) ; Chambres d’agriculture, « Optimisation de la pulvérisation » (2014) et « Améliorer sa pulvérisation » (2018) ; recommandations de pulvérisation de nuit, Réussir : 12 à 20 °C, 60 à 95 % d’humidité. Les conditions sur la parcelle peuvent différer des prévisions ; respectez l’étiquette de chaque produit.' }
    ]);
  }

  function choisir(lieu) {
    places.select(lieu); cle = `lieu:${lieu.id}`; storage.set('pulve.conditions', cle);
    $('condLieuQ').value = ''; $('condLieuRes').innerHTML = ''; remplir(); charger();
  }
  stations = await stationsProposees(ctx);
  if (ctx.scope.disposed) return {};
  remplir();
  $('condSource').addEventListener('change', e => { cle = e.target.value; storage.set('pulve.conditions', cle); charger(); });
  let minuterie = null;
  $('condLieuQ').addEventListener('input', () => {
    clearTimeout(minuterie);
    const texte = $('condLieuQ').value.trim();
    if (texte.length < 2) { $('condLieuRes').innerHTML = ''; return; }
    minuterie = setTimeout(async () => {
      try {
        const liste = await searchPlaces(texte);
        if (ctx.scope.disposed) return;
        $('condLieuRes').innerHTML = liste.length ? liste.map((pl, i) => `<button type="button" data-i="${i}">${escapeHtml(pl.name)} <small>${escapeHtml([pl.postcode, pl.admin2].filter(Boolean).join(' · '))}</small></button>`).join('') : '<span class="tav-contam-muet">Aucun lieu trouvé.</span>';
        $('condLieuRes').querySelectorAll('button').forEach(b => b.addEventListener('click', () => choisir(liste[Number(b.dataset.i)])));
      } catch { $('condLieuRes').innerHTML = '<span class="tav-contam-muet">Recherche indisponible.</span>'; }
    }, 300);
  });
  $('condGps').addEventListener('click', async () => { try { choisir(await locateMe()); } catch (e) { ctx.ui?.toast?.(e.message); } });
  charger();
  ctx.scope.interval?.(() => { if (document.visibilityState === 'visible') charger(); }, 60 * 60 * 1000);
  return {};
}
