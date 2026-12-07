import './style.css';
import {
  TYPES, GROUPES, loadItems, saveItems, loadOutfits, saveOutfits, idbGet, idbSet,
  estSale, portsRestants, imageOf, analysePhoto, proposerTenue, slotOf,
} from './wardrobe.js';
import {
  getSettings, saveSettings, serverConfigured, checkServer, searchLens, fetchProductPhoto, guessType,
  preparePersonPhoto, tryOn,
} from './lens.js';

const $ = (s) => document.querySelector(s);
const SLOTS = [
  ['veste', 'Veste'],
  ['haut', 'Haut'],
  ['bas', 'Bas'],
  ['chaussures', 'Chaussures'],
];

let items = [];
let outfits = [];
let meteo = null; // { temp, label, detail }
let today = { haut: null, veste: null, bas: null, chaussures: null };
let builder = { haut: null, veste: null, bas: null, chaussures: null };
let filtre = 'tout';
let maPhoto = null;

const byId = (id) => items.find((i) => i.id === id) || null;
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const persist = () => saveItems(items);

// ---------- Navigation ----------
function show(view) {
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== `v-${view}`));
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
  if (view === 'dressing') renderCloset();
  if (view === 'tenues') renderBuilder();
  if (view === 'moi') renderMe();
  if (view === 'aujourdhui') renderToday();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#tabbar button').forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));

// ---------- Tableau de tenue (collage façon flat-lay) ----------
function renderBoard(el, tenue, { editable = false } = {}) {
  el.innerHTML = '';
  for (const [slot, label] of SLOTS) {
    const it = tenue[slot] ? byId(tenue[slot]) : null;
    if (!it && !editable) continue;
    const cell = document.createElement(editable ? 'button' : 'div');
    if (editable) cell.type = 'button';
    cell.className = `piece p-${slot}${it ? '' : ' empty'}`;
    if (it) {
      const img = document.createElement('img');
      img.src = imageOf(it);
      img.alt = it.nom;
      img.draggable = false;
      cell.appendChild(img);
    } else {
      cell.innerHTML = `<span>+ ${label}</span>`;
    }
    if (editable) cell.addEventListener('click', () => openPicker(slot));
    el.appendChild(cell);
  }
  if (!editable && !el.children.length) {
    el.innerHTML = '<p class="board-empty">Rien de propre à proposer. Lance une lessive !</p>';
  }
}

// ---------- Aujourd'hui ----------
function sameDay(ts) {
  return new Date(ts).toDateString() === new Date().toDateString();
}
function renderToday() {
  const d = new Date();
  $('#today-date').textContent = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  renderBoard($('#board-today'), today);
  const porte = Object.values(today).some((id) => id && byId(id)?.dernierPort && sameDay(byId(id).dernierPort));
  $('#today-hint').textContent = porte ? 'Noté pour aujourd’hui.' : '';
}
function newToday() {
  const prev = Object.values(today).filter(Boolean);
  const t = proposerTenue(items, meteo?.temp ?? null, prev);
  today = { haut: t.haut?.id, veste: t.veste?.id, bas: t.bas?.id, chaussures: t.chaussures?.id };
  idbSet('tenueDuJour', { date: new Date().toDateString(), tenue: today }).catch(() => {});
  renderToday();
}
$('#today-shuffle').addEventListener('click', () => {
  const board = $('#board-today');
  board.classList.add('swap');
  setTimeout(() => {
    newToday();
    board.classList.remove('swap');
  }, 180);
});
$('#today-wear').addEventListener('click', () => {
  const ids = Object.values(today).filter(Boolean);
  if (!ids.length) return;
  for (const id of ids) {
    const it = byId(id);
    if (!it || (it.dernierPort && sameDay(it.dernierPort))) continue;
    it.ports = (it.ports || 0) + 1;
    it.dernierPort = Date.now();
  }
  persist();
  const sales = ids.map(byId).filter((i) => i && estSale(i));
  toast(sales.length ? `Bonne journée ! À laver ce soir : ${sales.map((i) => i.nom).join(', ')}.` : 'Bonne journée ! C’est noté.');
  renderToday();
});
$('#today-tryon').addEventListener('click', () => openTryOn(today));

// Météo (Open-Meteo, gratuit, sans clé)
const WMO = {
  0: 'Grand soleil', 1: 'Plutôt ensoleillé', 2: 'Quelques nuages', 3: 'Couvert', 45: 'Brouillard', 48: 'Brouillard',
  51: 'Bruine', 53: 'Bruine', 55: 'Bruine', 61: 'Pluie faible', 63: 'Pluie', 65: 'Forte pluie', 71: 'Neige', 73: 'Neige',
  75: 'Forte neige', 80: 'Averses', 81: 'Averses', 82: 'Grosses averses', 95: 'Orage', 96: 'Orage', 99: 'Orage',
};
async function loadWeather() {
  const pos = await new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve(p.coords), () => resolve(null), { timeout: 6000, maximumAge: 36e5 });
  });
  const lat = pos?.latitude ?? 48.8566;
  const lon = pos?.longitude ?? 2.3522;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
    '&current=apparent_temperature,temperature_2m,weather_code' +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto';
  const r = await fetch(url);
  const d = await r.json();
  const temp = Math.round(d.current.apparent_temperature);
  const pluie = d.daily.precipitation_probability_max?.[0];
  meteo = { temp, label: WMO[d.current.weather_code] || 'Météo' };
  $('#w-temp').textContent = `${Math.round(d.current.temperature_2m)}°`;
  $('#w-label').textContent = meteo.label;
  $('#w-detail').textContent =
    `ressenti ${temp}° · ${Math.round(d.daily.temperature_2m_min[0])}° / ${Math.round(d.daily.temperature_2m_max[0])}°` +
    (pluie != null ? ` · pluie ${pluie} %` : '') +
    (pos ? '' : ' · Paris');
}

// ---------- Dressing ----------
function renderCloset() {
  $('#closet-count').textContent = `${items.length} pièce${items.length > 1 ? 's' : ''}`;
  const chips = $('#closet-filters');
  chips.innerHTML = '';
  for (const [k, label] of GROUPES) {
    const b = document.createElement('button');
    b.className = 'chip' + (filtre === k ? ' on' : '');
    b.textContent = label;
    b.addEventListener('click', () => {
      filtre = k;
      renderCloset();
    });
    chips.appendChild(b);
  }
  const sales = items.filter(estSale);
  $('#laundry').hidden = !sales.length;
  $('#laundry-text').textContent = `${sales.length} pièce${sales.length > 1 ? 's' : ''} à laver`;

  const list = items.filter((i) =>
    filtre === 'tout' ? true : filtre === 'sales' ? estSale(i) : TYPES[i.type].groupe === filtre,
  );
  const grid = $('#closet-grid');
  grid.innerHTML = list.length ? '' : '<p class="hint">Rien ici pour l’instant.</p>';
  for (const it of list) grid.appendChild(itemCard(it, () => openItem(it)));
}

function itemCard(it, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'item' + (estSale(it) ? ' dirty' : '');
  const left = portsRestants(it);
  const badge = estSale(it)
    ? '<i class="badge red">À laver</i>'
    : left != null && left <= 2 && it.ports
      ? `<i class="badge">encore ${left}</i>`
      : '';
  b.innerHTML = `<span class="thumb"><img loading="lazy" alt="" src="${imageOf(it)}">${badge}</span>
    <span class="name">${esc(it.nom)}</span><span class="meta">${esc(TYPES[it.type].label)}${it.demo ? ' · démo' : ''}</span>`;
  b.addEventListener('click', onClick);
  return b;
}

$('#laundry-done').addEventListener('click', () => {
  items.filter(estSale).forEach((i) => (i.ports = 0));
  persist();
  toast('Tout est propre !');
  renderCloset();
});

// Fiche vêtement
let editing = null;
function openItem(it) {
  editing = it;
  const f = $('#item-form');
  $('#item-photo').style.backgroundImage = `url("${imageOf(it)}")`;
  f.nom.value = it.nom;
  f.type.value = it.type;
  f.couleur.value = it.couleur || '#888888';
  const left = portsRestants(it);
  $('#item-info').textContent =
    `Porté ${it.ports || 0} fois depuis le dernier lavage` +
    (left == null ? '.' : estSale(it) ? ' : à laver.' : ` · encore ${left} port${left > 1 ? 's' : ''} avant lavage.`) +
    (it.prix ? ` Prix trouvé : ${it.prix}.` : '');
  const link = $('#item-link');
  link.hidden = !it.lien;
  if (it.lien) link.href = it.lien;
  $('#item-dialog').showModal();
}
$('#item-form').addEventListener('submit', () => {
  if (!editing) return;
  const f = $('#item-form');
  editing.nom = f.nom.value.trim() || editing.nom;
  editing.type = f.type.value;
  editing.couleur = f.couleur.value;
  persist();
  renderCloset();
});
$('#item-wash').addEventListener('click', () => {
  editing.ports = 0;
  persist();
  $('#item-dialog').close();
  toast('Lavé !');
  renderCloset();
});
$('#item-delete').addEventListener('click', () => {
  items = items.filter((i) => i !== editing);
  for (const t of [today, builder]) for (const s in t) if (t[s] === editing.id) t[s] = null;
  persist();
  $('#item-dialog').close();
  renderCloset();
});

// ---------- Ajout (photo -> recherche du modèle exact) ----------
const addForm = $('#add-form');
const preview = $('#add-preview');
const lensEl = $('#lens');
const lensStatus = $('#lens-status');
const lensResults = $('#lens-results');
const lensKeep = $('#lens-keep');
let pending = null;
let amateur = null;
let searchId = 0;

function setPreview(photo, vitrine) {
  preview.style.backgroundImage = photo ? `url(${photo})` : '';
  preview.classList.toggle('vitrine', !!vitrine);
}
function lensMessage(msg, loading = false) {
  lensEl.hidden = false;
  lensStatus.textContent = msg;
  lensStatus.classList.toggle('loading', loading);
}
$('#btn-add').addEventListener('click', () => {
  addForm.reset();
  setPreview(null);
  pending = amateur = null;
  searchId++;
  lensEl.hidden = true;
  lensResults.innerHTML = '';
  lensKeep.hidden = true;
  $('#add-dialog').showModal();
});
addForm.photo.addEventListener('change', async () => {
  const f = addForm.photo.files[0];
  if (!f) return;
  amateur = await analysePhoto(f);
  pending = { photo: amateur.photo };
  addForm.couleur.value = amateur.couleur;
  setPreview(amateur.photo, false);
  lensResults.innerHTML = '';
  lensKeep.hidden = true;
  if (!serverConfigured()) {
    lensMessage('Branche ton serveur (onglet Moi) pour retrouver la photo officielle. En attendant, je garde ta photo.');
    return;
  }
  const id = ++searchId;
  lensMessage('Je cherche le modèle exact…', true);
  try {
    const { resultats, demo } = await searchLens(f);
    if (id !== searchId) return;
    if (!resultats.length) return lensMessage('Aucun produit trouvé. Je garde ta photo.');
    lensMessage(demo ? 'Mode démo (résultats simulés). C’est lequel ?' : 'C’est lequel ? Touche le bon modèle.');
    renderLensResults(resultats);
    lensKeep.hidden = false;
  } catch (err) {
    if (id === searchId) lensMessage(`Recherche impossible : ${err.message}. Je garde ta photo.`);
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
      blob = await fetchProductPhoto(r.miniature);
    }
    const { couleur, photo } = await analysePhoto(blob, { vitrine: true });
    pending = { photo, vitrine: true, lien: r.lien, prix: r.prix, source: r.source };
    setPreview(photo, true);
    addForm.couleur.value = couleur;
    if (r.titre) addForm.nom.value = r.titre.slice(0, 80);
    const type = guessType(r.titre);
    if (type) addForm.type.value = type;
    lensMessage('Photo vitrine récupérée. Vérifie le type et la couleur, puis ajoute.');
  } catch (err) {
    btn.classList.remove('on');
    lensMessage(`Impossible de récupérer cette image (${err.message}). Essaie un autre résultat.`);
  }
}
lensKeep.addEventListener('click', () => {
  if (!amateur) return;
  pending = { photo: amateur.photo };
  addForm.couleur.value = amateur.couleur;
  setPreview(amateur.photo, false);
  lensResults.querySelectorAll('.lens-item').forEach((x) => x.classList.remove('on'));
  lensMessage('Je garde ta photo.');
});
addForm.addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'ok') return;
  const item = {
    id: 'u' + Date.now().toString(36),
    nom: addForm.nom.value.trim() || TYPES[addForm.type.value].label,
    type: addForm.type.value,
    couleur: addForm.couleur.value,
    ports: 0,
    ...(pending || {}),
  };
  items.unshift(item);
  persist();
  filtre = 'tout';
  renderCloset();
  toast(`${item.nom} ajouté au dressing.`);
});

// ---------- Tenues ----------
function renderBuilder() {
  renderBoard($('#board-builder'), builder, { editable: true });
  const box = $('#outfits');
  box.innerHTML = outfits.length ? '' : '<p class="hint">Aucune tenue enregistrée pour l’instant.</p>';
  outfits.forEach((o, k) => {
    const card = document.createElement('div');
    card.className = 'outfit';
    const mini = document.createElement('div');
    mini.className = 'board mini';
    renderBoard(mini, o.tenue);
    const bar = document.createElement('div');
    bar.className = 'outfit-bar';
    bar.innerHTML = '<button class="link" data-a="load">Ouvrir</button><button class="link danger" data-a="del">Supprimer</button>';
    bar.querySelector('[data-a=load]').addEventListener('click', () => {
      builder = { ...o.tenue };
      renderBuilder();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    bar.querySelector('[data-a=del]').addEventListener('click', () => {
      outfits.splice(k, 1);
      saveOutfits(outfits);
      renderBuilder();
    });
    card.append(mini, bar);
    box.appendChild(card);
  });
}
let pickerSlot = null;
function openPicker(slot) {
  pickerSlot = slot;
  const label = SLOTS.find((s) => s[0] === slot)[1];
  $('#picker-title').textContent = `Choisir : ${label.toLowerCase()}`;
  const grid = $('#picker-grid');
  grid.innerHTML = '';
  const cands = items.filter((i) => slotOf(i) === slot);
  if (!cands.length) grid.innerHTML = '<p class="hint">Aucune pièce de ce type dans ton dressing.</p>';
  for (const it of cands) {
    grid.appendChild(
      itemCard(it, () => {
        builder[slot] = it.id;
        $('#picker-dialog').close();
        renderBuilder();
      }),
    );
  }
  $('#picker-dialog').showModal();
}
$('#picker-none').addEventListener('click', () => {
  builder[pickerSlot] = null;
  $('#picker-dialog').close();
  renderBuilder();
});
$('#builder-random').addEventListener('click', () => {
  const t = proposerTenue(items, meteo?.temp ?? null, Object.values(builder).filter(Boolean));
  builder = { haut: t.haut?.id, veste: t.veste?.id, bas: t.bas?.id, chaussures: t.chaussures?.id };
  renderBuilder();
});
$('#builder-save').addEventListener('click', () => {
  if (!Object.values(builder).some(Boolean)) return toast('Choisis au moins une pièce.');
  outfits.unshift({ id: Date.now().toString(36), tenue: { ...builder } });
  saveOutfits(outfits);
  toast('Tenue enregistrée.');
  renderBuilder();
});
$('#builder-tryon').addEventListener('click', () => openTryOn(builder));

// ---------- Essayage virtuel ----------
let tryonTenue = null;
async function openTryOn(tenue) {
  tryonTenue = tenue;
  maPhoto = maPhoto || (await idbGet('photoPerso').catch(() => null));
  const res = $('#tryon-result');
  res.style.backgroundImage = maPhoto ? `url(${maPhoto})` : '';
  res.textContent = maPhoto ? '' : 'Ajoute d’abord ta photo en pied dans l’onglet Moi.';
  const pieces = Object.values(tenue).filter(Boolean).map(byId).filter(Boolean);
  const essayables = pieces.filter((i) => i.photo && i.type !== 'chaussures');
  $('#tryon-status').textContent = !pieces.length
    ? 'Compose d’abord une tenue.'
    : essayables.length
      ? `À essayer : ${essayables.map((i) => i.nom).join(', ')}.`
      : 'Seuls tes vrais vêtements (ajoutés en photo) peuvent être essayés.';
  $('#tryon-dialog').showModal();
}
$('#tryon-go').addEventListener('click', async () => {
  const status = $('#tryon-status');
  if (!maPhoto) return (status.textContent = 'Ajoute d’abord ta photo en pied dans l’onglet Moi.');
  if (!serverConfigured()) return (status.textContent = 'Branche ton serveur (onglet Moi) pour l’essayage.');
  const pieces = Object.values(tryonTenue).filter(Boolean).map(byId).filter(Boolean);
  const res = $('#tryon-result');
  res.classList.add('loading');
  status.textContent = 'L’IA t’habille… (10 à 30 secondes)';
  try {
    const { image, demo } = await tryOn(maPhoto, pieces);
    res.style.backgroundImage = `url(${image})`;
    status.textContent = demo
      ? 'Mode démo : ajoute FAL_KEY sur le serveur pour le vrai essayage.'
      : 'Voilà ! (les chaussures ne sont pas encore prises en compte)';
  } catch (err) {
    status.textContent = `Essayage impossible : ${err.message}`;
  } finally {
    res.classList.remove('loading');
  }
});

// ---------- Moi ----------
function renderMe() {
  const img = $('#me-photo');
  img.style.backgroundImage = maPhoto ? `url(${maPhoto})` : '';
  img.classList.toggle('has', !!maPhoto);
  const miens = items.filter((i) => !i.demo).length;
  const jamais = items.filter((i) => !i.dernierPort).length;
  $('#stats').innerHTML = `
    <div><b>${items.length}</b><span>pièces</span></div>
    <div><b>${miens}</b><span>ajoutées par toi</span></div>
    <div><b>${jamais}</b><span>jamais portées</span></div>
    <div><b>${items.filter(estSale).length}</b><span>à laver</span></div>`;
  const s = getSettings();
  const f = $('#settings-form');
  f.url.value = s.url || '';
  f.token.value = s.token || '';
}
$('#me-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  maPhoto = await preparePersonPhoto(f);
  await idbSet('photoPerso', maPhoto).catch(() => {});
  renderMe();
  toast('Photo enregistrée pour l’essayage.');
});
const settingsForm = $('#settings-form');
const readSettings = () => ({ url: settingsForm.url.value.trim(), token: settingsForm.token.value });
$('#settings-test').addEventListener('click', async () => {
  saveSettings(readSettings());
  const st = $('#settings-status');
  st.textContent = 'Test en cours…';
  try {
    const h = await checkServer();
    st.textContent =
      `Connecté. Recherche Lens : ${h.demo ? 'démo (pas de clé SerpApi)' : 'prête'}. ` +
      `Essayage IA : ${h.essayageDemo ? 'démo (pas de clé fal.ai)' : 'prêt'}.`;
  } catch (err) {
    st.textContent = `Échec : ${err.message}`;
  }
});
settingsForm.addEventListener('submit', (e) => {
  e.preventDefault();
  saveSettings(readSettings());
  toast('Serveur enregistré.');
});

// ---------- Divers ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- Démarrage ----------
(async () => {
  items = await loadItems();
  outfits = await loadOutfits();
  maPhoto = await idbGet('photoPerso').catch(() => null);
  const saved = await idbGet('tenueDuJour').catch(() => null);
  if (saved?.date === new Date().toDateString()) today = saved.tenue;
  renderToday();
  try {
    await loadWeather();
  } catch {
    $('#w-temp').textContent = '';
    $('#w-label').textContent = 'Météo indisponible';
  }
  if (!Object.values(today).some(Boolean)) newToday();
})();
