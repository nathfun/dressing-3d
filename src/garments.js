import * as THREE from 'three';

/**
 * Habillage 3D « universel » : chaque vêtement est une coque générée à partir
 * du maillage du corps de l'avatar (zones choisies selon les os du squelette),
 * légèrement gonflée le long des normales. La coque partage le squelette du
 * corps, donc elle suit toutes les animations, quel que soit l'avatar chargé
 * (à condition qu'il ait un squelette de type Mixamo).
 */

// Types de vêtements : os couverts, épaisseur (en mètres pour un corps de 1,80 m), emplacement
export const GARMENT_TYPES = {
  tshirt: {
    label: 'T-shirt',
    slot: 'haut',
    bones: ['Spine', 'Spine1', 'Spine2', 'Shoulder', 'Arm'],
    offset: 0.010,
    roughness: 0.85,
  },
  pull: {
    label: 'Pull / chemise',
    slot: 'haut',
    bones: ['Spine', 'Spine1', 'Spine2', 'Shoulder', 'Arm', 'ForeArm'],
    offset: 0.014,
    roughness: 0.95,
  },
  veste: {
    label: 'Veste',
    slot: 'dessus',
    bones: ['Hips', 'Spine', 'Spine1', 'Spine2', 'Shoulder', 'Arm', 'ForeArm'],
    offset: 0.026,
    roughness: 0.7,
    hipsMinWeight: 0.9, // ne garde que le haut du bassin
  },
  pantalon: {
    label: 'Pantalon',
    slot: 'bas',
    bones: ['Hips', 'UpLeg', 'Leg'],
    offset: 0.008,
    roughness: 0.9,
  },
  short: {
    label: 'Short',
    slot: 'bas',
    bones: ['Hips', 'UpLeg'],
    offset: 0.009,
    roughness: 0.9,
  },
  chaussures: {
    label: 'Chaussures',
    slot: 'chaussures',
    bones: ['Foot', 'ToeBase', 'Toe_End'],
    offset: 0.014,
    roughness: 0.55,
  },
};

export const SLOTS = ['haut', 'dessus', 'bas', 'chaussures'];

// « mixamorig:LeftForeArm » -> « ForeArm »
export function boneBaseName(name) {
  return name
    .replace(/^mixamorig\d*[:_]?/i, '')
    .replace(/^(Left|Right)/, '');
}

/** Liste les maillages « corps » (skinnés) d'un avatar. */
export function findBodyMeshes(root) {
  const meshes = [];
  root.traverse((o) => {
    if (o.isSkinnedMesh && o.geometry?.attributes?.skinIndex) meshes.push(o);
  });
  return meshes;
}

/** Hauteur de la géométrie de référence (pour mettre les épaisseurs à l'échelle). */
function geometryHeight(meshes) {
  let h = 0;
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    const bb = m.geometry.boundingBox;
    h = Math.max(h, bb.max.y - bb.min.y);
  }
  return h || 1.8;
}

function buildShell(bodyMesh, type, scale) {
  const src = bodyMesh.geometry;
  if (!src.attributes.normal) src.computeVertexNormals();

  const boneSet = new Set(type.bones);
  const bones = bodyMesh.skeleton.bones;
  const covered = bones.map((b) => boneSet.has(boneBaseName(b.name)));
  const isHips = bones.map((b) => boneBaseName(b.name) === 'Hips');

  const skinIndex = src.attributes.skinIndex;
  const skinWeight = src.attributes.skinWeight;
  const count = src.attributes.position.count;

  // Un sommet appartient au vêtement si la majorité de son poids va aux os couverts
  const keep = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    let w = 0;
    let hipsW = 0;
    for (let k = 0; k < 4; k++) {
      const bi = skinIndex.getComponent(i, k);
      const wi = skinWeight.getComponent(i, k);
      if (covered[bi]) w += wi;
      if (isHips[bi]) hipsW += wi;
    }
    if (type.hipsMinWeight && hipsW > 0 && w - hipsW < 0.2 && hipsW < type.hipsMinWeight) {
      // bas du bassin (cuisses) exclu pour la veste
      keep[i] = 0;
      continue;
    }
    keep[i] = w >= 0.5 ? 1 : 0;
  }

  // Triangles dont les 3 sommets sont gardés
  const srcIndex = src.index ? src.index.array : null;
  const triCount = srcIndex ? srcIndex.length / 3 : count / 3;
  const idx = [];
  for (let t = 0; t < triCount; t++) {
    const a = srcIndex ? srcIndex[t * 3] : t * 3;
    const b = srcIndex ? srcIndex[t * 3 + 1] : t * 3 + 1;
    const c = srcIndex ? srcIndex[t * 3 + 2] : t * 3 + 2;
    if (keep[a] && keep[b] && keep[c]) idx.push(a, b, c);
  }
  if (idx.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  const pos = src.attributes.position.clone();
  const nrm = src.attributes.normal;
  const off = type.offset * scale;
  for (let i = 0; i < count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) + nrm.getX(i) * off,
      pos.getY(i) + nrm.getY(i) * off,
      pos.getZ(i) + nrm.getZ(i) * off,
    );
  }
  geo.setAttribute('position', pos);
  geo.setAttribute('normal', nrm.clone());
  geo.setAttribute('skinIndex', skinIndex.clone());
  geo.setAttribute('skinWeight', skinWeight.clone());
  if (src.attributes.uv) geo.setAttribute('uv', src.attributes.uv.clone());
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

/** Texture de tissu procédurale (grain léger + motif optionnel). */
function fabricTexture(motif) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  // grain
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = 235 + Math.random() * 20;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = n;
  }
  ctx.putImageData(img, 0, 0);
  if (motif === 'rayures') {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    for (let y = 0; y < size; y += 32) ctx.fillRect(0, y, size, 12);
  } else if (motif === 'carreaux') {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let x = 0; x < size; x += 32) ctx.fillRect(x, 0, 10, size);
    for (let y = 0; y < size; y += 32) ctx.fillRect(0, y, size, 10);
  } else if (motif === 'jean') {
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    for (let k = -size; k < size; k += 4) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k + size, size);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Projette le motif en coordonnées objet (pas les UV du corps, qui sont un atlas),
 * pour que rayures et carreaux restent droits sur le vêtement.
 */
function makeMaterial(item, type, heightScale) {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(item.couleur),
    roughness: type.roughness,
    metalness: 0,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });
  const motif = item.motif || (item.matiere === 'jean' ? 'jean' : null);
  if (motif) {
    const tex = fabricTexture(motif);
    const repeat = (motif === 'jean' ? 14 : 6) / heightScale;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.fabricMap = { value: tex };
      shader.uniforms.fabricRepeat = { value: repeat };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFabricPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFabricPos = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vFabricPos;\nuniform sampler2D fabricMap;\nuniform float fabricRepeat;',
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec2 fuv = vec2(vFabricPos.x + vFabricPos.z, vFabricPos.y) * fabricRepeat;
          diffuseColor.rgb *= texture2D(fabricMap, fuv).rgb;`,
        );
    };
  }
  return mat;
}

/**
 * Crée l'objet 3D d'un vêtement pour l'avatar donné.
 * Retourne un Group contenant une coque par maillage du corps.
 */
export function createGarment(avatarRoot, item) {
  const type = GARMENT_TYPES[item.type];
  if (!type) return null;
  const bodies = findBodyMeshes(avatarRoot).filter((m) => !m.userData.isGarment);
  const h = geometryHeight(bodies);
  const scale = h / 1.8;
  const group = new THREE.Group();
  group.name = `vetement:${item.id}`;
  const material = makeMaterial(item, type, scale);
  for (const body of bodies) {
    const geo = buildShell(body, type, scale);
    if (!geo) continue;
    const shell = new THREE.SkinnedMesh(geo, material);
    shell.userData.isGarment = true;
    shell.castShadow = true;
    shell.receiveShadow = true;
    shell.frustumCulled = false;
    shell.bind(body.skeleton, body.bindMatrix);
    shell.bindMode = body.bindMode;
    // la coque se place au même endroit que le corps dans la hiérarchie
    body.parent.add(shell);
    shell.position.copy(body.position);
    shell.quaternion.copy(body.quaternion);
    shell.scale.copy(body.scale);
    group.userData.shells = group.userData.shells || [];
    group.userData.shells.push(shell);
  }
  group.userData.material = material;
  group.userData.slot = type.slot;
  return group.userData.shells?.length ? group : null;
}

export function disposeGarment(g) {
  for (const s of g.userData.shells || []) {
    s.parent?.remove(s);
    s.geometry.dispose();
  }
  g.userData.material?.dispose();
}
