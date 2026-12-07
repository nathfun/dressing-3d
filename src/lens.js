// Recherche « Google Lens » : photo prise à l'arrache -> photo produit propre, via le serveur du NAS

const SETTINGS_KEY = 'dressing3d.serveur.v1';

export function getSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  } catch {
    return {};
  }
}
export function saveSettings(s) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}
export function serverConfigured() {
  return !!getSettings().url;
}

function api(pathname) {
  const base = (getSettings().url || '').replace(/\/+$/, '');
  return `${base}${pathname}`;
}
function headers(extra = {}) {
  const t = getSettings().token;
  return t ? { 'X-App-Token': t, ...extra } : extra;
}

export async function checkServer() {
  const r = await fetch(api('/api/health'), { headers: headers() });
  if (!r.ok) throw new Error(`Serveur injoignable (${r.status})`);
  return r.json();
}

export function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible'));
    img.src = url;
  });
}

/** Redimensionne et compresse en JPEG sous la limite (SerpApi : 500 Ko). */
export async function compressForSearch(file, maxBytes = 480 * 1024) {
  const img = await loadImage(file);
  let side = 1280;
  let quality = 0.85;
  for (let i = 0; i < 8; i++) {
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    if (blob.size <= maxBytes) return blob;
    side *= 0.8;
    quality = Math.max(0.6, quality - 0.05);
  }
  throw new Error('Impossible de réduire la photo sous 500 Ko');
}

export async function searchLens(file) {
  const blob = await compressForSearch(file);
  const r = await fetch(api('/api/lens'), {
    method: 'POST',
    headers: headers({ 'Content-Type': 'image/jpeg' }),
    body: blob,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.erreur || `Recherche impossible (${r.status})`);
  return data;
}

/** Télécharge l'image produit choisie (via le serveur) et la recadre sur fond blanc. */
export async function fetchProductPhoto(imageUrl, maxSide = 640) {
  const r = await fetch(api(`/api/image?url=${encodeURIComponent(imageUrl)}`), { headers: headers() });
  if (!r.ok) throw new Error('Image produit indisponible');
  const blob = await r.blob();
  const img = await loadImage(blob);
  const w = img.naturalWidth || 400;
  const h = img.naturalHeight || 480;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const out = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  return out;
}

/** Devine le type de vêtement à partir du titre du produit. */
export function guessType(titre = '') {
  const t = titre.toLowerCase();
  const rules = [
    ['chaussures', /basket|sneaker|chaussure|boot|bottine|mocassin|derby|running|trainer|shoe/],
    ['veste', /veste|blouson|manteau|parka|doudoune|jacket|coat|overshirt|surchemise|bomber|trench/],
    ['short', /\bshort|bermuda/],
    ['pantalon', /jean|pantalon|chino|jogging|jogger|cargo|trouser|pants|denim/],
    ['pull', /pull|sweat|zip|maille|knit|cardigan|hoodie|capuche|col roul|chemise|shirt manches longues|long sleeve|jumper|sweater/],
    ['tshirt', /t-shirt|tee|tshirt|polo|débardeur|top/],
  ];
  for (const [type, re] of rules) if (re.test(t)) return type;
  return null;
}

/** Photo en pied de l'utilisateur, réduite pour l'essayage. */
export async function preparePersonPhoto(file, maxSide = 1024) {
  const img = await loadImage(file);
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}

const CATEGORIES = { tshirt: 'tops', pull: 'tops', veste: 'tops', pantalon: 'bottoms', short: 'bottoms' };

/** Essayage IA : renvoie une image (data URL) de la personne habillée. */
export async function tryOn(personne, items) {
  const vetements = items
    .filter((i) => i.photo && CATEGORIES[i.type])
    .map((i) => ({ image: i.photo, categorie: CATEGORIES[i.type] }));
  if (!vetements.length) throw new Error('Aucun vêtement avec photo à essayer');
  const r = await fetch(api('/api/essayage'), {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ personne, vetements }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.erreur || `Essayage impossible (${r.status})`);
  return data;
}
