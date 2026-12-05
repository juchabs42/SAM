// SAM Tavelure — périthèces, projections de spores (capteur Marchi) et pluie associée.
// Lecture par tous les comptes ; saisie réservée aux administrateurs SAM (équipe SudExpé).
import { presets } from '../core/period.js';
import { todayISO, addDaysISO, storage } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';
import { enableChartZoom } from '../core/charts.js';

const DEFAULT_SCALE = { moyen: 500, fort: 2000 };
const HISTORY_LIMIT = 10;
const COLORS = { rain: '#3b8ad9', spores: '#8b5a2b', cumul: '#3d2410', moyen: '#a86d00', fort: '#a8141f' };

const TEMPLATE = `
<div class="tool-main">
  <section class="sam-team-note" aria-label="Suivi tavelure SudExpé">
    <p class="sam-team-kicker">Suivi tavelure SudExpé</p>
    <p>Résultats consultables par tous les comptes SAM. La maturation des périthèces et les projections de spores (capteur Marchi) sont relevées et saisies par l’équipe SudExpé.</p>
  </section>

  <div id="databaseWarning" class="warning-box hidden"></div>

  <section class="panel" id="contamPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Contaminations</p><h3>Contaminations calculées depuis le biofix</h3></div>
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
    <p class="tav-contam-note" id="contamNote"></p>
    <div id="contamVide" class="empty-state hidden"></div>
    <div id="contamGraphe" class="hidden">
      <div class="tav-contam-legende" aria-hidden="true">
        <span><i class="is-grave"></i>Grave</span><span><i class="is-moyenne"></i>Moyenne</span><span><i class="is-legere"></i>Légère</span><span><i class="is-aucune"></i>Humide, sans contamination</span><span><i class="is-pluie"></i>Pluie (mm/jour)</span><span><i class="is-pluie-prevue"></i>Pluie prévue</span><span><i class="is-prevision"></i>Prévision (triangle creux)</span>
      </div>
      <div class="chart-wrap tav-contam-chart"><canvas id="contamChart" aria-label="Pluie par jour et périodes de contamination tavelure depuis le biofix"></canvas></div>
      <p class="tav-contam-resume" id="contamResume"></p>
    </div>
  </section>

  <section class="panel">
    <div class="panel-header">
      <div><p class="panel-kicker">Spores + pluie</p><h3>Projections observées jour par jour</h3></div>
      <div class="tav-head-actions">
        <span id="monitoringStatusBadge" class="status-pill">Suivi en cours</span>
        <button id="exportGraphButton" class="sam-csv-button" type="button" title="Télécharger les relevés de la période (CSV)">CSV</button>
      </div>
    </div>
    <div class="tav-scale" id="tavScale" aria-label="Échelle d’intensité des projections"></div>
    <div class="tav-period">
      <div id="tavFilters" class="tav-filters"></div>
      <p class="tav-j0" id="periodReminder"></p>
    </div>
    <div id="j0Warning" class="warning-box hidden">Le graphique démarrera dès qu’une date sera renseignée pour le stade 7.</div>
    <div id="emptyGraphMessage" class="empty-state hidden">Aucun épisode enregistré sur la période sélectionnée.</div>
    <p class="tav-axes-note" id="tavAxesNote">Pluie en mm à gauche · spores par jour à droite.<span id="tavSwipeHint" class="hidden"> Glissez le graphique pour parcourir la période.</span></p>
    <div class="chart-wrap tav-chart"><canvas id="sporeChart" aria-label="Pluie et spores projetées par jour, avec le cumul des spores"></canvas></div>
  </section>

  <section class="panel">
    <div class="panel-header">
      <div><p class="panel-kicker">Périthèces</p><h3>Stades de maturation observés</h3></div>
      <div id="stageAdminActions" class="admin-only hidden">
        <button id="saveStagesButton" class="primary-button" type="button">Enregistrer les dates</button>
      </div>
    </div>
    <div class="notice"><strong>Repère :</strong> le stade 7 correspond au moment où les spores sont prêtes à être projetées. Le J0 est la première date d’observation du stade 7.</div>
    <div class="table-wrap">
      <table class="stage-table mobile-card-table">
        <thead><tr><th>Stade</th><th>Lecture simplifiée</th><th>Formulation technique</th><th>Date observée</th></tr></thead>
        <tbody id="stageTableBody"></tbody>
      </table>
    </div>
    <div id="stageMessage" class="form-message admin-only hidden" role="status"></div>
  </section>

  <section id="episodeEntryPanel" class="panel admin-only hidden">
    <div class="panel-header"><div><p class="panel-kicker">Saisie</p><h3>Ajouter un relevé de projection</h3></div></div>
    <form id="episodeForm" class="form-grid episode-form">
      <label>Épisode<input id="entryEpisode" type="text" placeholder="Ex. Session 3" required></label>
      <div class="form-row">
        <label>Date<input id="entryDate" type="date" required></label>
        <label>Heure<input id="entryTime" type="time" required></label>
      </div>
      <div class="form-row">
        <label>Pluie (mm)<input id="entryRain" type="number" min="0" step="0.1" required></label>
        <label>Nombre de spores<input id="entrySpores" type="number" min="0" step="1"></label>
      </div>
      <button class="primary-button" type="submit">Ajouter le relevé</button>
    </form>
    <div id="episodeMessage" class="form-message" role="status"></div>

    <div class="monitoring-admin">
      <h4>Échelle d’intensité des projections</h4>
      <p class="tav-admin-hint">Nombre de spores par relevé à partir duquel la projection est jugée moyenne, puis forte.</p>
      <div class="form-row monitoring-row">
        <label>Moyenne à partir de<input id="scaleMediumInput" type="number" min="1" step="1"></label>
        <label>Forte à partir de<input id="scaleStrongInput" type="number" min="2" step="1"></label>
      </div>
      <button id="saveScaleButton" class="secondary-button" type="button">Enregistrer l’échelle</button>
      <div id="scaleMessage" class="form-message" role="status"></div>
    </div>

    <div class="monitoring-admin">
      <h4>État du suivi des projections</h4>
      <div class="form-row monitoring-row">
        <label class="checkbox-label"><input id="monitoringClosedInput" type="checkbox"> Suivi terminé</label>
        <label>Date de fin<input id="monitoringEndDateInput" type="date"></label>
      </div>
      <button id="saveMonitoringButton" class="secondary-button" type="button">Enregistrer l’état du suivi</button>
      <div id="monitoringMessage" class="form-message" role="status"></div>
    </div>
  </section>

  <section class="panel">
    <div class="panel-header"><div><p class="panel-kicker">Historique</p><h3>Données de comptage</h3></div></div>
    <div class="table-wrap">
      <table class="history-table mobile-card-table">
        <thead><tr><th>Épisode</th><th>Date / heure</th><th>Pluie</th><th>Spores</th><th>Intensité</th><th class="admin-only hidden">Action</th></tr></thead>
        <tbody id="historyTableBody"></tbody>
      </table>
    </div>
    <button id="historyMoreButton" class="secondary-button tav-more hidden" type="button"></button>
  </section>
</div>`;

const STAGE_DEFINITIONS = [
  { id: 1, simple: 'Aucune différenciation visible', technical: 'Pseudothèces sans différenciation' },
  { id: 2, simple: 'Les futures structures commencent à se former', technical: 'Pseudothèce avec asques en voie de différenciation' },
  { id: 3, simple: 'Les sacs contenant les spores sont formés', technical: 'Pseudothèce avec asques différenciés' },
  { id: 4, simple: 'Les spores sont visibles mais encore claires', technical: 'Pseudothèce avec ascospores claires' },
  { id: 5, simple: 'Début de coloration des spores', technical: 'Pseudothèce avec 1 à 15 asques contenant des ascospores colorées' },
  { id: 6, simple: 'Maturation bien engagée', technical: 'Pseudothèce avec 16 à 50 asques contenant des ascospores colorées' },
  { id: 7, simple: 'Spores prêtes à être projetées', technical: 'Pseudothèce avec plus de 50 asques contenant des ascospores colorées' }
];

const TABLES = { stages: 'tavelure_peritheces', counts: 'tavelure_comptages', settings: 'tavelure_parametres' };

const formatDate = value => (value ? new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR') : '');
const formatDayLong = value => new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const formatDayShort = value => { const [, m, d] = value.split('-'); return `${d}/${m}`; };
const formatDateTime = (date, time) => {
  if (!date) return '';
  const [year, month, day] = String(date).slice(0, 10).split('-');
  return `${day}/${month}/${year} à ${String(time || '00:00').slice(0, 5)}`;
};
const formatNumber = (value, digits = 1) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(value);
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const hasValue = value => value !== null && value !== undefined && value !== '';

// Fond grisé des jours sans relevé + seuils de l'échelle sur l'axe des spores.
// Seuils d'intensité sur l'axe des spores : traits pointillés sous les barres,
// étiquettes lisibles (pastille blanche, texte gras) au-dessus.
function pill(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}
function visibleThresholds(chart, options) {
  const y = chart.scales.ySpores;
  if (!chart.chartArea || !y || !options?.thresholds) return [];
  return options.thresholds
    .filter(t => t.value >= y.min && t.value <= y.max)
    .map(t => ({ ...t, py: y.getPixelForValue(t.value) }));
}
const tavelureThresholds = {
  id: 'samTavelureThresholds',
  beforeDatasetsDraw(chart, _args, options) {
    const { ctx, chartArea: a } = chart;
    const items = visibleThresholds(chart, options);
    if (!items.length) return;
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 1.8;
    items.forEach(t => {
      ctx.strokeStyle = t.color;
      ctx.beginPath();
      ctx.moveTo(a.left, t.py);
      ctx.lineTo(a.right, t.py);
      ctx.stroke();
    });
    ctx.restore();
  },
  afterDatasetsDraw(chart, _args, options) {
    const { ctx, chartArea: a } = chart;
    const items = visibleThresholds(chart, options);
    if (!items.length) return;
    const narrow = a.right - a.left < 520;
    const h = narrow ? 22 : 25;
    ctx.save();
    ctx.font = `700 ${narrow ? 12 : 13.5}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    items.forEach((t, i) => {
      const text = narrow ? t.short : t.label;
      const w = ctx.measureText(text).width + 16;
      const x = a.right - w - 6;
      const other = items[i === 0 ? 1 : 0];
      // Au-dessus du trait ; dessous si l'autre seuil est trop proche ou s'il n'y a pas la place.
      let top = t.py - h - 5;
      if (top < a.top + 2 || (other && other.value > t.value && Math.abs(other.py - t.py) < h + 10)) top = t.py + 5;
      pill(ctx, x, top, w, h, h / 2);
      ctx.fillStyle = 'rgba(255, 255, 255, .94)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = t.color;
      ctx.stroke();
      ctx.fillStyle = t.color;
      ctx.fillText(text, x + 8, top + h / 2 + 0.5);
    });
    ctx.restore();
  }
};

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  const byId = id => root.querySelector(`#${id}`);
  const supabaseClient = ctx.supabase;
  let currentUser = ctx.isAdmin ? ctx.user : null;
  let stageDates = new Map();
  let records = [];
  let monitoring = { suivi_termine: false, date_fin: null };
  let scale = { ...DEFAULT_SCALE };
  let scaleStored = false;
  let chart = null;
  let showAllHistory = false;

  const getJ0 = () => stageDates.get(7) || null;

  // ---------------------------------------------------------------------------
  // Contaminations calculées (supabase/tavelure_contaminations.sql)
  // ---------------------------------------------------------------------------
  const GRAVITE = {
    grave: { label: 'Grave', fond: 'rgba(200, 30, 36, .28)', trait: '#a8141f' },
    moyenne: { label: 'Moyenne', fond: 'rgba(230, 126, 0, .26)', trait: '#a86d00' },
    legere: { label: 'Légère', fond: 'rgba(240, 200, 0, .30)', trait: '#8a7000' },
    aucune: { label: 'Pas de contamination', fond: 'rgba(120, 128, 140, .16)', trait: '#6b7280' }
  };
  let contamChart = null;
  const jourMs = iso => new Date(`${iso}T00:00:00`).getTime();
  const quand = iso => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(':00', ' h');
  const nombre = v => String(v).replace('.', ',');

  // Bandes de couleur : une par période humide, de son début à sa fin ; zone grisée des prévisions
  const bandesPlugin = {
    id: 'tavBandes',
    beforeDatasetsDraw(c, _args, opts) {
      const { ctx: g, chartArea: a, scales: { x } } = c;
      if (opts.maintenant) {
        const xn = x.getPixelForValue(opts.maintenant);
        if (xn < a.right) {
          g.save();
          g.fillStyle = 'rgba(90, 100, 115, .07)';
          g.fillRect(Math.max(a.left, xn), a.top, a.right - Math.max(a.left, xn), a.bottom - a.top);
          g.strokeStyle = '#7b8490'; g.setLineDash([4, 4]); g.lineWidth = 1;
          g.beginPath(); g.moveTo(xn, a.top); g.lineTo(xn, a.bottom); g.stroke();
          g.setLineDash([]);
          g.fillStyle = '#5f6670'; g.font = '600 11px system-ui, sans-serif'; g.textAlign = 'left';
          if (a.right - xn > 70) g.fillText('Prévisions', xn + 6, a.bottom - 8);
          g.restore();
        }
      }
      (opts.episodes || []).forEach(e => {
        const x1 = Math.max(a.left, x.getPixelForValue(new Date(e.debut).getTime()));
        const x2 = Math.min(a.right, x.getPixelForValue(new Date(e.fin).getTime()));
        if (x2 <= x1) return;
        const col = GRAVITE[e.gravite] || GRAVITE.aucune;
        g.save();
        g.globalAlpha = e.prevision ? 0.55 : 1;
        g.fillStyle = col.fond;
        g.fillRect(x1, a.top, Math.max(2, x2 - x1), a.bottom - a.top);
        g.globalAlpha = 1;
        g.fillStyle = col.trait;
        if (e.prevision) { for (let xx = x1; xx < x2; xx += 6) g.fillRect(xx, a.top, Math.min(3, x2 - xx), 4); }
        else g.fillRect(x1, a.top, Math.max(2, x2 - x1), 4);
        g.restore();
      });
    }
  };

  function dessinerContam(res) {
    contamChart?.destroy();
    contamChart = null;
    const episodes = res.episodes || [];
    const prevus = res.previsions || [];
    const tousEp = [...episodes, ...prevus];
    const maintenant = Date.now();
    const debut = jourMs(res.biofix);
    const finMesure = jourMs(res.fin) + 86400000;
    const dernierJourPrevu = (res.pluiePrevue || []).reduce((m, p) => (p.jour > m ? p.jour : m), res.fin);
    const fin = Math.max(finMesure, jourMs(dernierJourPrevu) + 86400000);
    const pluie = (res.pluie || []).map(p => ({ x: jourMs(p.jour) + 43200000, y: Number(p.mm) }));
    const pluiePrevue = (res.pluiePrevue || []).map(p => ({ x: jourMs(p.jour) + 43200000, y: Number(p.mm) }));
    const parJour = new Map();
    [...pluie, ...pluiePrevue].forEach(p => parJour.set(p.x, (parJour.get(p.x) || 0) + p.y));
    const ymax = Math.ceil(Math.max(5, ...parJour.values()) * 1.15 / 5) * 5;
    const tous = tousEp.map(e => ({ x: (new Date(e.debut).getTime() + new Date(e.fin).getTime()) / 2, y: ymax * 0.93, e }));
    const jours = Math.round((fin - debut) / 86400000);
    const pas = jours > 120 ? 14 : jours > 50 ? 7 : jours > 20 ? 3 : 1;
    contamChart = new window.Chart(byId('contamChart'), {
      data: {
        datasets: [
          { type: 'bar', label: 'Pluie (mm)', data: pluie, backgroundColor: COLORS.rain, borderRadius: 2, barThickness: 'flex', maxBarThickness: 10, order: 2, stack: 'pluie' },
          { type: 'scatter', label: 'Contamination', data: tous, pointRadius: tous.map(t => (t.e.gravite === 'aucune' ? 3 : 7)), pointHoverRadius: 9, pointStyle: 'triangle', rotation: 180,
            backgroundColor: tous.map(t => (t.e.prevision ? '#fff' : (GRAVITE[t.e.gravite] || GRAVITE.aucune).trait)),
            borderColor: tous.map(t => (t.e.prevision ? (GRAVITE[t.e.gravite] || GRAVITE.aucune).trait : '#fff')),
            borderWidth: tous.map(t => (t.e.prevision ? 2 : 1)), order: 1 },
          { type: 'bar', label: 'Pluie prévue (mm)', data: pluiePrevue, backgroundColor: 'rgba(59, 138, 217, .35)', borderColor: COLORS.rain, borderWidth: 1, borderRadius: 2, barThickness: 'flex', maxBarThickness: 10, order: 2, stack: 'pluie' }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'nearest', intersect: false, axis: 'x' },
        plugins: {
          legend: { display: false },
          tavBandes: { episodes: tousEp, maintenant: pluiePrevue.length || prevus.length ? maintenant : null },
          tooltip: {
            filter: item => item.datasetIndex === 1 || item.parsed.y > 0,
            callbacks: {
              title: items => {
                const it = items[0];
                if (it.datasetIndex === 1) return `${quand(it.raw.e.debut)} → ${quand(it.raw.e.fin)}`;
                return new Date(it.raw.x).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
              },
              label: it => {
                if (it.datasetIndex === 0) return `Pluie mesurée : ${nombre(it.raw.y)} mm`;
                if (it.datasetIndex === 2) return `Pluie prévue : ${nombre(Math.round(it.raw.y * 10) / 10)} mm`;
                const e = it.raw.e;
                return [
                  e.prevision ? `Prévision : ${e.gravite === 'aucune' ? 'humide, sans contamination' : `contamination ${(GRAVITE[e.gravite]).label.toLowerCase()} possible`}`
                    : `Contamination : ${(GRAVITE[e.gravite] || GRAVITE.aucune).label}${e.en_cours ? ' (période en cours)' : ''}`,
                  `Humectation : ${e.heures_humides} h à ${e.t_moy === null ? '—' : `${nombre(e.t_moy)} °C`}`,
                  `Pluie de la période : ${nombre(e.pluie)} mm`,
                  ...(e.taches_vers ? [`Taches attendues vers le ${formatDate(e.taches_vers)}`] : [])
                ];
              }
            }
          }
        },
        scales: {
          x: {
            type: 'linear', min: debut, max: fin, grid: { color: '#eef0f3' },
            afterBuildTicks: axis => {
              const ticks = [];
              for (let t = debut; t <= fin; t += pas * 86400000) ticks.push({ value: t });
              axis.ticks = ticks;
            },
            ticks: { color: '#4b5058', maxRotation: 0, autoSkip: true, callback: v => { const d = new Date(v); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; } }
          },
          y: { stacked: true, min: 0, max: ymax, grid: { color: '#eef0f3' }, ticks: { color: '#4b5058' }, title: { display: true, text: 'pluie (mm/jour)', color: '#4b5058' } }
        }
      },
      plugins: [bandesPlugin]
    });
    const n = g => episodes.filter(e => e.gravite === g).length;
    const derniere = [...episodes].reverse().find(e => e.gravite !== 'aucune');
    const risques = prevus.filter(e => e.gravite !== 'aucune');
    const prevTexte = res.previsionsSource === undefined ? ''
      : res.previsionsErreur ? ` Prévisions indisponibles (${res.previsionsErreur}).`
        : risques.length
          ? ` Prévisions à 7 jours : ${risques.map(e => `${(GRAVITE[e.gravite]).label.toLowerCase()} possible le ${quand(e.debut)}`).join(', ')}.`
          : ' Prévisions à 7 jours : pas de contamination annoncée.';
    byId('contamResume').textContent = (res.capteur === false ? 'Mesures passées : pas de calcul (station sans capteur d’humectation).'
      : episodes.length
      ? `Depuis le biofix : ${n('grave')} grave${n('grave') > 1 ? 's' : ''}, ${n('moyenne')} moyenne${n('moyenne') > 1 ? 's' : ''}, ${n('legere')} légère${n('legere') > 1 ? 's' : ''}.${derniere ? ` Dernière : ${(GRAVITE[derniere.gravite]).label.toLowerCase()}, le ${quand(derniere.debut)}${derniere.en_cours ? ' (en cours)' : ''}.` : ''}`
      : 'Aucune période humide avec pluie depuis le biofix.') + prevTexte + (tousEp.length ? ' Touchez un triangle pour le détail.' : '');
  }

  // ---- Calcul pour un lieu : météo Open-Meteo (même méthode que supabase/tavelure_contaminations.sql)
  // Une heure est humide s'il pleut ou si la probabilité d'humectation du feuillage d'Open-Meteo atteint 50 %.
  const HUMECT_SEUIL = 50;
  const JOURS_PREVISION = 7;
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

  // Périodes humides et gravité (table de Mills révisée). Une période qui se termine après maintenant
  // repose au moins en partie sur les prévisions : prevision = true.
  function episodesMills(heures, debutMs) {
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
    const methode = 'selon la table de Mills révisée (MacHardy et Gadoury 1989, Stensvand et al. 1997). À comparer avec RIMpro.';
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
        byId('contamNote').textContent = '';
        return vide('Cette station n’a pas de capteur d’humectation du feuillage : le calcul n’est pas possible avec ses mesures. Choisissez plutôt le lieu de la parcelle (données Open-Meteo).');
      }
      note = data?.capteur === false
        ? 'Cette station n’a pas de capteur d’humectation du feuillage : pas de calcul sur ses mesures passées (choisissez le lieu de la parcelle pour un calcul Open-Meteo). SAM calcule les risques à venir : durée d’humectation et température,'
        : 'SAM calcule d’après les mesures de la station si les conditions d’une contamination ont été réunies : durée d’humectation (capteur d’humectation du feuillage ou pluie) et température,';
      if (data?.previsionsSource) note = `${note.slice(0, -1)} ; pour les 7 prochains jours, d’après les prévisions Open-Meteo de ${data.previsionsSource} (probabilité d’humectation ≥ ${HUMECT_SEUIL} % ou pluie),`;
    } else {
      const lieu = lieuxProposes().find(p => `lieu:${p.id}` === cle);
      if (!lieu) return vide('Lieu introuvable.');
      if (getJ0()) { byId('contamVide').textContent = 'Chargement des données Open-Meteo…'; byId('contamVide').classList.remove('hidden'); }
      try { data = await saisonLieu(lieu); } catch (e) {
        if (ctx.scope.disposed) return;
        return vide(`Données Open-Meteo indisponibles : ${e.message}`);
      }
      if (ctx.scope.disposed || byId('contamStation').value !== cle) return;
      note = `Pour ${placeLabel(lieu)}, SAM calcule d’après les données horaires Open-Meteo (modèles météo, pas de mesure sur place ; prévisions pour les 7 prochains jours) si les conditions d’une contamination ont été réunies : durée d’humectation (probabilité d’humectation du feuillage ≥ ${HUMECT_SEUIL} % ou pluie) et température,`;
    }
    if (!data?.biofix) {
      byId('contamNote').textContent = '';
      return vide('Le calcul démarrera au biofix : renseignez la date du stade 7 des périthèces (spores prêtes à être projetées) dans le tableau des stades ci-dessous.');
    }
    byId('contamNote').textContent = `Du biofix (stade 7 le ${formatDate(data.biofix)}) au ${formatDate(data.fin)}. ${note} ${methode}`;
    byId('contamVide').classList.add('hidden');
    byId('contamGraphe').classList.remove('hidden');
    dessinerContam(data);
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

  // Période choisie juste au-dessus du graphique des projections.
  ctx.filters({ location: false, period: true, mountIn: byId('tavFilters') });
  ctx.period.configure({
    presets: [
      { id: 'season', label: 'Saison (depuis J0)', resolve: today => ({ start: getJ0() || `${today.slice(0, 4)}-01-01`, end: today }) },
      presets.lastDays(30),
      presets.lastDays(90)
    ],
    defaultPreset: 'season',
    min: '2000-01-01',
    max: () => todayISO(),
    hint: 'Les épisodes antérieurs au J0 (stade 7) ne sont jamais affichés.'
  });

  function showDatabaseWarning(message) {
    byId('databaseWarning').textContent = message;
    byId('databaseWarning').classList.remove('hidden');
  }
  function hideDatabaseWarning() { byId('databaseWarning').classList.add('hidden'); }

  // -------------------------------------------------------------------------
  // Échelle d'intensité (spores par relevé)
  // -------------------------------------------------------------------------
  function intensity(spores) {
    if (!hasValue(spores)) return null;
    const value = Number(spores);
    if (value >= scale.fort) return { key: 'forte', label: 'Forte' };
    if (value >= scale.moyen) return { key: 'moyenne', label: 'Moyenne' };
    return { key: 'faible', label: 'Faible' };
  }
  function intensityBadge(spores) {
    const level = intensity(spores);
    return level ? `<span class="tav-level is-${level.key}">${level.label}</span>` : '<span class="tav-level is-none">—</span>';
  }
  function renderScale() {
    byId('tavScale').innerHTML = `<span class="tav-scale-title">Intensité d’une projection (spores par relevé) :</span>
      <span class="tav-level is-faible">Faible · moins de ${formatNumber(scale.moyen, 0)}</span>
      <span class="tav-level is-moyenne">Moyenne · ${formatNumber(scale.moyen, 0)} à ${formatNumber(scale.fort - 1, 0)}</span>
      <span class="tav-level is-forte">Forte · ${formatNumber(scale.fort, 0)} et plus</span>`;
    if (currentUser) {
      byId('scaleMediumInput').value = scale.moyen;
      byId('scaleStrongInput').value = scale.fort;
    }
  }

  function renderAuth() {
    root.querySelectorAll('.admin-only').forEach(el => el.classList.toggle('hidden', !currentUser));
    renderStages();
    renderScale();
  }

  function renderStages() {
    byId('stageTableBody').innerHTML = STAGE_DEFINITIONS.map(stage => {
      const date = stageDates.get(stage.id) || '';
      const dateCell = currentUser
        ? `<input class="stage-date-input" type="date" data-stage-id="${stage.id}" value="${date}" aria-label="Date observée du stade ${stage.id}">`
        : `<span class="empty-date">${date ? formatDate(date) : ''}</span>`;
      return `<tr>
        <td data-label="Stade"><strong>Stade ${stage.id}</strong></td>
        <td data-label="Lecture simplifiée">${stage.simple}</td>
        <td data-label="Formulation technique">${stage.technical}</td>
        <td data-label="Date observée">${dateCell}</td>
      </tr>`;
    }).join('');
  }

  async function loadStages() {
    stageDates = new Map();
    const { data, error } = await supabaseClient.from(TABLES.stages).select('stade,date_obs').order('stade', { ascending: true });
    if (error) {
      console.error(error);
      showDatabaseWarning('Impossible de charger les dates des périthèces depuis Supabase.');
      renderStages();
      return false;
    }
    (data || []).forEach(row => { if (row.date_obs) stageDates.set(Number(row.stade), row.date_obs); });
    renderStages();
    return true;
  }

  async function saveStages() {
    if (!currentUser) return;
    const button = byId('saveStagesButton');
    const message = byId('stageMessage');
    button.disabled = true;
    message.textContent = 'Enregistrement…';
    const payload = [...root.querySelectorAll('.stage-date-input')].map(input => ({
      stade: Number(input.dataset.stageId),
      date_obs: input.value || null,
      updated_at: new Date().toISOString()
    }));
    const { error } = await supabaseClient.from(TABLES.stages).upsert(payload, { onConflict: 'stade' });
    button.disabled = false;
    if (error) {
      console.error(error);
      message.textContent = `Enregistrement impossible : ${error.message}`;
      return;
    }
    message.textContent = 'Dates enregistrées.';
    await loadStages();
    ctx.period.refresh();
    refreshDataViews();
    chargerContam();
  }

  async function loadRecords() {
    records = [];
    const { data, error } = await supabaseClient.from(TABLES.counts).select('*')
      .order('date_obs', { ascending: true }).order('heure_obs', { ascending: true });
    if (error) {
      console.error(error);
      showDatabaseWarning('Impossible de charger les épisodes de tavelure depuis Supabase.');
      refreshDataViews();
      return false;
    }
    records = data || [];
    refreshDataViews();
    return true;
  }

  async function loadSettings() {
    monitoring = { suivi_termine: false, date_fin: null };
    const { data, error } = await supabaseClient.from(TABLES.settings).select('*').eq('id', 1).maybeSingle();
    if (error) console.error(error);
    if (data) {
      monitoring = { suivi_termine: data.suivi_termine, date_fin: data.date_fin };
      scaleStored = 'seuil_moyen' in data;
      if (Number(data.seuil_moyen) > 0) scale.moyen = Number(data.seuil_moyen);
      if (Number(data.seuil_fort) > scale.moyen) scale.fort = Number(data.seuil_fort);
    }
    renderMonitoring();
    renderScale();
  }

  function renderMonitoring() {
    const badge = byId('monitoringStatusBadge');
    badge.textContent = monitoring.suivi_termine ? `Suivi terminé${monitoring.date_fin ? ` · ${formatDate(monitoring.date_fin)}` : ''}` : 'Suivi en cours';
    badge.classList.toggle('closed', Boolean(monitoring.suivi_termine));
    if (currentUser) {
      byId('monitoringClosedInput').checked = Boolean(monitoring.suivi_termine);
      byId('monitoringEndDateInput').value = monitoring.date_fin || '';
    }
  }

  async function saveMonitoring() {
    if (!currentUser) return;
    const message = byId('monitoringMessage');
    message.textContent = 'Enregistrement…';
    const payload = { id: 1, suivi_termine: byId('monitoringClosedInput').checked, date_fin: byId('monitoringEndDateInput').value || null, updated_at: new Date().toISOString() };
    const { error } = await supabaseClient.from(TABLES.settings).upsert(payload, { onConflict: 'id' });
    if (error) {
      console.error(error);
      message.textContent = `Enregistrement impossible : ${error.message}`;
      return;
    }
    message.textContent = 'État du suivi enregistré.';
    chargerContam();
    await loadSettings();
  }

  async function saveScale() {
    if (!currentUser) return;
    const message = byId('scaleMessage');
    const moyen = Math.round(Number(byId('scaleMediumInput').value));
    const fort = Math.round(Number(byId('scaleStrongInput').value));
    if (!(moyen > 0) || !(fort > moyen)) {
      message.textContent = 'Le seuil « forte » doit être supérieur au seuil « moyenne ».';
      return;
    }
    if (!scaleStored) {
      message.textContent = 'Échelle non enregistrable : lancez d’abord le fichier « connexion_comptes.sql » dans Supabase.';
      return;
    }
    message.textContent = 'Enregistrement…';
    const { error } = await supabaseClient.from(TABLES.settings).upsert({ id: 1, seuil_moyen: moyen, seuil_fort: fort, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) {
      console.error(error);
      message.textContent = `Enregistrement impossible : ${error.message}`;
      return;
    }
    scale = { moyen, fort };
    message.textContent = 'Échelle enregistrée.';
    renderScale();
    refreshDataViews();
  }

  function filteredRecords() {
    const j0 = getJ0();
    const p = ctx.period.get();
    const start = p?.start || j0 || '';
    const end = p?.end || '';
    return records
      .filter(row => !j0 || row.date_obs >= j0)
      .filter(row => !start || row.date_obs >= start)
      .filter(row => !end || row.date_obs <= end)
      .sort((a, b) => `${a.date_obs}T${a.heure_obs || '00:00'}`.localeCompare(`${b.date_obs}T${b.heure_obs || '00:00'}`));
  }

  // -------------------------------------------------------------------------
  // Graphique : un jour par graduation, du premier au dernier relevé
  // -------------------------------------------------------------------------
  function dailySeries(rows) {
    if (!rows.length) return [];
    const byDay = new Map();
    rows.forEach(row => {
      const day = String(row.date_obs).slice(0, 10);
      const d = byDay.get(day) || { rain: null, spores: null, episodes: new Set(), count: 0 };
      if (hasValue(row.pluie_mm)) d.rain = (d.rain || 0) + Number(row.pluie_mm);
      if (hasValue(row.spores)) d.spores = (d.spores || 0) + Number(row.spores);
      if (row.episode) d.episodes.add(row.episode);
      d.count += 1;
      byDay.set(day, d);
    });
    const first = String(rows[0].date_obs).slice(0, 10);
    const last = String(rows[rows.length - 1].date_obs).slice(0, 10);
    const days = [];
    let cumul = 0;
    for (let day = first; day <= last; day = addDaysISO(day, 1)) {
      const d = byDay.get(day);
      if (d?.spores) cumul += d.spores;
      days.push({ day, rain: d ? d.rain : null, spores: d ? d.spores : null, episodes: d ? [...d.episodes] : [], recorded: Boolean(d), cumul });
    }
    return days;
  }

  function drawChart() {
    const j0 = getJ0();
    const rows = filteredRecords();
    const canvas = byId('sporeChart');
    const days = dailySeries(rows);
    const empty = !j0 || days.length === 0;
    byId('j0Warning').classList.toggle('hidden', Boolean(j0));
    byId('emptyGraphMessage').classList.toggle('hidden', !j0 || rows.length > 0);
    canvas.parentElement.classList.toggle('hidden', empty);
    byId('tavAxesNote').classList.toggle('hidden', empty);
    if (chart) { chart.destroy(); chart = null; }
    if (empty) return;
    const narrow = window.innerWidth <= 720;
    chart = new window.Chart(canvas, {
      data: {
        labels: days.map(d => formatDayShort(d.day)),
        datasets: [
          { type: 'bar', label: 'Pluviométrie (mm)', data: days.map(d => d.rain), backgroundColor: COLORS.rain, borderRadius: 3, maxBarThickness: 22, yAxisID: 'yRain', order: 2 },
          { type: 'bar', label: 'Spores projetées', data: days.map(d => d.spores), backgroundColor: COLORS.spores, borderRadius: 3, maxBarThickness: 22, yAxisID: 'ySpores', order: 2 },
          { type: 'line', label: 'Cumul des spores projetées', data: days.map(d => d.cumul), borderColor: COLORS.cumul, backgroundColor: COLORS.cumul, borderWidth: 2.2, pointRadius: days.map(d => (d.spores ? (narrow ? 2 : 3) : 0)), pointHoverRadius: 4, cubicInterpolationMode: 'monotone', yAxisID: 'yCumul', order: 1 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
          legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 10, boxHeight: 9, padding: narrow ? 10 : 18, font: { size: narrow ? 11 : 13 }, sort: (a, b) => a.datasetIndex - b.datasetIndex } },
          tooltip: {
            padding: 10,
            cornerRadius: 8,
            filter: item => item.raw !== null && item.raw !== undefined,
            callbacks: {
              title: items => (items.length ? formatDayLong(days[items[0].dataIndex].day) : ''),
              afterTitle: items => { const d = items.length ? days[items[0].dataIndex] : null; return d?.episodes.length ? d.episodes.join(', ') : ''; },
              label: item => {
                if (item.dataset.yAxisID === 'yRain') return `Pluie : ${formatNumber(item.raw, 1)} mm`;
                if (item.dataset.yAxisID === 'ySpores') return `Spores : ${formatNumber(item.raw, 0)} · intensité ${intensity(item.raw)?.label.toLowerCase() || '—'}`;
                return `Cumul : ${formatNumber(item.raw, 0)} spores`;
              },
              footer: items => (days[items[0]?.dataIndex]?.recorded === false ? 'Pas de relevé ce jour' : '')
            }
          },
          samTavelureThresholds: {
            thresholds: [
              { value: scale.moyen, label: `Seuil moyen · ${formatNumber(scale.moyen, 0)} spores`, short: `Seuil moyen ${formatNumber(scale.moyen, 0)}`, color: COLORS.moyen },
              { value: scale.fort, label: `Seuil fort · ${formatNumber(scale.fort, 0)} spores`, short: `Seuil fort ${formatNumber(scale.fort, 0)}`, color: COLORS.fort }
            ]
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: narrow ? 6 : 16, font: { size: narrow ? 10 : 12 } } },
          yRain: { beginAtZero: true, position: 'left', title: { display: !narrow, text: 'Pluie (mm)', color: COLORS.rain, font: { weight: '600' } }, ticks: { color: COLORS.rain }, grid: { color: 'rgba(102, 113, 124, 0.13)' } },
          ySpores: { beginAtZero: true, position: 'right', title: { display: !narrow, text: 'Spores par jour', color: COLORS.spores, font: { weight: '600' } }, ticks: { color: COLORS.spores }, grid: { drawOnChartArea: false } },
          // Téléphone : axe du cumul masqué (la courbe reste tracée) pour élargir le graphique.
          yCumul: { display: !narrow, beginAtZero: true, position: 'right', title: { display: !narrow, text: 'Cumul des spores', color: COLORS.cumul, font: { weight: '600' } }, ticks: { color: COLORS.cumul }, grid: { drawOnChartArea: false } }
        }
      },
      plugins: [tavelureThresholds]
    });
    // Zoom au glisser, double-clic = retour ; sur téléphone, le graphique s'ouvre sur les
    // dernières semaines (jours plus larges) et se parcourt au doigt.
    const zoom = enableChartZoom(chart, { phoneWindow: { pxPerPoint: 12, min: 14 } });
    const syncSwipeHint = range => byId('tavSwipeHint').classList.toggle('hidden', !range);
    zoom.group.onChange = syncSwipeHint;
    syncSwipeHint(zoom.group.range);
  }

  // -------------------------------------------------------------------------
  // Historique : 10 derniers relevés + « Voir plus »
  // -------------------------------------------------------------------------
  function renderHistory() {
    const rows = [...filteredRecords()].reverse();
    const body = byId('historyTableBody');
    const more = byId('historyMoreButton');
    const columnCount = currentUser ? 6 : 5;
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="${columnCount}">Aucune donnée enregistrée sur la période.</td></tr>`;
      more.classList.add('hidden');
      return;
    }
    const shown = showAllHistory ? rows : rows.slice(0, HISTORY_LIMIT);
    body.innerHTML = shown.map(row => `
      <tr>
        <td data-label="Épisode"><strong>${escapeHtml(row.episode)}</strong></td>
        <td data-label="Date / heure">${formatDateTime(row.date_obs, row.heure_obs)}</td>
        <td data-label="Pluie">${formatNumber(Number(row.pluie_mm) || 0, 1)} mm</td>
        <td data-label="Spores">${hasValue(row.spores) ? formatNumber(Number(row.spores), 0) : ''}</td>
        <td data-label="Intensité">${intensityBadge(row.spores)}</td>
        ${currentUser ? `<td data-label="Action"><button class="delete-count-button" type="button" data-delete-count-id="${row.id}">Supprimer</button></td>` : ''}
      </tr>`).join('');
    const hidden = rows.length - HISTORY_LIMIT;
    more.classList.toggle('hidden', hidden <= 0);
    more.textContent = showAllHistory ? 'Voir moins' : `Voir plus (${hidden} autre${hidden > 1 ? 's' : ''})`;
  }

  function renderPeriodReminder() {
    const j0 = getJ0();
    byId('periodReminder').innerHTML = j0 ? `J0 (stade 7) : <strong>${formatDate(j0)}</strong>` : '';
  }

  function refreshDataViews() {
    renderPeriodReminder();
    drawChart();
    renderHistory();
  }

  function exportCsv() {
    const rows = filteredRecords();
    if (!rows.length) return;
    const header = ['episode', 'date', 'heure', 'pluie_mm', 'spores', 'intensite'];
    const values = rows.map(row => [row.episode, row.date_obs, row.heure_obs, String(row.pluie_mm ?? '').replace('.', ','), row.spores ?? '', intensity(row.spores)?.label || '']);
    const csv = [header, ...values].map(line => line.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sam-tavelure-episodes.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function addEpisode(event) {
    event.preventDefault();
    if (!currentUser) return;
    const message = byId('episodeMessage');
    message.textContent = 'Enregistrement…';
    const sporesRaw = byId('entrySpores').value;
    const spores = sporesRaw === '' ? null : Number(sporesRaw);
    const payload = {
      episode: byId('entryEpisode').value.trim(),
      date_obs: byId('entryDate').value,
      heure_obs: byId('entryTime').value,
      pluie_mm: Number(byId('entryRain').value),
      spores,
      // Colonne historique conservée pour la base ; l'intensité est calculée à l'affichage.
      statut: spores ? 'Validé' : 'Pas de contamination',
      comptage_termine: true
    };
    const { error } = await supabaseClient.from(TABLES.counts).insert(payload);
    if (error) {
      console.error(error);
      message.textContent = `Enregistrement impossible : ${error.message}`;
      return;
    }
    message.textContent = 'Relevé enregistré.';
    byId('episodeForm').reset();
    await loadRecords();
  }

  async function deleteCount(id) {
    if (!currentUser || !id) return;
    const row = records.find(item => String(item.id) === String(id));
    const label = row ? `${row.episode} du ${formatDate(row.date_obs)}` : 'ce comptage';
    if (!window.confirm(`Supprimer ${label} ? Cette action est définitive.`)) return;
    const { error } = await supabaseClient.from(TABLES.counts).delete().eq('id', id);
    if (error) {
      console.error(error);
      window.alert(`Suppression impossible : ${error.message}`);
      return;
    }
    await loadRecords();
  }

  // Événements
  byId('saveStagesButton').addEventListener('click', saveStages);
  byId('episodeForm').addEventListener('submit', addEpisode);
  byId('saveMonitoringButton').addEventListener('click', saveMonitoring);
  byId('saveScaleButton').addEventListener('click', saveScale);
  byId('exportGraphButton').addEventListener('click', exportCsv);
  byId('historyMoreButton').addEventListener('click', () => { showAllHistory = !showAllHistory; renderHistory(); });
  byId('historyTableBody').addEventListener('click', event => {
    const button = event.target.closest('[data-delete-count-id]');
    if (button) deleteCount(button.dataset.deleteCountId);
  });
  ctx.period.onChange(() => { showAllHistory = false; refreshDataViews(); });
  ctx.onAuthChange(() => {
    currentUser = ctx.isAdmin ? ctx.user : null;
    renderAuth();
    renderMonitoring();
    renderHistory();
  });

  renderAuth();
  if (!supabaseClient) {
    showDatabaseWarning('Connexion à la base indisponible : aucune donnée ne peut être affichée.');
    refreshDataViews();
    return { unmount() { if (chart) chart.destroy(); } };
  }
  const results = await Promise.all([loadStages(), loadRecords(), loadSettings()]);
  if (ctx.scope.disposed) return { unmount() {} };
  ctx.period.refresh();
  if (results[0] && results[1]) hideDatabaseWarning();
  refreshDataViews();
  initContam(); // après les stades et l'état du suivi : le calcul part du biofix

  return { unmount() { if (chart) chart.destroy(); } };
}
