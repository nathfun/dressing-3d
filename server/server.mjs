// Serveur du dressing (à lancer sur le NAS) — Node 18+ et aucune dépendance.
//
//  POST /api/lens        corps : image JPEG/PNG brute (≤ 500 Ko)  → produits qui ressemblent (Google Lens via SerpApi)
//  GET  /api/image?url=  récupère l'image produit choisie (évite les blocages CORS / hotlink)
//  POST /api/essayage   JSON { personne, vetements: [{ image, categorie }] } → photo de toi habillé (IA)
//  GET  /api/health      état du serveur
//  (optionnel) sert aussi l'app construite si STATIC_DIR est défini
//
// Variables d'environnement :
//  SERPAPI_KEY     clé SerpApi (sans clé : mode démo avec des résultats simulés)
//  FAL_KEY         clé fal.ai pour l'essayage virtuel FASHN (sans clé : essayage en mode démo)
//  APP_TOKEN       mot de passe partagé avec l'app (en-tête X-App-Token), obligatoire hors démo
//  ALLOWED_ORIGIN  origine autorisée, ex. https://nathfun.github.io (par défaut *)
//  PORT            port d'écoute (8787 par défaut)
//  LENS_COUNTRY    pays des résultats (fr par défaut)
//  STATIC_DIR      dossier dist/ de l'app, pour tout servir depuis le NAS

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.SERPAPI_KEY || '';
const TOKEN = process.env.APP_TOKEN || '';
const ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const COUNTRY = process.env.LENS_COUNTRY || 'fr';
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : '';
const FAL_KEY = process.env.FAL_KEY || '';
const DEMO = !KEY;
const TRYON_DEMO = !FAL_KEY;

if ((!DEMO || !TRYON_DEMO) && !TOKEN) {
  console.error('APP_TOKEN est obligatoire dès qu’une clé d’API est définie (sinon n’importe qui peut user ton quota).');
  process.exit(1);
}

const MAX_UPLOAD = 500 * 1024; // limite SerpApi
const MAX_IMAGE = 6 * 1024 * 1024;

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  res.writeHead(status, {
    'Access-Control-Allow-Origin': ORIGIN,
    'Access-Control-Allow-Headers': 'Content-Type, X-App-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Content-Type': isBuf ? 'application/octet-stream' : 'application/json; charset=utf-8',
    ...headers,
  });
  res.end(isBuf ? body : JSON.stringify(body));
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Image trop lourde'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function authorized(req) {
  if (DEMO && TRYON_DEMO && !TOKEN) return true;
  return req.headers['x-app-token'] === TOKEN;
}

// ---- Google Lens via SerpApi ----
async function lensSearch(imageBuf, mime) {
  const form = new FormData();
  form.append('image', new Blob([imageBuf], { type: mime }), 'photo.jpg');
  form.append('api_key', KEY);
  const up = await fetch('https://serpapi.com/image', { method: 'POST', body: form });
  const upJson = await up.json().catch(() => ({}));
  if (!up.ok || !upJson.image_id) {
    throw Object.assign(new Error(upJson.error || `Envoi de l’image refusé (${up.status})`), { status: 502 });
  }
  const params = new URLSearchParams({
    engine: 'google_lens',
    image_id: upJson.image_id,
    type: 'visual_matches',
    country: COUNTRY,
    hl: 'fr',
    api_key: KEY,
  });
  const r = await fetch(`https://serpapi.com/search.json?${params}`);
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) {
    throw Object.assign(new Error(data.error || `Recherche Lens échouée (${r.status})`), { status: 502 });
  }
  return normalize(data.visual_matches || []);
}

function normalize(matches) {
  return matches
    .filter((m) => m.image || m.thumbnail)
    .slice(0, 12)
    .map((m) => ({
      titre: m.title || '',
      source: m.source || '',
      lien: m.link || '',
      image: m.image || m.thumbnail,
      miniature: m.thumbnail || m.image,
      prix: m.price?.value || null,
      enStock: m.in_stock ?? null,
    }));
}

// Résultats simulés (mode démo, sans clé) : des images servies par ce serveur
function demoResults(host) {
  const base = `http://${host}/api/demo-image`;
  return [
    { titre: 'Pull demi-zip en laine – Bleu marine', source: 'Boutique démo', lien: '', image: `${base}?c=1f2a44`, miniature: `${base}?c=1f2a44`, prix: '189,00 €', enStock: true },
    { titre: 'Pull col camionneur zippé – Navy', source: 'Autre boutique', lien: '', image: `${base}?c=232b3d`, miniature: `${base}?c=232b3d`, prix: '159,00 €', enStock: true },
    { titre: 'Sweat zippé coton – Noir', source: 'Démo', lien: '', image: `${base}?c=1b1b1d`, miniature: `${base}?c=1b1b1d`, prix: '95,00 €', enStock: false },
  ];
}

function demoImage(hex) {
  const c = /^[0-9a-f]{6}$/i.test(hex) ? hex : '1f2a44';
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 480"><rect width="400" height="480" fill="#fff"/>` +
      `<path d="M120 60l80 25 80-25 90 60-25 300h-40l-10-230v250H125V180l-10 230H75L50 120z" fill="#${c}"/>` +
      `<path d="M200 85v110" stroke="#444" stroke-width="6"/></svg>`,
  );
}

// ---- Essayage virtuel (FASHN v1.6 via fal.ai) ----
// Un vêtement par passage : on habille d'abord le bas, puis le haut, puis la veste.
const ORDRE = { bottoms: 0, 'one-pieces': 1, tops: 2 };
async function essayage(personne, vetements) {
  let current = personne;
  const tries = [...vetements].sort((a, b) => (ORDRE[a.categorie] ?? 3) - (ORDRE[b.categorie] ?? 3));
  for (const v of tries) {
    const r = await fetch('https://fal.run/fal-ai/fashn/tryon/v1.6', {
      method: 'POST',
      headers: { Authorization: `Key ${FAL_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model_image: current,
        garment_image: v.image,
        category: v.categorie || 'auto',
        garment_photo_type: 'flat-lay',
        mode: 'balanced',
        output_format: 'jpeg',
        sync_mode: true,
      }),
    });
    const data = await r.json().catch(() => ({}));
    const url = data.images?.[0]?.url;
    if (!r.ok || !url) {
      const msg = data.detail?.[0]?.msg || data.detail || data.error || `Essayage refusé (${r.status})`;
      throw Object.assign(new Error(typeof msg === 'string' ? msg : 'Essayage refusé'), { status: 502 });
    }
    current = url.startsWith('data:') ? url : await toDataUrl(url);
  }
  return current;
}
async function toDataUrl(url) {
  const r = await fetch(url);
  const type = r.headers.get('content-type') || 'image/jpeg';
  return `data:${type};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
}

// ---- Récupération sécurisée d'une image produit ----
function safeImageUrl(u) {
  let url;
  try {
    url = new URL(u);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  // pas d'adresses du réseau local (évite de faire du NAS un tremplin)
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[::1\])/i.test(url.hostname)) return null;
  return url;
}

async function fetchImage(u) {
  const url = safeImageUrl(u);
  if (!url) throw Object.assign(new Error('Adresse d’image invalide'), { status: 400 });
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (dressing-app)', Accept: 'image/*' },
    redirect: 'follow',
  });
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !type.startsWith('image/')) {
    throw Object.assign(new Error('Image introuvable'), { status: 502 });
  }
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_IMAGE) throw Object.assign(new Error('Image trop lourde'), { status: 413 });
  return { buf, type };
}

// ---- Fichiers statiques (optionnel) ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png' };
async function serveStatic(req, res) {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(STATIC_DIR, rel);
  if (!file.startsWith(STATIC_DIR)) return send(res, 403, { erreur: 'Interdit' });
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    send(res, 404, { erreur: 'Introuvable' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, demo: DEMO, essayageDemo: TRYON_DEMO });
    if (url.pathname === '/api/demo-image') {
      return send(res, 200, demoImage(url.searchParams.get('c') || ''), { 'Content-Type': 'image/svg+xml' });
    }
    if (url.pathname.startsWith('/api/') && !authorized(req)) return send(res, 401, { erreur: 'Mot de passe de l’app incorrect' });

    if (url.pathname === '/api/lens' && req.method === 'POST') {
      const buf = await readBody(req, MAX_UPLOAD);
      if (!buf.length) return send(res, 400, { erreur: 'Aucune image reçue' });
      const mime = req.headers['content-type'] || 'image/jpeg';
      const resultats = DEMO ? demoResults(req.headers.host) : await lensSearch(buf, mime);
      return send(res, 200, { demo: DEMO, resultats });
    }
    if (url.pathname === '/api/essayage' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 20 * 1024 * 1024)).toString('utf8') || '{}');
      const vetements = (body.vetements || []).filter((v) => v?.image).slice(0, 3);
      if (!body.personne || !vetements.length) return send(res, 400, { erreur: 'Il faut ta photo et au moins un vêtement' });
      if (TRYON_DEMO) return send(res, 200, { demo: true, image: body.personne });
      return send(res, 200, { demo: false, image: await essayage(body.personne, vetements) });
    }
    if (url.pathname === '/api/image' && req.method === 'GET') {
      const target = url.searchParams.get('url') || '';
      if (DEMO && target.includes('/api/demo-image')) {
        const c = new URL(target).searchParams.get('c') || '';
        return send(res, 200, demoImage(c), { 'Content-Type': 'image/svg+xml' });
      }
      const { buf, type } = await fetchImage(target);
      return send(res, 200, buf, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' });
    }
    if (STATIC_DIR && req.method === 'GET') return serveStatic(req, res);
    return send(res, 404, { erreur: 'Introuvable' });
  } catch (e) {
    console.error(e);
    return send(res, e.status || 500, { erreur: e.message || 'Erreur serveur' });
  }
});

server.listen(PORT, () => {
  console.log(`Serveur dressing sur le port ${PORT}`);
  console.log(`  recherche Lens : ${DEMO ? 'démo (pas de SERPAPI_KEY)' : 'active'}`);
  console.log(`  essayage IA    : ${TRYON_DEMO ? 'démo (pas de FAL_KEY)' : 'active'}`);
});
