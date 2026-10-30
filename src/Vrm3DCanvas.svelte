<script lang="ts">
  /**
   * Vrm3DCanvas — fully 3D VRM companion (three.js + @pixiv/three-vrm).
   *
   * Same props + `pet` event as PetCanvas / AnimeGirlCanvas (mood, listening, speaking,
   * dancing, head-on-palm, pet/feed reactions), plus 3D-only capabilities:
   *  - Real body turning: eyes → head → spine → whole body pivot toward your cursor,
   *    anywhere on the desktop (Tauri global cursor), not just inside the window
   *  - Drag to spin her 360°, scroll to zoom into a close-up portrait
   *  - Head-pat vs. body-poke hit zones with different reactions
   *  - Spring-bone physics for hair & clothes, facial expressions, viseme lip-sync
   *  - Procedural gestures: wave, eat, stretch, look around, turn & glance back
   *  - Realistic PBR shading with soft shadows (toggle back to toon)
   */
  import { createEventDispatcher, onDestroy, onMount } from 'svelte';
  import * as THREE from 'three';
  import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
  import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
  import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
  import type { MoodType } from './lib/mood';
  import { VrmAnimator, type Gesture } from './lib/vrm/animator';
  import { setRealisticMaterials } from './lib/vrm/materials';
  import { gamificationStore } from './lib/gamification';
  import { syncVrmWardrobe } from './lib/vrm/wardrobe';
  import { profileStore } from './lib/profile';

  export let mood: MoodType = 'happy';
  export let isListening = false;
  export let isSpeaking = false;
  export let isDancing = false;
  export let isHeadOnPalm = false;
  export let affection = 70;
  export let hunger = 80;
  export let energy = 90;
  export let name = 'Mina';
  export let compact = false;
  export let fullHeight = false;
  /** Incremented by the parent when Pet / Feed dock buttons are pressed. */
  export let petSignal = 0;
  export let feedSignal = 0;
  /** Triggered by voice/chat commands (e.g. "turn around", "wave", "stretch"). */
  export let gestureCmd: { id: number; gesture: Gesture } | null = null;
  export let modelUrl = '/models/mina.vrm';

  const dispatch = createEventDispatcher<{
    pet: { zone: 'head' | 'body' };
    gesture: { gesture: Gesture };
  }>();
  const REALISTIC_KEY = 'mochi_vrm_realistic';

  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let loadProgress = 0;
  let loadError = '';
  let ready = false;
  let realistic = localStorage.getItem(REALISTIC_KEY) !== '0';

  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene;
  let camera: THREE.PerspectiveCamera;
  let vrm: VRM | null = null;
  let animator: VrmAnimator | null = null;
  let lookTarget = new THREE.Object3D();
  let raf = 0;
  let resizeObs: ResizeObserver | null = null;
  let cursorPoll: number | undefined;
  const clock = new THREE.Clock();

  // Framing / interaction
  let modelHeight = 1.55;
  let zoom = 1; // 1 = full body, ~0.4 = portrait close-up
  let userYaw = 0;
  let lastDragAt = 0;
  let dragging = false;
  let pointerDown: { x: number; y: number; yaw: number } | null = null;
  // Cursor in canvas-relative CSS px (may lie outside the canvas)
  let cursor = { x: 0, y: 0, movedAt: 0, valid: false };

  // Overlays (shared look with the 2D characters)
  let hearts: Array<{ id: number; x: number; y: number }> = [];
  let snacks: Array<{ id: number; x: number; y: number; symbol: string }> = [];
  let notes: Array<{ id: number; symbol: string; x: number; y: number }> = [];
  let dreams: Array<{ id: number; symbol: string; x: number; y: number }> = [];
  let fxId = 0;
  let noteTimer: number | undefined;
  let dreamTimer: number | undefined;

  $: if (ready && vrm) {
    syncVrmWardrobe(vrm, $gamificationStore.equippedCosmetics);
  }

  $: moodLabel = isDancing
    ? 'dancing 🎶'
    : isHeadOnPalm
    ? 'daydreaming 💭'
    : isListening
    ? 'listening...'
    : isSpeaking
    ? 'talking...'
    : mood;

  // --- Parent-triggered reactions (dock buttons) ---
  let lastPetSignal = petSignal;
  let lastFeedSignal = feedSignal;
  $: if (petSignal !== lastPetSignal) {
    lastPetSignal = petSignal;
    react('head');
  }
  $: if (feedSignal !== lastFeedSignal) {
    lastFeedSignal = feedSignal;
    animator?.play('eat', 1);
    spawnSnack();
  }

  let lastGestureId = 0;
  $: if (gestureCmd && gestureCmd.id !== lastGestureId) {
    lastGestureId = gestureCmd.id;
    animator?.play(gestureCmd.gesture);
  }

  // Ambient particles for dance / daydream
  $: toggleTimers(isDancing, isHeadOnPalm);
  function toggleTimers(dance: boolean, palm: boolean) {
    if (dance && !noteTimer) noteTimer = window.setInterval(spawnNote, 550);
    if (!dance && noteTimer) {
      clearInterval(noteTimer);
      noteTimer = undefined;
      notes = [];
    }
    if (palm && !dreamTimer) dreamTimer = window.setInterval(spawnDream, 1300);
    if (!palm && dreamTimer) {
      clearInterval(dreamTimer);
      dreamTimer = undefined;
      dreams = [];
    }
  }

  function pickOne<T>(a: T[]) {
    return a[Math.floor(Math.random() * a.length)];
  }

  function spawnNote() {
    const id = fxId++;
    const w = host?.clientWidth ?? 180;
    notes = [...notes.slice(-7), { id, symbol: pickOne(['🎶', '🎵', '✨', '💖', '⭐']), x: 10 + Math.random() * (w - 30), y: 60 + Math.random() * 90 }];
    setTimeout(() => (notes = notes.filter((n) => n.id !== id)), 1500);
  }

  function spawnDream() {
    const id = fxId++;
    const head = projectBone('head');
    dreams = [...dreams.slice(-4), { id, symbol: pickOne(['💭', '✨', '🌸', '☕', '💕']), x: (head?.x ?? 90) + 15 + Math.random() * 30, y: (head?.y ?? 40) - 20 - Math.random() * 15 }];
    setTimeout(() => (dreams = dreams.filter((b) => b.id !== id)), 2200);
  }

  function spawnHeart(x: number, y: number) {
    const id = fxId++;
    hearts = [...hearts, { id, x, y }];
    setTimeout(() => (hearts = hearts.filter((h) => h.id !== id)), 1200);
  }

  function spawnSnack() {
    const id = fxId++;
    const head = projectBone('head');
    snacks = [...snacks, { id, x: (head?.x ?? 90) - 18, y: (head?.y ?? 50) + 18, symbol: pickOne(['🍙', '🍡', '🍓', '🍪', '🍰', '🍜']) }];
    setTimeout(() => (snacks = snacks.filter((s) => s.id !== id)), 2600);
  }

  function react(zone: 'head' | 'body', x?: number, y?: number) {
    if (!animator) return;
    const head = projectBone('head');
    if (zone === 'head') {
      animator.play('headpat');
      spawnHeart(x ?? head?.x ?? 90, y ?? (head ? head.y - 20 : 40));
    } else {
      animator.play('poke');
      spawnHeart(x ?? 90, y ?? 120);
    }
  }

  // ---------- Geometry helpers ----------
  const tmpV = new THREE.Vector3();
  function projectBone(bone: 'head' | 'neck' | 'hips') {
    const node = vrm?.humanoid?.getNormalizedBoneNode(bone);
    if (!node || !host || !camera) return null;
    node.getWorldPosition(tmpV);
    tmpV.project(camera);
    return { x: (tmpV.x * 0.5 + 0.5) * host.clientWidth, y: (-tmpV.y * 0.5 + 0.5) * host.clientHeight };
  }

  function hitZone(x: number, y: number): 'head' | 'body' {
    const head = projectBone('head');
    const neck = projectBone('neck');
    if (!head || !neck) return 'body';
    const r = Math.max(14, Math.abs(neck.y - head.y) * 3.2);
    const cy = head.y - r * 0.35;
    return Math.hypot(x - head.x, y - cy) < r ? 'head' : 'body';
  }

  function updateCamera() {
    if (!camera || !host) return;
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    camera.aspect = w / h;
    const fovHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const visible = modelHeight * 1.18 * zoom;
    const dist = visible / 2 / Math.tan(fovHalf);
    // Zooming in slides the focus up toward her face.
    const fullCenter = modelHeight * 0.52;
    const faceCenter = modelHeight * 0.86;
    const tz = (1 - zoom) / 0.6;
    const cy = fullCenter + (faceCenter - fullCenter) * THREE.MathUtils.clamp(tz, 0, 1);
    camera.position.set(0, cy + 0.03, dist);
    camera.lookAt(0, cy, 0);
    camera.updateProjectionMatrix();
    renderer?.setSize(w, h, false);
  }

  // ---------- Attention (cursor → yaw/pitch) ----------
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.9);
  const hit = new THREE.Vector3();
  const headPos = new THREE.Vector3();

  function attention(t: number): { yaw: number; pitch: number } {
    const headNode = vrm?.humanoid?.getNormalizedBoneNode('head');
    if (!headNode || !host) return { yaw: 0, pitch: 0 };
    headNode.getWorldPosition(headPos);

    const active = cursor.valid && performance.now() - cursor.movedAt < 6000;
    if (active && !isSpeaking) {
      const ndc = new THREE.Vector2((cursor.x / host.clientWidth) * 2 - 1, -(cursor.y / host.clientHeight) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        lookTarget.position.copy(hit);
        const dx = hit.x - headPos.x;
        const dz = Math.max(0.05, hit.z - headPos.z);
        const dy = hit.y - headPos.y;
        return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
      }
    }
    // No recent cursor activity: make eye contact with the viewer, with occasional glances.
    const glance = Math.sin(t * 0.23) * Math.sin(t * 0.61);
    lookTarget.position.set(camera.position.x + glance * 0.4, camera.position.y, camera.position.z);
    return { yaw: glance * 0.12, pitch: 0 };
  }

  function setLocalCursor(e: PointerEvent | MouseEvent) {
    const r = host.getBoundingClientRect();
    cursor = { x: e.clientX - r.left, y: e.clientY - r.top, movedAt: performance.now(), valid: true };
  }

  async function startGlobalCursor() {
    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (!isTauri) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      let inflight = false;
      let last = '';
      cursorPoll = window.setInterval(async () => {
        if (inflight || !host || document.hidden) return;
        inflight = true;
        try {
          const c = await invoke<{ x: number; y: number }>('get_cursor_relative');
          const r = host.getBoundingClientRect();
          const key = `${Math.round(c.x)},${Math.round(c.y)}`;
          if (key !== last) {
            last = key;
            cursor = { x: c.x - r.left, y: c.y - r.top, movedAt: performance.now(), valid: true };
          }
        } catch (err) {
          console.warn('[Vrm3D] Global cursor tracking unavailable, using in-window tracking.', err);
          clearInterval(cursorPoll);
          cursorPoll = undefined;
        } finally {
          inflight = false;
        }
      }, 70);
    } catch {
      /* not in Tauri */
    }
  }

  // ---------- Pointer: click to pet, drag to spin, wheel to zoom ----------
  function onPointerDown(e: PointerEvent) {
    pointerDown = { x: e.clientX, y: e.clientY, yaw: userYaw };
    dragging = false;
  }

  function onPointerMove(e: PointerEvent) {
    setLocalCursor(e);
    if (!pointerDown) return;
    const dx = e.clientX - pointerDown.x;
    if (!dragging && Math.abs(dx) > 5) {
      dragging = true;
      canvas.setPointerCapture(e.pointerId);
    }
    if (dragging) {
      userYaw = pointerDown.yaw + dx * 0.018;
      lastDragAt = performance.now();
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (pointerDown && !dragging) {
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const zone = hitZone(x, y);
      react(zone, x, y);
      dispatch('pet', { zone });
    }
    if (dragging) canvas.releasePointerCapture(e.pointerId);
    pointerDown = null;
    dragging = false;
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom + e.deltaY * 0.0015, 0.38, 1.15);
    updateCamera();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      react('head');
      dispatch('pet', { zone: 'head' });
    }
  }

  function faceMe() {
    userYaw = 0;
    zoom = 1;
    updateCamera();
    animator?.play('wave', 1);
  }

  function toggleRealistic() {
    realistic = !realistic;
    localStorage.setItem(REALISTIC_KEY, realistic ? '1' : '0');
    if (vrm) setRealisticMaterials(vrm, realistic);
  }

  // ---------- Render loop ----------
  function loop() {
    raf = requestAnimationFrame(loop);
    if (!renderer || document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    // Spin back to face the viewer a few seconds after the user lets go.
    if (!dragging && userYaw !== 0 && performance.now() - lastDragAt > 2500) {
      userYaw *= Math.exp(-dt * 1.6);
      if (Math.abs(userYaw) < 0.002) userYaw = 0;
    }

    if (vrm && animator) {
      const look = attention(t);
      animator.update(dt, t, {
        mood,
        isListening,
        isSpeaking,
        isDancing,
        isHeadOnPalm,
        lookYaw: look.yaw,
        lookPitch: look.pitch,
        userYaw,
      });
      vrm.update(dt);
    }
    renderer.render(scene, camera);
  }

  async function init() {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environmentIntensity = 0.6;

    camera = new THREE.PerspectiveCamera(26, 1, 0.05, 30);

    // Studio lighting: warm key, rosy bounce fill, rim light for silhouette depth
    scene.add(new THREE.HemisphereLight(0xfff6f0, 0xd8a89e, 0.95));
    const key = new THREE.DirectionalLight(0xfff3ea, 1.85);
    key.position.set(1.1, 2.5, 2.3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -1;
    key.shadow.camera.right = 1;
    key.shadow.camera.top = 2;
    key.shadow.camera.bottom = -0.2;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 8;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 7;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffeef4, 0.75);
    fill.position.set(-1.8, 1.5, 1.8);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffe2f0, 1.35);
    rim.position.set(-0.6, 2.2, -2.5);
    scene.add(rim);

    const ground = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), new THREE.ShadowMaterial({ opacity: 0.18 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    scene.add(lookTarget);

    resizeObs = new ResizeObserver(updateCamera);
    resizeObs.observe(host);
    updateCamera();
    loop();

    currentLoadedUrl = modelUrl;
    loadModel(modelUrl);
  }

  let currentLoadedUrl = '';
  $: if (scene && modelUrl && modelUrl !== currentLoadedUrl) {
    currentLoadedUrl = modelUrl;
    loadModel(modelUrl);
  }

  async function loadModel(targetUrl: string) {
    if (!scene) return;
    ready = false;
    loadProgress = 0;
    loadError = '';

    if (vrm) {
      try {
        scene.remove(vrm.scene);
        VRMUtils.deepDispose(vrm.scene);
      } catch (e) {
        console.warn('[Vrm3D] Dispose warning:', e);
      }
      vrm = null;
      animator = null;
    }

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    try {
      const gltf = await loader.loadAsync(targetUrl, (ev) => {
        if (ev.total) loadProgress = Math.round((ev.loaded / ev.total) * 100);
      });
      const loaded = gltf.userData.vrm as VRM | undefined;
      if (!loaded) throw new Error('File is not a VRM model. Please import a .vrm file.');

      try {
        VRMUtils.removeUnnecessaryVertices(gltf.scene);
        VRMUtils.combineSkeletons(gltf.scene);
      } catch (optErr) {
        console.warn('[Vrm3D] Optional optimization skipped:', optErr);
      }
      try {
        VRMUtils.rotateVRM0(loaded);
      } catch {}

      loaded.scene.traverse((o) => {
        o.frustumCulled = false;
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      if (loaded.lookAt) loaded.lookAt.target = lookTarget;

      loaded.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(loaded.scene);
      if (isFinite(box.max.y) && box.max.y > 0.5) {
        modelHeight = box.max.y;
      } else {
        const head = loaded.humanoid?.getNormalizedBoneNode('head');
        if (head) modelHeight = head.getWorldPosition(new THREE.Vector3()).y + 0.22;
      }
      scene.add(loaded.scene);
      vrm = loaded;

      try {
        setRealisticMaterials(loaded, realistic);
      } catch (matErr) {
        console.warn('[Vrm3D] PBR material conversion skipped:', matErr);
      }

      animator = new VrmAnimator(loaded);
      animator.play('wave', 1);

      try {
        syncVrmWardrobe(vrm, $gamificationStore.equippedCosmetics);
      } catch (wErr) {
        console.warn('[Vrm3D] Wardrobe sync skipped:', wErr);
      }

      updateCamera();
      ready = true;
    } catch (err) {
      console.error('[Vrm3D] Failed to load model', err);
      loadError = err instanceof Error ? err.message : String(err);
    }
  }

  function revertToDefault() {
    profileStore.removeCustomAvatar();
    loadError = '';
    currentLoadedUrl = '/models/mina.vrm';
    loadModel('/models/mina.vrm');
  }

  onMount(() => {
    init();
    startGlobalCursor();
    const onWinMove = (e: MouseEvent) => host && setLocalCursor(e);
    window.addEventListener('mousemove', onWinMove);
    return () => window.removeEventListener('mousemove', onWinMove);
  });

  onDestroy(() => {
    try {
      cancelAnimationFrame(raf);
      resizeObs?.disconnect();
      if (cursorPoll) clearInterval(cursorPoll);
      if (noteTimer) clearInterval(noteTimer);
      if (dreamTimer) clearInterval(dreamTimer);
      if (vrm) {
        try { VRMUtils.deepDispose(vrm.scene); } catch {}
      }
      renderer?.dispose();
      renderer = null;
    } catch (cleanupErr) {
      console.warn('[Vrm3D] Cleanup error:', cleanupErr);
    }
  });
</script>

<div class="vrm-container" class:compact class:full-height={fullHeight}>
  <div
    class="vrm-stage"
    title="{name} • Hunger: {hunger}% • Energy: {energy}%"
    aria-label="{name} • Hunger: {hunger}% • Energy: {energy}%"
    class:listening={isListening}
    class:speaking={isSpeaking}
    bind:this={host}
    role="button"
    tabindex="0"
    on:keydown={onKey}
  >
    <canvas
      bind:this={canvas}
      class:dragging
      on:pointerdown={onPointerDown}
      on:pointermove={onPointerMove}
      on:pointerup={onPointerUp}
      on:pointercancel={() => ((pointerDown = null), (dragging = false))}
      on:wheel={onWheel}
    ></canvas>

    {#if !ready}
      <div class="loading">
        {#if loadError}
          🌸<span>Couldn't load 3D model<br /><small>{loadError}</small></span>
          <button type="button" class="fallback-btn" on:click={revertToDefault}>
            Switch back to Mina
          </button>
        {:else}
          <div class="spinner"></div>
          <span>Loading {name}… {loadProgress}%</span>
        {/if}
      </div>
    {/if}

    {#if isListening}
      <div class="sound-wave wave-1"></div>
      <div class="sound-wave wave-2"></div>
    {/if}

    {#each notes as n (n.id)}
      <span class="fx note" style="left:{n.x}px;top:{n.y}px">{n.symbol}</span>
    {/each}
    {#each dreams as b (b.id)}
      <span class="fx dream" style="left:{b.x}px;top:{b.y}px">{b.symbol}</span>
    {/each}
    {#each hearts as h (h.id)}
      <span class="fx heart" style="left:{h.x}px;top:{h.y}px">💗</span>
    {/each}
    {#each snacks as s (s.id)}
      <span class="fx snack" style="left:{s.x}px;top:{s.y}px">{s.symbol}</span>
    {/each}

    {#if mood === 'sleepy' && !isSpeaking && !isDancing && !isHeadOnPalm}
      <span class="accessory zzz">💤</span>
    {:else if mood === 'hungry' && !isSpeaking && !isDancing}
      <span class="accessory food">🍙</span>
    {/if}

    {#if ready}
      <div class="tools-3d">
        <button type="button" on:click|stopPropagation={toggleRealistic} title="Switch between realistic PBR and toon shading">
          {realistic ? '✨ Real' : '🎨 Toon'}
        </button>
        <button
          type="button"
          on:click|stopPropagation={() => {
            animator?.play('twirl');
            dispatch('gesture', { gesture: 'twirl' });
          }}
          title="360° twirl"
        >🔄</button>
        <button
          type="button"
          on:click|stopPropagation={() => {
            animator?.play('wave', 1);
            dispatch('gesture', { gesture: 'wave' });
          }}
          title="Wave hello"
        >👋</button>
        <button type="button" on:click|stopPropagation={faceMe} title="Face me & reset zoom">↺</button>
        <span class="drag-pill" title="Drag here to move window">✥</span>
      </div>
    {/if}
  </div>

  <div class="mini-badge">
    <span
      class="badge-dot"
      class:dot-active={isListening}
      class:dot-speaking={isSpeaking}
      class:dot-dancing={isDancing}
      class:dot-palm={isHeadOnPalm}
    ></span>
    <span class="badge-text">{moodLabel}</span>
    <span class="badge-tag">3D</span>
    <span class="badge-stat" title="Affection">❤️ {Math.round(affection)}%</span>
  </div>
</div>

<style>
  .vrm-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    position: relative;
    user-select: none;
    -webkit-user-select: none;
  }

  .vrm-stage {
    position: relative;
    width: 200px;
    height: 230px;
    transition: width 0.25s ease, height 0.25s ease;
    outline: none;
  }

  .vrm-container.compact .vrm-stage {
    width: 250px;
    height: 385px;
  }

  .vrm-container.full-height .vrm-stage {
    width: 440px;
    height: calc(100vh - 130px);
    max-height: 94vh;
  }

  .vrm-container.full-height.compact .vrm-stage {
    width: 440px;
    height: 96vh;
    max-height: 98vh;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    cursor: pointer;
    touch-action: none;
    -webkit-app-region: no-drag;
  }

  canvas.dragging {
    cursor: grabbing;
  }

  .speaking canvas {
    filter: drop-shadow(0 0 10px rgba(16, 185, 129, 0.45));
  }

  .listening canvas {
    filter: drop-shadow(0 0 12px rgba(59, 130, 246, 0.5));
  }

  .loading {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 11px;
    color: #8a7a7a;
    text-align: center;
    pointer-events: none;
  }

  .loading small {
    font-size: 9px;
    opacity: 0.8;
  }

  .fallback-btn {
    pointer-events: auto;
    margin-top: 10px;
    padding: 6px 14px;
    border-radius: 999px;
    background: #ff7aa8;
    color: white;
    border: none;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 4px 10px rgba(255, 122, 168, 0.35);
    transition: transform 0.15s ease, background 0.15s ease;
    -webkit-app-region: no-drag;
  }

  .fallback-btn:hover {
    background: #f43f5e;
    transform: scale(1.04);
  }

  .spinner {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: 3px solid rgba(255, 122, 168, 0.25);
    border-top-color: #ff7aa8;
    animation: spin 0.9s linear infinite;
  }

  .tools-3d {
    display: none !important;
    position: absolute;
    top: 2px;
    left: 50%;
    transform: translateX(-50%);
    gap: 3px;
    white-space: nowrap;
    opacity: 0;
    transition: opacity 0.2s ease;
    -webkit-app-region: no-drag;
    z-index: 8;
  }

  .vrm-stage:hover .tools-3d,
  .vrm-stage:focus-within .tools-3d {
    opacity: 1;
  }

  .tools-3d button,
  .tools-3d .drag-pill {
    font: inherit;
    font-size: 10px;
    padding: 2px 6px;
    border-radius: 999px;
    border: 1px solid rgba(0, 0, 0, 0.08);
    background: rgba(255, 255, 255, 0.9);
    color: #4a4540;
    cursor: pointer;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .tools-3d .drag-pill {
    cursor: grab;
    -webkit-app-region: drag;
  }

  .tools-3d button:hover {
    background: #fff4f8;
  }

  .sound-wave {
    position: absolute;
    left: 50%;
    top: 45%;
    width: 170px;
    height: 170px;
    margin: -85px 0 0 -85px;
    border-radius: 50%;
    border: 2px solid rgba(59, 130, 246, 0.5);
    pointer-events: none;
  }
  .wave-1 { animation: wavePulse 1.6s ease-out infinite; }
  .wave-2 { animation: wavePulse 1.6s ease-out infinite 0.8s; }

  .fx {
    position: absolute;
    pointer-events: none;
    z-index: 5;
  }
  .heart { font-size: 20px; animation: heartFly 1.2s forwards cubic-bezier(0.2, 0.8, 0.2, 1); }
  .note { font-size: 20px; animation: musicFloat 1.5s cubic-bezier(0.2, 0.8, 0.3, 1) forwards; }
  .dream { font-size: 19px; animation: dreamFloat 2.2s cubic-bezier(0.2, 0.7, 0.3, 1) forwards; }
  .snack { font-size: 22px; animation: snackNom 2.6s ease-in-out forwards; }

  .accessory {
    position: absolute;
    font-size: 22px;
    pointer-events: none;
  }
  .zzz { top: 10px; right: 10px; animation: zzzFloat 2.4s ease-in-out infinite; }
  .food { bottom: 24px; right: 6px; animation: zzzFloat 1.8s ease-in-out infinite; }

  .mini-badge {
    margin-top: 2px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(255, 255, 255, 0.88);
    backdrop-filter: blur(8px);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 999px;
    padding: 3px 10px;
    font-size: 11px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    color: #4a4540;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
    -webkit-app-region: no-drag;
  }
  .badge-dot { width: 6px; height: 6px; border-radius: 50%; background-color: #ff7aa8; }
  .dot-active { background-color: #3b82f6; animation: blink 0.8s ease-in-out infinite; }
  .dot-speaking { background-color: #10b981; animation: blink 0.4s ease-in-out infinite; }
  .dot-dancing { background-color: #f59e0b; animation: blink 0.5s ease-in-out infinite; }
  .dot-palm { background-color: #ec4899; }
  .badge-tag {
    font-size: 9px;
    font-weight: 700;
    color: #fff;
    background: linear-gradient(135deg, #ff7aa8, #8b5cf6);
    border-radius: 4px;
    padding: 0 4px;
  }
  .badge-stat { color: #ff5a79; font-weight: 600; margin-left: 2px; }

  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes wavePulse {
    0% { transform: scale(0.95); opacity: 0.9; }
    100% { transform: scale(1.3); opacity: 0; }
  }
  @keyframes heartFly {
    0% { transform: translate(-50%, -50%) scale(0.5); opacity: 1; }
    100% { transform: translate(-50%, -80px) scale(1.3); opacity: 0; }
  }
  @keyframes musicFloat {
    0% { transform: translate(0, 0) scale(0.6) rotate(-14deg); opacity: 0; }
    20% { opacity: 1; transform: translate(-6px, -18px) scale(1.15) rotate(10deg); }
    100% { opacity: 0; transform: translate(2px, -70px) scale(0.8) rotate(14deg); }
  }
  @keyframes dreamFloat {
    0% { transform: translate(0, 0) scale(0.5); opacity: 0; }
    30% { opacity: 0.95; transform: translate(6px, -16px) scale(1.1); }
    100% { opacity: 0; transform: translate(18px, -52px) scale(1.28); }
  }
  @keyframes snackNom {
    0% { transform: translate(-30px, 30px) scale(0.4); opacity: 0; }
    25% { transform: translate(0, 0) scale(1.1); opacity: 1; }
    60% { transform: translate(6px, 0) scale(0.8); opacity: 1; }
    100% { transform: translate(10px, 0) scale(0.1); opacity: 0; }
  }
  @keyframes zzzFloat {
    0%, 100% { transform: translate(0, 0) scale(0.9); opacity: 0.6; }
    50% { transform: translate(4px, -6px) scale(1.1); opacity: 1; }
  }
  @keyframes blink {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }
</style>
