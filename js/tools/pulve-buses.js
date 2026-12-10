// Buses de pulvérisateur : débit d'une buse (L/min) selon la pression (bar) et plage de pression optimale.
// Tables reprises de l'ancien outil « Aide au réglage du pulvérisateur » de SAM (sudagrometeo.fr, conçu avec
// Renaud Cavalier, Chambre d'agriculture du Gard, et Christophe Auvergne, Chambre d'agriculture de l'Hérault).
// Corrections de valeurs manifestement erronées dans l'ancienne base (relevées le 10/12/2026) :
// Albuz AVI 80 Rouge et Bleu (débits arrondis à l'unité) remplacés par les débits des mêmes couleurs ISO
// (Albuz ATI 60) ; quelques valeurs isolées hors de la courbe remplacées (ATI 60 et TVI Rouge à 22 bar,
// AVI 80 et CVI 80 Vert à 25 bar, Teejet TX B 80 Vert à 6 bar, Lechler ITR Jaune à 12 bar, Lechler TR Rouge à 9 bar).
const plage = (a, b, pas = 1) => Array.from({ length: Math.floor((b - a) / pas) + 1 }, (_, i) => a + i * pas);
const P = {
  a: plage(5, 25), b: plage(10, 25), c: plage(7, 25), vn: plage(10, 30, 2), vr5: plage(8, 12), vr4: plage(8, 16),
  t: plage(4, 20), x: plage(2, 20), l: [...plage(2, 17), 19, 20]
};
const ATI_ROUGE = '2.07 2.26 2.44 2.61 2.77 2.92 3.06 3.2 3.33 3.46 3.58 3.7 3.81 3.92 4.03 4.13 4.23 4.33 4.43 4.53 4.62';
const ATI_BLEU = '1.55 1.7 1.83 1.96 2.08 2.19 2.3 2.4 2.5 2.59 2.68 2.77 2.86 2.94 3.02 3.1 3.17 3.25 3.32 3.39 3.46';
const ATI_LILAS = '1.29 1.41 1.53 1.63 1.73 1.83 1.91 2 2.08 2.16 2.24 2.31 2.38 2.45 2.52 2.58 2.65 2.71 2.77 2.83 2.89';
const ATI_JAUNE = '1.03 1.13 1.22 1.31 1.39 1.46 1.53 1.6 1.67 1.73 1.79 1.85 1.9 1.96 2.01 2.07 2.12 2.17 2.22 2.26 2.31';
const ATI_VERT = '0.77 0.85 0.92 0.98 1.04 1.1 1.15 1.2 1.25 1.3 1.34 1.39 1.43 1.47 1.51 1.55 1.59 1.62 1.66 1.7 1.73';
const ATI_ORANGE = '0.52 0.57 0.61 0.65 0.69 0.73 0.77 0.8 0.83 0.86 0.89 0.92 0.95 0.98 1.01 1.03 1.06 1.08 1.11 1.14 1.15';
const ATI_ROSE = '0.39 0.42 0.46 0.49 0.52 0.55 0.57 0.6 0.62 0.65 0.67 0.69 0.71 0.73 0.75 0.77 0.79 0.81 0.83 0.85 0.87';
const dix = s => s.split(' ').slice(5).join(' '); // mêmes débits à partir de 10 bar
const L_ROUGE = '1.29 1.58 1.82 2.04 2.23 2.41 2.58 2.74 2.88 3.03 3.16 3.29 3.41 3.53 3.65 3.76 3.98 4.08';
const L_BLEU = '0.99 1.19 1.37 1.53 1.68 1.81 1.94 2.06 2.17 2.28 2.38 2.48 2.57 2.66 2.75 2.83 2.99 3.07';
const L_LILAS = '0.81 0.99 1.15 1.28 1.4 1.52 1.62 1.71 1.81 1.9 1.98 2.06 2.14 2.21 2.29 2.36 2.49 2.56';
const L_JAUNE = '0.65 0.8 0.92 1.03 1.13 1.22 1.3 1.38 1.45 1.53 1.6 1.67 1.73 1.79 1.85 1.9 2.01 2.07';
const L_VERT = '0.48 0.59 0.68 0.76 0.83 0.9 0.96 1.02 1.07 1.13 1.18 1.22 1.27 1.31 1.36 1.4 1.48 1.52';
const L_ORANGE = '0.32 0.39 0.45 0.51 0.54 0.6 0.64 0.68 0.72 0.75 0.78 0.82 0.85 0.88 0.91 0.93 0.99 1.01';
const L_MARRON = '1.6 1.97 2.28 2.55 2.79 3.01 3.22 3.42 3.6 3.77 3.94 4.1 4.26 4.41 4.55 4.69 4.96 5.09';
const L_OLIVE = '0.22 0.27 0.31 0.35 0.38 0.41 0.44 0.47 0.49 0.52 0.54 0.56 0.58 0.6 0.62 0.64 0.68 0.7';
const L_LAVANDE = '0.16 0.2 0.23 0.25 0.28 0.3 0.32 0.34 0.36 0.38 0.39 0.41 0.42 0.44 0.45 0.47 0.49 0.51';
// [gamme, couleur, pression optimale min, max, pressions, débits]
const DONNEES = [
  ['Albuz ATR', 'Bleu', 8, 15, 'a', '2.45 2.67 2.87 3.06 3.24 3.4 3.56 3.71 3.85 3.99 4.12 4.25 4.37 4.49 4.61 4.72 4.84 4.94 5.05 5.15 5.25'],
  ['Albuz ATR', 'Noir', 8, 15, 'a', '2 2.18 2.35 2.5 2.64 2.78 2.9 3.03 3.14 3.26 3.36 3.47 3.57 3.67 3.76 3.85 3.94 4.03 4.12 4.2 4.28'],
  ['Albuz ATR', 'Vert', 8, 15, 'a', '1.78 1.94 2.09 2.22 2.35 2.47 2.58 2.69 2.79 2.89 2.99 3.08 3.17 3.25 3.34 3.42 3.5 3.57 3.65 3.72 3.8'],
  ['Albuz ATR', 'Gris', 8, 15, 'a', '1.5 1.63 1.76 1.87 1.98 2.08 2.17 2.26 2.35 2.43 2.51 2.59 2.67 2.74 2.81 2.88 2.95 3.01 3.07 3.14 3.2'],
  ['Albuz ATR', 'Rouge', 8, 15, 'a', '1.38 1.51 1.62 1.73 1.83 1.92 2.01 2.09 2.17 2.25 2.33 2.4 2.47 2.54 2.6 2.67 2.73 2.79 2.85 2.91 2.97'],
  ['Albuz ATR', 'Orange', 8, 15, 'a', '0.99 1.08 1.17 1.24 1.32 1.39 1.45 1.51 1.57 1.63 1.69 1.74 1.79 1.84 1.89 1.94 1.99 2.03 2.07 2.12 2.16'],
  ['Albuz ATR', 'Jaune', 8, 15, 'a', '0.73 0.8 0.86 0.92 0.97 1.03 1.07 1.12 1.17 1.21 1.25 1.29 1.33 1.37 1.4 1.44 1.48 1.51 1.54 1.58 1.61'],
  ['Albuz ATR', 'Marron', 8, 15, 'a', '0.48 0.52 0.56 0.6 0.64 0.67 0.7 0.73 0.76 0.79 0.81 0.84 0.86 0.89 0.91 0.93 0.95 0.98 1 1.02 1.04'],
  ['Albuz ATR', 'Lilas', 8, 15, 'a', '0.36 0.39 0.42 0.45 0.48 0.5 0.52 0.55 0.57 0.59 0.61 0.63 0.64 0.66 0.68 0.7 0.71 0.73 0.74 0.76 0.77'],
  ['Albuz ATR', 'Blanc', 8, 15, 'a', '0.27 0.29 0.32 0.34 0.36 0.38 0.39 0.41 0.43 0.44 0.46 0.47 0.48 0.5 0.51 0.52 0.54 0.55 0.56 0.57 0.58'],
  ['Albuz AVI 80', 'Rouge', 10, 20, 'b', dix(ATI_ROUGE)],
  ['Albuz AVI 80', 'Bleu', 10, 20, 'b', dix(ATI_BLEU)],
  ['Albuz AVI 80', 'Lilas', 10, 20, 'b', dix(ATI_LILAS)],
  ['Albuz AVI 80', 'Jaune', 10, 20, 'b', dix(ATI_JAUNE)],
  ['Albuz AVI 80', 'Vert', 10, 20, 'b', dix(ATI_VERT)],
  ['Albuz AVI 80', 'Orange', 10, 20, 'b', '0.73 0.77 0.8 0.83 0.86 0.89 0.92 0.95 0.98 1.01 1.03 1.06 1.08 1.11 1.13 1.15'],
  ['Albuz ATI 60', 'Rouge', 10, 15, 'a', ATI_ROUGE], ['Albuz ATI 60', 'Bleu', 10, 15, 'a', ATI_BLEU],
  ['Albuz ATI 60', 'Lilas', 10, 15, 'a', ATI_LILAS], ['Albuz ATI 60', 'Jaune', 10, 15, 'a', ATI_JAUNE],
  ['Albuz ATI 60', 'Vert', 10, 15, 'a', ATI_VERT], ['Albuz ATI 60', 'Orange', 10, 15, 'a', ATI_ORANGE],
  ['Albuz ATI 60', 'Rose', 10, 15, 'a', ATI_ROSE],
  ['Albuz CVI 80', 'Lilas', 10, 20, 'b', dix(ATI_LILAS)], ['Albuz CVI 80', 'Jaune', 10, 20, 'b', dix(ATI_JAUNE)],
  ['Albuz CVI 80', 'Vert', 10, 20, 'b', dix(ATI_VERT)],
  ['Albuz CVI 80', 'Orange', 10, 20, 'b', '0.73 0.77 0.8 0.83 0.86 0.89 0.92 0.95 0.98 1.01 1.03 1.06 1.08 1.11 1.13 1.15'],
  ['Albuz TVI', 'Rouge', 8, 16, 'a', ATI_ROUGE], ['Albuz TVI', 'Bleu', 8, 16, 'a', ATI_BLEU],
  ['Albuz TVI', 'Lilas', 8, 16, 'a', ATI_LILAS], ['Albuz TVI', 'Jaune', 8, 16, 'a', ATI_JAUNE],
  ['Albuz TVI', 'Vert', 8, 16, 'a', ATI_VERT], ['Albuz TVI', 'Orange', 8, 16, 'a', ATI_ORANGE],
  ['Albuz TVI', 'Rose', 8, 16, 'a', ATI_ROSE],
  ['Albuz TVI', 'Violet', 8, 16, 'c', '0.31 0.33 0.35 0.37 0.38 0.4 0.42 0.43 0.45 0.46 0.48 0.49 0.5 0.52 0.53 0.54 0.55 0.57 0.58'],
  ['Nicolas VN', 'VN2-5 deux trous', 10, 30, 'vn', '0.37 0.38 0.4 0.42 0.43 0.45 0.46 0.48 0.49 0.5 0.52'],
  ['Nicolas VN', 'VN2-5 trois trous', 10, 30, 'vn', '1.46 1.58 1.72 1.83 1.95 2.06 2.15 2.22 2.32 2.4 2.52'],
  ['Nicolas VN', 'VN3 deux trous', 10, 30, 'vn', '1.28 1.4 1.51 1.61 1.71 1.8 1.88 1.96 2.02 2.11 2.2'],
  ['Nicolas VN', 'VN3 trois trous', 10, 30, 'vn', '2.06 2.22 2.43 2.59 2.73 2.9 3.02 3.14 3.3 3.4 3.52'],
  ['Nicolas VN', 'VN4 deux trous', 10, 30, 'vn', '2.04 2.24 2.42 2.59 2.75 2.9 3.03 3.16 3.3 3.4 3.49'],
  ['Nicolas VN', 'VN4 trois trous', 10, 30, 'vn', '3.81 4.18 4.49 4.84 5.13 5.45 5.78 6 6.22 6.42 6.6'],
  ['Nicolas VN', 'VN5 deux trous', 10, 30, 'vn', '2.77 3 3.22 3.46 3.66 3.88 4.05 4.23 4.38 4.54 4.7'],
  ['Nicolas VN', 'VN5 trois trous', 10, 30, 'vn', '5.48 6 6.48 6.93 7.35 7.75 8.13 8.49 8.83 9.17 9.49'],
  ['Nicolas VR', 'VR4', 8, 12, 'vr4', '0.42 0.46 0.48 0.5 0.52 0.54 0.56 0.58 0.6'],
  ['Nicolas VR', 'VR5', 8, 12, 'vr5', '0.88 0.94 0.99 1 1'],
  ['Teejet AITX B', 'Rouge', 4, 20, 't', '1.79 2 2.2 2.38 2.54 2.7 2.85 2.99 3.13 3.26 3.38 3.5 3.62 3.74 3.85 3.95 4.06'],
  ['Teejet AITX B', 'Bleu', 4, 20, 't', '1.34 1.5 1.65 1.78 1.91 2.02 2.14 2.24 2.34 2.44 2.54 2.63 2.72 2.8 2.88 2.96 3.04'],
  ['Teejet AITX B', 'Violet', 4, 20, 't', '1.12 1.25 1.37 1.48 1.58 1.67 1.77 1.85 1.93 2.01 2.09 2.16 2.23 2.3 2.37 2.43 2.49'],
  ['Teejet AITX B', 'Jaune', 4, 20, 't', '0.92 1.03 1.13 1.22 1.3 1.38 1.46 1.53 1.6 1.67 1.73 1.79 1.85 1.91 1.96 2.02 2.07'],
  ['Teejet AITX B', 'Vert', 4, 20, 't', '0.67 0.75 0.82 0.89 0.95 1.01 1.06 1.11 1.16 1.21 1.25 1.3 1.34 1.38 1.42 1.46 1.49'],
  ['Teejet AITX B', 'Orange', 4, 20, 't', '0.45 0.5 0.55 0.59 0.62 0.66 0.69 0.73 0.76 0.79 0.82 0.84 0.87 0.89 0.92 0.94 0.97'],
  ['Teejet TX B 80', 'Rouge', 2, 20, 'x', '1.29 1.58 1.82 2.03 2.23 2.4 2.57 2.72 2.87 3.01 3.14 3.27 3.39 3.51 3.62 3.73 3.84 3.94 4.04'],
  ['Teejet TX B 80', 'Bleu', 2, 20, 'x', '0.97 1.18 1.37 1.53 1.67 1.8 1.93 2.04 2.15 2.25 2.35 2.45 2.54 2.63 2.72 2.8 2.88 2.96 3.03'],
  ['Teejet TX B 80', 'Jaune', 2, 20, 'x', '0.65 0.79 0.9 1.01 1.1 1.18 1.26 1.33 1.4 1.47 1.53 1.59 1.65 1.7 1.75 1.81 1.86 1.9 1.95'],
  ['Teejet TX B 80', 'Vert', 2, 20, 'x', '0.49 0.59 0.68 0.75 0.82 0.89 0.94 1 1.05 1.1 1.15 1.19 1.23 1.28 1.32 1.35 1.39 1.43 1.46'],
  ['Teejet TX B 80', 'Orange', 2, 20, 'x', '0.33 0.39 0.45 0.5 0.54 0.58 0.62 0.65 0.68 0.71 0.74 0.77 0.79 0.82 0.84 0.87 0.89 0.91 0.93'],
  ['Teejet TX B 80', 'Marron', 2, 20, 'x', '0.22 0.26 0.3 0.33 0.36 0.39 0.41 0.43 0.45 0.47 0.49 0.51 0.53 0.55 0.56 0.58 0.59 0.61 0.62'],
  ['Teejet TX B 80', 'Violet', 2, 20, 'x', '0.16 0.2 0.22 0.25 0.27 0.28 0.3 0.32 0.33 0.35 0.36 0.37 0.38 0.4 0.41 0.42 0.43 0.44 0.45'],
  ['Lechler TR', 'Marron', 2, 20, 'l', '1.57 1.94 2.25 2.5 2.74 2.96 3.17 3.36 3.54 3.71 3.88 4.04 4.19 4.34 4.48 4.62 4.88 5.01'],
  ['Lechler TR', 'Rouge', 2, 20, 'l', '1.26 1.55 1.8 2.02 2.21 2.37 2.53 2.68 2.83 2.97 3.1 3.23 3.35 3.47 3.58 3.69 3.9 4'],
  ['Lechler TR', 'Bleu', 2, 20, 'l', '0.96 1.17 1.35 1.52 1.64 1.79 1.91 2.03 2.14 2.24 2.34 2.44 2.53 2.62 2.7 2.79 2.94 3.02'],
  ['Lechler TR', 'Jaune', 2, 20, 'l', '0.63 0.78 0.9 1.01 1.11 1.19 1.27 1.35 1.42 1.49 1.56 1.62 1.68 1.74 1.8 1.86 1.96 2.01'],
  ['Lechler TR', 'Vert', 2, 20, 'l', L_VERT],
  ['Lechler TR', 'Orange', 2, 20, 'l', '0.32 0.39 0.45 0.51 0.55 0.6 0.64 0.68 0.72 0.75 0.78 0.82 0.85 0.88 0.91 0.93 0.99 1.01'],
  ['Lechler TR', 'Noir', 2, 20, 'l', L_OLIVE],
  ['Lechler TR', 'Rose', 2, 20, 'l', '0.16 0.2 0.23 0.25 0.28 0.3 0.32 0.34 0.36 0.38 0.39 0.41 0.42 0.44 0.45 0.47 0.49 0.51'],
  ['Lechler ITR', 'Jaune', 2, 20, 'l', '0.63 0.78 0.9 1.01 1.11 1.19 1.27 1.35 1.42 1.49 1.56 1.62 1.68 1.74 1.8 1.86 1.96 2.01'],
  ['Lechler ITR', 'Vert', 2, 20, 'l', L_VERT],
  ['Lechler ITR', 'Orange', 2, 20, 'l', '0.32 0.39 0.45 0.51 0.55 0.6 0.64 0.68 0.72 0.75 0.78 0.82 0.85 0.88 0.91 0.93 0.99 1.01'],
  ['Lechler ID 90', 'Gris', 8, 15, 'l', '1.93 2.36 2.73 3.05 3.34 3.61 3.86 4.09 4.32 4.52 4.72 4.91 5.1 5.28 5.45 5.62 5.94 6.09'],
  ['Lechler ID 90', 'Marron', 8, 15, 'l', L_MARRON], ['Lechler ID 90', 'Rouge', 8, 15, 'l', L_ROUGE],
  ['Lechler ID 90', 'Bleu', 8, 15, 'l', L_BLEU], ['Lechler ID 90', 'Lilas', 8, 15, 'l', L_LILAS],
  ['Lechler ID 90', 'Jaune', 8, 15, 'l', L_JAUNE], ['Lechler ID 90', 'Vert', 8, 15, 'l', L_VERT],
  ['Lechler ID 90', 'Orange', 8, 15, 'l', L_ORANGE],
  ['Lechler TR 80', 'Marron', 8, 15, 'l', L_MARRON], ['Lechler TR 80', 'Rouge', 8, 15, 'l', L_ROUGE],
  ['Lechler TR 80', 'Bleu', 8, 15, 'l', L_BLEU], ['Lechler TR 80', 'Jaune', 8, 15, 'l', L_JAUNE],
  ['Lechler TR 80', 'Vert', 8, 15, 'l', L_VERT], ['Lechler TR 80', 'Orange', 8, 15, 'l', L_ORANGE],
  ['Lechler TR 80', 'Olive', 8, 15, 'l', L_OLIVE], ['Lechler TR 80', 'Lavande', 8, 15, 'l', L_LAVANDE],
  ['Lechler IDK 90', 'Bleu', 2, 15, 'l', L_BLEU], ['Lechler IDK 90', 'Lilas', 2, 15, 'l', L_LILAS],
  ['Lechler IDK 90', 'Jaune', 2, 15, 'l', L_JAUNE], ['Lechler IDK 90', 'Vert', 2, 15, 'l', L_VERT],
  ['Lechler IDK 90', 'Orange', 2, 15, 'l', L_ORANGE], ['Lechler IDK 90', 'Olive', 2, 15, 'l', L_OLIVE],
  ['Lechler AD 90', 'Rouge', 2, 15, 'l', L_ROUGE], ['Lechler AD 90', 'Bleu', 2, 15, 'l', L_BLEU],
  ['Lechler AD 90', 'Jaune', 2, 15, 'l', L_JAUNE],
  ['Lechler ITR 80', 'Jaune', 15, 20, 'l', L_JAUNE], ['Lechler ITR 80', 'Vert', 15, 20, 'l', L_VERT],
  ['Lechler ITR 80', 'Orange', 15, 20, 'l', L_ORANGE]
];
export const BUSES = DONNEES.map(([gamme, couleur, optMin, optMax, p, q], i) => {
  const debits = q.split(' ').map(Number);
  const pressions = P[p];
  if (pressions.length !== debits.length) console.warn('Buse incohérente', gamme, couleur);
  return { id: `b${i + 1}`, gamme, couleur, optMin, optMax, points: pressions.map((pr, k) => [pr, debits[k]]) };
});
/** Débit d'une buse à une pression (L/min), null hors de sa table. */
export function debitBuse(buse, pression) {
  const pt = buse.points.find(([p]) => p === pression);
  if (pt) return pt[1];
  const i = buse.points.findIndex(([p]) => p > pression);
  if (i <= 0) return null;
  const [p0, q0] = buse.points[i - 1]; const [p1, q1] = buse.points[i];
  return q0 + (q1 - q0) * (pression - p0) / (p1 - p0); // interpolation (ex. 18 bar pour Lechler)
}
