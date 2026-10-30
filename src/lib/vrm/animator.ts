/**
 * Procedural full-body animator for VRM 1.0 humanoids (normalized bones).
 *
 * Conventions (VRM 1.0 normalized rig): model faces +Z, character's left is +X.
 * Euler order XYZ. For the arms:
 *   leftUpperArm.z  < 0 lowers the left arm,  > 0 raises it
 *   rightUpperArm.z > 0 lowers the right arm, < 0 raises it
 *   upperArm.x      < 0 swings the (lowered) arm forward
 *   leftLowerArm.y  < 0 / rightLowerArm.y > 0 bends the elbow forward
 */
import * as THREE from 'three';
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import type { MoodType } from '../mood';

export type Gesture = 'wave' | 'eat' | 'headpat' | 'poke' | 'stretch' | 'lookAround' | 'turn' | 'twirl' | 'nod' | 'knock' | 'shy' | 'cheer' | 'sleep';

const GESTURE_DURATION: Record<Gesture, number> = {
  wave: 2.4,
  eat: 3.0,
  headpat: 1.9,
  poke: 1.4,
  stretch: 3.2,
  lookAround: 4.0,
  turn: 4.5,
  twirl: 2.4,
  nod: 1.1,
  knock: 2.2,
  shy: 2.5,
  cheer: 2.6,
  sleep: 3.5,
};

export interface RigInputs {
  mood: MoodType;
  isListening: boolean;
  isSpeaking: boolean;
  isDancing: boolean;
  isHeadOnPalm: boolean;
  /** Attention direction (radians). yaw > 0 = toward her left (+X / screen right). */
  lookYaw: number;
  /** pitch > 0 = look up. */
  lookPitch: number;
  /** Extra whole-body spin from the user dragging her around. */
  userYaw: number;
}

type Rot = [number, number, number];
type Pose = Partial<Record<VRMHumanBoneName, Rot>>;

const EXPRESSIONS = ['happy', 'angry', 'sad', 'relaxed', 'surprised', 'aa', 'ih', 'ou', 'ee', 'oh', 'blink'] as const;
type Expr = (typeof EXPRESSIONS)[number];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

function add(p: Pose, bone: VRMHumanBoneName, x = 0, y = 0, z = 0) {
  const r = p[bone] ?? (p[bone] = [0, 0, 0]);
  r[0] += x;
  r[1] += y;
  r[2] += z;
}

/** Blend bone toward an absolute rotation by weight w. */
function mix(p: Pose, bone: VRMHumanBoneName, x: number, y: number, z: number, w: number) {
  const r = p[bone] ?? (p[bone] = [0, 0, 0]);
  r[0] += (x - r[0]) * w;
  r[1] += (y - r[1]) * w;
  r[2] += (z - r[2]) * w;
}

const FINGERS = ['Index', 'Middle', 'Ring', 'Little'] as const;
const SEGMENTS = ['Proximal', 'Intermediate', 'Distal'] as const;

export class VrmAnimator {
  private vrm: VRM;
  private isVrm0 = false;
  private restArmPitch = 0;
  private gesture: Gesture | null = null;
  private gestureT = 0;
  private gestureSide = 1;
  private idleTimer = 6;
  private blinkTimer = 2;
  private blinkPhase = -1;
  private visemeTimer = 0;
  private visemeTarget: Partial<Record<Expr, number>> = {};
  private expr: Record<Expr, number>;
  private bodyYaw = 0;
  private hipsRest = new THREE.Vector3();
  private euler = new THREE.Euler();
  private quat = new THREE.Quaternion();
  private bones = new Map<VRMHumanBoneName, THREE.Object3D>();

  constructor(vrm: VRM) {
    this.vrm = vrm;
    this.expr = Object.fromEntries(EXPRESSIONS.map((e) => [e, 0])) as Record<Expr, number>;
    const hips = this.bone('hips');
    if (hips) this.hipsRest.copy(hips.position);

    const lLower = this.bone('leftLowerArm');
    // VRM 0.0 models face -Z with character left along -X.
    // VRM 1.0 models face +Z with character left along +X.
    this.isVrm0 = vrm.meta?.metaVersion === '0' || (lLower ? lLower.position.x < -0.01 : false);

    // Compute resting pitch angle for arms (handles models authored in A-pose instead of T-pose)
    if (lLower) {
      const armSpan = Math.hypot(lLower.position.x, lLower.position.y);
      if (armSpan > 0.01) {
        // T-pose dy ≈ 0 => restArmPitch ≈ 0. A-pose dy < 0 => restArmPitch < 0.
        this.restArmPitch = clamp(Math.atan2(lLower.position.y, Math.abs(lLower.position.x)), -1.2, 0.2);
      }
    }

    if (this.isVrm0 && Math.abs(this.vrm.scene.rotation.y) < 0.01) {
      this.vrm.scene.rotation.y = Math.PI;
    }
  }

  private bone(name: VRMHumanBoneName) {
    if (!this.bones.has(name)) {
      const node = this.vrm.humanoid?.getNormalizedBoneNode(name);
      if (node) this.bones.set(name, node);
      else return null;
    }
    return this.bones.get(name)!;
  }

  get currentGesture() {
    return this.gesture;
  }

  play(g: Gesture, side?: number) {
    this.gesture = g;
    this.gestureT = 0;
    this.gestureSide = side ?? (Math.random() < 0.5 ? -1 : 1);
    this.idleTimer = 14 + Math.random() * 18;
  }

  update(dt: number, t: number, input: RigInputs) {
    const pose: Pose = {};
    const hipsOffset = new THREE.Vector3();
    let rootYaw = 0;
    const exprTarget: Partial<Record<Expr, number>> = {};

    // ---------- Base: relaxed standing ----------
    // Desired arm angle is ~ -76° (-1.33 rad) relative to horizontal T-pose.
    // Compensate for resting pitch so A-pose models don't over-rotate into the hips.
    const leftArmZ = -1.33 - this.restArmPitch;
    const rightArmZ = 1.33 + this.restArmPitch;

    add(pose, 'leftUpperArm', 0.06, 0, leftArmZ);
    add(pose, 'rightUpperArm', 0.06, 0, rightArmZ);
    add(pose, 'leftLowerArm', 0, -0.26, 0);
    add(pose, 'rightLowerArm', 0, 0.26, 0);
    add(pose, 'leftHand', 0, 0, -0.08);
    add(pose, 'rightHand', 0, 0, 0.08);
    for (const f of FINGERS) {
      for (const s of SEGMENTS) {
        add(pose, `left${f}${s}` as VRMHumanBoneName, 0, 0, -0.22);
        add(pose, `right${f}${s}` as VRMHumanBoneName, 0, 0, 0.22);
      }
    }

    // Breathing & weight shift
    const breath = Math.sin(t * (input.mood === 'sleepy' ? 1.0 : 1.6));
    add(pose, 'chest', breath * 0.018, 0, 0);
    add(pose, 'upperChest', breath * 0.012, 0, 0);
    add(pose, 'leftShoulder', 0, 0, breath * 0.012);
    add(pose, 'rightShoulder', 0, 0, -breath * 0.012);
    const sway = Math.sin(t * 0.55);
    hipsOffset.x += sway * 0.008;
    add(pose, 'hips', 0, 0, sway * 0.025);
    add(pose, 'spine', 0, 0, -sway * 0.018);
    add(pose, 'leftUpperLeg', 0, 0, -sway * 0.02);
    add(pose, 'rightUpperLeg', 0, 0, -sway * 0.02);

    // ---------- Attention: eyes → head → neck → spine → whole body ----------
    let yaw = clamp(input.lookYaw, -1.5, 1.5);
    let pitch = clamp(input.lookPitch, -0.5, 0.45);
    if (input.isDancing || input.isHeadOnPalm) {
      yaw *= 0.35;
      pitch *= 0.35;
    }
    // Beyond ~35° the whole body pivots toward the target.
    const excess = Math.abs(yaw) > 0.6 ? (Math.abs(yaw) - 0.45) * Math.sign(yaw) : 0;
    this.bodyYaw += (clamp(excess * 0.95, -1.1, 1.1) - this.bodyYaw) * damp(2.2, dt);
    const localYaw = yaw - this.bodyYaw;
    add(pose, 'head', -pitch * 0.55, clamp(localYaw * 0.5, -0.55, 0.55), 0);
    add(pose, 'neck', -pitch * 0.3, clamp(localYaw * 0.25, -0.3, 0.3), 0);
    add(pose, 'upperChest', 0, clamp(localYaw * 0.12, -0.15, 0.15), 0);
    add(pose, 'spine', 0, clamp(localYaw * 0.08, -0.1, 0.1), 0);
    rootYaw += this.bodyYaw + input.userYaw;

    // ---------- Persistent states ----------
    switch (input.mood) {
      case 'happy':
        exprTarget.happy = 0.3;
        break;
      case 'excited':
        exprTarget.happy = 0.65;
        break;
      case 'sleepy':
        exprTarget.relaxed = 0.7;
        exprTarget.blink = 0.35;
        add(pose, 'head', 0.22, 0, Math.sin(t * 0.4) * 0.08);
        add(pose, 'spine', 0.08, 0, 0);
        add(pose, 'leftShoulder', 0, 0, -0.06);
        add(pose, 'rightShoulder', 0, 0, 0.06);
        break;
      case 'hungry':
        exprTarget.sad = 0.45;
        // Hands on tummy
        mix(pose, 'leftUpperArm', -0.35, 0, -1.15, 0.8);
        mix(pose, 'rightUpperArm', -0.35, 0, 1.15, 0.8);
        mix(pose, 'leftLowerArm', 0, -1.55, 0, 0.8);
        mix(pose, 'rightLowerArm', 0, 1.55, 0, 0.8);
        add(pose, 'spine', 0.06, 0, 0);
        break;
      case 'bored':
        exprTarget.sad = 0.2;
        exprTarget.relaxed = 0.3;
        add(pose, 'head', 0.05, 0, 0.12);
        break;
      case 'chilling':
        exprTarget.relaxed = 0.35;
        break;
    }

    if (input.isListening) {
      add(pose, 'head', 0.04, 0, 0.16 + Math.sin(t * 1.4) * 0.03);
      add(pose, 'spine', 0.05, 0, 0);
      exprTarget.surprised = Math.max(exprTarget.surprised ?? 0, 0.12);
    }

    if (input.isSpeaking) {
      // Conversational hand gestures & head nods
      const g = Math.sin(t * 2.6);
      add(pose, 'head', Math.sin(t * 5.2) * 0.03, 0, g * 0.04);
      mix(pose, 'rightUpperArm', -0.35 + g * 0.08, 0, 1.12, 0.6);
      mix(pose, 'rightLowerArm', 0, 1.25 + g * 0.2, 0, 0.6);
      add(pose, 'rightHand', 0, -0.3, 0);
      this.updateVisemes(dt, exprTarget);
    } else {
      this.visemeTarget = {};
    }

    if (input.isHeadOnPalm) {
      // Lean forward, chin resting on right palm, dreamy expression
      const s = Math.sin(t * 1.6);
      add(pose, 'spine', 0.18, -0.06, -0.05);
      add(pose, 'upperChest', 0.08, -0.05, -0.04);
      mix(pose, 'rightUpperArm', -1.05, -0.35, 0.95, 1);
      mix(pose, 'rightLowerArm', 0, 2.35, 0, 1);
      mix(pose, 'rightHand', 0.3, 0, -0.35, 1);
      mix(pose, 'leftUpperArm', -0.55, 0.25, -1.05, 1);
      mix(pose, 'leftLowerArm', 0, -1.7, 0, 1);
      add(pose, 'head', 0.1, -0.15, -0.28 + s * 0.04);
      add(pose, 'neck', 0.05, 0, -0.08);
      exprTarget.relaxed = 0.55;
      exprTarget.happy = Math.max(exprTarget.happy ?? 0, 0.25);
    }

    if (input.isDancing) {
      const beat = t * Math.PI * 2; // 120 BPM: one beat per 0.5s → bar sway at 1Hz
      const bounce = Math.abs(Math.sin(beat));
      hipsOffset.y -= bounce * 0.035;
      hipsOffset.x += Math.sin(beat * 0.5) * 0.03;
      add(pose, 'hips', 0, Math.sin(beat * 0.5) * 0.35, Math.sin(beat * 0.5) * 0.07);
      add(pose, 'spine', 0, -Math.sin(beat * 0.5) * 0.15, -Math.sin(beat * 0.5) * 0.08);
      add(pose, 'head', Math.sin(beat) * 0.06, 0, Math.sin(beat * 0.5) * 0.12);
      add(pose, 'leftUpperLeg', -0.18 * bounce, 0, 0);
      add(pose, 'rightUpperLeg', -0.18 * bounce, 0, 0);
      add(pose, 'leftLowerLeg', 0.35 * bounce, 0, 0);
      add(pose, 'rightLowerLeg', 0.35 * bounce, 0, 0);
      const armL = Math.sin(beat * 0.5);
      mix(pose, 'leftUpperArm', -0.4, 0, -0.35 + armL * 0.75, 1);
      mix(pose, 'rightUpperArm', -0.4, 0, 0.35 + armL * 0.75, 1);
      mix(pose, 'leftLowerArm', 0, -1.1 - armL * 0.3, 0, 1);
      mix(pose, 'rightLowerArm', 0, 1.1 - armL * 0.3, 0, 1);
      rootYaw += Math.sin(t * 0.7) * 0.55;
      exprTarget.happy = 0.8;
    }

    // ---------- Idle micro-behaviours ----------
    const busy = input.isDancing || input.isHeadOnPalm || input.isSpeaking || input.isListening;
    if (!this.gesture && !busy) {
      this.idleTimer -= dt;
      if (this.idleTimer <= 0) {
        const pool: Gesture[] = ['lookAround', 'turn', 'turn', 'stretch', 'wave', 'nod'];
        if (input.mood === 'sleepy') pool.push('stretch', 'stretch');
        this.play(pool[Math.floor(Math.random() * pool.length)]);
      }
    }

    // ---------- One-shot gestures ----------
    if (this.gesture) {
      this.gestureT += dt;
      const dur = GESTURE_DURATION[this.gesture];
      const p = this.gestureT;
      const w = smooth(0, 0.35, p) * (1 - smooth(dur - 0.45, dur, p));
      rootYaw += this.applyGesture(this.gesture, p, w, pose, hipsOffset, exprTarget);
      if (p >= dur) {
        if (this.gesture === 'twirl') {
          this.vrm.scene.rotation.y -= Math.PI * 2 * this.gestureSide;
        }
        this.gesture = null;
      }
    }

    // ---------- Blink ----------
    this.updateBlink(dt, exprTarget);

    // ---------- Apply ----------
    const k = damp(11, dt);
    for (const [name, r] of Object.entries(pose) as [VRMHumanBoneName, Rot][]) {
      const node = this.bone(name);
      if (!node) continue;
      this.euler.set(r[0], r[1], r[2], 'XYZ');
      this.quat.setFromEuler(this.euler);
      if (this.isVrm0) {
        // VRM 0.0 coordinate frame is rotated 180° around Y relative to VRM 1.0 (faces -Z, left is -X).
        // Conjugating by Ry(pi): (x, y, z, w) -> (-x, y, -z, w)
        this.quat.set(-this.quat.x, this.quat.y, -this.quat.z, this.quat.w);
      }
      node.quaternion.slerp(this.quat, k);
    }
    const hips = this.bone('hips');
    if (hips) {
      const offset = hipsOffset.clone();
      if (this.isVrm0) {
        offset.x = -offset.x;
        offset.z = -offset.z;
      }
      hips.position.lerp(this.hipsRest.clone().add(offset), damp(12, dt));
    }

    const baseYaw = this.isVrm0 ? Math.PI : 0;
    const targetYaw = baseYaw + rootYaw;
    this.vrm.scene.rotation.y += (targetYaw - this.vrm.scene.rotation.y) * damp(input.userYaw !== 0 ? 18 : 5, dt);

    const em = this.vrm.expressionManager;
    if (em) {
      for (const e of EXPRESSIONS) {
        const target = clamp((exprTarget[e] ?? 0) + (this.visemeTarget[e] ?? 0), 0, 1);
        const rate = e === 'blink' ? 40 : ['aa', 'ih', 'ou', 'ee', 'oh'].includes(e) ? 22 : 6;
        this.expr[e] += (target - this.expr[e]) * damp(rate, dt);
        em.setValue(e, this.expr[e]);
      }
    }
  }

  /** Returns extra root yaw contributed by the gesture. */
  private applyGesture(
    g: Gesture,
    p: number,
    w: number,
    pose: Pose,
    hips: THREE.Vector3,
    ex: Partial<Record<Expr, number>>
  ): number {
    switch (g) {
      case 'wave': {
        const osc = Math.sin(p * 10) * 0.28;
        mix(pose, 'rightUpperArm', -0.35, -0.15, 0.55, w);
        mix(pose, 'rightLowerArm', 0, 1.55, -0.35 + osc, w);
        mix(pose, 'rightHand', 0, -0.3, osc * 0.5, w);
        add(pose, 'head', 0, 0, -0.1 * w);
        add(pose, 'spine', 0, 0, 0.04 * w);
        ex.happy = Math.max(ex.happy ?? 0, 0.65 * w);
        return 0;
      }
      case 'eat': {
        const chew = Math.max(0, Math.sin(p * 13));
        mix(pose, 'rightUpperArm', -1.1, -0.45, 1.0, w);
        mix(pose, 'rightLowerArm', 0, 2.25, 0, w);
        mix(pose, 'rightHand', 0.2, 0, -0.3, w);
        add(pose, 'head', 0.12 * w, -0.12 * w, -0.08 * w);
        if (p > 0.7 && p < 2.4) {
          ex.oh = Math.max(ex.oh ?? 0, chew * 0.55 * w);
          ex.happy = Math.max(ex.happy ?? 0, 0.35 * w);
        } else if (p >= 2.4) {
          ex.happy = Math.max(ex.happy ?? 0, 0.9 * w);
        }
        hips.y += Math.abs(Math.sin(p * 6)) * 0.01 * w;
        return 0;
      }
      case 'headpat': {
        // Leans into the pat with eyes closed, gentle nuzzle
        const nuzzle = Math.sin(p * 7) * 0.12;
        add(pose, 'head', -0.12 * w, 0, nuzzle * w);
        add(pose, 'neck', -0.06 * w, 0, nuzzle * 0.5 * w);
        add(pose, 'leftShoulder', 0, 0, 0.12 * w);
        add(pose, 'rightShoulder', 0, 0, -0.12 * w);
        mix(pose, 'leftUpperArm', -0.3, 0, -1.3, w * 0.7);
        mix(pose, 'rightUpperArm', -0.3, 0, 1.3, w * 0.7);
        mix(pose, 'leftLowerArm', 0, -1.2, 0, w * 0.7);
        mix(pose, 'rightLowerArm', 0, 1.2, 0, w * 0.7);
        hips.y -= 0.015 * w;
        ex.happy = Math.max(ex.happy ?? 0, w);
        return 0;
      }
      case 'poke': {
        // Startled hop + twist away, then giggle
        const hop = p < 0.5 ? Math.sin((p / 0.5) * Math.PI) : 0;
        hips.y += hop * 0.05;
        mix(pose, 'leftUpperArm', -0.6, 0, -0.75, w * 0.8);
        mix(pose, 'rightUpperArm', -0.6, 0, 0.75, w * 0.8);
        mix(pose, 'leftLowerArm', 0, -1.6, 0, w * 0.8);
        mix(pose, 'rightLowerArm', 0, 1.6, 0, w * 0.8);
        add(pose, 'head', 0, 0, 0.1 * this.gestureSide * w);
        if (p < 0.45) ex.surprised = Math.max(ex.surprised ?? 0, w);
        else ex.happy = Math.max(ex.happy ?? 0, 0.8 * w);
        return Math.sin(Math.min(p / 0.9, 1) * Math.PI) * 0.45 * this.gestureSide;
      }
      case 'stretch': {
        const up = smooth(0.2, 1.0, p) * (1 - smooth(2.3, 3.0, p));
        const ww = w * up;
        mix(pose, 'leftUpperArm', -0.1, 0, 1.2, ww);
        mix(pose, 'rightUpperArm', -0.1, 0, -1.2, ww);
        mix(pose, 'leftLowerArm', 0, 0, 0.35, ww);
        mix(pose, 'rightLowerArm', 0, 0, -0.35, ww);
        add(pose, 'spine', -0.08 * ww, 0, 0);
        add(pose, 'chest', -0.08 * ww, 0, 0);
        add(pose, 'head', -0.18 * ww, 0, 0);
        hips.y += 0.012 * ww;
        ex.aa = Math.max(ex.aa ?? 0, 0.6 * ww);
        ex.blink = Math.max(ex.blink ?? 0, 0.8 * ww);
        return 0;
      }
      case 'lookAround': {
        const sweep = Math.sin((p / 4) * Math.PI * 2);
        add(pose, 'head', -0.05 * w, sweep * 0.6 * w, sweep * 0.06 * w);
        add(pose, 'neck', 0, sweep * 0.2 * w, 0);
        add(pose, 'upperChest', 0, sweep * 0.12 * w, 0);
        ex.surprised = Math.max(ex.surprised ?? 0, 0.1 * w);
        return sweep * 0.25 * w;
      }
      case 'turn': {
        // Turns her whole body to a 3/4 view, glances back over her shoulder, then returns.
        const side = this.gestureSide;
        add(pose, 'head', 0, -0.45 * side * w, 0.05 * side * w);
        add(pose, 'neck', 0, -0.2 * side * w, 0);
        add(pose, 'upperChest', 0, -0.1 * side * w, 0);
        mix(pose, side > 0 ? 'leftUpperArm' : 'rightUpperArm', -0.15, 0, side > 0 ? -1.1 : 1.1, w * 0.5);
        ex.happy = Math.max(ex.happy ?? 0, 0.35 * w);
        return 0.75 * side * w;
      }
      case 'twirl': {
        // Graceful 360° spin with arms slightly out so hair & outfit swirl around.
        const side = this.gestureSide;
        const spin = smooth(0, 2.2, p) * Math.PI * 2 * side;
        mix(pose, 'leftUpperArm', -0.2, 0, -0.65, w);
        mix(pose, 'rightUpperArm', -0.2, 0, 0.65, w);
        mix(pose, 'leftLowerArm', 0, -0.7, 0, w);
        mix(pose, 'rightLowerArm', 0, 0.7, 0, w);
        add(pose, 'head', -0.05 * w, 0, 0.08 * side * w);
        hips.y += Math.sin(Math.min(p / 2.2, 1) * Math.PI) * 0.025;
        ex.happy = Math.max(ex.happy ?? 0, 0.85 * w);
        return spin;
      }
      case 'nod': {
        add(pose, 'head', Math.sin(p * 11) * 0.14 * w, 0, 0);
        ex.happy = Math.max(ex.happy ?? 0, 0.4 * w);
        return 0;
      }
      case 'knock': {
        // Leans toward screen and raps/knocks twice on the glass
        hips.z += 0.035 * w;
        hips.y += 0.01 * w;
        const tap = Math.sin(p * 13) * 0.25;
        mix(pose, 'rightUpperArm', -1.2, 0.15, 0.4, w);
        mix(pose, 'rightLowerArm', 0, 1.8 + tap, 0, w);
        mix(pose, 'rightHand', 0.2, 0, tap * 0.5, w);
        add(pose, 'head', 0.08 * w, 0, 0);
        ex.surprised = Math.max(ex.surprised ?? 0, 0.45 * w);
        return 0;
      }
      case 'shy': {
        // Hands brought shyly to chest with head tilt and sweet blush
        mix(pose, 'leftUpperArm', -0.5, 0.3, -0.6, w);
        mix(pose, 'rightUpperArm', -0.5, -0.3, 0.6, w);
        mix(pose, 'leftLowerArm', 0, -1.45, 0, w);
        mix(pose, 'rightLowerArm', 0, 1.45, 0, w);
        add(pose, 'head', 0.14 * w, 0, -0.12 * w);
        ex.relaxed = Math.max(ex.relaxed ?? 0, 0.75 * w);
        ex.happy = Math.max(ex.happy ?? 0, 0.5 * w);
        return 0;
      }
      case 'cheer': {
        // Double fist-pump victory cheer with enthusiastic bounce
        const pump = Math.sin(p * 10) * 0.2;
        mix(pose, 'leftUpperArm', -0.2, 0, 1.35, w);
        mix(pose, 'rightUpperArm', -0.2, 0, -1.35, w);
        mix(pose, 'leftLowerArm', 0, 0, 0.65 + pump, w);
        mix(pose, 'rightLowerArm', 0, 0, -0.65 - pump, w);
        add(pose, 'head', -0.12 * w, 0, 0);
        hips.y += Math.abs(Math.sin(p * 7)) * 0.025 * w;
        ex.happy = Math.max(ex.happy ?? 0, 1.0 * w);
        return 0;
      }
      case 'sleep': {
        // Sleepy snooze with drooping head and closed eyes
        add(pose, 'head', 0.2 * w, 0, 0.06 * w);
        add(pose, 'neck', 0.1 * w, 0, 0);
        add(pose, 'spine', 0.08 * w, 0, 0);
        mix(pose, 'leftUpperArm', 0, 0, -0.2, w * 0.5);
        mix(pose, 'rightUpperArm', 0, 0, 0.2, w * 0.5);
        hips.y -= 0.015 * w;
        ex.blink = Math.max(ex.blink ?? 0, 0.95 * w);
        ex.relaxed = Math.max(ex.relaxed ?? 0, 0.85 * w);
        return 0;
      }
    }
  }

  private updateBlink(dt: number, ex: Partial<Record<Expr, number>>) {
    if (this.blinkPhase < 0) {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) this.blinkPhase = 0;
    } else {
      this.blinkPhase += dt;
      const v = this.blinkPhase < 0.07 ? this.blinkPhase / 0.07 : 1 - (this.blinkPhase - 0.07) / 0.09;
      // Happy already closes the eyes on VRoid models; avoid over-closing.
      const room = 1 - Math.min(1, (ex.happy ?? 0) * 1.2);
      ex.blink = Math.max(ex.blink ?? 0, clamp(v, 0, 1) * room);
      if (this.blinkPhase > 0.16) {
        this.blinkPhase = -1;
        this.blinkTimer = Math.random() < 0.15 ? 0.18 : 2.2 + Math.random() * 3.8;
      }
    }
  }

  private updateVisemes(dt: number, _ex: Partial<Record<Expr, number>>) {
    this.visemeTimer -= dt;
    if (this.visemeTimer > 0) return;
    this.visemeTimer = 0.08 + Math.random() * 0.1;
    const shapes: Expr[] = ['aa', 'ih', 'ou', 'ee', 'oh'];
    if (Math.random() < 0.2) {
      this.visemeTarget = {};
    } else {
      const s = shapes[Math.floor(Math.random() * shapes.length)];
      this.visemeTarget = { [s]: 0.35 + Math.random() * 0.5 };
    }
  }
}
