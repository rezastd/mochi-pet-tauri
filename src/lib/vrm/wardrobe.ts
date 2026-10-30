import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';

const PROP_PREFIX = 'mochi_prop_';

function createGlassesMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = `${PROP_PREFIX}glasses`;

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x222222,
    metalness: 0.85,
    roughness: 0.2,
  });

  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transmission: 0.92,
    opacity: 1,
    transparent: true,
    roughness: 0.05,
    ior: 1.5,
  });

  const rimRadius = 0.03;
  const tubeRadius = 0.0025;
  const separation = 0.042;

  // Left & right rim
  const rimGeo = new THREE.TorusGeometry(rimRadius, tubeRadius, 12, 24);
  const lensGeo = new THREE.CircleGeometry(rimRadius * 0.95, 24);

  const leftRim = new THREE.Mesh(rimGeo, frameMat);
  leftRim.position.set(-separation, 0, 0);
  const leftLens = new THREE.Mesh(lensGeo, lensMat);
  leftLens.position.set(-separation, 0, 0);

  const rightRim = new THREE.Mesh(rimGeo, frameMat);
  rightRim.position.set(separation, 0, 0);
  const rightLens = new THREE.Mesh(lensGeo, lensMat);
  rightLens.position.set(separation, 0, 0);

  // Bridge
  const bridgeGeo = new THREE.CylinderGeometry(tubeRadius, tubeRadius, separation * 0.9, 8);
  const bridge = new THREE.Mesh(bridgeGeo, frameMat);
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0.01, 0);

  // Temples (arms going back)
  const armGeo = new THREE.CylinderGeometry(0.0018, 0.0018, 0.09, 8);
  const leftArm = new THREE.Mesh(armGeo, frameMat);
  leftArm.rotation.x = Math.PI / 2;
  leftArm.position.set(-separation - rimRadius, 0.005, -0.045);

  const rightArm = new THREE.Mesh(armGeo, frameMat);
  rightArm.rotation.x = Math.PI / 2;
  rightArm.position.set(separation + rimRadius, 0.005, -0.045);

  group.add(leftRim, leftLens, rightRim, rightLens, bridge, leftArm, rightArm);
  // Positioned directly in front of humanoid eyes
  group.position.set(0, 0.05, 0.115);
  return group;
}

function createCatEarsMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = `${PROP_PREFIX}catEars`;

  const outerMat = new THREE.MeshStandardMaterial({
    color: 0xffccd5,
    roughness: 0.65,
  });

  const innerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.4,
  });

  const earGeo = new THREE.ConeGeometry(0.04, 0.075, 4);
  const innerGeo = new THREE.ConeGeometry(0.024, 0.055, 4);

  // Left ear
  const leftEar = new THREE.Mesh(earGeo, outerMat);
  leftEar.position.set(-0.075, 0.155, 0.015);
  leftEar.rotation.set(0, 0, 0.28);
  leftEar.scale.set(1, 1, 0.6);

  const leftInner = new THREE.Mesh(innerGeo, innerMat);
  leftInner.position.set(-0.075, 0.152, 0.026);
  leftInner.rotation.set(0, 0, 0.28);
  leftInner.scale.set(1, 1, 0.6);

  // Right ear
  const rightEar = new THREE.Mesh(earGeo, outerMat);
  rightEar.position.set(0.075, 0.155, 0.015);
  rightEar.rotation.set(0, 0, -0.28);
  rightEar.scale.set(1, 1, 0.6);

  const rightInner = new THREE.Mesh(innerGeo, innerMat);
  rightInner.position.set(0.075, 0.152, 0.026);
  rightInner.rotation.set(0, 0, -0.28);
  rightInner.scale.set(1, 1, 0.6);

  group.add(leftEar, leftInner, rightEar, rightInner);
  return group;
}

function createCrownMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = `${PROP_PREFIX}crown`;

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffd700,
    metalness: 0.9,
    roughness: 0.15,
  });

  const gemMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.1,
  });

  // Base band
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.022, 16, 1, true), goldMat);
  band.position.y = 0.011;
  group.add(band);

  // 5 Spikes
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.028, 4), goldMat);
    spike.position.set(Math.sin(angle) * 0.04, 0.026, Math.cos(angle) * 0.04);
    group.add(spike);

    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 8), gemMat);
    gem.position.set(Math.sin(angle) * 0.04, 0.042, Math.cos(angle) * 0.04);
    group.add(gem);
  }

  group.position.set(0.03, 0.18, -0.01);
  group.rotation.set(0.08, 0, -0.16);
  return group;
}

function createCoffeeMugMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = `${PROP_PREFIX}coffeeMug`;

  const mugMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.2,
  });

  const coffeeMat = new THREE.MeshStandardMaterial({
    color: 0x4a2e18,
    roughness: 0.3,
  });

  // Body
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.065, 16), mugMat);
  // Coffee surface
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.026, 16), coffeeMat);
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 0.029;

  // Handle
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0045, 8, 16, Math.PI), mugMat);
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(0.03, 0, 0);

  group.add(body, coffee, handle);
  group.position.set(0.03, -0.055, 0.02);
  group.rotation.set(0.2, 0.1, -0.3);
  return group;
}

function createHeadphonesMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = `${PROP_PREFIX}headphones`;

  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    metalness: 0.8,
    roughness: 0.25,
  });

  const cushionMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.8,
  });

  // Band over head
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.006, 8, 24, Math.PI), silverMat);
  band.rotation.y = Math.PI / 2;
  band.position.set(0, 0.06, 0);

  // Left earcup
  const leftCup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.022, 16), cushionMat);
  leftCup.rotation.z = Math.PI / 2;
  leftCup.position.set(-0.098, 0.045, 0);

  // Right earcup
  const rightCup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.022, 16), cushionMat);
  rightCup.rotation.z = Math.PI / 2;
  rightCup.position.set(0.098, 0.045, 0);

  group.add(band, leftCup, rightCup);
  return group;
}

function createSakuraPinMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = `${PROP_PREFIX}sakuraPin`;

  const petalMat = new THREE.MeshStandardMaterial({
    color: 0xffa8ba,
    roughness: 0.45,
  });
  const centerMat = new THREE.MeshStandardMaterial({
    color: 0xffe066,
    roughness: 0.3,
  });

  const center = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 8), centerMat);
  group.add(center);

  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), petalMat);
    petal.scale.set(0.7, 1.2, 0.4);
    petal.position.set(Math.sin(angle) * 0.016, Math.cos(angle) * 0.016, 0);
    petal.rotation.z = -angle;
    group.add(petal);
  }

  group.position.set(0.088, 0.11, 0.075);
  group.rotation.set(-0.2, 0.4, -0.3);
  return group;
}

export function buildPropMesh(id: string): THREE.Group | null {
  switch (id) {
    case 'glasses':
      return createGlassesMesh();
    case 'catEars':
      return createCatEarsMesh();
    case 'crown':
      return createCrownMesh();
    case 'coffeeMug':
      return createCoffeeMugMesh();
    case 'headphones':
      return createHeadphonesMesh();
    case 'sakuraPin':
      return createSakuraPinMesh();
    default:
      return null;
  }
}

export function syncVrmWardrobe(vrm: VRM | null, equippedIds: string[]): void {
  if (!vrm || !vrm.humanoid) return;

  const headBone = vrm.humanoid.getNormalizedBoneNode('head');
  const handBone = vrm.humanoid.getNormalizedBoneNode('rightHand');

  // 1. Remove previous props from bones
  const cleanBone = (bone: THREE.Object3D | null | undefined) => {
    if (!bone) return;
    const toRemove: THREE.Object3D[] = [];
    bone.children.forEach((c) => {
      if (c.name && c.name.startsWith(PROP_PREFIX)) {
        toRemove.push(c);
      }
    });
    toRemove.forEach((c) => bone.remove(c));
  };

  cleanBone(headBone);
  cleanBone(handBone);

  // 2. Attach current equipped props
  for (const id of equippedIds) {
    const mesh = buildPropMesh(id);
    if (!mesh) continue;

    if (id === 'coffeeMug') {
      if (handBone) handBone.add(mesh);
    } else {
      if (headBone) headBone.add(mesh);
    }
  }
}
