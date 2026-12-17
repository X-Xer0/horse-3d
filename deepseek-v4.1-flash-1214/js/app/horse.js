/* Assemble the complete animatable horse:
   skinned body + coat painting + coat-dependent materials, hooves, eyes,
   ears, whiskers, mane, forelock and tail. */

import * as THREE from 'three';
import { loadHorseAsset } from './asset.js';
import { buildRig } from '../horse/rig.js';
import { buildHorseSDF } from '../horse/anatomy.js';
import { COATS, prepareCoat, paintCoat, makeHeadFrame } from './coat.js';
import { buildHooves, buildEyes, buildEars, buildWhiskers } from './accessories.js';
import { buildHair } from './hair.js';
import { makeCoatMaps, projectCoatUVs } from './coatmaps.js';

const tick = () => new Promise((resolve) => {
  requestAnimationFrame(() => setTimeout(resolve, 0));
});

export async function createHorse(url, initialCoat = 'bay', options = {}) {
  const { onProgress, onStage } = options;
  const stage = async (label, frac) => {
    onStage?.(label, frac);
    await tick();
  };

  await stage('Fetching the sculpt', 0.02);
  const asset = await loadHorseAsset(url, onProgress);
  const palettes = {};
  for (const c of COATS) palettes[c.id] = prepareCoat(c.id);
  let palette = palettes[initialCoat] || palettes[COATS[0].id];

  await stage('Rigging the skeleton', 0.16);
  const rig = buildRig();
  const built = buildHorseSDF();
  const sdf = built.evalSDF;
  const headFrame = makeHeadFrame();

  await stage('Binding skin weights', 0.34);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(asset.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(asset.normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(asset.indices, 1));
  const { skinIndex, skinWeight } = rig.computeMainWeights(asset.positions);
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const coatMaps = makeCoatMaps(4);
  const coatUV = projectCoatUVs(asset.positions, asset.normals, coatMaps.uvScale);
  geometry.setAttribute('uv', new THREE.BufferAttribute(coatUV.uv, 2));
  geometry.setAttribute('coatMask', new THREE.BufferAttribute(coatUV.mask, 1));

  const colorCache = new Map();
  const colorsFor = (id) => {
    if (!colorCache.has(id)) {
      colorCache.set(id, paintCoat(asset.positions, asset.normals, asset.ao, palettes[id], headFrame));
    }
    return colorCache.get(id);
  };
  await stage('Painting the coat', 0.48);
  geometry.setAttribute('color', new THREE.BufferAttribute(colorsFor(palette.id), 3));

  const bodyMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.86,
    roughnessMap: coatMaps.roughnessMap,
    normalMap: coatMaps.normalMap,
    normalScale: new THREE.Vector2(0.62, 0.62),
    metalness: 0.0,
    sheen: 0.32,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(palette.sheen),
    clearcoat: 0.08,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.65,
    specularIntensity: 0.5,
  });
  // Fade the normal map to zero along the triplanar chart contours so the
  // switch from one projection to another never shows a hard seam.
  bodyMat.customProgramCacheKey = () => 'equus-coat-mask';
  bodyMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float coatMask;\nvarying float vCoatMask;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoatMask = coatMask;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCoatMask;')
      .replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * vCoatMask;');
  };
  const body = new THREE.SkinnedMesh(geometry, bodyMat);
  body.name = 'horse-body';
  body.castShadow = true;
  body.receiveShadow = true;
  body.frustumCulled = false;
  rig.root.add(body);

  await stage('Fitting hooves, eyes & ears', 0.62);
  const hooves = buildHooves(rig, palette);
  const eyes = buildEyes(rig, palette, headFrame);
  const ears = buildEars(rig, palette);
  buildWhiskers(rig, sdf, headFrame);

  await stage('Weaving mane, forelock & tail', 0.78);
  const hair = buildHair(rig, palette, sdf, headFrame);
  const hairMeshes = hair.layers.map((layer) => {
    const mesh = new THREE.SkinnedMesh(layer.geo, layer.mat);
    mesh.name = layer.name;
    mesh.castShadow = !!layer.cast;
    mesh.receiveShadow = !!layer.receive;
    mesh.frustumCulled = false;
    rig.root.add(mesh);
    return mesh;
  });

  await stage('Tacking up', 0.9);
  rig.root.updateMatrixWorld(true);
  body.bind(rig.skeleton);
  for (const mesh of hairMeshes) mesh.bind(rig.skeleton);

  function setCoat(id) {
    if (!palettes[id] || id === palette.id) return false;
    palette = palettes[id];
    const colors = colorsFor(id);
    const attr = geometry.getAttribute('color');
    attr.array.set(colors);
    attr.needsUpdate = true;
    bodyMat.sheenColor.set(palette.sheen);
    bodyMat.sheen = id === 'black' ? 0.24 : 0.32;
    bodyMat.roughness = id === 'grey' ? 0.90 : id === 'black' ? 0.66 : 0.86;
    bodyMat.clearcoat = id === 'black' ? 0.28 : 0.08;
    bodyMat.envMapIntensity = id === 'black' ? 0.52 : 0.65;
    bodyMat.normalScale.setScalar(id === 'black' ? 0.48 : id === 'grey' ? 0.55 : 0.62);
    hair.recolor(palette);
    hooves.recolor(palette);
    eyes.recolor(palette);
    ears.recolor(palette);
    return true;
  }

  function prewarm(id) {
    if (id && palettes[id]) colorsFor(id);
  }

  return {
    group: rig.root,
    rig, body, bodyMat, geometry, asset,
    hair, hairMeshes, hooves, eyes, ears,
    get palette() { return palette; },
    setCoat, prewarm,
  };
}
