import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GARMENT_TYPES, SLOTS, createGarment, disposeGarment } from './garments.js';
import { loadItems, saveCustomItems, analysePhoto, randomOutfit, idbGet, idbSet } from './wardrobe.js';
import avatarUrl from './assets/avatar-defaut.glb?url';
import {
  getSettings, saveSettings, serverConfigured, checkServer, searchLens, fetchProductPhoto, guessType,
  preparePersonPhoto, tryOn,
} from './lens.js';

async function defaultAvatar() {
  if (import.meta.env.VITE_EMBED_AVATAR) return (await import('./avatar-embed.js')).default;
  return avatarUrl;
}

// ---------- Scène ----------
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
camera.position.set(0, 1.25, 4.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.95, 0);
controls.enablePan = false;
controls.enableDamping = true;
controls.minDistance = 1.6;
controls.maxDistance = 6;
controls.minPolarAngle = Math.PI * 0.2;
controls.maxPolarAngle = Math.PI * 0.55;

scene.add(new THREE.HemisphereLight(0xffffff, 0xd9cfc4, 1.2));
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(2, 4, 3);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = key.shadow.camera.bottom = -2;
key.shadow.camera.right = key.shadow.camera.top = 2;
key.shadow.radius = 6;
scene.add(key);
const rim = new THREE.DirectionalLight(0xffe2c4, 1.2);
rim.position.set(-3, 2.5, -2);
scene.add(rim);

// podium
const podium = new THREE.Mesh(
  new THREE.CylinderGeometry(0.75, 0.8, 0.06, 64),
  new THREE.MeshStandardMaterial({ color: 0xf3ece4, roughness: 0.6 }),
);
podium.position.y = -0.03;
podium.receiveShadow = true;
scene.add(podium);
const shadowCatcher = new THREE.Mesh(
  new THREE.CircleGeometry(3, 48),
  new THREE.ShadowMaterial({ opacity: 0.12 }),
);
shadowCatcher.rotation.x = -Math.PI / 2;
shadowCatcher.position.y = -0.059;
shadowCatcher.receiveShadow = true;
scene.add(shadowCatcher);

// ---------- Avatar ----------
const loader = new GLTFLoader();
const turntable = new THREE.Group(); // pour les tours sur soi-même
scene.add(turntable);
let avatar = null;
let mixer = null;
let actions = {};
let current = null;
let defaultClips = [];
const equipped = {}; // slot -> { item, garment }

function fitAvatar(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const h = box.max.y - box.min.y || 1;
  const s = 1.8 / h; // ramène tout avatar à 1,80 m pour cadrer la caméra
  root.scale.multiplyScalar(s);
  root.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(root);
  root.position.y -= box2.min.y;
  root.position.x -= (box2.min.x + box2.max.x) / 2;
  root.position.z -= (box2.min.z + box2.max.z) / 2;
}

async function setAvatar(source, { isDefault = false } = {}) {
  setStatus('Chargement de l’avatar…');
  const gltf =
    source instanceof ArrayBuffer ? await loader.parseAsync(source, '') : await loader.loadAsync(source);
  const root = gltf.scene;
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
    }
  });
  if (isDefault) {
    // avatar de démonstration : mannequin gris clair, pour bien distinguer les vêtements
    root.traverse((o) => {
      if (o.isMesh && o.name === 'Beta_Surface') {
        o.material = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.5 });
      }
      if (o.isMesh && o.name === 'Beta_Joints') {
        o.material = new THREE.MeshStandardMaterial({ color: 0xaab1bc, roughness: 0.5 });
      }
    });
  }

  // nettoie l'ancien avatar et ses vêtements
  const keep = SLOTS.map((s) => equipped[s]?.item).filter(Boolean);
  for (const s of SLOTS) unequipSlot(s, { silent: true });
  if (avatar) turntable.remove(avatar);

  avatar = root;
  fitAvatar(avatar);
  turntable.add(avatar);

  mixer = new THREE.AnimationMixer(avatar);
  actions = {};
  let clips = gltf.animations;
  if (isDefault) defaultClips = clips;
  if (!clips.length && defaultClips.length) {
    // avatar perso sans animation : on réutilise celles de l'avatar de démo
    // (squelette Mixamo), sans les translations pour éviter les décalages d'échelle
    clips = defaultClips.map((c) => {
      const cc = c.clone();
      cc.tracks = cc.tracks.filter((t) => !t.name.endsWith('.position'));
      return cc;
    });
  }
  for (const c of clips) actions[c.name] = mixer.clipAction(c);
  current = null;
  play('idle');

  for (const item of keep) equip(item, { silent: true });
  setStatus('');
}

function play(name, fade = 0.4) {
  const next = actions[name] || Object.values(actions)[0];
  if (!next || next === current) return;
  next.reset().setEffectiveWeight(1).fadeIn(fade).play();
  if (current) current.fadeOut(fade);
  current = next;
}

// ---------- Habillage ----------
const fades = [];
function fadeMaterial(mat, to, ms = 350) {
  fades.push({ mat, from: mat.opacity, to, t0: performance.now(), ms });
}

let spin = null;
function spinOnce() {
  spin = { t0: performance.now(), ms: 900, from: turntable.rotation.y };
}

function equip(item, { silent = false } = {}) {
  if (!avatar) return;
  const type = GARMENT_TYPES[item.type];
  const slot = type.slot;
  if (equipped[slot]?.item.id === item.id) {
    unequipSlot(slot);
    return;
  }
  unequipSlot(slot, { silent: true });
  const garment = createGarment(avatar, item);
  if (!garment) {
    toast('Ce vêtement ne s’adapte pas à cet avatar (squelette non reconnu).');
    return;
  }
  equipped[slot] = { item, garment };
  // une veste sur un t-shirt : on évite que les manches du dessous dépassent
  fadeMaterial(garment.userData.material, 1);
  if (!silent) {
    spinOnce();
    cheer(item);
  }
  renderCards();
}

function unequipSlot(slot, { silent = false } = {}) {
  const e = equipped[slot];
  if (!e) return;
  delete equipped[slot];
  if (silent) {
    disposeGarment(e.garment);
  } else {
    const mat = e.garment.userData.material;
    fadeMaterial(mat, 0, 250);
    setTimeout(() => disposeGarment(e.garment), 260);
  }
  renderCards();
}

const REACTIONS = ['Pas mal !', 'Ça te va bien.', 'Stylé.', 'Bon choix.', 'J’adore.'];
function cheer(item) {
  const msg = REACTIONS[Math.floor(Math.random() * REACTIONS.length)];
  const bubble = document.getElementById('bubble');
  bubble.textContent = `${item.nom} : ${msg}`;
  bubble.classList.remove('show');
  void bubble.offsetWidth;
  bubble.classList.add('show');
}

// ---------- Interface ----------
let items = [];
let filtre = 'tout';
const cardsEl = document.getElementById('cards');
const FILTRES = {
  tout: () => true,
  hauts: (i) => ['tshirt', 'pull'].includes(i.type),
  vestes: (i) => i.type === 'veste',
  bas: (i) => ['pantalon', 'short'].includes(i.type),
  chaussures: (i) => i.type === 'chaussures',
};

function isEquipped(item) {
  return Object.values(equipped).some((e) => e.item.id === item.id);
}

function swatchStyle(item) {
  if (item.photo) return `background-image:url(${item.photo})`;

  let bg = item.couleur;
  if (item.motif === 'rayures')
    return `background:repeating-linear-gradient(0deg, ${bg} 0 8px, #222 8px 13px)`;
  if (item.motif === 'carreaux')
    return `background:${bg};background-image:linear-gradient(90deg, rgba(0,0,0,.3) 4px, transparent 4px),linear-gradient(rgba(0,0,0,.3) 4px, transparent 4px);background-size:14px 14px`;
  return `background:${bg}`;
}

const ICONS = {
  tshirt: '<path d="M8 4l4 2 4-2 5 4-3 3-2-1v10H8V10l-2 1-3-3z"/>',
  pull: '<path d="M8 4l4 2 4-2 5 4-1 11h-2l-1-9v10H8V10l-1 9H5L4 8z"/>',
  veste: '<path d="M8 4l4 3 4-3 5 4-1 11h-3V20h-3V8l-2 0v12H9v-1H6L4 8z"/>',
  pantalon: '<path d="M7 3h10l1 18h-4l-2-11-2 11H6z"/>',
  short: '<path d="M6 5h12l1 10h-5l-2-5-2 5H5z"/>',
  chaussures: '<path d="M3 15c0-3 1-6 3-6l3 3c2 1 6 1 9 2 2 1 3 2 3 4H3z"/>',
};

function renderCards() {
  cardsEl.innerHTML = '';
  for (const item of items.filter(FILTRES[filtre])) {
    const card = document.createElement('button');
    card.className = 'card' + (isEquipped(item) ? ' on' : '');
    card.dataset.id = item.id;
    const light = luminance(item.couleur) > 150;
    card.innerHTML = `
      <span class="swatch ${light ? 'light' : ''} ${item.vitrine ? 'vitrine' : ''}" style="${swatchStyle(item)}">
        ${item.photo ? '' : `<svg viewBox="0 0 24 24">${ICONS[item.type]}</svg>`}
      </span>
      <span class="name">${escapeHtml(item.nom)}</span>
      <span class="type">${GARMENT_TYPES[item.type].label}</span>`;
    attachDrag(card, item);
    cardsEl.appendChild(card);
  }
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function overStage(ev) {
  const r = stage.getBoundingClientRect();
  return ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom;
}

// Glisser-déposer (souris et tactile) : glisser une carte sur l'avatar l'enfile ; un simple tap aussi
function attachDrag(card, item) {
  card.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let ghost = null;
    let dragging = false;
    const move = (ev) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      // un geste surtout horizontal = défilement de la liste, pas un glisser
      const wide = window.matchMedia('(min-width: 900px)').matches;
      const startDrag = wide ? Math.hypot(dx, dy) > 8 : Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx);
      if (!dragging && startDrag) {
        dragging = true;
        ghost = card.querySelector('.swatch').cloneNode(true);
        ghost.classList.add('ghost');
        document.body.appendChild(ghost);
        stage.classList.add('drop-ready');
        try { card.setPointerCapture(ev.pointerId); } catch {}
      }
      if (dragging) {
        ev.preventDefault();
        ghost.style.transform = `translate(${ev.clientX - 36}px, ${ev.clientY - 36}px) rotate(${dx / 20}deg)`;
        stage.classList.toggle('drop-over', overStage(ev));
      }
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      stage.classList.remove('drop-ready', 'drop-over');
      if (dragging) {
        ghost.remove();
        if (overStage(ev)) equip(item);
      } else if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 8 && ev.type === 'pointerup') {
        equip(item);
      }
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

document.querySelectorAll('.tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    filtre = b.dataset.f;
    renderCards();
  }),
);

document.getElementById('btn-defile').addEventListener('click', () => {
  if (!actions.walk) return;
  play('walk');
  const t0 = performance.now();
  const step = () => {
    const t = (performance.now() - t0) / 3600;
    turntable.rotation.y = Math.sin(t * Math.PI * 2) * 1.2;
    if (t < 1) requestAnimationFrame(step);
    else {
      turntable.rotation.y = 0;
      play('idle');
    }
  };
  step();
});

document.getElementById('btn-random').addEventListener('click', () => {
  for (const s of SLOTS) unequipSlot(s, { silent: true });
  const outfit = randomOutfit(items);
  outfit.forEach((it, k) => setTimeout(() => equip(it, { silent: k < outfit.length - 1 }), k * 180));
});

document.getElementById('btn-clear').addEventListener('click', () => {
  for (const s of SLOTS) unequipSlot(s);
});

// Ajout d'un vêtement par photo (+ recherche du modèle exact)
const dialog = document.getElementById('add-dialog');
const form = document.getElementById('add-form');
const preview = document.getElementById('add-preview');
const lensEl = document.getElementById('lens');
const lensStatus = document.getElementById('lens-status');
const lensResults = document.getElementById('lens-results');
const lensKeep = document.getElementById('lens-keep');
let pending = null; // { photo, vitrine, lien, prix, source }
let amateur = null; // analyse de la photo prise
let searchId = 0;

function setPreview(photo, vitrine) {
  preview.style.backgroundImage = photo ? `url(${photo})` : '';
  preview.classList.toggle('has', !!photo);
  preview.classList.toggle('vitrine', !!vitrine);
  preview.style.backgroundSize = vitrine ? 'contain' : 'cover';
  preview.style.backgroundColor = vitrine ? '#fff' : '';
  preview.style.backgroundRepeat = 'no-repeat';
}

function lensMessage(msg, loading = false) {
  lensEl.hidden = false;
  lensStatus.textContent = msg;
  lensStatus.classList.toggle('loading', loading);
}

document.getElementById('btn-add').addEventListener('click', () => {
  form.reset();
  setPreview(null);
  pending = null;
  amateur = null;
  searchId++;
  lensEl.hidden = true;
  lensResults.innerHTML = '';
  lensKeep.hidden = true;
  dialog.showModal();
});

form.photo.addEventListener('change', async () => {
  const f = form.photo.files[0];
  if (!f) return;
  amateur = await analysePhoto(f);
  pending = { photo: amateur.photo, vitrine: false };
  form.couleur.value = amateur.couleur;
  setPreview(amateur.photo, false);
  lensResults.innerHTML = '';
  lensKeep.hidden = true;

  if (!serverConfigured()) {
    lensMessage('Branche ton serveur (roue dentée en haut) pour retrouver la photo officielle. En attendant, je garde ta photo.');
    return;
  }
  const id = ++searchId;
  lensMessage('Je cherche le modèle exact…', true);
  try {
    const { resultats, demo } = await searchLens(f);
    if (id !== searchId) return;
    if (!resultats.length) {
      lensMessage('Aucun produit trouvé. Je garde ta photo.');
      return;
    }
    lensMessage(demo ? 'Mode démo (résultats simulés). C’est lequel ?' : 'C’est lequel ? Touche le bon modèle.');
    renderLensResults(resultats);
    lensKeep.hidden = false;
  } catch (err) {
    if (id !== searchId) return;
    lensMessage(`Recherche impossible : ${err.message}. Je garde ta photo.`);
  }
});

function renderLensResults(resultats) {
  lensResults.innerHTML = '';
  for (const r of resultats) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lens-item';
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = r.miniature;
    const cap = document.createElement('span');
    const src = document.createElement('b');
    src.textContent = [r.source, r.prix].filter(Boolean).join(' · ');
    cap.append(src, document.createTextNode(r.titre));
    b.append(img, cap);
    b.addEventListener('click', () => pickResult(r, b));
    lensResults.appendChild(b);
  }
}

async function pickResult(r, btn) {
  lensResults.querySelectorAll('.lens-item').forEach((x) => x.classList.remove('on'));
  btn.classList.add('on');
  lensMessage('Je récupère la photo vitrine…', true);
  try {
    let blob;
    try {
      blob = await fetchProductPhoto(r.image);
    } catch {
      blob = await fetchProductPhoto(r.miniature); // l'image HD est parfois protégée
    }
    const { couleur, photo } = await analysePhoto(blob, { vitrine: true });
    pending = { photo, vitrine: true, lien: r.lien, prix: r.prix, source: r.source };
    setPreview(photo, true);
    form.couleur.value = couleur;
    if (r.titre) form.nom.value = r.titre.slice(0, 80);
    const type = guessType(r.titre);
    if (type) form.type.value = type;
    lensMessage('Photo vitrine récupérée. Vérifie le type et la couleur, puis ajoute.');
  } catch (err) {
    btn.classList.remove('on');
    lensMessage(`Impossible de récupérer cette image (${err.message}). Essaie un autre résultat.`);
  }
}

lensKeep.addEventListener('click', () => {
  if (!amateur) return;
  pending = { photo: amateur.photo, vitrine: false };
  form.couleur.value = amateur.couleur;
  setPreview(amateur.photo, false);
  lensResults.querySelectorAll('.lens-item').forEach((x) => x.classList.remove('on'));
  lensMessage('Je garde ta photo.');
});

form.addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  const item = {
    id: 'u' + Date.now().toString(36),
    nom: form.nom.value.trim() || GARMENT_TYPES[form.type.value].label,
    type: form.type.value,
    couleur: form.couleur.value,
    motif: form.motif.value || undefined,
    ...(pending || {}),
  };
  items.unshift(item);
  saveCustomItems(items);
  dialog.close();
  renderCards();
  equip(item);
});

// Essayage virtuel par IA : ta photo + la tenue en cours -> photo de toi habillé
const tryonDialog = document.getElementById('tryon-dialog');
const tryonForm = document.getElementById('tryon-form');
const tryonResult = document.getElementById('tryon-result');
const tryonStatus = document.getElementById('tryon-status');
const tryonMe = document.getElementById('tryon-me');
let maPhoto = null;

function showMe(photo) {
  tryonMe.style.backgroundImage = photo ? `url(${photo})` : '';
  tryonMe.style.backgroundSize = 'cover';
}
document.getElementById('btn-tryon').addEventListener('click', async () => {
  maPhoto = maPhoto || (await idbGet('photoPerso').catch(() => null));
  showMe(maPhoto);
  tryonResult.style.backgroundImage = maPhoto ? `url(${maPhoto})` : '';
  tryonResult.textContent = maPhoto ? '' : 'Ajoute ta photo en pied pour commencer.';
  const tenue = Object.values(equipped).map((e) => e.item);
  const avecPhoto = tenue.filter((i) => i.photo && i.type !== 'chaussures');
  tryonStatus.textContent = !tenue.length
    ? 'Enfile d’abord une tenue sur l’avatar.'
    : avecPhoto.length
      ? `Tenue : ${avecPhoto.map((i) => i.nom).join(', ')}.`
      : 'Ces vêtements n’ont pas de photo : ajoute tes vrais vêtements en photo pour les essayer.';
  tryonDialog.showModal();
});
tryonForm.moi.addEventListener('change', async () => {
  const f = tryonForm.moi.files[0];
  if (!f) return;
  maPhoto = await preparePersonPhoto(f);
  await idbSet('photoPerso', maPhoto).catch(() => {});
  showMe(maPhoto);
  tryonResult.style.backgroundImage = `url(${maPhoto})`;
  tryonResult.textContent = '';
});
document.getElementById('tryon-go').addEventListener('click', async () => {
  if (!maPhoto) return (tryonStatus.textContent = 'Ajoute d’abord ta photo en pied.');
  if (!serverConfigured()) return (tryonStatus.textContent = 'Branche ton serveur (roue dentée) pour l’essayage.');
  const tenue = Object.values(equipped).map((e) => e.item);
  tryonResult.classList.add('loading');
  tryonStatus.textContent = 'L’IA t’habille… (10 à 30 secondes)';
  try {
    const { image, demo } = await tryOn(maPhoto, tenue);
    tryonResult.style.backgroundImage = `url(${image})`;
    tryonStatus.textContent = demo
      ? 'Mode démo : ajoute FAL_KEY sur le serveur pour le vrai essayage.'
      : 'Voilà ! Les chaussures ne sont pas encore prises en compte.';
  } catch (err) {
    tryonStatus.textContent = `Essayage impossible : ${err.message}`;
  } finally {
    tryonResult.classList.remove('loading');
  }
});

// Réglages du serveur
const settingsDialog = document.getElementById('settings-dialog');
const settingsForm = document.getElementById('settings-form');
const settingsStatus = document.getElementById('settings-status');
document.getElementById('btn-settings').addEventListener('click', () => {
  const s = getSettings();
  settingsForm.url.value = s.url || '';
  settingsForm.token.value = s.token || '';
  settingsStatus.textContent = '';
  settingsDialog.showModal();
});
function readSettingsForm() {
  return { url: settingsForm.url.value.trim(), token: settingsForm.token.value };
}
document.getElementById('settings-test').addEventListener('click', async () => {
  saveSettings(readSettingsForm());
  settingsStatus.textContent = 'Test en cours…';
  try {
    const h = await checkServer();
    settingsStatus.textContent =
      `Connecté. Recherche Lens : ${h.demo ? 'démo (pas de clé SerpApi)' : 'prête'}. ` +
      `Essayage IA : ${h.essayageDemo ? 'démo (pas de clé fal.ai)' : 'prêt'}.`;
  } catch (err) {
    settingsStatus.textContent = `Échec : ${err.message}`;
  }
});
settingsForm.addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'ok') return;
  saveSettings(readSettingsForm());
  toast('Serveur enregistré.');
});

// Charger son propre avatar 3D (.glb)
document.getElementById('avatar-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  try {
    await setAvatar(url);
    toast('Avatar chargé. Les vêtements s’adaptent à sa morphologie.');
  } catch (err) {
    console.error(err);
    toast('Impossible de lire ce fichier .glb.');
    setStatus('');
  }
});
document.getElementById('btn-reset-avatar').addEventListener('click', async () =>
  setAvatar(await defaultAvatar(), { isDefault: true }),
);

function setStatus(msg) {
  document.getElementById('status').textContent = msg;
}
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- Boucle ----------
function resize() {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

const timer = new THREE.Timer();
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = timer.getDelta();
  mixer?.update(dt);
  const now = performance.now();
  for (let i = fades.length - 1; i >= 0; i--) {
    const f = fades[i];
    const t = Math.min(1, (now - f.t0) / f.ms);
    f.mat.opacity = f.from + (f.to - f.from) * easeOut(t);
    f.mat.transparent = f.mat.opacity < 1;
    f.mat.depthWrite = f.mat.opacity > 0.5;
    if (t >= 1) fades.splice(i, 1);
  }
  if (spin) {
    const t = Math.min(1, (now - spin.t0) / spin.ms);
    turntable.rotation.y = spin.from + Math.PI * 2 * easeOut(t);
    if (t >= 1) {
      turntable.rotation.y = spin.from;
      spin = null;
    }
  }
  controls.update();
  renderer.render(scene, camera);
});

loadItems().then((list) => {
  items = list;
  renderCards();
});
defaultAvatar()
  .then((src) => setAvatar(src, { isDefault: true }))
  .catch((err) => {
  console.error(err);
  setStatus('Impossible de charger l’avatar.');
});
