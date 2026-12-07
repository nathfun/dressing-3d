// Données du dressing : vêtements, tenues, lessive, suggestions. Stockage IndexedDB.
import { loadImage } from './lens.js';

export const TYPES = {
  tshirt: { label: 'T-shirt', groupe: 'hauts', seuil: 1 },
  pull: { label: 'Pull / chemise', groupe: 'hauts', seuil: 3 },
  veste: { label: 'Veste', groupe: 'vestes', seuil: 10 },
  pantalon: { label: 'Pantalon', groupe: 'bas', seuil: 5 },
  short: { label: 'Short', groupe: 'bas', seuil: 3 },
  chaussures: { label: 'Chaussures', groupe: 'chaussures', seuil: Infinity },
};
export const GROUPES = [
  ['tout', 'Tout'],
  ['hauts', 'Hauts'],
  ['vestes', 'Vestes'],
  ['bas', 'Bas'],
  ['chaussures', 'Chaussures'],
  ['sales', 'À laver'],
];

const DEMO = [
  { nom: 'T-shirt blanc', type: 'tshirt', couleur: '#f2f2ee' },
  { nom: 'T-shirt noir', type: 'tshirt', couleur: '#1d1d1f' },
  { nom: 'Marinière', type: 'tshirt', couleur: '#f4f1ea', motif: 'rayures' },
  { nom: 'Pull bleu marine', type: 'pull', couleur: '#1f2a44' },
  { nom: 'Chemise à carreaux', type: 'pull', couleur: '#b23a3a', motif: 'carreaux' },
  { nom: 'Jean brut', type: 'pantalon', couleur: '#2b3a5c' },
  { nom: 'Chino beige', type: 'pantalon', couleur: '#c8b28a' },
  { nom: 'Short gris', type: 'short', couleur: '#7d7f85' },
  { nom: 'Veste en jean', type: 'veste', couleur: '#5a7bb0' },
  { nom: 'Veste kaki', type: 'veste', couleur: '#5b6142' },
  { nom: 'Baskets blanches', type: 'chaussures', couleur: '#f5f5f5' },
  { nom: 'Bottines marron', type: 'chaussures', couleur: '#5a3a22' },
].map((d, i) => ({ ...d, id: `demo${i + 1}`, demo: true, ports: 0 }));

// ---------- IndexedDB ----------
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('dressing3d', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const r = db.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function idbSet(key, value) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const ITEMS_KEY = 'vetements.v2';
export async function loadItems() {
  try {
    const items = await idbGet(ITEMS_KEY);
    if (items) return items;
    // première ouverture (ou reprise de la v1) : ses vêtements + ceux de démo
    const v1 = (await idbGet('dressing3d.vetements.v1')) || [];
    return [...v1.map((i) => ({ ports: 0, ...i })), ...DEMO];
  } catch {
    return [...DEMO];
  }
}
export async function saveItems(items) {
  try {
    await idbSet(ITEMS_KEY, items);
  } catch (e) {
    console.warn('Sauvegarde impossible', e);
  }
}
export async function loadOutfits() {
  try {
    return (await idbGet('tenues.v1')) || [];
  } catch {
    return [];
  }
}
export async function saveOutfits(o) {
  try {
    await idbSet('tenues.v1', o);
  } catch {}
}

// ---------- Lessive ----------
export function estSale(item) {
  return (item.ports || 0) >= (TYPES[item.type]?.seuil ?? Infinity);
}
export function portsRestants(item) {
  const s = TYPES[item.type]?.seuil ?? Infinity;
  return s === Infinity ? null : Math.max(0, s - (item.ports || 0));
}

// ---------- Illustration pour les vêtements sans photo ----------
const SHAPES = {
  tshirt: 'M70 30l30 14 30-14 50 34-20 30-22-10v110H62V84L40 94 20 64z',
  pull: 'M70 26l30 12 30-12 50 34-8 136h-22l-8-110v118H58V86l-8 110H28L20 60z',
  veste: 'M68 24l32 26 32-26 50 34-8 136h-26v-8H96V60h8v126H72v8H46L38 58z',
  pantalon: 'M58 20h84l10 180h-40l-12-110-12 110H48z',
  short: 'M50 50h100l10 90h-50l-10-46-10 46H40z',
  chaussures: 'M24 140c0-28 8-56 26-56l26 28c18 10 56 10 84 18 18 8 26 18 26 34H24z',
};
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}
export function illustration(item) {
  const c = item.couleur || '#888';
  const stroke = lum(c) > 200 ? '#cfc6bc' : 'rgba(0,0,0,.12)';
  let pattern = '';
  let fill = c;
  if (item.motif === 'rayures') {
    pattern = `<pattern id="p" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="${c}"/><rect width="12" height="5" fill="#1f2a44"/></pattern>`;
    fill = 'url(#p)';
  } else if (item.motif === 'carreaux') {
    pattern = `<pattern id="p" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="${c}"/><rect width="5" height="16" fill="rgba(0,0,0,.28)"/><rect width="16" height="5" fill="rgba(0,0,0,.28)"/></pattern>`;
    fill = 'url(#p)';
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 220"><defs>${pattern}</defs><path d="${SHAPES[item.type] || SHAPES.tshirt}" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
export function imageOf(item) {
  return item.photo || illustration(item);
}

// ---------- Analyse d'une photo ----------
/**
 * Couleur dominante du vêtement (on ignore la couleur des bords = le fond)
 * + version de la photo pour le dressing (carrée si amateur, cadrage d'origine si vitrine).
 */
export async function analysePhoto(file, { vitrine = false } = {}) {
  const img = await loadImage(file);
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  const S = 96;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const side = Math.min(W, H);
  ctx.drawImage(img, (W - side) / 2, (H - side) / 2, side, side, 0, 0, S, S);
  const { data } = ctx.getImageData(0, 0, S, S);

  let br = 0, bg = 0, bb = 0, bn = 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (x > 4 && x < S - 5 && y > 4 && y < S - 5) continue;
      const i = (y * S + x) * 4;
      br += data[i]; bg += data[i + 1]; bb += data[i + 2]; bn++;
    }
  }
  br /= bn; bg /= bn; bb /= bn;
  const buckets = new Map();
  for (let y = S * 0.2; y < S * 0.8; y++) {
    for (let x = S * 0.2; x < S * 0.8; x++) {
      const i = ((y | 0) * S + (x | 0)) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (Math.hypot(r - br, g - bg, b - bb) < 40) continue;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += r; e.g += g; e.b += b;
      buckets.set(key, e);
    }
  }
  let best = null;
  for (const e of buckets.values()) if (!best || e.n > best.n) best = e;
  const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
  const couleur = best
    ? `#${hex(best.r / best.n)}${hex(best.g / best.n)}${hex(best.b / best.n)}`
    : `#${hex(br)}${hex(bg)}${hex(bb)}`;

  const out = document.createElement('canvas');
  if (vitrine) {
    const k = Math.min(1, 520 / Math.max(W, H));
    out.width = Math.round(W * k);
    out.height = Math.round(H * k);
    const o = out.getContext('2d');
    o.drawImage(img, 0, 0, out.width, out.height);
    detourerFond(o, out.width, out.height);
    return { couleur, photo: out.toDataURL('image/png') };
  } else {
    out.width = out.height = 360;
    out.getContext('2d').drawImage(img, (W - side) / 2, (H - side) / 2, side, side, 0, 0, 360, 360);
  }
  return { couleur, photo: out.toDataURL('image/jpeg', 0.85) };
}

/**
 * Détourage des photos produit (fond uni, souvent blanc) : on « remplit » le fond
 * depuis les bords et on le rend transparent, pour un rendu collage façon Acloset.
 */
function detourerFond(ctx, w, h, tol = 28) {
  const im = ctx.getImageData(0, 0, w, h);
  const d = im.data;
  // couleur de fond = moyenne des coins
  let r0 = 0, g0 = 0, b0 = 0;
  const corners = [0, w - 1, (h - 1) * w, h * w - 1];
  for (const k of corners) { r0 += d[k * 4]; g0 += d[k * 4 + 1]; b0 += d[k * 4 + 2]; }
  r0 /= 4; g0 /= 4; b0 /= 4;
  const near = (k) => Math.abs(d[k * 4] - r0) + Math.abs(d[k * 4 + 1] - g0) + Math.abs(d[k * 4 + 2] - b0) < tol * 3;
  const seen = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  let removed = 0;
  while (stack.length) {
    const k = stack.pop();
    if (seen[k]) continue;
    seen[k] = 1;
    if (!near(k) && d[k * 4 + 3] > 0) continue;
    d[k * 4 + 3] = 0;
    removed++;
    const x = k % w;
    if (x > 0) stack.push(k - 1);
    if (x < w - 1) stack.push(k + 1);
    if (k >= w) stack.push(k - w);
    if (k < w * (h - 1)) stack.push(k + w);
  }
  // si on a tout effacé (fond pas uni), on annule
  if (removed > w * h * 0.95) return;
  // adoucit le bord : pixels opaques voisins du fond -> semi-transparents
  for (let k = 0; k < w * h; k++) {
    if (!d[k * 4 + 3]) continue;
    const x = k % w;
    const n = (x > 0 && !d[(k - 1) * 4 + 3]) + (x < w - 1 && !d[(k + 1) * 4 + 3]) + (k >= w && !d[(k - w) * 4 + 3]) + (k < w * (h - 1) && !d[(k + w) * 4 + 3]);
    if (n) d[k * 4 + 3] = 255 - n * 50;
  }
  ctx.putImageData(im, 0, 0);
}

// ---------- Suggestions ----------
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** Ce qu'il faut porter selon la température ressentie (°C). */
export function besoinsMeteo(temp) {
  if (temp == null) return { haut: ['tshirt', 'pull'], bas: ['pantalon'], veste: 0.5 };
  if (temp < 10) return { haut: ['pull'], bas: ['pantalon'], veste: 1 };
  if (temp < 16) return { haut: ['pull', 'tshirt'], bas: ['pantalon'], veste: 0.8 };
  if (temp < 22) return { haut: ['tshirt', 'pull'], bas: ['pantalon'], veste: 0.3 };
  if (temp < 26) return { haut: ['tshirt'], bas: ['pantalon', 'short'], veste: 0 };
  return { haut: ['tshirt'], bas: ['short', 'pantalon'], veste: 0 };
}

/**
 * Propose une tenue cohérente avec ce qui est propre : haut + bas + chaussures (+ veste s'il fait frais).
 * Favorise les pièces peu portées récemment et un contraste clair / foncé entre haut et bas.
 */
export function proposerTenue(items, temp = null, exclure = []) {
  const propres = items.filter((i) => !estSale(i));
  const besoin = besoinsMeteo(temp);
  const fraicheur = (i) => (i.dernierPort ? (Date.now() - i.dernierPort) / 864e5 : 30);
  const choisir = (cands) => {
    if (!cands.length) return null;
    const pool = cands.filter((c) => !exclure.includes(c.id));
    const list = pool.length ? pool : cands;
    // tirage pondéré : plus une pièce n'a pas été portée, plus elle a de chances
    const poids = list.map((c) => 1 + Math.min(fraicheur(c), 14));
    let r = Math.random() * poids.reduce((a, b) => a + b, 0);
    for (let k = 0; k < list.length; k++) if ((r -= poids[k]) <= 0) return list[k];
    return list[list.length - 1];
  };
  const haut =
    choisir(propres.filter((i) => i.type === besoin.haut[0])) ||
    choisir(propres.filter((i) => besoin.haut.includes(i.type))) ||
    choisir(propres.filter((i) => TYPES[i.type].groupe === 'hauts'));
  let basCands = propres.filter((i) => besoin.bas.includes(i.type));
  if (!basCands.length) basCands = propres.filter((i) => TYPES[i.type].groupe === 'bas');
  if (haut) {
    basCands = basCands
      .map((b) => ({ b, d: Math.abs(lum(b.couleur) - lum(haut.couleur)) }))
      .sort((x, y) => y.d - x.d)
      .slice(0, Math.max(1, Math.ceil(basCands.length / 2)))
      .map((x) => x.b);
  }
  const bas = choisir(basCands);
  const chaussures = choisir(propres.filter((i) => i.type === 'chaussures'));
  const veste = Math.random() < besoin.veste ? choisir(propres.filter((i) => i.type === 'veste')) : null;
  return { haut, veste, bas, chaussures };
}

export function slotOf(item) {
  const g = TYPES[item.type]?.groupe;
  return g === 'hauts' ? 'haut' : g === 'vestes' ? 'veste' : g === 'bas' ? 'bas' : 'chaussures';
}
