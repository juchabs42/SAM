// Modèles maladies — affichage commun (tavelure, Colletotrichum) :
// trois tuiles de synthèse au-dessus du graphique, une frise des risques au-dessus de la pluie,
// et l'explication du calcul repliée sous le graphique.
import { enableChartZoom } from '../core/charts.js';

const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const JOUR = 86400000;
export const jourMs = iso => new Date(`${iso}T00:00:00`).getTime();
const dateCourte = ms => new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
export const jourLong = ms => new Date(ms).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short' });
export const heure = ms => new Date(ms).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).replace(':00', ' h');
export const quand = iso => `${jourLong(new Date(iso).getTime())}, ${heure(new Date(iso).getTime())}`;

/** Palette des niveaux de risque (même code couleur pour les deux modèles). */
export const TEINTES = {
  fort: { plein: '#c62828', doux: '#fde3e1', texte: '#8f1115' },
  moyen: { plein: '#ef8a17', doux: '#fdebd3', texte: '#8a4a00' },
  faible: { plein: '#e9bb1d', doux: '#fdf4cf', texte: '#6b5300' },
  aucun: { plein: '#b8bec7', doux: '#eef0f3', texte: '#4b5058' },
  ok: { plein: '#2e7d32', doux: '#e6f4e6', texte: '#1f5f22' }
};

/** Tuiles de synthèse : [{ titre, valeur, detail, teinte }] */
export function htmlTuiles(tuiles) {
  return tuiles.map(t => {
    const c = TEINTES[t.teinte] || null;
    const style = c ? ` style="--mal-fond:${c.doux};--mal-trait:${c.plein};--mal-texte:${c.texte}"` : '';
    return `<div class="mal-tuile${c ? ' is-colore' : ''}"${style}>
      <span class="mal-tuile-titre">${escapeHtml(t.titre)}</span>
      <strong class="mal-tuile-valeur">${t.valeurHtml ?? escapeHtml(t.valeur)}</strong>
      ${t.detail ? `<span class="mal-tuile-detail">${escapeHtml(t.detail)}</span>` : ''}
    </div>`;
  }).join('');
}

/** Pastilles de comptage : [{ n, label, teinte }] */
export const htmlCompteurs = items => `<span class="mal-compteurs">${items.map(i => `<span class="mal-compteur" style="--mal-trait:${TEINTES[i.teinte].plein}"><b>${i.n}</b> ${escapeHtml(i.label)}</span>`).join('')}</span>`;

/** Légende : niveaux [{ label, teinte }] + prévision + pluie. */
export function htmlLegende(niveaux, avecPrevision) {
  return [
    ...niveaux.map(n => `<span><i style="background:${TEINTES[n.teinte].plein}"></i>${escapeHtml(n.label)}</span>`),
    ...(avecPrevision ? ['<span><i class="is-prevision"></i>Prévision</span>'] : []),
    '<span><i class="is-pluie"></i>Pluie</span>'
  ].join('');
}

/** Explication repliée : [{ titre, texte }] */
export function htmlInfo(titre, sections) {
  return `<details class="mal-info">
    <summary><span class="mal-info-i" aria-hidden="true">i</span>${escapeHtml(titre)}</summary>
    <dl>${sections.filter(Boolean).map(s => `<dt>${escapeHtml(s.titre)}</dt><dd>${s.html ?? escapeHtml(s.texte)}</dd>`).join('')}</dl>
  </details>`;
}

// Hachures pour les périodes prévues
function hachures(g, couleur) {
  const c = document.createElement('canvas');
  c.width = 8; c.height = 8;
  const h = c.getContext('2d');
  h.fillStyle = '#fff'; h.fillRect(0, 0, 8, 8);
  h.strokeStyle = couleur; h.lineWidth = 2.2;
  h.beginPath(); h.moveTo(-2, 10); h.lineTo(10, -2); h.moveTo(-2, 2); h.lineTo(2, -2); h.moveTo(6, 10); h.lineTo(10, 6); h.stroke();
  return g.createPattern(c, 'repeat');
}
function pilule(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y); g.lineTo(x + w - rr, y); g.quadraticCurveTo(x + w, y, x + w, y + rr);
  g.lineTo(x + w, y + h - rr); g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  g.lineTo(x + rr, y + h); g.quadraticCurveTo(x, y + h, x, y + h - rr);
  g.lineTo(x, y + rr); g.quadraticCurveTo(x, y, x + rr, y);
  g.closePath();
}

const frise = {
  id: 'malFrise',
  beforeDatasetsDraw(c, _a, o) {
    const { ctx: g, chartArea: a, scales: { x, risque, y } } = c;
    const X = ms => x.getPixelForValue((ms - o.origine) / JOUR);
    const xn = o.maintenant ? X(o.maintenant) : null;
    g.save();
    g.beginPath(); g.rect(a.left, a.top - 20, a.right - a.left, a.bottom - a.top + 20); g.clip();
    // Zone des prévisions
    if (xn != null && xn < a.right) {
      g.fillStyle = 'rgba(43, 121, 194, .06)';
      g.fillRect(Math.max(a.left, xn), a.top, a.right - Math.max(a.left, xn), a.bottom - a.top);
    }
    // Couloir des risques
    g.fillStyle = '#f5f6f8';
    pilule(g, a.left, risque.top + 2, a.right - a.left, risque.bottom - risque.top - 4, 8);
    g.fill();
    const hLane = Math.min(26, risque.bottom - risque.top - 12);
    const yLane = (risque.top + risque.bottom) / 2 - hLane / 2;
    (o.periodes || []).forEach(p => {
      const x1 = Math.max(a.left, X(p.debutMs));
      const x2 = Math.min(a.right, X(p.finMs));
      if (x2 < a.left || x1 > a.right) return;
      const w = Math.max(p.teinte === 'aucun' ? 4 : 12, x2 - x1);
      const xc = (x1 + x2) / 2 - w / 2;
      const col = TEINTES[p.teinte];
      // Rappel discret de la période dans la zone de pluie
      if (p.teinte !== 'aucun') {
        g.fillStyle = col.doux;
        g.globalAlpha = p.prevision ? 0.6 : 0.85;
        g.fillRect(xc, y.top, w, y.bottom - y.top);
        g.globalAlpha = 1;
      }
      const hh = p.teinte === 'aucun' ? hLane * 0.45 : hLane;
      const yy = yLane + (hLane - hh) / 2;
      pilule(g, xc, yy, w, hh, 6);
      g.fillStyle = p.prevision ? hachures(g, col.plein) : col.plein;
      g.fill();
      if (p.prevision) { g.strokeStyle = col.plein; g.lineWidth = 1.5; g.stroke(); }
      if (p.etiquette && w > 54 && !p.prevision) {
        g.fillStyle = '#fff'; g.font = '700 11px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(p.etiquette, xc + w / 2, yy + hh / 2 + 0.5);
      }
    });
    // Aujourd'hui
    if (xn != null && xn > a.left && xn < a.right) {
      g.strokeStyle = '#2b79c2'; g.lineWidth = 1.5; g.setLineDash([5, 4]);
      g.beginPath(); g.moveTo(xn, risque.top); g.lineTo(xn, a.bottom); g.stroke();
      g.setLineDash([]);
      g.font = '700 11px Inter, system-ui, sans-serif'; g.textBaseline = 'bottom';
      const place = a.right - xn;
      g.fillStyle = '#2b79c2';
      if (place > 110) { g.textAlign = 'left'; g.fillText('Aujourd’hui → 7 jours', xn + 6, a.top - 4); }
      else { g.textAlign = 'right'; g.fillText('Aujourd’hui', xn - 4, a.top - 4); }
    }
    g.restore();
  }
};

// ---------------------------------------------------------------------------
// Courbes cumulées jour par jour (sommes de froid et de chaleur, degrés-jours, heures d'humectation)
// ---------------------------------------------------------------------------
const courbesPlugin = {
  id: 'malCourbes',
  beforeDatasetsDraw(c, _a, o) {
    const { ctx: g, chartArea: a, scales: { x, y } } = c;
    g.save();
    g.beginPath(); g.rect(a.left, a.top - 20, a.right - a.left, a.bottom - a.top + 20); g.clip();
    // Zone des prévisions (jusqu'au dernier jour prévu)
    if (o.auj != null) {
      const xn = Math.max(a.left, x.getPixelForValue(o.auj));
      const xf = Math.min(a.right, o.finPrevision == null ? a.right : x.getPixelForValue(o.finPrevision));
      if (xf > xn) {
        g.fillStyle = 'rgba(43, 121, 194, .06)';
        g.fillRect(xn, a.top, xf - xn, a.bottom - a.top);
      }
    }
    // Seuils : ligne pointillée ; nom du côté où la courbe principale ne passe pas,
    // de l'autre côté s'il chevauche un nom voisin (sinon, ligne seule)
    const principale = c.data.datasets.find(d => d.principale);
    const places = [];
    g.font = '600 11px Inter, system-ui, sans-serif';
    (o.seuils || []).forEach(s => {
      if (s.valeur < y.min || s.valeur > y.max) return;
      const yy = Math.round(y.getPixelForValue(s.valeur)) + 0.5;
      g.strokeStyle = s.couleur || '#7b8490'; g.lineWidth = 1.2; g.setLineDash([6, 4]);
      g.beginPath(); g.moveTo(a.left, yy); g.lineTo(a.right, yy); g.stroke();
      g.setLineDash([]);
      const croise = principale?.data.find(p => p.y != null && p.y >= s.valeur);
      const xc = croise ? x.getPixelForValue(croise.x) : null;
      const texte = a.right - a.left < 520 && s.court ? s.court : s.label;
      const w = g.measureText(texte).width;
      const boite = droite => ({ x1: droite ? a.right - 6 - w : a.left + 6, x2: droite ? a.right - 6 : a.left + 6 + w, y1: yy - 15, y2: yy - 2 });
      const libre = b => !places.some(p => b.x1 < p.x2 && b.x2 > p.x1 && b.y1 < p.y2 && b.y2 > p.y1);
      let droite = xc != null && xc < (a.left + a.right) / 2;
      if (!libre(boite(droite))) droite = !droite;
      const b = boite(droite);
      if (!libre(b)) return;
      places.push(b);
      g.textBaseline = 'bottom'; g.textAlign = 'left';
      g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(255, 255, 255, .92)';
      g.strokeText(texte, b.x1, yy - 3);
      g.fillStyle = s.texte || '#3a3f47';
      g.fillText(texte, b.x1, yy - 3);
    });
    g.restore();
  },
  afterDatasetsDraw(c, _a, o) {
    const { ctx: g, chartArea: a, scales: { x, y } } = c;
    g.save();
    // Aujourd'hui
    if (o.auj != null) {
      const xn = x.getPixelForValue(o.auj);
      if (xn > a.left && xn < a.right) {
        g.strokeStyle = '#2b79c2'; g.lineWidth = 1.5; g.setLineDash([5, 4]);
        g.beginPath(); g.moveTo(xn, a.top); g.lineTo(xn, a.bottom); g.stroke();
        g.setLineDash([]);
        g.font = '700 11px Inter, system-ui, sans-serif'; g.textBaseline = 'bottom'; g.fillStyle = '#2b79c2';
        if (a.right - xn > 110) { g.textAlign = 'left'; g.fillText(o.texteAuj || 'Aujourd’hui → 7 jours', xn + 6, a.top - 4); } else { g.textAlign = 'right'; g.fillText('Aujourd’hui', xn - 4, a.top - 4); }
      }
    }
    // Nom des courbes au bout de leur tracé (décalés pour ne pas se chevaucher)
    const fins = [];
    c.data.datasets.forEach((d, i) => {
      if (!d.etiquette || !c.isDatasetVisible(i)) return;
      const pts = d.data.filter(p => p && p.y != null && p.x >= x.min && p.x <= x.max);
      const p = pts[pts.length - 1];
      if (!p) return;
      fins.push({ texte: d.etiquette, x: x.getPixelForValue(p.x), y: y.getPixelForValue(p.y), couleur: d.couleurEtiquette || '#4b5058', gras: d.borderWidth > 2 });
    });
    fins.sort((p, q) => p.y - q.y);
    for (let i = 1; i < fins.length; i += 1) if (fins[i].y - fins[i - 1].y < 13) fins[i].y = fins[i - 1].y + 13;
    fins.forEach(f => {
      g.font = `${f.gras ? 700 : 600} 11px Inter, system-ui, sans-serif`; g.textBaseline = 'middle';
      const w = g.measureText(f.texte).width;
      const droite = f.x + 6 + w <= a.right + 2;
      g.textAlign = droite ? 'left' : 'right';
      const xt = droite ? f.x + 6 : f.x - 6;
      const yt = Math.max(a.top + 6, Math.min(a.bottom - 6, f.y));
      g.fillStyle = 'rgba(255, 255, 255, .8)';
      g.fillRect(droite ? xt - 2 : xt - w - 2, yt - 7, w + 4, 14);
      g.fillStyle = f.couleur;
      g.fillText(f.texte, xt, yt);
    });
    g.restore();
  }
};

/**
 * Courbes cumulées jour par jour.
 * debut : minuit du premier jour (ms) ; n : nombre de jours (jour i = intervalle [i, i + 1] de l'axe).
 * courbes : [{ label, valeurs: [nombre|null par jour], couleur, epaisseur, etiquette (nom au bout du tracé),
 *   prevueDes: indice du premier jour prévu (tracé en pointillés) }]
 * seuils : [{ valeur, label, court (petits écrans), couleur, texte }] (repères horizontaux)
 *   couleurSelon (dans une courbe) : valeur → couleur du tracé à ce niveau (ex. périodes d'éclosion)
 * barres : { label, valeurs: [nombre|null], couleur, titre, format } : petit graphique sous les courbes
 * auj : indice du jour en cours ; format : nombre → texte ; titreY ; ymax (facultatif).
 */
export function dessinerCourbes(canvas, { debut, n, courbes, seuils = [], barres = null, auj = null, format = v => String(v), titreY = '', ymax = null, texteAuj = null }) {
  const pt = (v, i) => ({ x: i + 0.5, y: v == null ? null : v });
  const datasets = [];
  courbes.forEach(c => {
    const points = c.valeurs.map(pt);
    const base = {
      type: 'line', yAxisID: 'y', borderColor: c.couleur, backgroundColor: c.couleur, borderWidth: c.epaisseur || 2, pointRadius: 0, pointHoverRadius: c.epaisseur > 2 ? 4 : 3, pointHitRadius: 8, tension: 0, spanGaps: false, order: c.epaisseur > 2 ? 1 : 2, nom: c.label, principale: c.epaisseur > 2,
      ...(c.couleurSelon ? { segment: { borderColor: sg => c.couleurSelon(sg.p1.parsed.y) }, pointHoverBackgroundColor: pc => c.couleurSelon(pc.raw?.y), pointHoverBorderColor: pc => c.couleurSelon(pc.raw?.y) } : {})
    };
    if (c.prevueDes != null && c.prevueDes < points.length) {
      const k = Math.max(0, c.prevueDes);
      datasets.push({ ...base, data: points.map((p, i) => (i < k ? p : { x: p.x, y: null })) });
      datasets.push({ ...base, data: points.map((p, i) => (i >= k - 1 ? p : { x: p.x, y: null })), borderDash: [6, 4], nom: `${c.label} (prévision)`, prevision: true, jonction: k - 1, etiquette: c.etiquette, couleurEtiquette: c.couleurEtiquette });
    } else {
      datasets.push({ ...base, data: points, etiquette: c.etiquette, couleurEtiquette: c.couleurEtiquette });
    }
  });
  if (barres) {
    datasets.push({ type: 'bar', yAxisID: 'yb', data: barres.valeurs.map(pt), backgroundColor: barres.couleur || '#3b82c4', barPercentage: 0.72, categoryPercentage: 1, maxBarThickness: 18, borderRadius: 3, order: 3, nom: barres.label, barre: true });
  }
  const valeurs = courbes.flatMap(c => c.valeurs.filter(v => v != null));
  // Fin des prévisions : lendemain du dernier jour prévu
  const finPrevision = courbes.reduce((m, c) => (c.prevueDes == null ? m : Math.max(m ?? 0, c.valeurs.reduce((d, v, i) => (v != null ? i : d), -1) + 1)), null);
  const haut = Math.max(ymax ?? 0, ...valeurs, 1);
  const pas = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find(s => haut / s <= 6) || 1000;
  const chart = new window.Chart(canvas, {
    data: { labels: Array.from({ length: n + 1 }, (_, i) => i), datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      layout: { padding: { top: 18, right: 4 } },
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      plugins: {
        legend: { display: false },
        malCourbes: { seuils, auj: auj == null ? null : auj, texteAuj, finPrevision },
        tooltip: {
          backgroundColor: '#1e2126', padding: 10, cornerRadius: 8, boxPadding: 4,
          titleFont: { weight: '700' }, bodyFont: { size: 12 },
          filter: it => it.raw?.y != null && !(it.dataset.prevision && it.dataIndex === it.dataset.jonction) && !(it.dataset.barre && !it.raw.y),
          itemSort: (p, q) => (p.dataset.order - q.dataset.order) || (q.raw.y - p.raw.y),
          callbacks: {
            title: items => (items[0] ? jourLong(debut + Math.floor(items[0].raw.x) * JOUR + JOUR / 2) : ''),
            label: it => `${it.dataset.nom} : ${it.dataset.barre ? (barres.format || format)(it.raw.y) : format(it.raw.y)}`,
            labelColor: it => ({ borderColor: it.dataset.borderColor || it.dataset.backgroundColor, backgroundColor: it.dataset.borderColor || it.dataset.backgroundColor, borderRadius: 3 })
          }
        }
      },
      scales: {
        x: {
          type: 'linear', min: 0, max: n, offset: false,
          grid: { color: '#eef0f3', drawTicks: false }, border: { display: false },
          afterBuildTicks: axis => {
            const span = axis.max - axis.min;
            const t = [];
            if (span > 70) {
              // 1er (et 15 si la place le permet) de chaque mois
              for (let v = Math.ceil(axis.min); v <= axis.max; v += 1) {
                const d = new Date(debut + v * JOUR + JOUR / 2).getDate();
                if (d === 1 || (span < 150 && d === 15)) t.push({ value: v });
              }
            } else {
              const pasJ = span > 30 ? 7 : span > 14 ? 3 : 1;
              for (let v = Math.ceil(axis.min); v <= axis.max; v += pasJ) t.push({ value: v });
            }
            axis.ticks = t;
          },
          ticks: { color: '#5f6670', padding: 8, maxRotation: 0, autoSkip: true, autoSkipPadding: 14, font: { size: 11 }, callback: v => dateCourte(debut + v * JOUR + JOUR / 2) }
        },
        ...(barres ? {
          yb: {
            type: 'linear', min: 0, suggestedMax: Math.max(1, ...barres.valeurs.filter(v => v != null)) * 1.1, stack: 'courbes', stackWeight: 1, position: 'left',
            grid: { color: '#f3f4f6' }, border: { display: false },
            // Graduation du haut masquée : elle tomberait sur le zéro des courbes
            ticks: { color: '#5f6670', maxTicksLimit: 3, precision: 0, font: { size: 10 }, callback: (v, i, liste) => (i === liste.length - 1 && liste.length > 1 ? '' : Number(v).toLocaleString('fr-FR')) },
            title: { display: Boolean(barres.titre), text: barres.titre, color: '#3a3f47', font: { size: 10, weight: '700' } }
          }
        } : {}),
        y: {
          type: 'linear', min: 0, suggestedMax: Math.ceil(haut * 1.06 / pas) * pas, position: 'left',
          ...(barres ? { stack: 'courbes', stackWeight: 3.4 } : {}),
          grid: { color: '#eef0f3' }, border: { display: false },
          ticks: { color: '#5f6670', stepSize: pas, font: { size: 11 }, callback: v => Number(v).toLocaleString('fr-FR') },
          title: { display: Boolean(titreY), text: titreY, color: '#3a3f47', font: { size: 11, weight: '700' } }
        }
      }
    },
    plugins: [courbesPlugin]
  });
  try { enableChartZoom(chart); } catch (error) { console.warn(error); }
  return chart;
}

/** Légende des courbes : [{ label, couleur, trait: 'plein'|'pointille'|'fin', barre }] */
export function htmlLegendeCourbes(items) {
  return items.map(i => `<span><i class="mal-trait${i.trait === 'pointille' ? ' is-pointille' : i.trait === 'fin' ? ' is-fin' : ''}${i.barre ? ' is-barre' : ''}" style="--mal-c:${i.couleur}"></i>${escapeHtml(i.label)}</span>`).join('');
}

/**
 * Graphique « frise des risques + pluie par jour ».
 * periodes : [{ debutMs, finMs, teinte, prevision, etiquette, lignes: [texte du détail] }]
 * pluie / pluiePrevue : [{ jour: 'AAAA-MM-JJ', mm }]
 */
export function dessinerFrise(canvas, { debut, fin, periodes, pluie, pluiePrevue, maintenant, titreFrise }) {
  // Axe x en jours depuis le début (zoom SAM : glisser = zoom, double-clic = retour)
  const X = ms => (ms - debut) / JOUR;
  const nJours = Math.round((fin - debut) / JOUR);
  const bar = p => ({ x: X(jourMs(p.jour)) + 0.5, y: Number(p.mm) });
  const mesuree = (pluie || []).map(bar);
  const prevue = (pluiePrevue || []).map(bar);
  const parJour = new Map();
  [...mesuree, ...prevue].forEach(p => parJour.set(p.x, (parJour.get(p.x) || 0) + p.y));
  const pas = [2, 5, 10, 20, 50].find(s => Math.max(4, ...parJour.values()) / s <= 4) || 50;
  const ymax = Math.ceil(Math.max(4, ...parJour.values()) * 1.08 / pas) * pas;
  const points = periodes.map(p => ({ x: X((p.debutMs + p.finMs) / 2), y: 0.5, p }));
  const barres = { barPercentage: 0.72, categoryPercentage: 1, maxBarThickness: 26, borderRadius: 3 };
  const chart = new window.Chart(canvas, {
    data: {
      labels: Array.from({ length: nJours + 1 }, (_, i) => i),
      datasets: [
        { type: 'bar', label: 'Pluie', data: mesuree, yAxisID: 'y', backgroundColor: '#3b82c4', stack: 'pluie', order: 2, ...barres },
        { type: 'bar', label: 'Pluie prévue', data: prevue, yAxisID: 'y', backgroundColor: 'rgba(59, 130, 196, .28)', borderColor: '#3b82c4', borderWidth: { top: 1.5, left: 1.5, right: 1.5, bottom: 0 }, stack: 'pluie', order: 2, ...barres },
        { type: 'scatter', label: 'Risque', data: points, yAxisID: 'risque', pointRadius: 0, pointHoverRadius: 0, pointHitRadius: 14, order: 1 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      layout: { padding: { top: 18 } },
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      plugins: {
        legend: { display: false },
        malFrise: { periodes, maintenant, origine: debut },
        tooltip: {
          backgroundColor: '#1e2126', padding: 10, cornerRadius: 8, boxPadding: 4,
          titleFont: { weight: '700' }, bodyFont: { size: 12 },
          filter: it => it.datasetIndex === 2 || it.parsed.y > 0,
          callbacks: {
            title: items => {
              const it = items[0];
              if (!it) return '';
              if (it.datasetIndex === 2) return it.raw.p.titre;
              return jourLong(debut + Math.floor(it.raw.x) * JOUR + JOUR / 2);
            },
            label: it => {
              if (it.datasetIndex === 2) return it.raw.p.lignes;
              return `${it.datasetIndex === 1 ? 'Pluie prévue' : 'Pluie'} : ${String(Math.round(it.raw.y * 10) / 10).replace('.', ',')} mm`;
            },
            labelColor: it => {
              const col = it.datasetIndex === 2 ? TEINTES[it.raw.p.teinte].plein : '#3b82c4';
              return { borderColor: col, backgroundColor: col, borderRadius: 3 };
            }
          }
        }
      },
      scales: {
        x: {
          type: 'linear', min: 0, max: nJours, offset: false,
          grid: { color: '#eef0f3', drawTicks: false },
          border: { display: false },
          afterBuildTicks: axis => {
            const span = axis.max - axis.min;
            const pasJ = span > 150 ? 30 : span > 70 ? 14 : span > 30 ? 7 : span > 14 ? 3 : 1;
            const t = [];
            for (let v = Math.ceil(axis.min); v <= axis.max; v += pasJ) t.push({ value: v });
            axis.ticks = t;
          },
          ticks: { color: '#5f6670', padding: 8, maxRotation: 0, autoSkip: true, autoSkipPadding: 14, font: { size: 11 }, callback: v => dateCourte(debut + v * JOUR) }
        },
        y: {
          type: 'linear', min: 0, max: ymax, stack: 'frise', stackWeight: 3.2, position: 'left', stacked: true,
          grid: { color: '#eef0f3' }, border: { display: false },
          ticks: { color: '#5f6670', stepSize: pas, font: { size: 11 } },
          title: { display: true, text: 'Pluie (mm)', color: '#3a3f47', font: { size: 11, weight: '700' } }
        },
        risque: {
          type: 'linear', min: 0, max: 1, stack: 'frise', stackWeight: 0.6, position: 'left', offset: false,
          grid: { display: false }, border: { display: false },
          ticks: { display: false },
          title: { display: true, text: titreFrise || 'Risque', color: '#3a3f47', font: { size: 11, weight: '700' } }
        }
      }
    },
    plugins: [frise]
  });
  try { enableChartZoom(chart); } catch (error) { console.warn(error); }
  return chart;
}
