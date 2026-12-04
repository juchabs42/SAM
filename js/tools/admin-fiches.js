// SAM Administration → Fiche : fiches de câblage des dataloggers Comsag SILO V4.
// Récapitulatif, station par station, des capteurs branchés sur chaque borne et de la position
// des switchs DEC1 à DEC3, à remplir sur le terrain et à imprimer (une page A4 par station).
// Indépendant de l'onglet Stations : table public.fiches_cablage (supabase/fiches_cablage.sql).
import { escapeHtml as esc, storage, debounce } from '../core/util.js';

// Capteurs possibles et couleurs de fils, d'après le schéma de câblage Comsag.
// sw : position des 3 switchs du bornier DEC (H = curseur en haut, B = en bas, carte vue comme sur la photo).
const OPT = {
  tensio: { l: 'Tensiomètre', w: ['vert', 'vert'] },
  decA: { l: 'Decagon (marron/orange/gris)', s: 'Decagon', b: 'Decagon M-O-G', w: ['marron', 'orange', 'gris'], sw: 'BBH' },
  decB: { l: 'Decagon (blanc/rouge/gris)', s: 'Decagon', b: 'Decagon B-R-G', w: ['blanc', 'rouge', 'gris'], sw: 'BBH' },
  soil: { l: 'SoilWatch', w: ['marron', 'blanc', 'vert'], sw: 'BBH' },
  humec: { l: 'Humectomètre', w: ['jaune', 'vert', 'rouge'], sw: 'BBB' },
  girou: { l: 'Girouette', w: ['jaune', 'vert', 'X'], sw: 'HHB' },
  dendro: { l: 'Dendromètre', w: ['marron', 'jaune', 'blancvert'], sw: 'BBB' },
  pyra: { l: 'Pyranomètre', w: ['jaune', 'vert', 'rouge'], sw: 'BBB' },
  par: { l: 'Capteur P.A.R.', s: 'P.A.R.', w: ['rouge', 'blanc', 'noir'], sw: 'BBB' },
  pluvio: { l: 'Pluviomètre', w: ['vert', 'rouge'] },
  cpt1: { l: 'Compteur', w: ['rouge', 'noir'] },
  anemo: { l: 'Anémomètre', w: ['noir', 'rouge'] },
  thA: { l: 'Temp./Hygro (bleu/noir/jaune/rouge)', s: 'Temp./Hygro', b: 'T/H Bl-N-J-R', w: ['bleu', 'noir', 'jaune', 'rouge'] },
  thB: { l: 'Temp./Hygro (vert/blanc/jaune/rouge)', s: 'Temp./Hygro', b: 'T/H V-B-J-R', w: ['vert', 'blanc', 'jaune', 'rouge'] },
  senA: { l: 'Sentek (rouge/jaune/vert)', s: 'Sentek', b: 'Sentek R-J-V', w: ['rouge', 'jaune', 'vert'] },
  senB: { l: 'Sentek (vert/blanc/rouge)', s: 'Sentek', b: 'Sentek V-B-R', w: ['vert', 'blanc', 'rouge'] },
  aqua: { l: 'AquaCheck', w: ['marron', 'bleu', 'noir'] }
};
const DEC = ['decA', 'decB', 'soil'];
const ZONES = [
  { z: 1, t: 'Zone 1 · Tensiomètres', ports: ['SND1', 'SND2', 'SND3', 'SND4', 'SND5', 'SND6'].map(id => ({ id, n: 2, o: ['tensio'] })) },
  { z: 2, t: 'Zone 2 · DEC', ports: [{ id: 'DEC1', n: 3, o: [...DEC, 'humec'] }, { id: 'DEC2', n: 3, o: [...DEC, 'girou'] }, { id: 'DEC3', n: 3, o: [...DEC, 'dendro', 'pyra', 'par'] }] },
  { z: 3, t: 'Zone 3 · EXT1', ports: [{ id: 'EXT1', n: 2, o: ['pluvio', 'cpt1'] }] },
  { z: 4, t: 'Zone 4 · EXT2', ports: [{ id: 'EXT2', n: 2, o: ['anemo', 'cpt1'] }] },
  { z: 5, t: 'Zone 5 · Temp./Hygro', ports: [{ id: 'TMP/HYG_1', n: 4, o: ['thA', 'thB'] }, { id: 'TMP/HYG_2', n: 4, o: ['thA', 'thB'] }] },
  { z: 6, t: 'Zone 6 · Sentek', ports: [{ id: 'SENTEK', n: 3, o: ['senA', 'senB', 'aqua'] }] }
];
const ALL = ZONES.flatMap(z => z.ports);
const INFO = [['nom', 'Station'], ['code', 'Code / identifiant'], ['site', 'Site / exploitation'], ['parcelle', 'Parcelle'], ['culture', 'Culture / variété'], ['gps', 'Coordonnées GPS'], ['date_pose', 'Date d’installation'], ['installateur', 'Installé par'], ['serie', 'N° série datalogger']];
const CHECKS = [['bat', 'Pile / batterie neuve'], ['tx', 'Transmission testée OK'], ['etanche', 'Boîtier fermé, presse-étoupes serrés'], ['photo', 'Photo prise']];
const FIELDS = ['nom', 'code', 'site', 'parcelle', 'culture', 'gps', 'date_pose', 'installateur', 'serie', 'notes', 'branchements', 'switchs', 'verifs'];
const PENDING = 'admin.fiches.pending'; // modifications non envoyées (hors réseau)

const today = () => new Date().toLocaleDateString('sv-SE');
const short = o => OPT[o].s || OPT[o].l;
const used = f => ALL.filter(p => f.branchements?.[p.id]?.o).length;
const swOf = (f, id) => { const o = f.branchements?.[id]?.o; return f.switchs?.[id] || (o && OPT[o].sw) || ''; };
const posLabel = code => code.split('').map(x => (x === 'H' ? 'haut' : 'bas')).join('/');

function pins(o, n) {
  if (!o) return Array.from({ length: n }, () => '<span class="fch-pin"></span>').join('');
  return OPT[o].w.map(c => `<span class="fch-pin c-${c}" title="${c === 'X' ? 'non câblé' : c}">${c === 'X' ? '✕' : ''}</span>`).join('');
}
function dip(code, id) {
  const tr = [0, 1, 2].map(i => `<i><span class="fch-tr ${code ? code[i] : 'E'}"></span>${i + 1}</i>`).join('');
  return id ? `<button type="button" class="fch-dip" data-sw="${id}" aria-label="Switchs ${id} : ${code ? posLabel(code) : 'à dessiner'}. Toucher un interrupteur pour le basculer">${tr}</button>` : `<span class="fch-dip">${tr}</span>`;
}

function board(f, blank) {
  const conn = p => {
    const v = blank ? {} : f.branchements[p.id] || {};
    return `<div class="fch-conn${v.o ? '' : ' is-off'}"><b>${p.id}</b><span class="fch-pins">${pins(v.o, p.n)}</span><span class="fch-s">${v.o ? esc(short(v.o)) + (v.i ? ' · ' + esc(v.i) : '') : (blank ? '' : '—')}</span></div>`;
  };
  const z = Z => `<div class="fch-zone fch-z${Z.z}"><h4>${Z.t}</h4><div class="fch-conns">${Z.ports.map(conn).join('')}</div>${Z.z === 2 ? `<div class="fch-sws">${Z.ports.map(p => `<span>${p.id} ${dip(blank ? '' : swOf(f, p.id))}</span>`).join('')}</div>` : ''}</div>`;
  return `<div class="fch-board">${z(ZONES[0])}${z(ZONES[1])}<div class="fch-row2">${ZONES.slice(2).map(z).join('')}</div></div>`;
}

function table(f, mode) { // edit | print | blank
  let h = '<table class="fch-table"><thead><tr><th>Borne</th><th>Capteur branché</th><th>Câblage</th><th>Repère, profondeur, n° capteur</th></tr></thead><tbody>';
  for (const Z of ZONES) {
    h += `<tr class="fch-zh"><td colspan="4">${Z.t}</td></tr>`;
    // Fiche remplie imprimée : les bornes libres d'une zone tiennent sur une seule ligne.
    const libres = mode === 'print' ? Z.ports.filter(p => !f.branchements[p.id]?.o).map(p => p.id) : [];
    for (const p of Z.ports) {
      const v = f.branchements[p.id] || {};
      const o = v.o;
      if (libres.includes(p.id)) continue;
      let cap; let inf; let wire;
      if (mode === 'edit') {
        cap = `<select class="adm-input" data-port="${p.id}" aria-label="Capteur sur ${p.id}"><option value="">— Non branché —</option>${p.o.map(k => `<option value="${k}"${o === k ? ' selected' : ''}>${OPT[k].l}</option>`).join('')}</select>`;
        inf = `<input class="adm-input" data-info="${p.id}" value="${esc(v.i || '')}" placeholder="${p.id.startsWith('SND') ? 'ex. 30 cm' : 'ex. n° série'}" aria-label="Repère ${p.id}"${o ? '' : ' disabled'}>`;
      } else if (mode === 'blank') {
        cap = `<span class="fch-opts">☐ Non branché &nbsp;${p.o.map(k => '☐ ' + (OPT[k].b || OPT[k].l)).join(' &nbsp;')}</span>`;
        inf = '';
      } else {
        cap = o ? esc(OPT[o].l) : '<span class="fch-mute">Non branché</span>';
        inf = esc(v.i || '');
      }
      wire = mode === 'blank' ? '' : `<span class="fch-chips">${o ? pins(o, p.n) : '<span class="fch-mute">—</span>'}</span>`;
      if (Z.z === 2 && mode !== 'blank' && o) {
        const s = swOf(f, p.id);
        const def = OPT[o].sw;
        wire += ` ${dip(s, mode === 'edit' ? p.id : null)}${s !== def ? `<span class="fch-warn">≠ schéma Comsag (${posLabel(def)})</span>` : ''}`;
      }
      if (Z.z === 2 && mode === 'blank') wire = dip('');
      h += `<tr${o ? '' : ' class="is-off"'}><td>${p.id}</td><td>${cap}</td><td>${wire}</td><td>${inf}</td></tr>`;
    }
    if (libres.length) h += `<tr class="fch-libres"><td>${libres.join(', ')}</td><td colspan="3" class="fch-mute">Non branché${libres.length > 1 ? 's' : ''}</td></tr>`;
  }
  return h + '</tbody></table>';
}

function sheet(f, mode) {
  const blank = mode === 'blank';
  const ed = mode === 'edit';
  const info = INFO.map(([k, l]) => `<label>${l}${ed ? `<input class="fch-line" data-f="${k}" value="${esc(f[k] || '')}"${k === 'date_pose' ? ' type="date"' : ''}>` : `<span class="fch-line">${blank ? '' : esc(k === 'date_pose' && f[k] ? new Date(`${f[k]}T12:00`).toLocaleDateString('fr-FR') : f[k] || '')}</span>`}</label>`).join('');
  const nb = used(f);
  const ck = CHECKS.map(([k, l]) => `<label>${ed ? `<input type="checkbox" data-ck="${k}"${f.verifs[k] ? ' checked' : ''}>` : (f.verifs[k] && !blank ? '☑' : '☐')} ${l}</label>`).join('');
  return `<section class="fch-sheet${blank ? ' is-blank' : ''}">
    <div class="fch-head"><h3>Fiche station ${blank ? '' : esc(f.nom || 'sans nom')}</h3><div>Réseau SAM · Datalogger Comsag SILO V4${blank ? '' : `<br>${nb} borne${nb > 1 ? 's' : ''} utilisée${nb > 1 ? 's' : ''}`}</div></div>
    <div class="fch-info">${info}</div>
    ${blank ? '' : board(f, blank)}
    <h4 class="fch-h">Récapitulatif des branchements</h4>
    <div class="fch-scroll">${table(f, mode)}</div>
    <h4 class="fch-h">Vérifications</h4><div class="fch-checks">${ck}</div>
    <h4 class="fch-h">Remarques</h4>${ed ? `<textarea class="adm-input" data-f="notes" rows="3" placeholder="Longueur des câbles, orientation, anomalies…">${esc(f.notes || '')}</textarea>` : `<div class="fch-notes${blank ? ' is-blank' : ''}">${blank ? '' : esc(f.notes || '')}</div>`}
    ${blank ? '<p class="fch-note">Légende : M marron, O orange, G gris, B blanc, Bl bleu, R rouge, N noir, J jaune, V vert. Dessiner la position de chaque switch.</p>' : ''}
    <p class="fch-note">Switchs et couleurs de fils d’après le schéma Comsag, carte vue comme sur la photo (zone 1 en haut à gauche).</p>
    ${ed ? '' : '<div class="fch-sig"><div>Installateur</div><div>Visa / date</div></div>'}
  </section>`;
}

/**
 * Monte l'onglet Fiche dans `root` (le panneau de l'administration).
 * @returns {{ load: () => Promise<void> }}
 */
export function mountFiches(root, { supabase, toast, confirmAction }) {
  root.innerHTML = `
    <div class="adm-card">
      <div class="adm-bar">
        <div>
          <h2>Fiches de câblage</h2>
          <p class="adm-sub">Ce qui est branché sur chaque datalogger Comsag et la position des switchs, à remplir sur le terrain. Sans lien avec l’onglet Stations.</p>
        </div>
        <div class="adm-actions">
          <button type="button" class="adm-button" id="fchBlank">Fiche vierge</button>
          <button type="button" class="adm-button" id="fchPrintAll">Imprimer toutes</button>
          <button type="button" class="adm-button is-primary" id="fchNew">+ Nouvelle fiche</button>
        </div>
      </div>
      <div class="adm-setup hidden" id="fchSetup"></div>
      <div class="fch-layout">
        <div class="fch-side">
          <p class="fch-sel-aide">Cochez les fiches à imprimer.</p>
          <div class="fch-list" id="fchList" aria-label="Fiches"></div>
          <button type="button" class="fch-sel-lien" id="fchSelAll">Tout cocher</button>
        </div>
        <div class="fch-editor" id="fchEditor"></div>
      </div>
    </div>`;
  const $ = id => root.querySelector(`#${id}`);
  const st = { list: [], cur: storage.get('admin.fiches.cur'), loaded: false, missing: false, status: '' };
  let pending = storage.get(PENDING, {}) || {};
  const cur = () => st.list.find(f => f.id === st.cur) || null;
  // Fiches cochées pour l'impression
  const choisies = new Set();

  const norm = f => ({ ...f, branchements: f.branchements || {}, switchs: f.switchs || {}, verifs: f.verifs || {} });

  function setStatus(text, warn = false) {
    const el = root.querySelector('.fch-status');
    if (el) { el.textContent = text; el.classList.toggle('is-warn', warn); }
    st.status = text;
  }

  async function load() {
    const { data, error } = await supabase.from('fiches_cablage').select('*').order('nom');
    if (error) {
      st.missing = /fiches_cablage|relation|schema cache/i.test(error.message || '');
      $('fchSetup').classList.remove('hidden');
      $('fchSetup').innerHTML = st.missing
        ? '<strong>Table à créer.</strong> Exécutez <code>supabase/fiches_cablage.sql</code> dans Supabase → SQL Editor, puis rechargez la page.'
        : `Lecture impossible : ${esc(error.message)}`;
      return;
    }
    $('fchSetup').classList.add('hidden');
    st.list = data.map(norm);
    // Modifications faites hors réseau : appliquées par-dessus, puis renvoyées.
    for (const [id, patch] of Object.entries(pending)) {
      const f = st.list.find(x => x.id === id);
      if (f) Object.assign(f, patch);
    }
    st.loaded = true;
    if (!cur()) st.cur = st.list[0]?.id || null;
    render();
    if (Object.keys(pending).length) flush();
  }

  async function flush() {
    const ids = Object.keys(pending);
    if (!ids.length) return;
    setStatus('Enregistrement…');
    for (const id of ids) {
      const patch = pending[id];
      const { error } = await supabase.from('fiches_cablage').update(patch).eq('id', id);
      if (error) {
        setStatus(navigator.onLine === false ? 'Hors réseau : modifications gardées sur cet appareil, envoyées au retour du réseau.' : `Non enregistré : ${error.message}`, true);
        return;
      }
      if (pending[id] === patch) delete pending[id];
      storage.set(PENDING, pending);
    }
    setStatus(`Enregistré à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`);
  }
  const flushSoon = debounce(flush, 700);

  function change(keys) {
    const f = cur();
    if (!f) return;
    const patch = { ...(pending[f.id] || {}) };
    for (const k of keys) patch[k] = f[k];
    pending[f.id] = patch;
    storage.set(PENDING, pending);
    setStatus('Modifications en cours…');
    flushSoon();
  }

  function renderList() {
    $('fchList').innerHTML = st.list.length
      ? st.list.map(f => `<div class="fch-item${choisies.has(f.id) ? ' is-sel' : ''}"><input type="checkbox" data-sel="${f.id}"${choisies.has(f.id) ? ' checked' : ''} aria-label="Imprimer la fiche ${esc(f.nom || 'Sans nom')}"><button type="button" data-id="${f.id}" class="${f.id === st.cur ? 'is-active' : ''}"><span>${esc(f.nom || 'Sans nom')}</span><small>${used(f)} capt.${f.code ? ' · ' + esc(f.code) : ''}</small></button></div>`).join('')
      : '<p class="adm-sub">Aucune fiche pour l’instant.</p>';
    majSelection();
  }
  function majSelection() {
    for (const id of [...choisies]) if (!st.list.some(f => f.id === id)) choisies.delete(id);
    const n = choisies.size;
    $('fchPrintAll').textContent = n ? `Imprimer la sélection (${n})` : 'Imprimer toutes';
    $('fchPrintAll').classList.toggle('is-primary', n > 0);
    $('fchSelAll').hidden = !st.list.length;
    $('fchSelAll').textContent = n ? 'Tout décocher' : 'Tout cocher';
  }

  function render() {
    renderList();
    const f = cur();
    $('fchEditor').innerHTML = f
      ? `<div class="fch-tools"><span class="fch-status">${esc(st.status)}</span><span class="fch-tools-btns"><button type="button" class="adm-button is-small" data-act="print">Imprimer</button><button type="button" class="adm-button is-small" data-act="dup">Dupliquer</button><button type="button" class="adm-button is-small is-danger" data-act="del">Supprimer</button></span></div>${sheet(f, 'edit')}`
      : (st.loaded ? '<p class="adm-sub">Créez une fiche avec « + Nouvelle fiche ».</p>' : '<p class="adm-sub">Chargement…</p>');
    if (st.status) setStatus(st.status, root.querySelector('.fch-status')?.classList.contains('is-warn'));
  }

  async function create(base = {}) {
    const row = { nom: `Station ${st.list.length + 1}`, date_pose: today(), branchements: {}, switchs: {}, verifs: {}, ...base };
    const { data, error } = await supabase.from('fiches_cablage').insert(row).select('*').single();
    if (error) { toast(`Création impossible : ${error.message}`, 5000); return; }
    st.list.push(norm(data));
    st.cur = data.id;
    storage.set('admin.fiches.cur', st.cur);
    render();
    root.querySelector('[data-f="nom"]')?.select();
  }

  function print(html) {
    let area = document.getElementById('fchPrintArea');
    if (!area) {
      area = document.createElement('div');
      area.id = 'fchPrintArea';
      document.body.appendChild(area);
    }
    // La fiche reste en place jusqu'à la sortie de l'onglet : sur téléphone (et parfois sur ordinateur),
    // window.print() rend la main avant d'avoir mis la page en forme ; vider la zone trop tôt
    // ferait imprimer tout l'écran de saisie (plusieurs pages).
    area.innerHTML = html;
    document.body.classList.add('fch-printing');
    setTimeout(() => window.print(), 50);
  }
  function clearPrint() {
    document.body.classList.remove('fch-printing');
    document.getElementById('fchPrintArea')?.remove();
  }

  // Événements -----------------------------------------------------------------
  $('fchList').addEventListener('change', e => {
    const c = e.target.closest('input[data-sel]');
    if (!c) return;
    if (c.checked) choisies.add(c.dataset.sel); else choisies.delete(c.dataset.sel);
    c.closest('.fch-item')?.classList.toggle('is-sel', c.checked);
    majSelection();
  });
  $('fchSelAll').addEventListener('click', () => {
    if (choisies.size) choisies.clear(); else st.list.forEach(f => choisies.add(f.id));
    renderList();
  });
  $('fchList').addEventListener('click', e => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    st.cur = b.dataset.id;
    storage.set('admin.fiches.cur', st.cur);
    render();
  });
  $('fchNew').addEventListener('click', () => create());
  $('fchBlank').addEventListener('click', () => print(sheet(norm({}), 'blank')));
  $('fchPrintAll').addEventListener('click', () => {
    if (!st.list.length) return toast('Aucune fiche à imprimer.');
    // Fiches cochées dans l'ordre de la liste, sinon toutes
    const aImprimer = choisies.size ? st.list.filter(f => choisies.has(f.id)) : st.list;
    print(aImprimer.map(f => sheet(f, 'print')).join(''));
  });

  const ed = $('fchEditor');
  ed.addEventListener('input', e => {
    const t = e.target;
    const f = cur();
    if (!f) return;
    if (t.dataset.f) {
      f[t.dataset.f] = t.value || null;
      if (t.dataset.f === 'nom') {
        f.nom = t.value;
        ed.querySelector('.fch-head h3').textContent = `Fiche station ${t.value || 'sans nom'}`;
        renderList();
      }
      change([t.dataset.f]);
    } else if (t.dataset.info) {
      const id = t.dataset.info;
      f.branchements = { ...f.branchements, [id]: { ...f.branchements[id], i: t.value } };
      const c = [...ed.querySelectorAll('.fch-conn')].find(x => x.querySelector('b').textContent === id);
      if (c) c.querySelector('.fch-s').textContent = short(f.branchements[id].o) + (t.value ? ` · ${t.value}` : '');
      change(['branchements']);
    }
  });
  ed.addEventListener('change', e => {
    const t = e.target;
    const f = cur();
    if (!f) return;
    if (t.dataset.port) {
      const id = t.dataset.port;
      const b = { ...f.branchements };
      if (t.value) b[id] = { o: t.value, i: b[id]?.i || '' };
      else delete b[id];
      f.branchements = b;
      const s = { ...f.switchs };
      delete s[id];
      f.switchs = s;
      change(['branchements', 'switchs']);
      render();
    } else if (t.dataset.ck) {
      f.verifs = { ...f.verifs, [t.dataset.ck]: t.checked };
      change(['verifs']);
    }
  });
  ed.addEventListener('click', async e => {
    const f = cur();
    if (!f) return;
    const sw = e.target.closest('button[data-sw]');
    if (sw) {
      const id = sw.dataset.sw;
      const r = sw.getBoundingClientRect();
      const i = Math.max(0, Math.min(2, Math.floor((e.clientX - r.left) / (r.width / 3))));
      const code = swOf(f, id).split('');
      code[i] = code[i] === 'H' ? 'B' : 'H';
      const s = { ...f.switchs, [id]: code.join('') };
      if (s[id] === OPT[f.branchements[id].o].sw) delete s[id];
      f.switchs = s;
      change(['switchs']);
      render();
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'print') print(sheet(f, 'print'));
    if (act === 'dup') {
      const copy = {};
      for (const k of FIELDS) copy[k] = f[k];
      Object.assign(copy, { nom: `${f.nom || 'Station'} (copie)`, code: null, gps: null, serie: null, verifs: {}, date_pose: today() });
      create(copy);
    }
    if (act === 'del') {
      if (!(await confirmAction('Supprimer la fiche', `La fiche « ${f.nom || 'sans nom'} » sera supprimée définitivement.`, 'Supprimer'))) return;
      const { error } = await supabase.from('fiches_cablage').delete().eq('id', f.id);
      if (error) { toast(`Suppression impossible : ${error.message}`, 5000); return; }
      delete pending[f.id];
      storage.set(PENDING, pending);
      st.list = st.list.filter(x => x.id !== f.id);
      st.cur = st.list[0]?.id || null;
      st.status = '';
      render();
    }
  });
  window.addEventListener('online', flush);

  return { load: () => (st.loaded ? flush() : load()), dispose: () => { window.removeEventListener('online', flush); clearPrint(); }, clearPrint };
}
