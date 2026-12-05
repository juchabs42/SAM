// SAM Modèles maladies — tavelure : contaminations calculées depuis le biofix (table de Mills révisée),
// d'après les mesures d'une station (capteur d'humectation) ou les données Open-Meteo d'un lieu,
// avec les prévisions à 7 jours. Prochain modèle prévu : Colletotrichum.
// Biofix (stade 7 des périthèces) et fin de saison : saisis dans Suivi SudExpé > Tavelure.
import { todayISO, addDaysISO, storage, loadCss } from '../core/util.js';
import { places, searchPlaces, locateMe, placeLabel } from '../core/places.js';

const COLORS = { rain: '#3b8ad9' };
const formatDate = value => (value ? new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR') : '');
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="contamPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Tavelure · table de Mills</p><h3>Contaminations depuis le biofix et prévisions à 7 jours</h3></div>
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
</div>`;

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  // Même mise en forme que l'outil Tavelure (panneaux, graphique)
  root.classList.add('tool-tavelure');
  loadCss(`css/tools/tavelure.css${new URL(import.meta.url).search}`).catch(() => {});
  ctx.filters?.({ location: false, period: false });
  const byId = id => root.querySelector(`#${id}`);
  const supabaseClient = ctx.supabase;
  let stageDates = new Map();
  let monitoring = { suivi_termine: false, date_fin: null };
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


  if (!supabaseClient) {
    byId('contamVide').textContent = 'Connexion à la base indisponible.';
    byId('contamVide').classList.remove('hidden');
    return { unmount() {} };
  }
  const [stades, parametres] = await Promise.all([
    supabaseClient.from('tavelure_peritheces').select('stade,date_obs'),
    supabaseClient.from('tavelure_parametres').select('suivi_termine,date_fin').eq('id', 1).maybeSingle()
  ]);
  if (ctx.scope.disposed) return { unmount() {} };
  (stades.data || []).forEach(row => { if (row.date_obs) stageDates.set(Number(row.stade), row.date_obs); });
  if (parametres.data) monitoring = { suivi_termine: Boolean(parametres.data.suivi_termine), date_fin: parametres.data.date_fin };
  await initContam();
  return { unmount() { contamChart?.destroy(); } };
}
