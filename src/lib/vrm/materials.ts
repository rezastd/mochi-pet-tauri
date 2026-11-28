/**
 * Realistic (PBR) vs. Toon (MToon) material switching for VRM models.
 * Realistic mode swaps MToon materials for MeshPhysicalMaterial so the model reacts to
 * environment lighting, soft shadows and specular highlights. Toon mode restores the originals.
 */
import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';

type AnyMat = THREE.Material & Record<string, any>;

const originals = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
const realisticCache = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();

/** Face decals (lines, lashes, brows, highlights) look best unlit in both modes. */
const KEEP_UNLIT = /EyeHighlight|Eyeline|Eyelash|FaceBrow/i;

function safeCloneColor(c: any): THREE.Color {
  if (c && typeof c.clone === 'function') return c.clone();
  if (c && typeof c.r === 'number' && typeof c.g === 'number' && typeof c.b === 'number') {
    return new THREE.Color(c.r, c.g, c.b);
  }
  if (Array.isArray(c) && c.length >= 3) {
    return new THREE.Color(c[0], c[1], c[2]);
  }
  return new THREE.Color(1, 1, 1);
}

function toPhysical(src: AnyMat): THREE.Material {
  if (src.isOutline) {
    const hidden = new THREE.MeshBasicMaterial();
    hidden.visible = false;
    return hidden;
  }
  if (KEEP_UNLIT.test(src.name)) return src;

  const name = src.name || '';
  const mat = new THREE.MeshPhysicalMaterial({
    name: `${name} (PBR)`,
    map: src.map ?? null,
    normalMap: src.normalMap ?? null,
    color: safeCloneColor(src.color),
    transparent: !!src.transparent,
    opacity: src.opacity ?? 1,
    alphaTest: src.alphaTest ?? 0,
    side: src.side ?? THREE.FrontSide,
    depthWrite: src.depthWrite ?? true,
    roughness: 0.6,
    metalness: 0,
  });

  if (/SKIN|FaceMouth/i.test(name)) {
    // Warm subsurface-like skin: peachy ambient bounce so shadowed cheeks stay rosy, never grey.
    mat.roughness = 0.62;
    mat.sheen = 0.4;
    mat.sheenRoughness = 0.65;
    mat.sheenColor = new THREE.Color(1.0, 0.82, 0.78);
    if (src.map) {
      mat.emissive = new THREE.Color(1.0, 0.8, 0.75);
      mat.emissiveMap = src.map;
      mat.emissiveIntensity = 0.36;
    }
  } else if (/EyeIris|EyeWhite/i.test(name)) {
    // Wet, glossy eyes.
    mat.roughness = 0.15;
    mat.clearcoat = 1;
    mat.clearcoatRoughness = 0.05;
    if (src.map) {
      mat.emissive = new THREE.Color(1, 1, 1);
      mat.emissiveMap = src.map;
      mat.emissiveIntensity = 0.35;
    }
  } else if (/HAIR/i.test(name)) {
    // Silky hair with a soft specular band.
    mat.roughness = 0.38;
    mat.sheen = 1;
    mat.sheenRoughness = 0.3;
    mat.sheenColor = new THREE.Color(1, 1, 1);
    if (src.map) {
      mat.emissive = new THREE.Color(1, 1, 1);
      mat.emissiveMap = src.map;
      mat.emissiveIntensity = 0.08;
    }
  } else if (/Shoes/i.test(name)) {
    mat.roughness = 0.42;
    mat.clearcoat = 0.4;
    mat.clearcoatRoughness = 0.3;
  } else if (/CLOTH/i.test(name)) {
    mat.roughness = 0.82;
    mat.sheen = 0.6;
    mat.sheenRoughness = 0.8;
    mat.sheenColor = new THREE.Color(1, 1, 1);
  }
  return mat;
}

export function setRealisticMaterials(vrm: VRM, realistic: boolean) {
  vrm.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!originals.has(mesh)) originals.set(mesh, mesh.material);

    if (!realistic) {
      mesh.material = originals.get(mesh)!;
      mesh.receiveShadow = false;
      return;
    }

    let pbr = realisticCache.get(mesh);
    if (!pbr) {
      const orig = originals.get(mesh)!;
      pbr = Array.isArray(orig) ? orig.map((m) => toPhysical(m as AnyMat)) : toPhysical(orig as AnyMat);
      realisticCache.set(mesh, pbr);
    }
    mesh.material = pbr;
    mesh.receiveShadow = true;
  });
}
