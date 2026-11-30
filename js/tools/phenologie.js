// SAM Suivi phénologique — degrés-jours et stades du pommier.
// Reprise de l'appli « SAM Phénologie » : lecture libre, saisie réservée aux administrateurs.
// Ajouts : saison choisie avec la période, lieu par défaut des nouvelles parcelles.
import { todayISO, addDaysISO, fetchAllRows } from '../core/util.js';
import { bindZoomGestures, zoomResetButton } from '../core/charts.js';

const TEMPLATE = `<div class="tool-main">
    <section class="sam-team-note" aria-label="Suivi phénologique SudExpé">
      <p class="sam-team-kicker">Suivi phénologique SudExpé</p>
      <p>Résultats consultables par tous les comptes SAM. Les parcelles, les variétés et les notations de stades sont relevées et saisies par l’équipe SudExpé.</p>
    </section>
    <section class="card active-card" aria-labelledby="active-title">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Parcelle active</p>
          <h2 id="active-title">Choix de l’exploitation et de la parcelle</h2>
        </div>
        <span id="dataModeBadge" class="mode-badge">Mode local</span>
      </div>

      <div class="active-selectors">
        <label>Exploitation
          <select id="exploitationSelect" aria-label="Choisir une exploitation"></select>
        </label>
        <label>Parcelle
          <select id="parcelSelect" aria-label="Choisir une parcelle"></select>
        </label>
      </div>

      <div class="active-summary">
        <div><span>Variété</span><strong id="activeVariety">—</strong></div>
        <div><span>Localisation météo</span><strong id="activeWeatherLocation">—</strong></div>
        <div><span>Point de départ</span><strong id="activeStart">—</strong></div>
      </div>

      <div class="active-actions">
        <button id="configurationBtn" class="secondary" type="button">Configuration</button>
      </div>
      <button id="quickObsBtn" class="sam-filter-action quick-obs-btn hidden" type="button"><span class="sam-filter-action-plus" aria-hidden="true">+</span>Observation</button>
      <button id="newParcelBtn" class="sam-filter-action hidden" type="button"><span class="sam-filter-action-plus" aria-hidden="true">+</span>Nouvelle parcelle</button>
    </section>

    <dialog id="quickObsDialog" class="quick-obs-dialog" aria-labelledby="quickObsTitle">
      <form id="quickObsForm" method="dialog" novalidate>
        <div class="quick-obs-head">
          <div><p class="eyebrow">Terrain</p><h2 id="quickObsTitle">Nouvelle observation</h2></div>
          <button type="button" class="quick-obs-close" data-quick-close aria-label="Fermer">×</button>
        </div>
        <label>Parcelle<select id="quickObsParcel"></select></label>
        <p class="hint" id="quickObsLast"></p>
        <div class="quick-obs-grid">
          <label>Date<input id="quickObsDate" type="date"></label>
          <label>Pourcentage de bourgeons atteints<select id="quickObsPct"><option value="25">25 %</option><option value="50" selected>50 % — stade atteint</option><option value="75">75 %</option></select></label>
        </div>
        <label>Stade observé<select id="quickObsStage"></select></label>
        <p class="quick-obs-msg" id="quickObsMsg" role="status"></p>
        <div class="quick-obs-actions">
          <button type="button" class="secondary" data-quick-close>Fermer</button>
          <button type="button" class="secondary" id="quickObsNext">Enregistrer et parcelle suivante</button>
          <button type="submit" id="quickObsSave">Enregistrer</button>
        </div>
      </form>
    </dialog>

    <div class="tabs" role="tablist" aria-label="Vues du suivi phénologique">
      <button id="dashboardTabBtn" class="tab-button" type="button" role="tab" aria-selected="false" aria-controls="dashboardView">Suivi actuel</button>
      <button id="historyTabBtn" class="tab-button active" type="button" role="tab" aria-selected="true" aria-controls="historyView">Historique &amp; courbes</button>
    </div>

    <div id="dashboardView" class="view hidden" role="tabpanel" aria-labelledby="dashboardTabBtn">
      <section id="configPanel" class="card hidden" aria-labelledby="config-title">
        <div class="section-heading">
          <div>
            <p id="configEyebrow" class="eyebrow">Configuration</p>
            <h2 id="config-title">Paramètres de la parcelle active</h2>
          </div>
          <div class="config-header-actions">
            <span id="editStatus" class="mode-badge hidden">Lecture seule</span>
            <button id="closeConfigBtn" class="secondary" type="button">Fermer</button>
          </div>
        </div>

        <div class="grid two">
          <label>Culture
            <input type="text" value="Pomme" disabled>
          </label>
          <label>Exploitation
            <input id="exploitation" data-editable type="text" placeholder="Ex. SudExpé Marsillargues">
          </label>
        </div>

        <div class="grid two">
          <label>Parcelle
            <input id="parcelName" data-editable type="text" placeholder="Ex. Verger Nord">
          </label>
          <label>
            <span class="label-with-info">Variété
              <button type="button" class="info-btn" data-info="varietyInfo" aria-label="Information sur la variété">i</button>
            </span>
            <select id="variety" data-editable></select>
          </label>
        </div>
        <div id="otherVarietyField" class="grid one hidden">
          <label>Nom de la variété
            <input id="otherVarietyName" data-editable type="text" placeholder="Ex. Chantecler">
          </label>
        </div>
        <div id="varietyInfo" class="info-box hidden"><span id="varietyInfoText">En l’absence de modèle variétal validé, le calcul utilise le modèle générique du pommier.</span></div>

        <div id="modelStatus" class="model-status" aria-live="polite">
          <div>
            <span class="readonly-label">Modèle thermique appliqué</span>
            <p id="modelDescription">Le calcul utilise les seuils génériques du pommier, recalables par les observations terrain.</p>
          </div>
        </div>

        <div class="grid station-grid">
          <div class="location-picker">
            <span class="readonly-label">Localisation météo</span>
            <div class="location-search-row">
              <input id="locationSearch" data-editable type="search" placeholder="Commune ou code postal, ex. Marsillargues">
              <button id="searchLocationBtn" data-editable class="secondary" type="button">Rechercher</button>
            </div>
            <select id="locationResults" data-editable class="hidden" aria-label="Résultats de recherche de localisation"></select>
            <div id="selectedLocation" class="selected-location">—</div>
          </div>

          <label>
            <span class="label-with-info">Température de base
              <button type="button" class="info-btn" data-info="baseTempInfo" aria-label="Information sur la température de base">i</button>
            </span>
            <div class="input-suffix"><input id="baseTemp" data-editable type="number" value="5" step="0.1"><span>°C</span></div>
          </label>
        </div>
        <div id="baseTempInfo" class="info-box hidden"><span id="baseTempInfoText">La température de base est le seuil sous lequel le développement du pommier est considéré comme très faible. La valeur de 5 °C est utilisée pour calculer simplement l’accumulation de chaleur depuis le stade C.</span></div>

        <div class="actions admin-actions">
          <button id="saveParcelBtn" data-editable type="button">Enregistrer les modifications</button>
          <button id="deleteParcelBtn" data-editable class="danger" type="button">Supprimer</button>
        </div>
      </section>

      <section id="statusCard" class="hero-card" aria-live="polite">
        <p class="eyebrow">Stade estimé aujourd’hui</p>
        <h2 id="stageMain">—</h2>
        <p id="stageBbch" class="bbch">Chargement</p>
        <div class="hero-stats">
          <div><span>Cumul depuis C</span><strong id="gddTotal">—</strong></div>
          <div><span>Prochain stade</span><strong id="nextStage">—</strong></div>
          <div><span>Date prévue</span><strong id="nextDate">—</strong></div>
        </div>
        <p id="stageCompare" class="stage-compare hidden"></p>
        <p id="calibrationNotice" class="notice hidden"></p>
      </section>

      <section id="alertsSection" class="card hidden" aria-labelledby="alerts-title">
        <h2 id="alerts-title">Alertes</h2>
        <div id="alertsList" class="alerts"></div>
      </section>

      <section class="card" aria-labelledby="observation-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Terrain</p>
            <h2 id="observation-title">Ajouter une observation</h2>
          </div>
        </div>
        <div class="grid observation-grid admin-entry">
          <label>Date
            <input id="observationDate" data-editable type="date">
          </label>
          <label>Stade observé
            <select id="observationStage" data-editable></select>
          </label>
          <label>Pourcentage de bourgeons atteints
            <select id="observationPercentage" data-editable>
              <option value="25">25 %</option>
              <option value="50" selected>50 % — stade atteint</option>
              <option value="75">75 %</option>
            </select>
          </label>
          <button id="addObservationBtn" data-editable class="align-end" type="button">Ajouter</button>
        </div>
        <p class="hint">Une observation terrain recale automatiquement l’estimation sur le cumul thermique réel de la parcelle.</p>
        <div id="observationsList" class="observations"></div>
      </section>

      <section class="card" aria-labelledby="forecast-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Météo</p>
            <h2 id="forecast-title">Prévision phénologique</h2>
          </div>
        </div>
        <div id="weatherStatus" class="loading-state">Aucune donnée chargée.</div>
        <div id="forecastTableWrap" class="table-wrap hidden">
          <table>
            <thead><tr><th>Date</th><th>T min</th><th>T max</th><th>DJ</th><th>Cumul</th><th>Stade</th></tr></thead>
            <tbody id="forecastBody"></tbody>
          </table>
        </div>
      </section>
    </div>

    <div id="historyView" class="view" role="tabpanel" aria-labelledby="historyTabBtn">
      <section class="card" aria-labelledby="stage-history-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Chronologie</p>
            <h2 id="stage-history-title">Dates de passage des stades</h2>
          </div>
          <button id="exportStagesBtn" class="sam-csv-button" type="button" title="Télécharger le tableau des stades (CSV)">CSV</button>
        </div>
        <p class="hint">Les dates observées sont prioritaires. Les autres dates sont estimées à partir du cumul de degrés-jours recalé.</p>
        <div id="stageHistoryStatus" class="loading-state">Aucune donnée chargée.</div>
        <div id="stageHistoryWrap" class="table-wrap hidden">
          <table class="stage-history-table">
            <thead><tr><th>Stade</th><th>Code BBCH</th><th>Date de passage</th><th>Origine</th></tr></thead>
            <tbody id="stageHistoryBody"></tbody>
          </table>
        </div>
      </section>

      <section class="card" aria-labelledby="gdd-chart-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Évolution thermique</p>
            <h2 id="gdd-chart-title">Courbe cumulée des degrés-jours</h2>
          </div>
        </div>
        <div class="chart-metrics">
          <div class="chart-metric"><span>Aujourd’hui</span><strong id="chartCurrentGdd">—</strong></div>
          <div class="chart-metric"><span>Seuil du prochain stade</span><strong id="chartNextThreshold">—</strong></div>
          <div class="chart-metric"><span>Fin de prévision</span><strong id="chartForecastEnd">—</strong></div>
        </div>
        <div class="chart-legend">
          <span><i class="legend-line history-line"></i>Historique</span>
          <span><i class="legend-line forecast-line"></i>Prévision Open-Meteo</span>
          <span><i class="legend-dot"></i>Observation terrain</span>
        </div>
        <div id="gddChartStatus" class="loading-state">Aucune donnée chargée.</div>
        <div id="chartWrap" class="chart-wrap">
          <canvas id="gddChart" role="img" aria-label="Courbe du cumul des degrés-jours avec seuils des stades phénologiques"></canvas>
          <div id="chartTooltip" class="chart-tooltip hidden"></div>
        </div>
      </section>
    </div>
  </div>`;

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;


const VERSION = '3.1';
const STORAGE_KEY = 'sam-phenologie-v2.7';
const LEGACY_STORAGE_KEYS = ['sam-phenologie-v2.6', 'sam-phenologie-v2.5', 'sam-phenologie-v2.4', 'sam-phenologie-v2.3', 'sam-phenologie-v1'];
const WEATHER_CACHE_KEY = 'samOutils.pheno.weather';
const LEGACY_WEATHER_CACHE_KEYS = ['sam-phenologie-weather-v2.6', 'sam-phenologie-weather-v2.5', 'sam-phenologie-weather-v2.4', 'sam-phenologie-weather-cache-v1'];
const REMOTE_CACHE_KEY = 'samOutils.pheno.remoteCache';
const OFFLINE_QUEUE_KEY = 'samOutils.pheno.offlineQueue';
const DEFAULT_LOCATION = { name: 'Marsillargues', admin1: 'Occitanie', country: 'France', latitude: 43.6343, longitude: 4.1706, elevation: 2, timezone: 'Europe/Paris' };
const DEFAULT_BASE_TEMP = 5;
const FALLBACK_START = '-03-01';

const STAGE_META = [
  { id: 'C', label: 'C — éclatement des bourgeons', bbch: 'BBCH 53' },
  { id: 'C3', label: 'C3 — oreille de souris', bbch: 'BBCH 54' },
  { id: 'D', label: 'D — bouton vert', bbch: 'BBCH 56' },
  { id: 'E', label: 'E — bouton rose', bbch: 'BBCH 57' },
  { id: 'E2', label: 'E2 — ballonnets', bbch: 'BBCH 59' },
  { id: 'F', label: 'F — début floraison', bbch: 'BBCH 61' },
  { id: 'F2', label: 'F2 — pleine floraison', bbch: 'BBCH 65' },
  { id: 'G', label: 'G — floraison déclinante', bbch: 'BBCH 67' },
  { id: 'H', label: 'H — fin floraison', bbch: 'BBCH 69' },
  { id: 'I', label: 'I — nouaison', bbch: 'BBCH 71' },
  { id: 'J', label: 'J — taille noisette', bbch: 'BBCH 72' }
];

const GENERIC_THRESHOLDS = { C: 0, C3: 30, D: 70, E: 110, E2: 145, F: 185, F2: 225, G: 265, H: 305, I: 355, J: 425 };

// Seuils WSU normalisés à 0 DJ au stade Green Tip, assimilé ici au stade Fleckinger C.
// Le stade G est interpolé entre Full Bloom et Petal Fall. I et J prolongent le modèle
// avec les incréments génériques après H, car l'étude WSU s'arrête à Petal Fall.
const GALA_THRESHOLDS = { C: 0, C3: 22.84, D: 75.76, E: 112.82, E2: 147.16, F: 185.48, F2: 207.72, G: 234.97, H: 262.22, I: 312.22, J: 382.22 };
const CRIPPS_PINK_THRESHOLDS = { C: 0, C3: 13.72, D: 55.26, E: 82.40, E2: 113.45, F: 152.61, F2: 181.91, G: 204.91, H: 227.90, I: 277.90, J: 347.90 };

const WSU_REPORT_URL = 'https://treefruitresearch.org/wp-content/uploads/2019/11/Report-723.-Hoogenboom_Final_Report_Apple_2015.pdf';
const ACTA_URL = 'https://www.actahort.org/books/1160/1160_29.htm';

const MODEL_CONFIG = {
  gala: {
    id: 'gala-wsu',
    name: 'Modèle variétal Gala — WSU',
    baseTemp: 6.1,
    fixedBase: true,
    thresholds: GALA_THRESHOLDS,
    description: 'Seuils variétaux C à H issus du modèle WSU à base 6,1 °C, normalisés au stade C. Le stade G est interpolé ; les stades I et J utilisent une prolongation générique après H.',
    referenceLinks: [
      { label: 'Rapport scientifique WSU', url: WSU_REPORT_URL },
      { label: 'Article Acta Horticulturae', url: ACTA_URL }
    ]
  },
  pinklady: {
    id: 'cripps-pink-wsu',
    name: 'Modèle variétal Cripps Pink / Pink Lady — WSU',
    baseTemp: 6.1,
    fixedBase: true,
    thresholds: CRIPPS_PINK_THRESHOLDS,
    description: 'Seuils variétaux C à H issus du modèle WSU à base 6,1 °C, normalisés au stade C. Le stade G est interpolé ; les stades I et J utilisent une prolongation générique après H.',
    referenceLinks: [
      { label: 'Rapport scientifique WSU', url: WSU_REPORT_URL },
      { label: 'Article Acta Horticulturae', url: ACTA_URL }
    ]
  },
  generic: {
    id: 'generic-apple',
    name: 'Modèle générique du pommier',
    baseTemp: DEFAULT_BASE_TEMP,
    fixedBase: false,
    thresholds: GENERIC_THRESHOLDS,
    description: 'Le calcul utilise les seuils génériques du pommier, recalables par les observations terrain.',
    referenceLinks: []
  }
};

const VARIETIES = [
  { id: 'gala', label: 'Gala', model: 'gala' },
  { id: 'golden', label: 'Golden Delicious', model: 'generic' },
  { id: 'pinklady', label: 'Cripps Pink / Pink Lady', model: 'pinklady' },
  { id: 'joya', label: 'Joya', model: 'generic' },
  { id: 'reine', label: 'Reine des reinettes', model: 'generic' },
  { id: 'granny', label: 'Granny Smith', model: 'generic' },
  { id: 'ariane', label: 'Ariane', model: 'generic' },
  { id: 'dalinette', label: 'Dalinette', model: 'generic' },
  { id: 'opal', label: 'Opal', model: 'generic' },
  { id: 'other', label: 'Autre variété', model: 'generic' }
];

const els = {};
let state = { parcels: [], activeParcelId: null };
let activeWeather = null;
let latestAnalysis = null;
let deferredPrompt = null;
let pendingLocation = null;
let chartHoverState = null;
// Zoom du graphique des degrés-jours : glisser = zoom sur les dates, double-clic = retour.
let phenoZoom = { range: null, stack: [] };
let phenoSelection = null;
let phenoZoomButton = null;
let supabaseClient = null;
let supabaseConfigured = false;
let isAdmin = false;
let configFormMode = 'edit';
let isSyncingPending = false;


async function init() {
  bindElements();
  populateVarieties();
  populateStages();
  bindEvents();
  initOfflineSync();
  normalizeState();
  await initSupabase();
  if (supabaseConfigured) await loadRemoteData();
  if (navigator.onLine) await syncPendingObservations();
  renderExploitationSelect();
  renderParcelSelect();
  loadParcelIntoForm();
  loadCachedWeather();
  setEditMode();
  if (state.parcels.length) refreshWeather(false);
}

function bindElements() {
  [
    'exploitationSelect','parcelSelect','activeVariety','activeWeatherLocation','activeStart','dataModeBadge',
    'dashboardTabBtn','historyTabBtn','dashboardView','historyView',
    'exploitation','parcelName','variety','otherVarietyField','otherVarietyName','baseTemp','varietyInfoText','baseTempInfoText','modelDescription',
    'locationSearch','searchLocationBtn','locationResults','selectedLocation','editStatus','configPanel','configurationBtn','closeConfigBtn','configEyebrow',
    'saveParcelBtn','newParcelBtn','deleteParcelBtn',
    'stageMain','stageBbch','gddTotal','nextStage','nextDate','calibrationNotice',
    'alertsSection','alertsList','observationDate','observationStage','observationPercentage','addObservationBtn','observationsList',
    'weatherStatus','forecastTableWrap','forecastBody',
    'stageHistoryStatus','stageHistoryWrap','stageHistoryBody',
    'chartCurrentGdd','chartNextThreshold','chartForecastEnd','gddChartStatus','gddChart','chartWrap','chartTooltip',
    'exportStagesBtn'
  ].forEach(id => els[id] = root.querySelector(`#${id}`));
  els.main = root.querySelector('.tool-main');
  // « Nouvelle parcelle » s'affiche dans la barre du haut, à côté de la période.
  const slot = ctx.filterActions?.();
  quickObsBtn = root.querySelector('#quickObsBtn');
  if (slot && quickObsBtn) slot.appendChild(quickObsBtn);
  if (slot && els.newParcelBtn) slot.appendChild(els.newParcelBtn);
}

// -----------------------------------------------------------------------------
// Observation rapide : dès l'ouverture de l'outil (admin), sans passer par l'onglet Suivi
// -----------------------------------------------------------------------------
const q = id => root.querySelector(`#${id}`);
let quickObsBtn = null;
const stageLabel = id => STAGE_META.find(s => s.id === id)?.label || id;

function quickParcels() {
  return [...state.parcels].sort((a, b) => (a.exploitation || '').localeCompare(b.exploitation || '', 'fr') || (a.name || '').localeCompare(b.name || '', 'fr'));
}

function quickShowLast() {
  const p = state.parcels.find(x => x.id === q('quickObsParcel').value);
  const obs = [...(p?.observations || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  const variety = p?.variety === 'other' ? (p.customVarietyName || '') : (VARIETIES.find(v => v.id === p?.variety)?.label || '');
  q('quickObsLast').textContent = p ? `${variety ? `${variety} · ` : ''}${obs ? `Dernière observation : ${stageLabel(obs.stage)} (${obs.percentage ?? 50} %) le ${new Date(`${obs.date}T12:00`).toLocaleDateString('fr-FR')}` : 'Aucune observation sur cette parcelle.'}` : '';
  // Stade proposé : celui de la dernière observation
  if (obs?.stage && STAGE_META.some(s => s.id === obs.stage)) q('quickObsStage').value = obs.stage;
}

function openQuickObservation() {
  if (!canEdit()) return toast('Connexion administrateur nécessaire pour ajouter une observation.');
  const parcels = quickParcels();
  if (!parcels.length) return toast('Créez d’abord une parcelle (Nouvelle parcelle).');
  const groups = [...new Set(parcels.map(p => p.exploitation || 'Sans exploitation'))];
  q('quickObsParcel').innerHTML = groups.map(g => `<optgroup label="${escapeHtml(g)}">${parcels.filter(p => (p.exploitation || 'Sans exploitation') === g).map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}</optgroup>`).join('');
  q('quickObsParcel').value = activeParcel()?.id || parcels[0].id;
  q('quickObsStage').innerHTML = STAGE_META.map(stage => `<option value="${stage.id}">${stage.label}</option>`).join('');
  q('quickObsDate').value = new Date().toLocaleDateString('sv-SE');
  q('quickObsPct').value = '50';
  q('quickObsMsg').textContent = '';
  quickShowLast();
  q('quickObsDialog').showModal();
  q('quickObsParcel').focus();
}

async function saveQuickObservation(next) {
  const id = q('quickObsParcel').value;
  const date = q('quickObsDate').value;
  if (!id) return;
  if (!date) { q('quickObsMsg').textContent = 'Choisissez une date.'; return; }
  const buttons = [q('quickObsSave'), q('quickObsNext')];
  buttons.forEach(b => { b.disabled = true; });
  try {
    // La parcelle choisie devient la parcelle active, puis l'ajout habituel (recalage, météo, hors connexion)
    state.activeParcelId = id;
    persistState();
    renderExploitationSelect();
    renderParcelSelect();
    loadParcelIntoForm();
    els.observationDate.value = date;
    els.observationStage.value = q('quickObsStage').value;
    els.observationPercentage.value = q('quickObsPct').value;
    const saved = await addObservation();
    const name = state.parcels.find(p => p.id === id)?.name || '';
    if (!saved) { q('quickObsMsg').textContent = 'Observation non enregistrée : réessayez.'; return; }
    if (!next) { q('quickObsDialog').close(); return; }
    const list = quickParcels();
    const i = list.findIndex(p => p.id === id);
    const following = list[i + 1];
    q('quickObsMsg').textContent = following ? `Enregistrée pour ${name}. Parcelle suivante : ${following.name}.` : `Enregistrée pour ${name}. C’était la dernière parcelle de la liste.`;
    if (following) { q('quickObsParcel').value = following.id; quickShowLast(); }
  } finally {
    buttons.forEach(b => { b.disabled = false; });
  }
}

function bindQuickObservation() {
  quickObsBtn?.addEventListener('click', openQuickObservation);
  q('quickObsParcel').addEventListener('change', quickShowLast);
  q('quickObsForm').addEventListener('submit', event => { event.preventDefault(); saveQuickObservation(false); });
  q('quickObsNext').addEventListener('click', () => saveQuickObservation(true));
  q('quickObsDialog').querySelectorAll('[data-quick-close]').forEach(b => b.addEventListener('click', () => q('quickObsDialog').close()));
  q('quickObsDialog').addEventListener('click', event => { if (event.target === q('quickObsDialog')) q('quickObsDialog').close(); });
}

function bindEvents() {
  bindQuickObservation();
  els.exploitationSelect.addEventListener('change', handleExploitationChange);
  els.parcelSelect.addEventListener('change', async () => {
    state.activeParcelId = els.parcelSelect.value;
    persistState();
    configFormMode = 'edit';
    loadParcelIntoForm();
    if (!els.configPanel.classList.contains('hidden')) updateConfigPanelMode();
    loadCachedWeather();
    await refreshWeather(false);
  });
  els.configurationBtn.addEventListener('click', openConfiguration);
  els.closeConfigBtn.addEventListener('click', closeConfiguration);
  els.saveParcelBtn.addEventListener('click', saveParcelFromForm);
  els.newParcelBtn.addEventListener('click', openNewParcel);
  els.deleteParcelBtn.addEventListener('click', deleteParcel);
  els.addObservationBtn.addEventListener('click', addObservation);
  els.dashboardTabBtn.addEventListener('click', () => switchTab('dashboard'));
  els.historyTabBtn.addEventListener('click', () => switchTab('history'));
  els.exportStagesBtn.addEventListener('click', exportStageTable);
  [...root.querySelectorAll('.info-btn')].forEach(btn => btn.addEventListener('click', () => toggleInfo(btn.dataset.info)));
  els.variety.addEventListener('change', () => updateModelUi(true));
  els.searchLocationBtn.addEventListener('click', searchLocations);
  els.locationSearch.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); searchLocations(); } });
  els.locationResults.addEventListener('change', selectLocationResult);
  els.gddChart.addEventListener('pointermove', handleChartPointer);
  els.gddChart.addEventListener('pointerdown', handleChartPointer);
  els.gddChart.addEventListener('pointerleave', hideChartTooltip);
  resetPhenoZoom();
  phenoZoomButton = zoomResetButton(els.gddChart, () => { resetPhenoZoom(); drawChart(); });
  bindZoomGestures(els.gddChart, phenoZoomGestures());
  ctx.scope.on(window, 'resize', () => drawChart());
}

function resetPhenoZoom() {
  phenoZoom = { range: null, stack: [] };
  phenoSelection = null;
}

const shiftISO = (iso, days) => isoDate(addDays(new Date(iso + 'T12:00:00'), days));

// Date (jour du graphique) sous une abscisse en px.
function phenoDateAt(px) {
  const h = chartHoverState;
  if (!h) return null;
  const offset = Math.round(((px - h.margin.left) / h.chartW) * h.dayCount);
  return shiftISO(h.data[0].date, Math.max(0, Math.min(h.dayCount, offset)));
}

function phenoZoomGestures() {
  return {
    area() {
      const h = chartHoverState;
      return h ? { left: h.margin.left, right: h.width - h.margin.right, top: h.margin.top, bottom: h.height - h.margin.bottom } : null;
    },
    zoomed: () => Boolean(phenoZoom.range),
    preview(sel) { phenoSelection = sel; drawChart(); },
    select(x0, x1) {
      const start = phenoDateAt(x0);
      const end = phenoDateAt(x1);
      if (!start || !end || diffDays(start, end) < 2) return;
      phenoZoom.stack.push(phenoZoom.range);
      phenoZoom.range = { start, end };
      hideChartTooltip();
      drawChart();
    },
    back() {
      if (!phenoZoom.range) return false;
      phenoZoom.range = phenoZoom.stack.pop() || null;
      drawChart();
      return true;
    },
    pan(dx, starting, startRange) {
      if (!phenoZoom.range || !chartHoverState || !latestAnalysis?.timeline.length) return null;
      if (starting) return { ...phenoZoom.range };
      const all = latestAnalysis.timeline;
      const first = all[0].date;
      const last = all[all.length - 1].date;
      const width = diffDays(startRange.start, startRange.end);
      const pxPerDay = chartHoverState.chartW / Math.max(1, chartHoverState.dayCount);
      let start = shiftISO(startRange.start, -Math.round(dx / pxPerDay));
      if (start < first) start = first;
      if (diffDays(start, last) < width) start = shiftISO(last, -width);
      if (start === phenoZoom.range.start) return null;
      phenoZoom.range = { start, end: shiftISO(start, width) };
      hideChartTooltip();
      drawChart();
      return null;
    }
  };
}

function toggleInfo(id) {
  const box = root.querySelector(`#${id}`);
  if (box) box.classList.toggle('hidden');
}

function populateVarieties() {
  els.variety.innerHTML = VARIETIES.map(v => `<option value="${v.id}">${v.label}</option>`).join('');
}

function populateStages() {
  els.observationStage.innerHTML = STAGE_META.map(stage => `<option value="${stage.id}">${stage.label}</option>`).join('');
}

function persistState() {
  // Les parcelles et observations ont Supabase comme source unique de vérité.
  // Aucun historique de parcelle n'est conservé dans le navigateur.
}

function activeParcel() {
  return state.parcels.find(p => p.id === state.activeParcelId) || state.parcels[0];
}

function normalizeState() {
  state.parcels.forEach(p => {
    p.observations = Array.isArray(p.observations) ? p.observations : [];
    p.exploitation = p.exploitation || 'SudExpé Marsillargues';
    p.name = p.name || 'Parcelle';
    if (p.variety === 'opale') p.variety = 'opal';
    p.variety = p.variety || 'other';
    p.customVarietyName = p.customVarietyName || '';
    const model = getModelForVariety(p.variety);
    p.baseTemp = model.fixedBase ? model.baseTemp : (typeof p.baseTemp === 'number' ? p.baseTemp : DEFAULT_BASE_TEMP);
    p.weatherLocation = normalizeLocation(p.weatherLocation || DEFAULT_LOCATION);
  });
  if (!state.activeParcelId || !state.parcels.some(p => p.id === state.activeParcelId)) state.activeParcelId = state.parcels[0]?.id || null;
  persistState();
}

function renderExploitationSelect() {
  const current = activeParcel()?.exploitation || '';
  const values = [...new Set(state.parcels.map(p => p.exploitation).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'fr'));
  if (!values.length) {
    els.exploitationSelect.innerHTML = '<option value="">Aucune exploitation</option>';
    els.exploitationSelect.disabled = true;
    return;
  }
  els.exploitationSelect.disabled = false;
  els.exploitationSelect.innerHTML = values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  els.exploitationSelect.value = values.includes(current) ? current : values[0];
}

function renderParcelSelect() {
  const exploitation = els.exploitationSelect.value || activeParcel()?.exploitation || '';
  const parcels = state.parcels.filter(p => p.exploitation === exploitation);
  if (!parcels.length) {
    els.parcelSelect.innerHTML = '<option value="">Aucune parcelle</option>';
    els.parcelSelect.disabled = true;
    state.activeParcelId = null;
    return;
  }
  els.parcelSelect.disabled = false;
  els.parcelSelect.innerHTML = parcels.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
  let selected = parcels.find(p => p.id === state.activeParcelId) || parcels[0];
  state.activeParcelId = selected.id;
  els.parcelSelect.value = selected.id;
}

async function handleExploitationChange() {
  const parcels = state.parcels.filter(p => p.exploitation === els.exploitationSelect.value);
  if (!parcels.length) return;
  state.activeParcelId = parcels[0].id;
  persistState();
  renderParcelSelect();
  configFormMode = 'edit';
  loadParcelIntoForm();
  if (!els.configPanel.classList.contains('hidden')) updateConfigPanelMode();
  loadCachedWeather();
  await refreshWeather(false);
}

function loadParcelIntoForm() {
  const p = activeParcel();
  if (!p) {
    els.exploitation.value = '';
    els.parcelName.value = '';
    els.variety.value = 'gala';
    els.otherVarietyName.value = '';
    els.baseTemp.value = MODEL_CONFIG.gala.baseTemp;
    els.activeVariety.textContent = '—';
    els.activeWeatherLocation.textContent = '—';
    els.activeStart.textContent = '—';
    els.observationsList.innerHTML = '<p class="hint">Aucune parcelle enregistrée.</p>';
    activeWeather = null;
    latestAnalysis = null;
    resetDashboard('Aucune parcelle enregistrée');
    renderStageHistory(null);
    drawChart();
    setEditMode();
    return;
  }
  els.exploitation.value = p.exploitation || '';
  els.parcelName.value = p.name || '';
  els.variety.value = p.variety || 'other';
  els.otherVarietyName.value = p.customVarietyName || '';
  els.baseTemp.value = p.baseTemp ?? getModelForVariety(p.variety).baseTemp;
  pendingLocation = normalizeLocation(p.weatherLocation || DEFAULT_LOCATION);
  renderSelectedLocation();
  els.locationSearch.value = '';
  els.locationResults.classList.add('hidden');
  updateModelUi(false);
  updateActiveSummary();
  renderObservations();
  renderPhenology();
  setEditMode();
}

function updateModelUi(resetBase) {
  const variety = VARIETIES.find(v => v.id === els.variety.value) || VARIETIES[VARIETIES.length - 1];
  const model = MODEL_CONFIG[variety.model] || MODEL_CONFIG.generic;
  const isOther = variety.id === 'other';
  els.otherVarietyField.classList.toggle('hidden', !isOther);
  if (!isOther && resetBase) els.otherVarietyName.value = '';
  if (model.fixedBase) {
    els.baseTemp.value = model.baseTemp;
    els.baseTemp.disabled = true;
  } else {
    els.baseTemp.disabled = !canEdit();
    if (resetBase) els.baseTemp.value = DEFAULT_BASE_TEMP;
  }

  els.modelDescription.textContent = model.fixedBase
    ? 'Le calcul utilise les seuils variétaux intégrés pour cette variété, recalables par les observations terrain.'
    : 'Le calcul utilise les seuils génériques du pommier, recalables par les observations terrain.';
  els.varietyInfoText.textContent = model.fixedBase
    ? `${variety.label} dispose d’un modèle variétal intégré.`
    : 'En l’absence de modèle variétal validé et compatible avec tous les stades suivis, le calcul utilise le modèle générique du pommier.';
  els.baseTempInfoText.textContent = model.fixedBase
    ? `Le modèle scientifique de ${variety.label} utilise une température de base de ${String(model.baseTemp).replace('.', ',')} °C (43 °F). Cette valeur est imposée pour conserver la cohérence avec les seuils variétaux publiés.`
    : 'La température de base est le seuil sous lequel le développement du pommier est considéré comme très faible. La valeur de 5 °C est utilisée pour calculer simplement l’accumulation de chaleur depuis le stade C.';
}

function updateActiveSummary() {
  const p = activeParcel();
  if (!p) return;
  const variety = p.variety === 'other' ? (p.customVarietyName || 'Autre variété') : (VARIETIES.find(v => v.id === p.variety)?.label || '—');
  const loc = normalizeLocation(p.weatherLocation || DEFAULT_LOCATION);
  els.activeVariety.textContent = variety;
  els.activeWeatherLocation.textContent = locationLabel(loc);
  const stageCDate = getReachedStageCDate(seasonParcel(p));
  els.activeStart.textContent = stageCDate ? `Stade C observé le ${formatDate(stageCDate)}` : `Stade C non renseigné (saison ${seasonYear()})`;
}

async function saveParcelFromForm() {
  if (!canEdit()) return toast('Connexion nécessaire pour modifier les données.');

  const exploitation = els.exploitation.value.trim();
  const name = els.parcelName.value.trim();
  if (!exploitation) return toast('Renseignez l’exploitation.');
  if (!name) return toast('Renseignez le nom de la parcelle.');

  const variety = els.variety.value;
  const customVarietyName = variety === 'other' ? els.otherVarietyName.value.trim() : '';
  if (variety === 'other' && !customVarietyName) return toast('Renseignez le nom de la variété.');
  const model = getModelForVariety(variety);
  const wasNew = configFormMode === 'new';
  const current = activeParcel();
  const candidate = {
    id: wasNew ? uid() : current?.id,
    exploitation,
    name,
    variety,
    customVarietyName,
    weatherLocation: normalizeLocation(pendingLocation || DEFAULT_LOCATION),
    baseTemp: model.fixedBase ? model.baseTemp : clampNumber(parseFloat(els.baseTemp.value), 0, 15, DEFAULT_BASE_TEMP),
    observations: current?.observations || []
  };
  if (!candidate.id) return toast('Aucune parcelle active.');

  const saved = await syncParcelToSupabase(candidate);
  if (!saved) return;
  await loadRemoteData();
  if (state.parcels.some(p => p.id === candidate.id)) state.activeParcelId = candidate.id;
  renderExploitationSelect();
  renderParcelSelect();
  configFormMode = 'edit';
  loadParcelIntoForm();
  closeConfiguration();
  loadCachedWeather();
  await refreshWeather(true);
  toast(wasNew ? 'Nouvelle parcelle enregistrée.' : 'Parcelle enregistrée.');
}

function openConfiguration() {
  configFormMode = 'edit';
  switchTab('dashboard');
  loadParcelIntoForm();
  updateConfigPanelMode();
  els.configPanel.classList.remove('hidden');
  els.configPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openNewParcel() {
  if (!canEdit()) return toast('Connexion nécessaire pour créer une parcelle.');
  configFormMode = 'new';
  switchTab('dashboard');
  els.exploitation.value = els.exploitationSelect.value || '';
  els.parcelName.value = '';
  els.variety.value = 'gala';
  els.otherVarietyName.value = '';
  pendingLocation = defaultNewParcelLocation();
  els.locationSearch.value = '';
  els.locationResults.classList.add('hidden');
  renderSelectedLocation();
  updateModelUi(true);
  updateConfigPanelMode();
  els.configPanel.classList.remove('hidden');
  els.configPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setEditMode();
}

function closeConfiguration() {
  els.configPanel.classList.add('hidden');
  configFormMode = 'edit';
  loadParcelIntoForm();
}

function updateConfigPanelMode() {
  const isNew = configFormMode === 'new';
  const title = root.querySelector('#config-title');
  if (els.configEyebrow) els.configEyebrow.textContent = isNew ? 'Nouvelle parcelle' : 'Configuration';
  if (title) title.textContent = isNew ? 'Paramètres de la nouvelle parcelle' : 'Paramètres de la parcelle active';
  els.saveParcelBtn.textContent = isNew ? 'Enregistrer la nouvelle parcelle' : 'Enregistrer les modifications';
  els.deleteParcelBtn.classList.toggle('hidden', isNew);
}

async function deleteParcel() {
  if (!canEdit()) return toast('Connexion nécessaire pour supprimer une parcelle.');
  const id = state.activeParcelId;
  if (!id) return toast('Aucune parcelle à supprimer.');
  const { error } = await supabaseClient.from('pheno_parcels').delete().eq('id', id);
  if (error) return toast(`Suppression impossible : ${error.message}`);
  await loadRemoteData();
  renderExploitationSelect();
  renderParcelSelect();
  loadParcelIntoForm();
  if (state.parcels.length) {
    loadCachedWeather();
    await refreshWeather(false);
  }
  toast('Parcelle supprimée.');
}

async function addObservation() {
  if (!canEdit()) return toast('Connexion nécessaire pour ajouter une observation.');
  const p = activeParcel();
  if (!p) return toast('Aucune parcelle active.');
  const date = els.observationDate.value;
  const stage = els.observationStage.value;
  const percentage = Number(els.observationPercentage.value || 50);
  if (!date) return toast('Choisissez une date.');
  if (![25, 50, 75].includes(percentage)) return toast('Pourcentage invalide.');

  const observation = { date, stage, percentage };
  if (!navigator.onLine) {
    queueOfflineObservation(p.id, observation);
    mergePendingIntoState();
    loadParcelIntoForm();
    updateSyncBadge();
    toast('Observation enregistrée hors connexion.');
    return true;
  }

  const obsSaved = await syncObservationToSupabase(p.id, observation, { queueOnNetworkError: true });
  if (!obsSaved) return false;
  await loadRemoteData();
  renderExploitationSelect();
  renderParcelSelect();
  loadParcelIntoForm();
  loadCachedWeather();
  updateSyncBadge();
  toast('Observation ajoutée.');
  // Recalcul météo en arrière-plan : la saisie suivante n'attend pas
  refreshWeather(true).catch(err => console.error(err));
  return true;
}

async function removeObservation(id) {
  if (!canEdit()) return toast('Connexion nécessaire pour supprimer une observation.');
  const p = activeParcel();
  if (!p || !id) return;

  if (String(id).startsWith('offline_')) {
    removePendingObservation(id);
    mergePendingIntoState();
    loadParcelIntoForm();
    updateSyncBadge();
    toast('Observation hors connexion supprimée.');
    return;
  }

  if (!navigator.onLine) return toast('La suppression d’une observation déjà synchronisée nécessite une connexion.');
  const { error } = await supabaseClient.from('pheno_observations').delete().eq('id', id).eq('parcel_id', p.id);
  if (error) return toast(`Suppression impossible : ${error.message}`);
  await loadRemoteData();
  renderExploitationSelect();
  renderParcelSelect();
  loadParcelIntoForm();
  loadCachedWeather();
  await refreshWeather(true);
}

function renderObservations() {
  const p = activeParcel();
  const obs = [...(seasonParcel(p)?.observations || [])].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate) return byDate;
    return (b.percentage || 50) - (a.percentage || 50);
  });
  const editable = canEdit();
  els.observationsList.innerHTML = obs.length ? obs.map(o => {
    const stage = stageById(o.stage);
    const percentage = Number(o.percentage || 50);
    const del = editable ? `<button type="button" data-id="${o.id}" aria-label="Supprimer">✕</button>` : '<span></span>';
    const pending = o.pending ? '<em class="sync-pending-label">À synchroniser</em>' : '';
    return `<div class="observation-row ${o.pending ? 'pending-sync' : ''}"><span>${formatDate(o.date)}</span><strong>${percentage} % · ${stage ? stage.label : escapeHtml(o.stage)}${pending}</strong>${del}</div>`;
  }).join('') : '<p class="hint">Aucune observation enregistrée.</p>';
  if (editable) {
    els.observationsList.querySelectorAll('button[data-id]').forEach(btn => btn.addEventListener('click', () => removeObservation(btn.dataset.id)));
  }
}

// Avance / retard sur l'année précédente : le stade le plus avancé observé cette saison
// (même stade, même pourcentage) comparé à sa date l'an dernier sur la même parcelle.
function stageCompareN1(parcel) {
  const year = seasonYear();
  const all = parcel?.observations || [];
  const key = o => `${o.stage}|${Number(o.percentage || 50)}`;
  const firstByKey = y => {
    const map = new Map();
    all.filter(o => String(o.date || '').startsWith(String(y)) && !o.pending)
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach(o => { if (!map.has(key(o))) map.set(key(o), o); });
    return map;
  };
  const now = firstByKey(year);
  const before = firstByKey(year - 1);
  const rank = o => STAGE_META.findIndex(s => s.id === o.stage) * 100 + Number(o.percentage || 50);
  const common = [...now.values()].filter(o => before.has(key(o))).sort((a, b) => rank(b) - rank(a))[0];
  if (!common) return null;
  const prev = before.get(key(common));
  const dayOfYear = iso => { const d = new Date(`${iso}T12:00:00Z`); return Math.round((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000); };
  return { stage: common.stage, percentage: Number(common.percentage || 50), date: common.date, prevDate: prev.date, prevYear: year - 1, days: dayOfYear(prev.date) - dayOfYear(common.date) };
}

function renderStageCompare(parcel) {
  const el = root.querySelector('#stageCompare');
  if (!el) return;
  const c = stageCompareN1(parcel);
  el.classList.toggle('hidden', !c);
  if (!c) { el.textContent = ''; return; }
  const label = STAGE_META.find(s => s.id === c.stage)?.label || c.stage;
  const pct = c.percentage === 50 ? '' : ` (${c.percentage} %)`;
  const n = Math.abs(c.days);
  const verdict = c.days === 0 ? 'même date que' : `${n} jour${n > 1 ? 's' : ''} ${c.days > 0 ? 'd’avance sur' : 'de retard sur'}`;
  el.dataset.trend = c.days > 0 ? 'avance' : c.days < 0 ? 'retard' : 'egal';
  el.innerHTML = `<strong>${verdict} ${c.prevYear}</strong><span>${escapeHtml(label)}${pct} observé le ${formatDate(c.date)}, contre le ${formatDate(c.prevDate)} en ${c.prevYear}.</span>`;
}

function getReachedStageCDate(parcel) {
  const observation = [...(parcel?.observations || [])]
    .filter(o => o.stage === 'C' && Number(o.percentage || 50) === 50)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  return observation?.date || null;
}

function getThermalStartDate(parcel) {
  const firstCObservation = [...(parcel?.observations || [])]
    .filter(o => o.stage === 'C')
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  return firstCObservation?.date || null;
}

function observationTargetGdd(observation, stages) {
  const index = stages.findIndex(stage => stage.id === observation.stage);
  if (index < 0) return null;
  const percentage = Number(observation.percentage || 50);
  const current = stages[index].gdd;
  if (percentage === 50) return current;
  if (percentage === 25) {
    if (index === 0) return current;
    return stages[index - 1].gdd + (current - stages[index - 1].gdd) * 0.5;
  }
  if (percentage === 75) {
    if (index === stages.length - 1) return current;
    return current + (stages[index + 1].gdd - current) * 0.5;
  }
  return current;
}

function normalizeLocation(location) {
  const source = location || DEFAULT_LOCATION;
  return {
    name: source.name || DEFAULT_LOCATION.name,
    admin1: source.admin1 || '',
    country: source.country || 'France',
    latitude: Number.isFinite(Number(source.latitude)) ? Number(source.latitude) : DEFAULT_LOCATION.latitude,
    longitude: Number.isFinite(Number(source.longitude)) ? Number(source.longitude) : DEFAULT_LOCATION.longitude,
    elevation: Number.isFinite(Number(source.elevation)) ? Number(source.elevation) : DEFAULT_LOCATION.elevation,
    timezone: source.timezone || 'Europe/Paris'
  };
}

function locationLabel(location) {
  const loc = normalizeLocation(location);
  const details = [loc.admin1, loc.country].filter(Boolean).join(' · ');
  return details ? `${loc.name} · ${details}` : loc.name;
}

function renderSelectedLocation() {
  const loc = normalizeLocation(pendingLocation || DEFAULT_LOCATION);
  els.selectedLocation.innerHTML = `<strong>${escapeHtml(locationLabel(loc))}</strong><br><span>Latitude ${String(loc.latitude).replace('.', ',')} · longitude ${String(loc.longitude).replace('.', ',')} · altitude ${Math.round(loc.elevation)} m</span>`;
}

async function searchLocations() {
  if (!canEdit()) return toast('Connexion nécessaire pour modifier la localisation.');
  const q = els.locationSearch.value.trim();
  if (q.length < 2) return toast('Saisissez au moins 2 caractères.');
  els.searchLocationBtn.disabled = true;
  els.searchLocationBtn.textContent = 'Recherche…';
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=12&language=fr&format=json&countryCode=FR`;
    const response = await fetch(url);
    if (!response.ok) throw new Error('Recherche indisponible');
    const data = await response.json();
    const results = data.results || [];
    if (!results.length) {
      els.locationResults.classList.add('hidden');
      return toast('Aucun lieu trouvé en France.');
    }
    els.locationResults._locations = results.map(r => normalizeLocation(r));
    els.locationResults.innerHTML = '<option value="">Choisir un lieu…</option>' + results.map((r, i) => {
      const admin = [r.admin2, r.admin1].filter(Boolean).join(', ');
      const postcode = Array.isArray(r.postcodes) && r.postcodes.length ? ` · ${r.postcodes[0]}` : '';
      return `<option value="${i}">${escapeHtml(r.name)}${postcode}${admin ? ` · ${escapeHtml(admin)}` : ''}</option>`;
    }).join('');
    els.locationResults.classList.remove('hidden');
  } catch (error) {
    console.error(error);
    toast('Impossible de rechercher les localisations.');
  } finally {
    els.searchLocationBtn.disabled = !canEdit();
    els.searchLocationBtn.textContent = 'Rechercher';
  }
}

function selectLocationResult() {
  if (els.locationResults.value === '') return;
  const index = Number(els.locationResults.value);
  const results = els.locationResults._locations || [];
  if (!Number.isInteger(index) || !results[index]) return;
  pendingLocation = normalizeLocation(results[index]);
  renderSelectedLocation();
}

async function refreshWeather(force) {
  const p = activeParcel();
  if (!p) return;
  const loc = normalizeLocation(p.weatherLocation || DEFAULT_LOCATION);
  if (!navigator.onLine && activeWeather) {
    els.weatherStatus.textContent = 'Hors connexion : dernières données enregistrées.';
    renderPhenology();
    return;
  }
  if (!navigator.onLine) {
    loadCachedWeather();
    els.weatherStatus.textContent = activeWeather ? 'Hors connexion : dernières données enregistrées.' : 'Hors connexion et aucune donnée météo enregistrée.';
    renderPhenology();
    return;
  }

  const season = seasonYear();
  const currentYear = Number(todayISO().slice(0, 4));
  const start = getThermalStartDate(seasonParcel(p)) || `${season}${FALLBACK_START}`;
  const today = isoDate(new Date());
  const historyEnd = season < currentYear ? `${season}-12-31` : isoDate(addDays(new Date(), -1));
  els.weatherStatus.textContent = `Chargement des données Open-Meteo pour ${loc.name}…`;
  els.forecastTableWrap.classList.add('hidden');

  const timezone = encodeURIComponent(loc.timezone || 'Europe/Paris');
  const params = `latitude=${loc.latitude}&longitude=${loc.longitude}&daily=temperature_2m_max,temperature_2m_min&timezone=${timezone}`;
  const histUrl = `https://archive-api.open-meteo.com/v1/archive?${params}&start_date=${start}&end_date=${historyEnd}`;
  const forecastUrl = `https://api.open-meteo.com/v1/forecast?${params}&past_days=10&forecast_days=16`;

  try {
    const [histRes, forecastRes] = await Promise.all([
      start <= historyEnd ? fetch(histUrl) : Promise.resolve(null),
      season === currentYear ? fetch(forecastUrl) : Promise.resolve(null)
    ]);
    if (histRes && !histRes.ok) throw new Error('Historique indisponible');
    if (forecastRes && !forecastRes.ok) throw new Error('Prévisions indisponibles');
    const history = histRes ? await histRes.json() : { daily: { time: [], temperature_2m_min: [], temperature_2m_max: [] } };
    const forecast = forecastRes ? await forecastRes.json() : { daily: { time: [] } };
    if (ctx.scope.disposed || state.activeParcelId !== p.id) return;
    activeWeather = mergeWeather(history.daily, forecast.daily, today);
    const stamp = new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
    saveWeatherCache(activeWeather, p, stamp);
    els.weatherStatus.textContent = `Données de ${loc.name} actualisées le ${stamp}.`;
    renderPhenology();
  } catch (error) {
    console.error(error);
    loadCachedWeather();
    els.weatherStatus.textContent = activeWeather ? 'Open-Meteo indisponible : affichage des dernières données enregistrées.' : 'Impossible de charger les données météo.';
    renderPhenology();
  }
}

function mergeWeather(history, forecast, today) {
  // L'historique (réanalyse) reste prioritaire ; les prévisions comblent les
  // derniers jours pas encore publiés dans l'historique, puis les jours à venir.
  const map = new Map();
  const add = (daily, fromForecast) => {
    (daily.time || []).forEach((date, i) => {
      const min = daily.temperature_2m_min?.[i];
      const max = daily.temperature_2m_max?.[i];
      if (min == null || max == null) return;
      if (fromForecast && date < today && map.has(date)) return;
      map.set(date, { date, min, max, type: date < today ? 'history' : 'forecast' });
    });
  };
  add(history || {}, false);
  add(forecast || {}, true);
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function renderPhenology() {
  const p = activeParcel();
  updateActiveSummary();

  if (!p) return;
  if (!activeWeather || !activeWeather.length) {
    latestAnalysis = null;
    resetDashboard('Chargement météo nécessaire');
    renderStageHistory(null);
    drawChart();
    return;
  }

  const analysis = analyzeParcel(seasonParcel(p), activeWeather);
  latestAnalysis = analysis;

  const currentEntry = analysis.currentEntry;
  const currentStage = currentEntry ? stageForGdd(currentEntry.cumulative, analysis.stages) : analysis.stages[0];
  els.stageMain.textContent = currentStage ? currentStage.label : '—';
  els.stageBbch.textContent = currentStage ? currentStage.bbch : '—';
  els.gddTotal.textContent = currentEntry ? `${round1(currentEntry.cumulative)} DJ` : '—';
  els.nextStage.textContent = analysis.nextStage ? analysis.nextStage.label : 'Cycle terminé';
  els.nextDate.textContent = analysis.nextStageDate ? formatDate(analysis.nextStageDate) : (analysis.finalReachedDate ? 'Atteint' : 'Au-delà de la période prévisionnelle');
  els.calibrationNotice.classList.toggle('hidden', !analysis.notice);
  els.calibrationNotice.textContent = analysis.notice || '';

  renderStageCompare(p);
  renderAlerts(analysis);
  renderForecast(analysis);
  renderStageHistory(analysis);
  drawChart();
}

function resetDashboard(bbchText) {
  els.stageMain.textContent = '—';
  els.stageBbch.textContent = bbchText || '—';
  els.gddTotal.textContent = '—';
  els.nextStage.textContent = '—';
  els.nextDate.textContent = '—';
  els.calibrationNotice.classList.add('hidden');
  renderStageCompare(activeParcel());
  els.alertsSection.classList.add('hidden');
  els.forecastTableWrap.classList.add('hidden');
  els.forecastBody.innerHTML = '';
  els.stageHistoryWrap.classList.add('hidden');
  els.stageHistoryStatus.textContent = 'Aucune donnée chargée.';
  els.chartCurrentGdd.textContent = '—';
  els.chartNextThreshold.textContent = '—';
  els.chartForecastEnd.textContent = '—';
  els.gddChartStatus.textContent = 'Aucune donnée chargée.';
}

function analyzeParcel(parcel, weather) {
  const model = getModelForVariety(parcel.variety);
  const stages = stagesForModel(model);
  const lastStage = stages[stages.length - 1];
  const start = getThermalStartDate(parcel) || `${seasonYear()}${FALLBACK_START}`;
  const baseTemp = model.fixedBase ? model.baseTemp : clampNumber(Number(parcel.baseTemp), 0, 15, DEFAULT_BASE_TEMP);
  const filtered = weather.filter(w => w.date >= start);

  const observations = [...(parcel.observations || [])]
    .filter(o => stageById(o.stage) && [25, 50, 75].includes(Number(o.percentage || 50)))
    .sort((a, b) => {
      const byDate = a.date.localeCompare(b.date);
      if (byDate) return byDate;
      return observationTargetGdd(a, stages) - observationTargetGdd(b, stages);
    });

  // 1) Courbe thermique brute issue uniquement de la météo.
  let rawCumulative = 0;
  const rawTimeline = filtered.map(day => {
    const gdd = computeGdd(day.min, day.max, baseTemp);
    rawCumulative += gdd;
    return { ...day, gdd, rawCumulative };
  });

  // 2) Les observations deviennent des points d'ancrage fixes.
  // Si plusieurs observations existent le même jour, le 50 % est prioritaire
  // pour l'ancrage de la courbe (une courbe ne peut pas passer par deux Y différents
  // pour une même date). Toutes les observations restent néanmoins affichées/exportées.
  const anchorsByDate = new Map();
  observations.forEach(obs => {
    const pointIndex = rawTimeline.findIndex(day => day.date === obs.date);
    if (pointIndex < 0) return;
    const target = observationTargetGdd(obs, stages);
    if (target == null) return;
    const candidate = {
      date: obs.date,
      target,
      raw: rawTimeline[pointIndex].rawCumulative,
      index: pointIndex,
      observation: obs
    };
    const existing = anchorsByDate.get(obs.date);
    if (!existing) {
      anchorsByDate.set(obs.date, candidate);
      return;
    }
    const candidatePct = Number(obs.percentage || 50);
    const existingPct = Number(existing.observation.percentage || 50);
    if (candidatePct === 50 || (existingPct !== 50 && Math.abs(candidatePct - 50) < Math.abs(existingPct - 50))) {
      anchorsByDate.set(obs.date, candidate);
    }
  });

  const anchors = [...anchorsByDate.values()].sort((a, b) => a.index - b.index);
  const adjusted = new Array(rawTimeline.length).fill(null);

  // Avant le premier point observé : on recalcule les estimations pour rejoindre
  // exactement ce premier point, puisqu'aucun stade antérieur n'est encore verrouillé.
  if (anchors.length) {
    const first = anchors[0];
    if (first.index === 0) {
      adjusted[0] = Math.max(0, first.target);
    } else if (first.raw > 0 && first.target > 0) {
      const factor = first.target / first.raw;
      for (let i = 0; i <= first.index; i++) {
        adjusted[i] = Math.max(0, rawTimeline[i].rawCumulative * factor);
      }
      adjusted[first.index] = Math.max(0, first.target);
    } else {
      // Cas typique du stade C à 50 % (seuil 0 DJ) : on conserve la forme brute
      // puis on translate progressivement jusqu'au point observé sans passer sous 0.
      const rawAtAnchor = first.raw;
      for (let i = 0; i <= first.index; i++) {
        const progress = first.index ? i / first.index : 1;
        const correction = (first.target - rawAtAnchor) * progress;
        adjusted[i] = Math.max(0, rawTimeline[i].rawCumulative + correction);
      }
      adjusted[first.index] = Math.max(0, first.target);
    }

    // Entre deux observations : interpolation recalibrée. Les deux points observés
    // restent strictement fixes et seules les estimations situées entre eux bougent.
    for (let a = 0; a < anchors.length - 1; a++) {
      const left = anchors[a];
      const right = anchors[a + 1];
      const rawSpan = right.raw - left.raw;
      const targetSpan = right.target - left.target;
      const indexSpan = Math.max(1, right.index - left.index);

      adjusted[left.index] = Math.max(0, left.target);
      for (let i = left.index + 1; i < right.index; i++) {
        let fraction;
        if (rawSpan > 0) {
          fraction = (rawTimeline[i].rawCumulative - left.raw) / rawSpan;
        } else {
          fraction = (i - left.index) / indexSpan;
        }
        fraction = Math.max(0, Math.min(1, fraction));
        adjusted[i] = Math.max(0, left.target + targetSpan * fraction);
      }
      adjusted[right.index] = Math.max(0, right.target);
    }

    // Après le dernier point observé : on prolonge avec le rythme de calibration
    // du segment observé le plus récent. S'il n'existe pas encore de segment fiable,
    // on reprend une accumulation 1:1 à partir du dernier point fixe.
    const last = anchors[anchors.length - 1];
    let futureFactor = 1;
    for (let a = anchors.length - 2; a >= 0; a--) {
      const prev = anchors[a];
      const rawSpan = last.raw - prev.raw;
      const targetSpan = last.target - prev.target;
      if (rawSpan > 0 && targetSpan > 0) {
        futureFactor = targetSpan / rawSpan;
        break;
      }
    }
    for (let i = last.index + 1; i < rawTimeline.length; i++) {
      adjusted[i] = Math.max(0, last.target + (rawTimeline[i].rawCumulative - last.raw) * futureFactor);
    }
  } else {
    // Aucun point terrain : courbe météo brute.
    rawTimeline.forEach((day, i) => { adjusted[i] = day.rawCumulative; });
  }

  const timeline = rawTimeline.map((day, i) => ({
    ...day,
    cumulative: adjusted[i] == null ? day.rawCumulative : adjusted[i],
    isObservedAnchor: anchors.some(anchor => anchor.index === i)
  }));

  const observedFinalDate = observations.find(o => o.stage === lastStage.id && Number(o.percentage || 50) === 50)?.date || null;
  const estimatedFinalDate = timeline.find(d => d.cumulative >= lastStage.gdd)?.date || null;
  const finalReachedDate = [observedFinalDate, estimatedFinalDate].filter(Boolean).sort()[0] || null;
  const truncatedTimeline = finalReachedDate ? timeline.filter(d => d.date <= finalReachedDate) : timeline;

  const stageDates = {};
  stages.forEach(stage => {
    const observed50 = observations.find(o => o.stage === stage.id && Number(o.percentage || 50) === 50);
    if (observed50) {
      stageDates[stage.id] = { date: observed50.date, origin: 'Observation' };
      return;
    }
    const reached = truncatedTimeline.find(d => d.cumulative >= stage.gdd);
    stageDates[stage.id] = reached ? { date: reached.date, origin: 'Estimée' } : null;
  });

  const today = isoDate(new Date());
  const currentEntry = [...truncatedTimeline].reverse().find(d => d.date <= today) || truncatedTimeline[truncatedTimeline.length - 1] || null;
  const currentStage = currentEntry ? stageForGdd(currentEntry.cumulative, stages) : stages[0];
  const nextStage = stages.find(stage => !stageDates[stage.id]) || null;
  const nextStageDate = nextStage ? truncatedTimeline.find(d => d.cumulative >= nextStage.gdd)?.date || null : null;
  const forecastEnd = truncatedTimeline[truncatedTimeline.length - 1]?.date || null;

  let notice = '';
  if (anchors.length === 1) {
    const obs = anchors[0].observation;
    notice = `Estimation recalée sur l’observation du ${formatDate(obs.date)} (${obs.percentage || 50} % · ${stageById(obs.stage).label}).`;
  } else if (anchors.length > 1) {
    notice = `Courbe recalée sur ${anchors.length} points observés. Les points observés restent fixes et les estimations intermédiaires sont recalculées.`;
  }

  return {
    parcel,
    model,
    stages,
    lastStage,
    baseTemp,
    start,
    observations,
    anchors,
    timeline: truncatedTimeline,
    stageDates,
    currentEntry,
    currentStage,
    nextStage,
    nextStageDate,
    forecastEnd,
    finalReachedDate,
    notice
  };
}

function renderAlerts(analysis) {
  const alerts = [];
  if (analysis.nextStage && analysis.nextStageDate) {
    const days = diffDays(isoDate(new Date()), analysis.nextStageDate);
    if (days >= 0 && days <= 5) alerts.push({ type: 'stage', text: `${analysis.nextStage.label} attendu autour du ${formatDate(analysis.nextStageDate)}.` });
  }
  if (!analysis.finalReachedDate) {
    analysis.timeline.filter(d => d.type === 'forecast').slice(0, 7).forEach(day => {
      if (day.min <= 0) alerts.push({ type: 'frost', text: `Risque de gel le ${formatDate(day.date)} : Tmin prévue ${round1(day.min)} °C.` });
    });
  }
  els.alertsSection.classList.toggle('hidden', alerts.length === 0);
  els.alertsList.innerHTML = alerts.map(a => `<div class="alert ${a.type === 'frost' ? 'frost' : ''}">${a.text}</div>`).join('');
}

function renderForecast(analysis) {
  const rows = analysis.timeline.filter(d => d.type === 'forecast');
  if (!rows.length || analysis.finalReachedDate && rows[0].date > analysis.finalReachedDate) {
    els.forecastTableWrap.classList.add('hidden');
    els.weatherStatus.textContent = analysis.finalReachedDate ? `Le dernier stade a été atteint le ${formatDate(analysis.finalReachedDate)}. Les prévisions phénologiques sont arrêtées.` : els.weatherStatus.textContent;
    return;
  }
  els.forecastBody.innerHTML = rows.map(day => {
    const stage = stageForGdd(day.cumulative, analysis.stages);
    return `<tr><td>${formatDate(day.date)}</td><td>${round1(day.min)} °C</td><td>${round1(day.max)} °C</td><td>${round1(day.gdd)}</td><td>${round1(day.cumulative)}</td><td>${stage.label}</td></tr>`;
  }).join('');
  els.forecastTableWrap.classList.remove('hidden');
}

function renderStageHistory(analysis) {
  if (!analysis) {
    els.stageHistoryWrap.classList.add('hidden');
    els.stageHistoryStatus.textContent = 'Aucune donnée chargée.';
    return;
  }
  els.stageHistoryBody.innerHTML = analysis.stages.map(stage => {
    const info = analysis.stageDates[stage.id];
    return `<tr><td>${stage.label}</td><td>${stage.bbch}</td><td>${info ? formatDate(info.date) : 'À venir'}</td><td>${info ? info.origin : '—'}</td></tr>`;
  }).join('');
  els.stageHistoryWrap.classList.remove('hidden');
  els.stageHistoryStatus.textContent = '';
  els.chartCurrentGdd.textContent = analysis.currentEntry ? `${round1(analysis.currentEntry.cumulative)} DJ` : '—';
  els.chartNextThreshold.textContent = analysis.nextStage ? `${analysis.nextStage.label} · ${analysis.nextStage.gdd} DJ` : 'Cycle terminé';
  els.chartForecastEnd.textContent = analysis.forecastEnd ? formatDate(analysis.forecastEnd) : '—';
  els.gddChartStatus.textContent = analysis.timeline.length ? '' : 'Aucune donnée chargée.';
}

function drawChart() {
  const canvas = els.gddChart;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(300, Math.round(rect.width || 900));
  const height = Math.max(260, Math.round(rect.height || 360));
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (!latestAnalysis || !latestAnalysis.timeline.length) {
    chartHoverState = null;
    hideChartTooltip();
    ctx.fillStyle = '#666';
    ctx.font = '14px sans-serif';
    ctx.fillText('Aucune donnée à afficher.', 20, 30);
    return;
  }

  const all = latestAnalysis.timeline;
  let data = all;
  if (phenoZoom.range) {
    data = all.filter(d => d.date >= phenoZoom.range.start && d.date <= phenoZoom.range.end);
    if (data.length < 2) { resetPhenoZoom(); data = all; }
  }
  const zoomed = Boolean(phenoZoom.range);
  if (phenoZoomButton) phenoZoomButton[zoomed ? 'show' : 'hide']();
  const margin = { top: 18, right: 18, bottom: 42, left: 52 };
  const chartW = width - margin.left - margin.right;
  const chartH = height - margin.top - margin.bottom;
  // Axe des degrés-jours gradué tous les 50 DJ (resserré sur la partie affichée quand on zoome).
  const GDD_STEP = 50;
  const values = data.map(d => d.cumulative);
  const minGdd = zoomed ? Math.max(0, Math.floor(Math.min(...values) / GDD_STEP) * GDD_STEP) : 0;
  const maxGdd = zoomed
    ? Math.max(minGdd + GDD_STEP, Math.ceil(Math.max(...values) * 1.02 / GDD_STEP) * GDD_STEP)
    : Math.max(GDD_STEP, Math.ceil(Math.max(latestAnalysis.lastStage.gdd, ...values) * 1.04 / GDD_STEP) * GDD_STEP);
  const startDate = new Date(data[0].date + 'T00:00:00');
  const endDate = new Date(data[data.length - 1].date + 'T00:00:00');
  const span = Math.max(1, endDate - startDate);
  const x = date => margin.left + ((new Date(date + 'T00:00:00') - startDate) / span) * chartW;
  const y = val => margin.top + chartH - ((val - minGdd) / (maxGdd - minGdd)) * chartH;

  // Graduations horizontales : un trait tous les 50 DJ, libellé tous les 50 DJ
  // (ou tous les 100 / 200 DJ si le graphique est trop petit pour tout écrire).
  const pxPerStep = chartH * GDD_STEP / (maxGdd - minGdd);
  const labelEvery = pxPerStep >= 15 ? 1 : pxPerStep >= 8 ? 2 : 4;
  ctx.lineWidth = 1;
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'right';
  for (let gv = minGdd, i = 0; gv <= maxGdd; gv += GDD_STEP, i++) {
    const yy = Math.round(y(gv)) + 0.5;
    ctx.strokeStyle = i % labelEvery === 0 ? '#e2e2e2' : '#f2f2f2';
    ctx.beginPath(); ctx.moveTo(margin.left, yy); ctx.lineTo(width - margin.right, yy); ctx.stroke();
    if (i % labelEvery === 0) {
      ctx.fillStyle = '#666';
      ctx.fillText(String(gv), margin.left - 8, yy + 4);
    }
  }
  ctx.textAlign = 'left';

  // Graduations des dates : pas choisi pour garder ~70 px entre deux dates.
  const dayCount = Math.max(1, diffDays(data[0].date, data[data.length - 1].date));
  const maxTicks = Math.max(2, Math.floor(chartW / 70));
  const dayStep = [1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 61, 91].find(step => dayCount / step <= maxTicks) || 122;
  const tickDates = [];
  for (let offset = 0; offset <= dayCount; offset += dayStep) tickDates.push(isoDate(addDays(new Date(data[0].date + 'T12:00:00'), offset)));
  const lastDate = data[data.length - 1].date;
  if (tickDates[tickDates.length - 1] !== lastDate) {
    const gap = x(lastDate) - x(tickDates[tickDates.length - 1]);
    if (gap < 58) tickDates.pop();
    tickDates.push(lastDate);
  }
  ctx.strokeStyle = '#f2f2f2';
  tickDates.forEach(date => {
    const xx = Math.round(x(date)) + 0.5;
    ctx.beginPath(); ctx.moveTo(xx, margin.top); ctx.lineTo(xx, height - margin.bottom); ctx.stroke();
  });

  latestAnalysis.stages.forEach(stage => {
    if (stage.gdd < minGdd || stage.gdd > maxGdd) return;
    const yy = y(stage.gdd);
    ctx.strokeStyle = 'rgba(227, 8, 77, 0.18)';
    ctx.beginPath(); ctx.moveTo(margin.left, yy); ctx.lineTo(width - margin.right, yy); ctx.stroke();
    ctx.fillStyle = '#B4063C';
    ctx.font = '11px sans-serif';
    ctx.fillText(stage.id, width - margin.right - 18, yy - 4);
  });

  const hist = data.filter(d => d.type === 'history');
  const forecast = data.filter(d => d.type === 'forecast');
  ctx.save();
  ctx.beginPath();
  ctx.rect(margin.left, margin.top - 2, chartW, chartH + 4);
  ctx.clip();
  drawLine(ctx, hist, x, y, '#E3084D', false);
  drawLine(ctx, forecast, x, y, '#978AA1', true, hist[hist.length - 1]);
  ctx.restore();

  ctx.fillStyle = '#666';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  tickDates.forEach(date => {
    const xx = Math.round(x(date)) + 0.5;
    ctx.beginPath(); ctx.moveTo(xx, height - margin.bottom); ctx.lineTo(xx, height - margin.bottom + 6); ctx.strokeStyle = '#bdbdbd'; ctx.stroke();
    ctx.fillText(shortDate(date), Math.min(width - margin.right - 16, Math.max(margin.left + 16, xx)), height - 12);
  });
  ctx.textAlign = 'left';
  ctx.strokeStyle = '#999';
  ctx.beginPath(); ctx.moveTo(margin.left, margin.top); ctx.lineTo(margin.left, height - margin.bottom); ctx.lineTo(width - margin.right, height - margin.bottom); ctx.stroke();

  // Points terrain dessinés en dernier pour rester visibles au-dessus des axes et de la courbe.
  latestAnalysis.observations.forEach(obs => {
    const point = data.find(d => d.date === obs.date);
    const target = observationTargetGdd(obs, latestAnalysis.stages);
    if (!point || target == null || target < minGdd || target > maxGdd) return;
    ctx.save();
    ctx.fillStyle = '#D31145';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = 'rgba(80, 0, 24, .22)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.arc(x(obs.date), y(target), 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  });

  if (phenoSelection) {
    ctx.save();
    ctx.fillStyle = 'rgba(197, 1, 26, .10)';
    ctx.strokeStyle = 'rgba(197, 1, 26, .55)';
    ctx.fillRect(phenoSelection.x0, margin.top, phenoSelection.x1 - phenoSelection.x0, chartH);
    ctx.strokeRect(phenoSelection.x0 + 0.5, margin.top + 0.5, phenoSelection.x1 - phenoSelection.x0 - 1, chartH - 1);
    ctx.restore();
  }

  chartHoverState = { data, x, y, width, height, margin, chartW, dayCount, analysis: latestAnalysis };
}

function drawLine(ctx, points, xFn, yFn, color, dashed, prepend) {
  const pts = prepend && points.length ? [prepend, ...points] : points;
  if (!pts || pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  if (dashed) ctx.setLineDash([7, 6]);
  ctx.beginPath();
  pts.forEach((p, i) => {
    const xx = xFn(p.date);
    const yy = yFn(p.cumulative);
    if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
  });
  ctx.stroke();
  ctx.restore();
}


function handleChartPointer(event) {
  if (!chartHoverState || !chartHoverState.data.length) return;
  const canvasRect = els.gddChart.getBoundingClientRect();
  const wrapRect = els.chartWrap.getBoundingClientRect();
  const pointerX = event.clientX - canvasRect.left;
  let nearest = chartHoverState.data[0];
  let best = Infinity;
  chartHoverState.data.forEach(day => {
    const dist = Math.abs(chartHoverState.x(day.date) - pointerX);
    if (dist < best) { best = dist; nearest = day; }
  });
  const stage = stageForGdd(nearest.cumulative, chartHoverState.analysis.stages);
  const observedToday = chartHoverState.analysis.observations.filter(o => o.date === nearest.date);
  const observedText = observedToday.length
    ? `<br>${observedToday.map(o => `Observation : ${o.percentage || 50} % · ${stageById(o.stage)?.label || o.stage}`).join('<br>')}`
    : '';
  els.chartTooltip.innerHTML = `<strong>${formatDate(nearest.date)}</strong>${round1(nearest.cumulative)} DJ · ${stage.label}${observedText}`;
  const xInWrap = (canvasRect.left - wrapRect.left) + chartHoverState.x(nearest.date);
  const yInWrap = (canvasRect.top - wrapRect.top) + chartHoverState.y(nearest.cumulative);
  els.chartTooltip.style.left = `${Math.max(85, Math.min(wrapRect.width - 85, xInWrap))}px`;
  els.chartTooltip.style.top = `${Math.max(70, yInWrap)}px`;
  els.chartTooltip.classList.remove('hidden');
}

function hideChartTooltip() {
  if (els.chartTooltip) els.chartTooltip.classList.add('hidden');
}

function switchTab(tab) {
  const dash = tab === 'dashboard';
  els.dashboardView.classList.toggle('hidden', !dash);
  els.historyView.classList.toggle('hidden', dash);
  els.dashboardTabBtn.classList.toggle('active', dash);
  els.historyTabBtn.classList.toggle('active', !dash);
  els.dashboardTabBtn.setAttribute('aria-selected', String(dash));
  els.historyTabBtn.setAttribute('aria-selected', String(!dash));
  if (!dash) setTimeout(drawChart, 50);
}

function weatherCacheKey(parcel) {
  const loc = normalizeLocation(parcel?.weatherLocation || DEFAULT_LOCATION);
  const start = getThermalStartDate(seasonParcel(parcel)) || `${seasonYear()}${FALLBACK_START}`;
  return `${loc.latitude.toFixed(4)}_${loc.longitude.toFixed(4)}_${start}`;
}

function loadWeatherCacheStore() {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function loadCachedWeather() {
  const p = activeParcel();
  if (!p) return;
  try {
    const store = loadWeatherCacheStore();
    const entry = store[weatherCacheKey(p)];
    if (entry?.data) {
      activeWeather = entry.data;
      return;
    }
    activeWeather = null;
  } catch (e) {
    console.error(e);
    activeWeather = null;
  }
}

function getCachedWeatherStamp(parcel) {
  const store = loadWeatherCacheStore();
  return store[weatherCacheKey(parcel)]?.updated || '';
}

function saveWeatherCache(data, parcel, updated) {
  const store = loadWeatherCacheStore();
  store[weatherCacheKey(parcel)] = { data, updated };
  localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(store));
}

function exportStageTable() {
  const parcel = activeParcel();
  if (!parcel) return toast('Aucune parcelle active.');
  if (!latestAnalysis) return toast('Aucune donnée phénologique à exporter.');

  const observations = seasonParcel(parcel).observations || [];
  const rows = [];
  latestAnalysis.stages.forEach(stage => {
    [25, 50, 75].forEach(percentage => {
      const observed = observations.find(o => o.stage === stage.id && Number(o.percentage || 50) === percentage);
      const target = observationTargetGdd({ stage: stage.id, percentage }, latestAnalysis.stages);
      const estimated = target == null ? null : latestAnalysis.timeline.find(day => day.cumulative >= target);
      const date = observed?.date || estimated?.date || '';
      const origin = observed ? 'Observée' : (date ? 'Estimée' : '');
      rows.push({ percentage, stage, date, origin });
    });
  });

  const variety = parcel.variety === 'other'
    ? (parcel.customVarietyName || 'Autre variété')
    : (VARIETIES.find(v => v.id === parcel.variety)?.label || parcel.variety);
  const header = ['Exploitation','Parcelle','Variété','Pourcentage de bourgeons atteints','Stade','BBCH','Date','Origine'];
  const csvRows = [header, ...rows.map(row => [
    parcel.exploitation || '',
    parcel.name || '',
    variety,
    `${row.percentage} %`,
    row.stage.label,
    row.stage.bbch,
    row.date ? formatDate(row.date) : '',
    row.origin
  ])];
  const csv = csvRows.map(row => row.map(csvEscape).join(';')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeParcel = (parcel.name || 'parcelle').replace(/[^a-z0-9_-]+/gi, '_');
  link.href = url;
  link.download = `SAM_Phenologie_${safeParcel}_stades.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function csvEscape(value) {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

function canEdit() {
  return supabaseConfigured && isAdmin;
}

async function initSupabase() {
  supabaseClient = ctx.supabase;
  supabaseConfigured = Boolean(supabaseClient);
  isAdmin = supabaseConfigured && ctx.isAdmin;
  setEditMode();
}

function setEditMode() {
  const editable = canEdit();
  els.main.classList.toggle('readonly-mode', !editable);
  root.querySelectorAll('[data-editable]').forEach(el => { el.disabled = !editable; });
  const model = getModelForVariety(els.variety?.value || activeParcel()?.variety || 'other');
  if (els.baseTemp) els.baseTemp.disabled = !editable || model.fixedBase;
  if (els.editStatus) {
    els.editStatus.classList.toggle('hidden', editable && !supabaseConfigured);
    els.editStatus.textContent = editable ? 'Édition' : 'Lecture seule';
  }
  updateSyncBadge();

  if (els.newParcelBtn) els.newParcelBtn.classList.toggle('hidden', !editable);
  if (els.configurationBtn) els.configurationBtn.classList.toggle('hidden', !editable);
  quickObsBtn?.classList.toggle('hidden', !editable);

  if (supabaseConfigured && !isAdmin) {
    els.dashboardTabBtn.classList.add('hidden');
    switchTab('history');
  } else {
    els.dashboardTabBtn.classList.remove('hidden');
  }

  if (els.authStatus) {
    const message = supabaseConfigured ? '' : 'Connexion indisponible';
    els.authStatus.textContent = message;
    els.authStatus.classList.toggle('hidden', !message);
  }
  renderObservations();
}

async function loadRemoteData() {
  if (!supabaseClient) {
    loadRemoteCache();
    mergePendingIntoState();
    updateSyncBadge();
    return;
  }
  // Lecture par pages de 1 000 lignes : Supabase ne renvoie jamais plus de 1 000 lignes
  // par requête (plusieurs saisons d'observations dépassent largement ce nombre).
  const [{ data: parcels, error: parcelError }, { data: observations, error: obsError }] = await Promise.all([
    fetchAllRows(() => supabaseClient.from('pheno_parcels').select('*').order('exploitation').order('name').order('id')),
    fetchAllRows(() => supabaseClient.from('pheno_observations').select('*').order('obs_date').order('id'))
  ]);
  if (parcelError || obsError) {
    console.error(parcelError || obsError);
    const restored = loadRemoteCache();
    mergePendingIntoState();
    updateSyncBadge();
    if (!restored && navigator.onLine) {
      state = { parcels: [], activeParcelId: null };
      activeWeather = null;
      latestAnalysis = null;
      toast('Base Supabase inaccessible : exécutez supabase/schema.sql dans Supabase.', 6000);
    }
    return;
  }
  const obsByParcel = new Map();
  (observations || []).forEach(o => {
    if (!obsByParcel.has(o.parcel_id)) obsByParcel.set(o.parcel_id, []);
    obsByParcel.get(o.parcel_id).push({ id: o.id, date: o.obs_date, stage: o.stage, percentage: Number(o.bud_percentage || 50) });
  });
  const previousId = state.activeParcelId;
  state.parcels = (parcels || []).map(row => ({
    id: row.id,
    exploitation: row.exploitation,
    name: row.name,
    variety: row.variety === 'opale' ? 'opal' : row.variety,
    customVarietyName: row.custom_variety_name || '',
    baseTemp: Number(row.base_temp ?? DEFAULT_BASE_TEMP),
    weatherLocation: normalizeLocation({
      name: row.weather_location_name,
      admin1: row.weather_admin1,
      country: row.weather_country,
      latitude: row.latitude,
      longitude: row.longitude,
      elevation: row.elevation,
      timezone: row.timezone
    }),
    observations: obsByParcel.get(row.id) || []
  }));
  state.activeParcelId = state.parcels.some(p => p.id === previousId) ? previousId : (state.parcels[0]?.id || null);
  if (!state.parcels.length) {
    activeWeather = null;
    latestAnalysis = null;
  }
  normalizeState();
  saveRemoteCache();
  mergePendingIntoState();
  updateSyncBadge();
}

function parcelRow(parcel) {
  const loc = normalizeLocation(parcel.weatherLocation || DEFAULT_LOCATION);
  return {
    id: parcel.id,
    exploitation: parcel.exploitation,
    name: parcel.name,
    variety: parcel.variety,
    custom_variety_name: parcel.variety === 'other' ? (parcel.customVarietyName || null) : null,
    stage_c_date: getReachedStageCDate(parcel) || null,
    base_temp: parcel.baseTemp,
    weather_location_name: loc.name,
    weather_admin1: loc.admin1 || null,
    weather_country: loc.country || 'France',
    latitude: loc.latitude,
    longitude: loc.longitude,
    elevation: loc.elevation,
    timezone: loc.timezone || 'Europe/Paris',
    updated_at: new Date().toISOString()
  };
}

async function syncParcelToSupabase(parcel) {
  if (!supabaseClient || !isAdmin) return false;
  const { error } = await supabaseClient.from('pheno_parcels').upsert(parcelRow(parcel), { onConflict: 'id' });
  if (error) {
    console.error(error);
    toast(`Sauvegarde impossible : ${error.message}`);
    return false;
  }
  return true;
}

async function syncObservationToSupabase(parcelId, observation, options = {}) {
  if (!supabaseClient || !isAdmin) return false;
  const { error } = await supabaseClient.from('pheno_observations').upsert({
    parcel_id: parcelId,
    obs_date: observation.date,
    stage: observation.stage,
    bud_percentage: Number(observation.percentage || 50),
    updated_at: new Date().toISOString()
  }, { onConflict: 'parcel_id,obs_date,stage,bud_percentage' });
  if (error) {
    console.error(error);
    if (options.queueOnNetworkError && isLikelyNetworkError(error)) {
      queueOfflineObservation(parcelId, observation);
      mergePendingIntoState();
      loadParcelIntoForm();
      updateSyncBadge();
      toast('Réseau indisponible : observation conservée sur le téléphone.');
      return false;
    }
    toast(`Observation non enregistrée : ${error.message}`);
    return false;
  }
  return true;
}


function initOfflineSync() {
  ctx.scope.on(window, 'online', async () => {
    updateSyncBadge();
    await syncPendingObservations();
    if (state.parcels.length) {
      loadCachedWeather();
      refreshWeather(false);
    }
  });
  ctx.scope.on(window, 'offline', () => {
    updateSyncBadge();
    toast('Hors connexion : les nouveaux relevés seront conservés sur ce téléphone.');
  });
  updateSyncBadge();
}

function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('File hors connexion illisible', error);
    return [];
  }
}

function saveOfflineQueue(queue) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch (error) {
    console.error('Impossible de sauvegarder le relevé hors connexion', error);
  }
}

function queueOfflineObservation(parcelId, observation) {
  const queue = getOfflineQueue();
  const existing = queue.find(item =>
    item.parcelId === parcelId &&
    item.date === observation.date &&
    item.stage === observation.stage &&
    Number(item.percentage || 50) === Number(observation.percentage || 50)
  );
  if (existing) return existing;
  const item = {
    localId: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    parcelId,
    date: observation.date,
    stage: observation.stage,
    percentage: Number(observation.percentage || 50),
    createdAt: new Date().toISOString()
  };
  queue.push(item);
  saveOfflineQueue(queue);
  return item;
}

function removePendingObservation(localId) {
  saveOfflineQueue(getOfflineQueue().filter(item => item.localId !== localId));
}

function mergePendingIntoState() {
  const queue = getOfflineQueue();
  state.parcels.forEach(parcel => {
    parcel.observations = (parcel.observations || []).filter(obs => !obs.pending);
    queue.filter(item => item.parcelId === parcel.id).forEach(item => {
      const duplicate = parcel.observations.some(obs =>
        obs.date === item.date &&
        obs.stage === item.stage &&
        Number(obs.percentage || 50) === Number(item.percentage || 50)
      );
      if (!duplicate) {
        parcel.observations.push({
          id: item.localId,
          date: item.date,
          stage: item.stage,
          percentage: Number(item.percentage || 50),
          pending: true
        });
      }
    });
  });
}

function saveRemoteCache() {
  try {
    const clean = {
      savedAt: new Date().toISOString(),
      activeParcelId: state.activeParcelId,
      parcels: state.parcels.map(parcel => ({
        ...parcel,
        observations: (parcel.observations || []).filter(obs => !obs.pending)
      }))
    };
    localStorage.setItem(REMOTE_CACHE_KEY, JSON.stringify(clean));
  } catch (error) {
    console.warn('Cache des parcelles impossible', error);
  }
}

function loadRemoteCache() {
  try {
    const raw = localStorage.getItem(REMOTE_CACHE_KEY);
    if (!raw) return false;
    const cached = JSON.parse(raw);
    if (!cached || !Array.isArray(cached.parcels)) return false;
    state = {
      parcels: cached.parcels,
      activeParcelId: cached.activeParcelId || cached.parcels[0]?.id || null
    };
    normalizeState();
    return true;
  } catch (error) {
    console.warn('Cache des parcelles illisible', error);
    return false;
  }
}

async function syncPendingObservations() {
  if (isSyncingPending || !navigator.onLine || !supabaseClient || !isAdmin) {
    updateSyncBadge();
    return;
  }
  let queue = getOfflineQueue();
  if (!queue.length) {
    updateSyncBadge();
    return;
  }

  isSyncingPending = true;
  updateSyncBadge();
  let synced = 0;
  const remaining = [];

  for (const item of queue) {
    const { error } = await supabaseClient.from('pheno_observations').upsert({
      parcel_id: item.parcelId,
      obs_date: item.date,
      stage: item.stage,
      bud_percentage: Number(item.percentage || 50),
      updated_at: new Date().toISOString()
    }, { onConflict: 'parcel_id,obs_date,stage,bud_percentage' });

    if (error) {
      console.error('Synchronisation différée impossible', error);
      remaining.push(item);
      if (isLikelyNetworkError(error)) {
        const currentIndex = queue.indexOf(item);
        remaining.push(...queue.slice(currentIndex + 1));
        break;
      }
    } else {
      synced += 1;
    }
  }

  saveOfflineQueue(dedupeQueue(remaining));
  isSyncingPending = false;

  if (synced > 0) {
    await loadRemoteData();
    renderExploitationSelect();
    renderParcelSelect();
    loadParcelIntoForm();
    if (state.parcels.length) {
      loadCachedWeather();
      await refreshWeather(false);
    }
    toast(`${synced} relevé${synced > 1 ? 's' : ''} synchronisé${synced > 1 ? 's' : ''}.`);
  } else {
    mergePendingIntoState();
    renderObservations();
  }
  updateSyncBadge();
}

function dedupeQueue(queue) {
  const seen = new Set();
  return queue.filter(item => {
    const key = `${item.parcelId}|${item.date}|${item.stage}|${Number(item.percentage || 50)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function updateSyncBadge() {
  if (!els.dataModeBadge) return;
  const pendingCount = getOfflineQueue().length;
  if (!navigator.onLine) {
    els.dataModeBadge.textContent = pendingCount
      ? `Hors connexion · ${pendingCount} à synchroniser`
      : 'Hors connexion';
    els.dataModeBadge.classList.remove('hidden');
    els.dataModeBadge.classList.add('offline-badge');
    return;
  }
  if (isSyncingPending) {
    els.dataModeBadge.textContent = 'Synchronisation…';
    els.dataModeBadge.classList.remove('hidden');
    els.dataModeBadge.classList.add('offline-badge');
    return;
  }
  if (pendingCount) {
    els.dataModeBadge.textContent = `${pendingCount} à synchroniser`;
    els.dataModeBadge.classList.remove('hidden');
    els.dataModeBadge.classList.add('offline-badge');
    return;
  }
  els.dataModeBadge.classList.add('hidden');
  els.dataModeBadge.classList.remove('offline-badge');
}

function isLikelyNetworkError(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return !navigator.onLine ||
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('fetch') ||
    message.includes('timeout');
}

function getModelForVariety(varietyId) {
  const variety = VARIETIES.find(v => v.id === varietyId);
  return MODEL_CONFIG[variety?.model] || MODEL_CONFIG.generic;
}

function stagesForModel(model) {
  return STAGE_META.map(stage => ({ ...stage, gdd: Number(model.thresholds[stage.id]) }));
}

function stageById(id) { return STAGE_META.find(stage => stage.id === id); }
function stageForGdd(gdd, stages) {
  const stageList = stages || stagesForModel(MODEL_CONFIG.generic);
  let current = stageList[0];
  for (const stage of stageList) if (gdd >= stage.gdd) current = stage;
  return current;
}
function computeGdd(min, max, base) { return Math.max(0, (((Number(min) || 0) + (Number(max) || 0)) / 2) - base); }
function formatDate(dateStr) { return new Date(dateStr + 'T00:00:00').toLocaleDateString('fr-FR'); }
function shortDate(dateStr) { return new Date(dateStr + 'T00:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }); }
function isoDate(date) { return date.toISOString().slice(0, 10); }
function addDays(date, n) { const d = new Date(date); d.setDate(d.getDate() + n); return d; }
function diffDays(date1, date2) { return Math.round((new Date(date2 + 'T00:00:00') - new Date(date1 + 'T00:00:00')) / 86400000); }
function round1(n) { return (Math.round((Number(n) + Number.EPSILON) * 10) / 10).toFixed(1); }
function clampNumber(value, min, max, fallback) { return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback; }
function uid() { return 'p_' + Math.random().toString(36).slice(2, 10); }
function escapeHtml(str) { return String(str).replace(/[&<>'"]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' }[c])); }
function toast(message, duration = 2600) {
  ctx.ui.toast(message, duration);
}


  // ------------------------------------------------------------------
  // Intégration SAM Outils
  // ------------------------------------------------------------------
  function seasonYear() {
    return Number((ctx.period.get()?.end || todayISO()).slice(0, 4));
  }

  function seasonParcel(parcel) {
    if (!parcel) return parcel;
    const year = String(seasonYear());
    return { ...parcel, observations: (parcel.observations || []).filter(o => String(o.date || '').startsWith(year)) };
  }

  function defaultNewParcelLocation() {
    const place = ctx.location.get();
    if (!place) return { ...DEFAULT_LOCATION };
    return normalizeLocation({
      name: place.name,
      admin1: place.admin1,
      country: place.country || 'France',
      latitude: place.latitude,
      longitude: place.longitude,
      elevation: place.elevation ?? DEFAULT_LOCATION.elevation,
      timezone: place.timezone || 'Europe/Paris'
    });
  }

  function applyFilters() {
    ctx.filters({
      location: isAdmin,
      locationLabel: 'Lieu par défaut des nouvelles parcelles',
      period: true
    });
  }

  const currentYear = Number(todayISO().slice(0, 4));
  ctx.period.configure({
    presets: [0, 1, 2, 3].map(offset => {
      const year = currentYear - offset;
      return {
        id: `season${offset}`,
        label: offset === 0 ? `Saison ${year} (en cours)` : `Saison ${year}`,
        detail: offset === 0 ? 'jusqu’à J+15' : '',
        resolve: today => ({ start: `${year}-01-01`, end: offset === 0 ? addDaysISO(today, 15) : `${year}-12-31` })
      };
    }),
    defaultPreset: 'season0',
    custom: false,
    max: () => addDaysISO(todayISO(), 16),
    hint: 'La saison choisie détermine les observations et la météo utilisées pour le calcul.'
  });

  ctx.period.onChange(async () => {
    renderObservations();
    updateActiveSummary();
    loadCachedWeather();
    renderPhenology();
    await refreshWeather(false);
  });

  ctx.onAuthChange(async () => {
    const wasAdmin = isAdmin;
    isAdmin = supabaseConfigured && ctx.isAdmin;
    applyFilters();
    setEditMode();
    if (isAdmin && !wasAdmin) {
      await loadRemoteData();
      renderExploitationSelect();
      renderParcelSelect();
      loadParcelIntoForm();
      loadCachedWeather();
      switchTab('dashboard');
      refreshWeather(false);
      syncPendingObservations();
    } else if (!isAdmin && wasAdmin) {
      els.configPanel.classList.add('hidden');
      switchTab('history');
    }
  });

  await init();
  applyFilters();
  if (isAdmin) switchTab('dashboard');
  return { unmount() {} };
}
