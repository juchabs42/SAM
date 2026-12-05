// SAM Modèles maladies — Colletotrichum (EN TEST).
// Modèle publié et libre (tache foliaire du pommier, « Epidemiology of apple leaf spot », Fitopatologia Brasileira) :
//   Y = 0,00145 · (T − 13)^1,78 · (34,01 − T)^1,09 · 25 / (1 + 14 · e^(−0,137 · W))
//   Y : sévérité prédite (%), T : température moyenne pendant l'humectation (°C), W : durée d'humectation (h).
// Humectation : station = capteur d'humectation (≥ 50 %) ou pluie ; lieu = probabilité d'humectation
// Open-Meteo (≥ 50 %) ou pluie. Pas d'humectation estimée à partir de l'humidité de l'air.
// Seuils de risque PROVISOIRES (à caler avec les observations) : voir CLASSES.
import { todayISO, addDaysISO, storage, loadCss } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';

const HUMECT_SEUIL = 50;
const COUPURE_MAX = 4; // heures sèches qui n'interrompent pas une période humide
const JOURS_PREVISION = 7;
const CLASSES = [
  { id: 'fort', min: 15, label: 'Risque fort', fond: 'rgba(200, 30, 36, .28)', trait: '#a8141f' },
  { id: 'moyen', min: 5, label: 'Risque moyen', fond: 'rgba(230, 126, 0, .26)', trait: '#a86d00' },
  { id: 'faible', min: 2, label: 'Risque faible', fond: 'rgba(240, 200, 0, .30)', trait: '#8a7000' },
  { id: 'aucun', min: -1, label: 'Pas de risque', fond: 'rgba(120, 128, 140, .16)', trait: '#6b7280' }
];
const classe = y => CLASSES.find(c => y >= c.min);
const formatDate = value => (value ? new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR') : '');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const nombre = v => String(v).replace('.', ',');
const jourParis = ms => new Date(ms).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const jourMs = iso => new Date(`${iso}T00:00:00`).getTime();
const quand = iso => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(':00', ' h');

/** Sévérité prédite (%) pour une température moyenne T et W heures d'humectation. */
export function severite(T, W) {
  if (T == null || T <= 13 || T >= 34.01 || W <= 0) return 0;
  return 0.00145 * ((T - 13) ** 1.78) * ((34.01 - T) ** 1.09) * 25 / (1 + 14 * Math.exp(-0.137 * W));
}

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="colPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Colletotrichum · en test</p><h3>Risque d’infection d’après la température et l’humectation</h3></div>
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
    <p class="col-test">Modèle en test : les seuils de risque sont provisoires et seront ajustés avec les observations de terrain. Ne remplace pas votre conseiller.</p>
    <p class="tav-contam-note" id="colNote"></p>
    <div id="colVide" class="empty-state hidden"></div>
    <div id="colGraphe" class="hidden">
      <div class="tav-contam-legende" aria-hidden="true">
        <span><i class="is-grave"></i>Fort (≥ 15)</span><span><i class="is-moyenne"></i>Moyen (5 à 15)</span><span><i class="is-legere"></i>Faible (2 à 5)</span><span><i class="is-aucune"></i>Humide, pas de risque</span><span><i class="is-pluie"></i>Pluie (mm/jour)</span><span><i class="is-pluie-prevue"></i>Pluie prévue</span><span><i class="is-prevision"></i>Prévision (point creux)</span>
      </div>
      <div class="chart-wrap tav-contam-chart"><canvas id="colChart" aria-label="Pluie par jour et risque Colletotrichum par période humide"></canvas></div>
      <p class="tav-contam-resume" id="colResume"></p>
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
          ? 'Cette station n’a pas de capteur d’humectation du feuillage : pas de calcul sur ses mesures (choisissez le lieu de la parcelle pour un calcul Open-Meteo).'
          : 'D’après les mesures de la station : humectation = capteur d’humectation du feuillage (≥ 50 %) ou pluie.';
      } else {
        const lieu = lieuxProposes().find(p => `lieu:${p.id}` === source);
        if (!lieu) return vide('Lieu introuvable.');
        mesurees = (await meteoHoraire(lieu, addDaysISO(s.debut, -1), s.fin)).filter(h => h.ms + 3600000 <= maintenant);
        if (s.prevision) lieuPrev = lieu;
        note = `Pour ${placeLabel(lieu)}, d’après les données horaires Open-Meteo (modèles météo, pas de mesure sur place) : humectation = probabilité d’humectation du feuillage ≥ ${HUMECT_SEUIL} % ou pluie.`;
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
    const prevTexte = lieuPrev ? ` Prévisions à ${JOURS_PREVISION} jours d’après Open-Meteo pour ${placeLabel(lieuPrev)}.` : '';
    byId('colNote').textContent = `Du ${formatDate(s.debut)} au ${formatDate(s.fin)}. ${note}${prevTexte} Pour chaque période humide (coupures de moins de ${COUPURE_MAX + 1} h sèches ignorées), SAM calcule la sévérité prédite Y = 0,00145 · (T − 13)^1,78 · (34,01 − T)^1,09 · 25 / (1 + 14 · e^(−0,137 · W)), T : température moyenne pendant l’humectation, W : durée d’humectation en heures (« Epidemiology of apple leaf spot », Fitopatologia Brasileira ; modèle utilisé par le CRIIAM Sud). Seuils provisoires : faible à partir de 2, moyen à partir de 5, fort à partir de 15 (une infection demande environ 2 h d’humectation à 30 °C et 32 h à 16 °C, soit Y ≈ 2 à 5).`;
    byId('colVide').classList.add('hidden');
    byId('colGraphe').classList.remove('hidden');
    dessiner(res);
  }

  const bandes = {
    id: 'colBandes',
    beforeDatasetsDraw(c, _a, opts) {
      const { ctx: g, chartArea: a, scales: { x } } = c;
      if (opts.maintenant) {
        const xn = x.getPixelForValue(opts.maintenant);
        if (xn < a.right && xn > a.left) {
          g.save();
          g.fillStyle = 'rgba(90, 100, 115, .07)';
          g.fillRect(xn, a.top, a.right - xn, a.bottom - a.top);
          g.strokeStyle = '#7b8490'; g.setLineDash([4, 4]);
          g.beginPath(); g.moveTo(xn, a.top); g.lineTo(xn, a.bottom); g.stroke();
          g.setLineDash([]);
          g.fillStyle = '#5f6670'; g.font = '600 11px system-ui, sans-serif';
          if (a.right - xn > 70) g.fillText('Prévisions', xn + 6, a.bottom - 8);
          g.restore();
        }
      }
      (opts.periodes || []).forEach(p => {
        const x1 = Math.max(a.left, x.getPixelForValue(new Date(p.debut).getTime()));
        const x2 = Math.min(a.right, x.getPixelForValue(new Date(p.fin).getTime()));
        if (x2 <= x1) return;
        const col = CLASSES.find(k => k.id === p.classe);
        g.save();
        g.globalAlpha = p.prevision ? 0.55 : 1;
        g.fillStyle = col.fond;
        g.fillRect(x1, a.top, Math.max(2, x2 - x1), a.bottom - a.top);
        g.restore();
      });
    }
  };

  function dessiner(res) {
    chart?.destroy(); chart = null;
    const tousP = [...res.periodes, ...res.previsions];
    const debut = jourMs(res.debut);
    const dernierPrevu = res.pluiePrevue.reduce((m, p) => (p.jour > m ? p.jour : m), res.fin);
    const fin = Math.max(jourMs(res.fin), jourMs(dernierPrevu)) + 86400000;
    const pluie = res.pluie.map(p => ({ x: jourMs(p.jour) + 43200000, y: p.mm }));
    const pluiePrevue = res.pluiePrevue.map(p => ({ x: jourMs(p.jour) + 43200000, y: p.mm }));
    const parJour = new Map();
    [...pluie, ...pluiePrevue].forEach(p => parJour.set(p.x, (parJour.get(p.x) || 0) + p.y));
    const ymax = Math.ceil(Math.max(10, ...parJour.values()) * 1.1 / 10) * 10;
    const ymaxRisque = Math.max(20, Math.ceil(Math.max(0, ...tousP.map(p => p.y)) / 5) * 5 + 5);
    const points = tousP.filter(p => p.classe !== 'aucun' || p.y > 0).map(p => ({ x: (new Date(p.debut).getTime() + new Date(p.fin).getTime()) / 2, y: p.y, p }));
    const coul = p => CLASSES.find(k => k.id === p.classe).trait;
    const jours = Math.round((fin - debut) / 86400000);
    const pas = jours > 120 ? 14 : jours > 50 ? 7 : jours > 20 ? 3 : 1;
    chart = new window.Chart(byId('colChart'), {
      data: {
        datasets: [
          { type: 'bar', label: 'Pluie', data: pluie, backgroundColor: '#3b8ad9', barThickness: 'flex', maxBarThickness: 8, yAxisID: 'y', stack: 'p', order: 3 },
          { type: 'bar', label: 'Pluie prévue', data: pluiePrevue, backgroundColor: 'rgba(59, 138, 217, .35)', borderColor: '#3b8ad9', borderWidth: 1, barThickness: 'flex', maxBarThickness: 8, yAxisID: 'y', stack: 'p', order: 3 },
          { type: 'scatter', label: 'Risque', data: points, yAxisID: 'y2', order: 1,
            pointRadius: points.map(pt => (pt.p.classe === 'aucun' ? 3 : 6)), pointHoverRadius: 8,
            backgroundColor: points.map(pt => (pt.p.prevision ? '#fff' : coul(pt.p))),
            borderColor: points.map(pt => (pt.p.prevision ? coul(pt.p) : '#fff')), borderWidth: points.map(pt => (pt.p.prevision ? 2 : 1)) }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'nearest', intersect: false, axis: 'x' },
        plugins: {
          legend: { display: false },
          colBandes: { periodes: tousP, maintenant: res.lieuPrev ? Date.now() : null },
          tooltip: {
            filter: it => it.datasetIndex === 2 || it.parsed.y > 0,
            callbacks: {
              title: items => {
                const it = items[0];
                if (it.datasetIndex === 2) return `${quand(it.raw.p.debut)} → ${quand(it.raw.p.fin)}`;
                return new Date(it.raw.x).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
              },
              label: it => {
                if (it.datasetIndex === 0) return `Pluie : ${nombre(it.raw.y)} mm`;
                if (it.datasetIndex === 1) return `Pluie prévue : ${nombre(Math.round(it.raw.y * 10) / 10)} mm`;
                const p = it.raw.p;
                return [
                  `${p.prevision ? 'Prévision : ' : ''}${CLASSES.find(k => k.id === p.classe).label} (Y = ${nombre(p.y)})`,
                  `Humectation : ${p.heures} h à ${p.t == null ? '—' : `${nombre(p.t)} °C`}`,
                  `Pluie de la période : ${nombre(p.pluie)} mm`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            type: 'linear', min: debut, max: fin, grid: { color: '#eef0f3' },
            afterBuildTicks: axis => { const t = []; for (let v = debut; v <= fin; v += pas * 86400000) t.push({ value: v }); axis.ticks = t; },
            ticks: { color: '#4b5058', maxRotation: 0, autoSkip: true, callback: v => { const d = new Date(v); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; } }
          },
          y: { stacked: true, position: 'left', min: 0, max: ymax, grid: { color: '#eef0f3' }, ticks: { color: '#4b5058' }, title: { display: true, text: 'pluie (mm/jour)', color: '#4b5058' } },
          y2: { position: 'right', min: 0, max: ymaxRisque, grid: { display: false }, ticks: { color: '#4b5058' }, title: { display: true, text: 'sévérité prédite Y', color: '#4b5058' } }
        }
      },
      plugins: [bandes]
    });
    const n = id => res.periodes.filter(p => p.classe === id).length;
    const risques = res.previsions.filter(p => p.classe !== 'aucun');
    const passe = res.sansCapteur ? 'Mesures passées : pas de calcul (station sans capteur d’humectation).'
      : `Sur la saison : ${n('fort')} risque${n('fort') > 1 ? 's' : ''} fort${n('fort') > 1 ? 's' : ''}, ${n('moyen')} moyen${n('moyen') > 1 ? 's' : ''}, ${n('faible')} faible${n('faible') > 1 ? 's' : ''}.`;
    const prev = !res.lieuPrev ? '' : res.prevErreur ? ` Prévisions indisponibles (${res.prevErreur}).`
      : risques.length ? ` Prévisions à 7 jours : ${risques.map(p => `${CLASSES.find(k => k.id === p.classe).label.toLowerCase()} le ${quand(p.debut)}`).join(', ')}.`
        : ' Prévisions à 7 jours : pas de risque annoncé.';
    byId('colResume').textContent = `${passe}${prev}${points.length ? ' Touchez un point pour le détail.' : ''}`;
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
