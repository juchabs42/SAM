// Modèles maladies — affichage commun (tavelure, Colletotrichum) :
// trois tuiles de synthèse au-dessus du graphique, une frise des risques au-dessus de la pluie,
// et l'explication du calcul repliée sous le graphique.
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
    const xn = o.maintenant ? x.getPixelForValue(o.maintenant) : null;
    g.save();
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
      const x1 = Math.max(a.left, x.getPixelForValue(p.debutMs));
      const x2 = Math.min(a.right, x.getPixelForValue(p.finMs));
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

/**
 * Graphique « frise des risques + pluie par jour ».
 * periodes : [{ debutMs, finMs, teinte, prevision, etiquette, lignes: [texte du détail] }]
 * pluie / pluiePrevue : [{ jour: 'AAAA-MM-JJ', mm }]
 */
export function dessinerFrise(canvas, { debut, fin, periodes, pluie, pluiePrevue, maintenant, titreFrise }) {
  const bar = p => ({ x: jourMs(p.jour) + JOUR / 2, y: Number(p.mm) });
  const mesuree = (pluie || []).map(bar);
  const prevue = (pluiePrevue || []).map(bar);
  const parJour = new Map();
  [...mesuree, ...prevue].forEach(p => parJour.set(p.x, (parJour.get(p.x) || 0) + p.y));
  const pas = [2, 5, 10, 20, 50].find(s => Math.max(4, ...parJour.values()) / s <= 4) || 50;
  const ymax = Math.ceil(Math.max(4, ...parJour.values()) * 1.08 / pas) * pas;
  const jours = Math.round((fin - debut) / JOUR);
  const pasJ = jours > 150 ? 30 : jours > 70 ? 14 : jours > 30 ? 7 : jours > 14 ? 3 : 1;
  const points = periodes.map(p => ({ x: (p.debutMs + p.finMs) / 2, y: 0.5, p }));
  const largeur = Math.max(2, Math.min(14, (canvas.parentElement?.clientWidth || 800) / Math.max(1, jours) * 0.7));
  return new window.Chart(canvas, {
    data: {
      datasets: [
        { type: 'bar', label: 'Pluie', data: mesuree, yAxisID: 'y', backgroundColor: '#3b82c4', borderRadius: 3, barThickness: largeur, stack: 'pluie', order: 2 },
        { type: 'bar', label: 'Pluie prévue', data: prevue, yAxisID: 'y', backgroundColor: 'rgba(59, 130, 196, .28)', borderColor: '#3b82c4', borderWidth: { top: 1.5, left: 1.5, right: 1.5, bottom: 0 }, borderRadius: 3, barThickness: largeur, stack: 'pluie', order: 2 },
        { type: 'scatter', label: 'Risque', data: points, yAxisID: 'risque', pointRadius: 0, pointHoverRadius: 0, pointHitRadius: 14, order: 1 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      layout: { padding: { top: 18 } },
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      plugins: {
        legend: { display: false },
        malFrise: { periodes, maintenant },
        tooltip: {
          backgroundColor: '#1e2126', padding: 10, cornerRadius: 8, boxPadding: 4,
          titleFont: { weight: '700' }, bodyFont: { size: 12 },
          filter: it => it.datasetIndex === 2 || it.parsed.y > 0,
          callbacks: {
            title: items => {
              const it = items[0];
              if (it.datasetIndex === 2) return it.raw.p.titre;
              return jourLong(it.raw.x);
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
          type: 'linear', min: debut, max: fin,
          grid: { color: '#eef0f3', drawTicks: false },
          border: { display: false },
          afterBuildTicks: axis => {
            const t = [];
            for (let v = debut; v <= fin; v += pasJ * JOUR) t.push({ value: v });
            axis.ticks = t;
          },
          ticks: { color: '#5f6670', padding: 8, maxRotation: 0, autoSkip: true, autoSkipPadding: 14, font: { size: 11 }, callback: v => dateCourte(v) }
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
}
