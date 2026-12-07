// Dressing : vêtements de départ + vêtements ajoutés (sauvegardés dans le navigateur)

const STORAGE_KEY = 'dressing3d.vetements.v1';

export const DEFAULT_ITEMS = [
  { id: 'd1', nom: 'T-shirt blanc', type: 'tshirt', couleur: '#f2f2ee' },
  { id: 'd2', nom: 'T-shirt noir', type: 'tshirt', couleur: '#1d1d1f' },
  { id: 'd3', nom: 'Marinière', type: 'tshirt', couleur: '#f4f1ea', motif: 'rayures' },
  { id: 'd4', nom: 'Pull bleu marine', type: 'pull', couleur: '#1f2a44' },
  { id: 'd5', nom: 'Chemise à carreaux', type: 'pull', couleur: '#b23a3a', motif: 'carreaux' },
  { id: 'd6', nom: 'Jean brut', type: 'pantalon', couleur: '#2b3a5c', matiere: 'jean' },
  { id: 'd7', nom: 'Chino beige', type: 'pantalon', couleur: '#c8b28a' },
  { id: 'd8', nom: 'Short gris', type: 'short', couleur: '#7d7f85' },
  { id: 'd9', nom: 'Veste en jean', type: 'veste', couleur: '#5a7bb0', matiere: 'jean' },
  { id: 'd10', nom: 'Veste kaki', type: 'veste', couleur: '#5b6142' },
  { id: 'd11', nom: 'Baskets blanches', type: 'chaussures', couleur: '#f5f5f5' },
  { id: 'd12', nom: 'Bottines marron', type: 'chaussures', couleur: '#5a3a22' },
];

export function loadItems() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return [...DEFAULT_ITEMS, ...saved];
  } catch {
    return [...DEFAULT_ITEMS];
  }
}

export function saveCustomItems(items) {
  const custom = items.filter((i) => !i.id.startsWith('d'));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
  } catch {
    // quota dépassé : on garde en mémoire seulement
  }
}

/**
 * Analyse une photo : miniature + couleur dominante du vêtement.
 * On regarde le centre de l'image (le vêtement) et on ignore les pixels
 * proches de la couleur des bords (le fond : lit, sol...).
 */
export async function analysePhoto(file) {
  const bmp = await createImageBitmap(file);
  const S = 96;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const side = Math.min(bmp.width, bmp.height);
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, S, S);
  const { data } = ctx.getImageData(0, 0, S, S);

  // couleur moyenne des bords = fond
  let br = 0, bg = 0, bb = 0, bn = 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (x > 4 && x < S - 5 && y > 4 && y < S - 5) continue;
      const i = (y * S + x) * 4;
      br += data[i]; bg += data[i + 1]; bb += data[i + 2]; bn++;
    }
  }
  br /= bn; bg /= bn; bb /= bn;

  // histogramme des couleurs du centre, hors fond
  const buckets = new Map();
  for (let y = S * 0.2; y < S * 0.8; y++) {
    for (let x = S * 0.2; x < S * 0.8; x++) {
      const i = ((y | 0) * S + (x | 0)) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const dist = Math.hypot(r - br, g - bg, b - bb);
      if (dist < 40) continue;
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

  // miniature pour la carte du dressing
  const t = document.createElement('canvas');
  t.width = t.height = 160;
  t.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  const photo = t.toDataURL('image/jpeg', 0.75);
  return { couleur, photo };
}

/** « Surprends-moi » : une tenue cohérente (haut + bas + chaussures, parfois une veste). */
export function randomOutfit(items) {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const by = (types) => items.filter((i) => types.includes(i.type));
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  };
  const haut = pick(by(['tshirt', 'pull']));
  // contraste : haut clair -> bas plutôt foncé, et inversement
  const bas = by(['pantalon', 'short']).sort(
    (a, b) => Math.abs(lum(b.couleur) - lum(haut.couleur)) - Math.abs(lum(a.couleur) - lum(haut.couleur)),
  );
  const outfit = [haut, pick(bas.slice(0, Math.max(1, Math.ceil(bas.length / 2))))];
  const chaussures = by(['chaussures']);
  if (chaussures.length) outfit.push(pick(chaussures));
  const vestes = by(['veste']);
  if (vestes.length && Math.random() < 0.5) outfit.push(pick(vestes));
  return outfit.filter(Boolean);
}
