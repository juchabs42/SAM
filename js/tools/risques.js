// SAM Modèles maladies et ravageurs — carte des risques : chaque station SAM colorée selon le risque
// le plus fort prévu sur 7 jours (tavelure : table de Mills ; Colletotrichum : somme des valeurs de
// sévérité sur 3 jours), calculé avec les prévisions Open-Meteo de la commune de la station,
// comme dans les onglets Tavelure et Colletotrichum. Hors saison, stations en gris ; les administrateurs
// peuvent afficher le calcul quand même (aperçu).
import { todayISO, addDaysISO, storage, loadCss } from '../core/util.js';
import { htmlInfo, TEINTES } from './maladies-vue.js';
import { HUMECT_SEUIL, meteoPrevisionLieux, stationsProposees, lieuStation, jourParis } from './meteo-modeles.js';
import { episodesMills } from './maladies.js';
import { periodes as periodesColleto, joursAlerte } from './colletotrichum.js';

const IGN = layer => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&FORMAT=${layer.startsWith('ORTHO') ? 'image/jpeg' : 'image/png'}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const jourLong = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

// Niveaux affichés, du plus fort au plus faible
const MODELES = {
  tavelure: {
    bouton: 'Tavelure',
    outil: 'maladies', cleSource: 'tavelure.contamSource',
    niveaux: [
      { cle: 'grave', label: 'Contamination grave', teinte: 'fort' },
      { cle: 'moyenne', label: 'Contamination moyenne', teinte: 'moyen' },
      { cle: 'legere', label: 'Contamination légère', teinte: 'faible' },
      { cle: 'aucune', label: 'Pas de contamination prévue', teinte: 'ok' }
    ]
  },
  colletotrichum: {
    bouton: 'Colletotrichum',
    outil: 'colletotrichum', cleSource: 'maladies.colSource',
    niveaux: [
      { cle: 'critique', label: 'Période critique', teinte: 'fort' },
      { cle: 'vigilance', label: 'Vigilance', teinte: 'moyen' },
      { cle: 'aucun', label: 'Pas de risque prévu', teinte: 'ok' }
    ]
  }
};
const HORS = { cle: 'hors', label: 'Hors saison', teinte: 'aucun' };
let modeleChoisi = null;

const TEMPLATE = `
<div class="tool-main">
  <section class="panel" id="risPanel">
    <div class="panel-header">
      <div><p class="panel-kicker">Stations SAM · 7 prochains jours</p><h3>Carte des risques</h3></div>
    </div>
    <div class="ris-barre">
      <div class="mal-choix" role="tablist" aria-label="Modèle">
        <button type="button" role="tab" data-modele="tavelure">Tavelure</button>
        <button type="button" role="tab" data-modele="colletotrichum">Colletotrichum</button>
      </div>
      <label class="ris-apercu hidden" id="risApercuWrap"><input type="checkbox" id="risApercu"> Aperçu hors saison (administrateurs)</label>
    </div>
    <p class="ris-note hidden" id="risNote"></p>
    <div class="ris-carte" id="risCarte" aria-label="Carte des stations colorées selon le risque prévu"></div>
    <div class="mal-legende ris-legende" id="risLegende"></div>
    <div class="ris-liste" id="risListe"></div>
    <div id="risInfo"></div>
  </section>
</div>`;

export async function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.classList.add('tool-tavelure');
  loadCss(`css/tools/tavelure.css${new URL(import.meta.url).search}`).catch(() => {});
  loadCss(`css/tools/maladies-vue.css${new URL(import.meta.url).search}`).catch(() => {});
  ctx.filters?.({ location: false, period: false });
  const byId = id => root.querySelector(`#${id}`);
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  let modele = modeleChoisi || (todayISO().slice(5) >= '05-01' && todayISO().slice(5) <= '10-31' ? 'colletotrichum' : 'tavelure');
  let map = null;
  let couche = null;
  let stations = [];
  let lieux = [];          // communes distinctes
  let lieuDe = new Map();  // id station → indice de la commune
  let previsions = null;   // heures prévues par commune
  let erreur = null;
  let tavelure = { biofix: null, termine: false, dateFin: null };

  if (ctx.isAdmin) byId('risApercuWrap').classList.remove('hidden');

  function majChoix() {
    root.querySelectorAll('.mal-choix button').forEach(b => {
      const on = b.dataset.modele === modele;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  // Saison du modèle : { ok, texte }
  function saison() {
    const auj = todayISO();
    if (modele === 'tavelure') {
      const fini = tavelure.termine && tavelure.dateFin && tavelure.dateFin < auj;
      if (!tavelure.biofix || tavelure.biofix > auj) return { ok: false, texte: 'Hors saison : la tavelure se suit du biofix (stade 7 des périthèces, saisi par SudExpé) à la fin des contaminations primaires.' };
      if (fini) return { ok: false, texte: `Hors saison : le suivi de la tavelure s’est terminé le ${new Date(`${tavelure.dateFin}T12:00:00`).toLocaleDateString('fr-FR')}.` };
      return { ok: true };
    }
    const md = auj.slice(5);
    return md >= '05-01' && md <= '10-31' ? { ok: true } : { ok: false, texte: 'Hors saison : le Colletotrichum se suit du 1er mai au 31 octobre.' };
  }

  // Risque le plus fort sur aujourd'hui et les 7 prochains jours, pour une commune
  function risque(heures) {
    const def = MODELES[modele];
    const auj = todayISO();
    if (modele === 'tavelure') {
      const debutMs = heures.length ? heures[0].ms : Date.now();
      const eps = episodesMills(heures, debutMs).filter(e => e.prevision);
      const rang = c => def.niveaux.findIndex(n => n.cle === c);
      const pire = eps.reduce((m, e) => (!m || rang(e.gravite) < rang(m.gravite) || (rang(e.gravite) === rang(m.gravite) && e.debut < m.debut) ? e : m), null);
      if (!pire || pire.gravite === 'aucune') return { niveau: def.niveaux[def.niveaux.length - 1] };
      return { niveau: def.niveaux.find(n => n.cle === pire.gravite), jour: jourParis(new Date(pire.debut).getTime()), detail: `Feuillage mouillé ${pire.heures_humides} h à ${pire.t_moy == null ? '—' : `${String(pire.t_moy).replace('.', ',')} °C`}` };
    }
    // Colletotrichum : heure humide = pluie ou probabilité d'humectation Open-Meteo ≥ 50 %
    const debutMs = heures.length ? heures[0].ms : Date.now();
    const liste = periodesColleto(heures.map(h => ({ ...h, humide: h.pluie > 0 || (h.lwp != null && h.lwp >= HUMECT_SEUIL) })), debutMs);
    const jours = joursAlerte(liste, auj, addDaysISO(auj, 7));
    const rang = c => def.niveaux.findIndex(n => n.cle === c);
    const pire = jours.reduce((m, j) => (!m || rang(j.niveau) < rang(m.niveau) ? j : m), null);
    if (!pire || pire.niveau === 'aucun') return { niveau: def.niveaux[def.niveaux.length - 1] };
    return { niveau: def.niveaux.find(n => n.cle === pire.niveau), jour: pire.jour, detail: `Somme des 3 derniers jours : ${String(pire.svds).replace('.', ',')}` };
  }

  function resultats() {
    const s = saison();
    const apercu = !s.ok && byId('risApercu').checked;
    return stations.map(st => {
      const i = lieuDe.get(st.id);
      const lieu = i == null ? null : lieux[i];
      if (!s.ok && !apercu) return { st, lieu, niveau: HORS };
      if (!previsions || i == null || !previsions[i]) return { st, lieu, niveau: { cle: 'inconnu', label: 'Prévisions indisponibles', teinte: 'aucun' } };
      return { st, lieu, ...risque(previsions[i]) };
    });
  }

  function ouvrir(st) {
    const def = MODELES[modele];
    storage.set(def.cleSource, `st:${st.id}`);
    ctx.navigate(def.outil);
  }

  function infobulle(r, action) {
    const c = TEINTES[r.niveau.teinte];
    return `<div class="ris-tip">
      <strong>${escapeHtml(r.st.nom)}</strong>
      <span class="ris-tip-sub">${escapeHtml(r.lieu ? `Prévisions de ${r.lieu.name}` : r.st.commune || '')}</span>
      <span class="ris-tip-niveau" style="--c:${c.plein};--f:${c.doux};--t:${c.texte}">${escapeHtml(r.niveau.label)}${r.jour ? ` · ${escapeHtml(jourLong(r.jour))}` : ''}</span>
      ${r.detail ? `<span class="ris-tip-detail">${escapeHtml(r.detail)}</span>` : ''}
      ${action}
    </div>`;
  }

  function dessiner() {
    const s = saison();
    const apercu = !s.ok && byId('risApercu').checked;
    const def = MODELES[modele];
    const note = byId('risNote');
    note.textContent = erreur ? `Prévisions indisponibles : ${erreur}` : !s.ok ? `${s.texte}${apercu ? ' Aperçu du calcul météo, pour les administrateurs.' : ''}` : '';
    note.classList.toggle('hidden', !note.textContent);
    note.classList.toggle('is-apercu', apercu);
    const res = resultats();
    const ordre = [...def.niveaux.map(n => n.cle), 'hors', 'inconnu'];
    res.sort((a, b) => ordre.indexOf(a.niveau.cle) - ordre.indexOf(b.niveau.cle) || String(a.jour || '').localeCompare(String(b.jour || '')) || a.st.nom.localeCompare(b.st.nom));

    // Légende (niveaux présents, avec leur nombre de stations)
    const compte = new Map();
    res.forEach(r => compte.set(r.niveau.cle, (compte.get(r.niveau.cle) || 0) + 1));
    const affiches = (s.ok || apercu ? def.niveaux : [HORS]);
    byId('risLegende').innerHTML = affiches.map(n => `<span><i style="background:${TEINTES[n.teinte].plein}"></i>${escapeHtml(n.label)} <b>${compte.get(n.cle) || 0}</b></span>`).join('');

    // Liste des stations
    byId('risListe').innerHTML = `<table class="ris-table"><thead><tr><th>Station</th><th>Risque prévu</th><th>Quand</th></tr></thead><tbody>${res.map(r => {
      const c = TEINTES[r.niveau.teinte];
      return `<tr><td><button type="button" class="ris-lien" data-st="${escapeHtml(r.st.id)}">${escapeHtml(r.st.nom)}</button></td>
        <td><span class="ris-badge" style="--c:${c.plein};--f:${c.doux};--t:${c.texte}">${escapeHtml(r.niveau.label)}</span></td>
        <td>${r.jour ? escapeHtml(jourLong(r.jour)) : '—'}</td></tr>`;
    }).join('')}</tbody></table>`;
    byId('risListe').querySelectorAll('.ris-lien').forEach(b => b.addEventListener('click', () => { const st = stations.find(x => x.id === b.dataset.st); if (st) ouvrir(st); }));

    // Carte
    if (map && couche) {
      const L = window.L;
      couche.clearLayers();
      [...res].reverse().forEach(r => {
        if (!Number.isFinite(r.st.latitude) || !Number.isFinite(r.st.longitude)) return;
        const c = TEINTES[r.niveau.teinte];
        const marker = L.marker([r.st.latitude, r.st.longitude], {
          icon: L.divIcon({ className: 'ris-marker', html: `<span class="ris-dot" style="--c:${c.plein}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -11] }),
          keyboard: true, riseOnHover: true
        });
        if (canHover) {
          marker.bindTooltip(infobulle(r, `<span class="ris-tip-cta">Cliquer pour ouvrir l’onglet ${escapeHtml(def.bouton)} →</span>`), { direction: 'top', offset: [0, -12], opacity: 1, className: 'ris-tooltip' });
          marker.on('click', () => ouvrir(r.st));
        } else {
          marker.bindPopup(infobulle(r, `<button type="button" class="ris-ouvrir" data-st="${escapeHtml(r.st.id)}">Ouvrir l’onglet ${escapeHtml(def.bouton)}</button>`), { className: 'ris-popup', maxWidth: 280 });
        }
        marker.on('add', () => marker.getElement()?.setAttribute('aria-label', `${r.st.nom} : ${r.niveau.label}${r.jour ? `, ${jourLong(r.jour)}` : ''}`));
        marker.addTo(couche);
      });
    }

    byId('risInfo').innerHTML = htmlInfo('Comment lire cette carte ?', [
      { titre: 'Couleur', texte: modele === 'tavelure'
        ? 'Chaque station prend la couleur de la contamination de tavelure la plus grave prévue sur 7 jours (table de Mills) : rouge, grave ; orange, moyenne ; jaune, légère ; vert, aucune.'
        : 'Chaque station prend la couleur du niveau de risque Colletotrichum le plus fort prévu sur 7 jours : rouge, période critique ; orange, vigilance ; vert, pas de risque.' },
      { titre: 'Données', texte: 'Prévisions Open-Meteo de la commune de chaque station, comme dans les onglets Tavelure et Colletotrichum ; les stations d’une même commune ont donc la même couleur. Les mesures passées des stations et le détail se lisent dans ces onglets.' },
      { titre: 'Sources', texte: modele === 'tavelure'
        ? 'Table de Mills révisée (MacHardy et Gadoury, Phytopathology, 1989 ; Stensvand et al., 1997), comme dans l’onglet Tavelure : durée d’humectation nécessaire selon la température moyenne, à partir de 0,2 mm de pluie. Prévisions : Open-Meteo.'
        : 'Valeurs de sévérité journalières (Katsurayama et Boneti, Epagri, 2006), additionnées sur 3 jours, comme dans l’onglet Colletotrichum. Prévisions : Open-Meteo.' },
      { titre: 'Utilisation', texte: `${canHover ? 'Cliquez' : 'Touchez'} une station, sur la carte ou dans la liste, pour ouvrir son calcul détaillé.` }
    ]);
  }

  async function initCarte() {
    await ctx.vendor.leaflet();
    if (ctx.scope.disposed || typeof window.L === 'undefined') return;
    const L = window.L;
    map = L.map(byId('risCarte'), { zoomControl: true, scrollWheelZoom: true, maxZoom: 18 });
    const plan = L.tileLayer(IGN('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), { maxZoom: 18, attribution: '© IGN – Géoplateforme' });
    const ortho = L.tileLayer(IGN('ORTHOIMAGERY.ORTHOPHOTOS'), { maxZoom: 18, attribution: '© IGN – Géoplateforme' });
    ortho.addTo(map);
    L.control.layers({ 'Photos aériennes IGN': ortho, 'Plan IGN': plan }, null, { collapsed: true }).addTo(map);
    L.control.scale({ imperial: false }).addTo(map);
    couche = L.layerGroup().addTo(map);
    const pts = stations.filter(s => Number.isFinite(s.latitude) && Number.isFinite(s.longitude));
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts.map(s => [s.latitude, s.longitude])), { paddingTopLeft: [56, 40], paddingBottomRight: [64, 40], maxZoom: 11, animate: false });
    else if (pts.length) map.setView([pts[0].latitude, pts[0].longitude], 11, { animate: false });
    else map.setView([43.85, 4.2], 8, { animate: false });
    map.on('popupopen', e => {
      const b = e.popup.getElement()?.querySelector('.ris-ouvrir');
      if (b) b.addEventListener('click', () => { const st = stations.find(x => x.id === b.dataset.st); if (st) ouvrir(st); }, { once: true });
    });
    const obs = new ResizeObserver(() => map?.invalidateSize());
    obs.observe(byId('risCarte'));
    ctx.scope.add?.(() => { obs.disconnect(); map?.remove(); map = null; });
  }

  async function chargerPrevisions() {
    // Communes des stations (gardées d'une visite à l'autre), puis une seule requête de prévisions
    const resolus = await Promise.all(stations.map(st => lieuStation(st).catch(() => null)));
    lieux = [];
    lieuDe = new Map();
    resolus.forEach((l, k) => {
      if (!l) return;
      let i = lieux.findIndex(x => Math.abs(x.latitude - l.latitude) < 1e-4 && Math.abs(x.longitude - l.longitude) < 1e-4);
      if (i < 0) { lieux.push(l); i = lieux.length - 1; }
      lieuDe.set(stations[k].id, i);
    });
    try {
      previsions = await meteoPrevisionLieux(lieux, ['t', 'pluie', 'lwp']);
      erreur = null;
    } catch (e) { previsions = null; erreur = e.message; }
  }

  // ---- Démarrage
  if (!ctx.supabase) { byId('risNote').textContent = 'Connexion à la base indisponible.'; byId('risNote').classList.remove('hidden'); return { unmount() {} }; }
  majChoix();
  const [liste, stades, parametres] = await Promise.all([
    stationsProposees(ctx),
    ctx.supabase.from('tavelure_peritheces').select('stade,date_obs'),
    ctx.supabase.from('tavelure_parametres').select('suivi_termine,date_fin').eq('id', 1).maybeSingle()
  ]);
  if (ctx.scope.disposed) return { unmount() {} };
  stations = liste;
  tavelure = {
    biofix: (stades.data || []).find(r => Number(r.stade) === 7)?.date_obs || null,
    termine: Boolean(parametres.data?.suivi_termine),
    dateFin: parametres.data?.date_fin || null
  };
  if (!stations.length) {
    byId('risNote').textContent = 'Aucune station à afficher pour votre compte.';
    byId('risNote').classList.remove('hidden');
    return { unmount() {} };
  }
  await initCarte();
  if (ctx.scope.disposed) return { unmount() {} };
  dessiner();
  await chargerPrevisions();
  if (ctx.scope.disposed) return { unmount() {} };
  dessiner();

  root.querySelectorAll('.mal-choix button').forEach(b => b.addEventListener('click', () => {
    if (modele === b.dataset.modele) return;
    modele = b.dataset.modele; modeleChoisi = modele;
    majChoix();
    dessiner();
  }));
  byId('risApercu').addEventListener('change', dessiner);
  ctx.scope.interval?.(async () => {
    if (document.visibilityState !== 'visible') return;
    await chargerPrevisions();
    if (!ctx.scope.disposed) dessiner();
  }, 30 * 60 * 1000);
  return {};
}
