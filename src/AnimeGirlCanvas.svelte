<script lang="ts">
  /**
   * AnimeGirlCanvas — semi-realistic anime companion avatar.
   *
   * Drop-in alternative to PetCanvas (same props + `pet` event).
   * Uses pre-rendered expression frames in /public/avatars/anime/ and animates them with:
   *  - cross-faded expression switching (idle / happy / sleepy / listening)
   *  - lip-sync flapping between idle & talking frames while speaking
   *  - natural random blinking
   *  - breathing + gentle head sway + mouse parallax tilt
   */
  import { createEventDispatcher, onDestroy, onMount } from 'svelte';
  import type { MoodType } from './lib/mood';

  export let mood: MoodType = 'happy';
  export let isListening = false;
  export let isSpeaking = false;
  export let affection = 70;
  export let hunger = 80;
  export let energy = 90;
  export let name = 'Mochi';
  export let compact = false;

  const dispatch = createEventDispatcher();

  type Frame = 'idle' | 'talking' | 'happy' | 'sleepy' | 'listening' | 'blink';
  const FRAMES: Frame[] = ['idle', 'talking', 'happy', 'sleepy', 'listening', 'blink'];
  const BASE = '/avatars/anime';

  let loaded: Record<Frame, boolean> = {
    idle: false, talking: false, happy: false, sleepy: false, listening: false, blink: false,
  };
  let failed = false;

  // --- Interaction state ---
  let petBoostUntil = 0;
  let now = Date.now();
  let blinking = false;
  let mouthOpen = false;
  let isSquashing = false;
  let tiltX = 0;
  let tiltY = 0;

  let hearts: Array<{ id: number; x: number; y: number }> = [];
  let nextHeartId = 0;

  let blinkTimer: number | undefined;
  let lipTimer: number | undefined;
  let tickTimer: number | undefined;

  function has(frame: Frame) {
    return loaded[frame];
  }

  // Resolve which expression frame should be visible right now.
  $: baseFrame = ((): Frame => {
    if (now < petBoostUntil && has('happy')) return 'happy';
    if (isListening && has('listening')) return 'listening';
    if (mood === 'sleepy' && has('sleepy')) return 'sleepy';
    if (mood === 'excited' && has('happy')) return 'happy';
    return 'idle';
  })();

  $: activeFrame = ((): Frame => {
    if (isSpeaking) return mouthOpen && has('talking') ? 'talking' : 'idle';
    if (blinking && has('blink') && (baseFrame === 'idle' || baseFrame === 'listening')) return 'blink';
    return baseFrame;
  })();

  $: moodLabel = isListening ? 'listening...' : isSpeaking ? 'talking...' : mood;

  // --- Natural blinking (every 2.5–6s, occasional double blink) ---
  function scheduleBlink() {
    blinkTimer = window.setTimeout(() => {
      blinking = true;
      window.setTimeout(() => {
        blinking = false;
        if (Math.random() < 0.18) {
          window.setTimeout(() => {
            blinking = true;
            window.setTimeout(() => (blinking = false), 110);
          }, 160);
        }
      }, 120);
      scheduleBlink();
    }, 2500 + Math.random() * 3500);
  }

  // --- Lip-sync: irregular open/close cadence feels more like real syllables ---
  function lipStep() {
    if (!isSpeaking) {
      mouthOpen = false;
      lipTimer = undefined;
      return;
    }
    mouthOpen = !mouthOpen;
    const delay = mouthOpen ? 90 + Math.random() * 120 : 70 + Math.random() * 90;
    lipTimer = window.setTimeout(lipStep, delay);
  }

  $: if (isSpeaking && lipTimer === undefined) {
    lipStep();
  }

  function handlePetClick(e?: MouseEvent) {
    const target = e?.currentTarget as HTMLElement | undefined;
    const rect = target?.getBoundingClientRect();
    const x = e && rect ? e.clientX - rect.left : 85;
    const y = e && rect ? e.clientY - rect.top : 70;

    const id = nextHeartId++;
    hearts = [...hearts, { id, x, y }];
    setTimeout(() => {
      hearts = hearts.filter((h) => h.id !== id);
    }, 1200);

    isSquashing = true;
    setTimeout(() => {
      isSquashing = false;
    }, 450);

    petBoostUntil = Date.now() + 1800;
    now = Date.now();
    dispatch('pet');
  }

  function handleKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') handlePetClick();
  }

  function handleMouseMove(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    tiltY = ((e.clientX - r.left) / r.width - 0.5) * 10;
    tiltX = -((e.clientY - r.top) / r.height - 0.5) * 8;
  }

  function handleMouseLeave() {
    tiltX = 0;
    tiltY = 0;
  }

  onMount(() => {
    // Preload frames so expression swaps never flash
    FRAMES.forEach((f) => {
      const img = new Image();
      img.onload = () => (loaded = { ...loaded, [f]: true });
      img.onerror = () => {
        if (f === 'idle') failed = true;
      };
      img.src = `${BASE}/${f}.png`;
    });
    scheduleBlink();
    tickTimer = window.setInterval(() => (now = Date.now()), 300);
  });

  onDestroy(() => {
    if (blinkTimer) clearTimeout(blinkTimer);
    if (lipTimer) clearTimeout(lipTimer);
    if (tickTimer) clearInterval(tickTimer);
  });
</script>

<div class="anime-container" class:compact>
  <div
    class="anime-avatar"
    class:listening={isListening}
    class:speaking={isSpeaking}
    class:excited={mood === 'excited'}
    class:sleepy={mood === 'sleepy'}
    on:click={handlePetClick}
    on:keydown={handleKey}
    on:mousemove={handleMouseMove}
    on:mouseleave={handleMouseLeave}
    role="button"
    tabindex="0"
    title="Click to give {name} a headpat! Hunger: {Math.round(hunger)}%, Energy: {Math.round(energy)}%"
  >
    {#if isListening}
      <div class="sound-wave wave-1"></div>
      <div class="sound-wave wave-2"></div>
    {/if}

    <div
      class="figure-stage"
      class:squashing={isSquashing}
      style="transform: perspective(650px) rotateX({tiltX * 0.4}deg) rotateY({tiltY * 0.6}deg);"
    >
      {#if failed}
        <div class="fallback">🌸<span>Anime avatar images missing</span></div>
      {:else}
        <!-- 1. Main Body Layer (Head, Torso, Skirt, Legs down to ankles) -->
        <div class="body-layer breathe">
          {#each FRAMES as f (f)}
            {#if loaded[f]}
              <img
                src="{BASE}/{f}.png"
                alt="{name} ({f})"
                class="frame"
                class:instant={f === 'talking' || f === 'blink' || (isSpeaking && f === 'idle')}
                class:visible={activeFrame === f}
                draggable="false"
              />
            {/if}
          {/each}
        </div>

        <!-- 2. Dynamic Conversational Arms & Hands Layer -->
        <div class="arms-layer">
          <img
            src="{BASE}/{activeFrame}.png"
            alt="{name} arms"
            class="frame visible instant"
            draggable="false"
          />
        </div>

        <!-- 3. Left Foot (Shoe & Ankle) Layer with Weight Shift -->
        <div class="foot-left">
          <img
            src="{BASE}/idle.png"
            alt="{name} left foot"
            class="frame visible instant"
            draggable="false"
          />
        </div>

        <!-- 4. Right Foot (Shoe & Ankle) Layer with Rhythmic Toe Tapping -->
        <div class="foot-right">
          <img
            src="{BASE}/idle.png"
            alt="{name} right foot"
            class="frame visible instant"
            draggable="false"
          />
        </div>
      {/if}
    </div>

    {#if mood === 'sleepy' && !isSpeaking}
      <span class="accessory zzz">💤</span>
    {:else if mood === 'hungry' && !isSpeaking}
      <span class="accessory food">🍙</span>
    {:else if mood === 'excited'}
      <span class="accessory sparkle">✨</span>
    {/if}

    {#each hearts as heart (heart.id)}
      <span class="floating-heart" style="left: {heart.x}px; top: {heart.y}px;">💗</span>
    {/each}
  </div>

  <!-- Soft ground shadow beneath shoes -->
  <div class="ground-shadow" class:pulse-shadow={isSpeaking || isListening}></div>

  <div class="mini-badge">
    <span class="badge-dot" class:dot-active={isListening} class:dot-speaking={isSpeaking}></span>
    <span class="badge-text">{moodLabel}</span>
    <span class="badge-stat" title="Affection">❤️ {Math.round(affection)}%</span>
  </div>
</div>

<style>
  .anime-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    position: relative;
    user-select: none;
    -webkit-user-select: none;
  }

  .anime-avatar {
    position: relative;
    width: 145px;
    height: 225px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    animation: floaty 4.2s ease-in-out infinite;
    transition: width 0.25s ease, height 0.25s ease;
    -webkit-app-region: drag;
  }

  .anime-container.compact .anime-avatar {
    width: 200px;
    height: 345px;
  }

  .anime-avatar:active {
    cursor: grabbing;
  }

  .figure-stage {
    position: relative;
    width: 100%;
    height: 100%;
    transition: transform 0.25s ease-out, filter 0.3s ease;
    transform-style: preserve-3d;
    filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.22));
  }

  .figure-stage.squashing {
    animation: squashBounce 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) !important;
  }

  .speaking .figure-stage {
    filter:
      drop-shadow(0 0 12px rgba(16, 185, 129, 0.55))
      drop-shadow(0 8px 18px rgba(0, 0, 0, 0.22));
  }

  .listening .figure-stage {
    filter:
      drop-shadow(0 0 14px rgba(59, 130, 246, 0.6))
      drop-shadow(0 8px 18px rgba(0, 0, 0, 0.22));
  }

  /* --- 1. Main Body Layer (Head, Torso, Skirt, Legs down to ankles) --- */
  .body-layer {
    position: absolute;
    inset: 0;
    clip-path: polygon(0% 0%, 100% 0%, 100% 92.5%, 0% 92.5%);
  }

  /* --- 2. Arms & Hands Layer with Conversational Gesturing --- */
  .arms-layer {
    position: absolute;
    inset: 0;
    clip-path: polygon(6% 26%, 94% 26%, 94% 53.5%, 6% 53.5%);
    transform-origin: 50% 30%;
    animation: armsBreathe 4.6s ease-in-out infinite;
    pointer-events: none;
  }

  .speaking .arms-layer {
    animation: armsSpeakingGesture 0.85s ease-in-out infinite alternate !important;
  }

  .listening .arms-layer {
    animation: armsListening 2.4s ease-in-out infinite alternate !important;
  }

  .excited .arms-layer {
    animation: armsExcited 0.5s ease-in-out infinite alternate !important;
  }

  /* --- 3. Left Foot (Shoe & Ankle) Layer with Weight Shift --- */
  .foot-left {
    position: absolute;
    inset: 0;
    clip-path: polygon(29% 91.5%, 50.8% 91.5%, 50.8% 100%, 29% 100%);
    transform-origin: 40% 92%;
    animation: leftFootIdle 8s ease-in-out infinite;
    pointer-events: none;
  }

  .excited .foot-left {
    animation: leftFootHappyStep 0.6s ease-in-out infinite alternate !important;
  }

  /* --- 4. Right Foot (Shoe & Ankle) Layer with Rhythmic Toe Tapping --- */
  .foot-right {
    position: absolute;
    inset: 0;
    clip-path: polygon(50.2% 91.5%, 72% 91.5%, 72% 100%, 50.2% 100%);
    transform-origin: 60% 92%;
    animation: rightFootTap 5.5s ease-in-out infinite;
    pointer-events: none;
  }

  .listening .foot-right {
    animation: rightFootTapFast 2.2s ease-in-out infinite !important;
  }

  .excited .foot-right {
    animation: rightFootHappyStep 0.6s ease-in-out infinite alternate !important;
  }

  .breathe {
    position: absolute;
    inset: 0;
    transform-origin: 50% 100%;
    animation: breathe 4.6s ease-in-out infinite, sway 9s ease-in-out infinite;
  }

  .sleepy .breathe {
    animation: breathe 6.5s ease-in-out infinite, sway 12s ease-in-out infinite;
  }

  .frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: 50% 100%;
    opacity: 0;
    transition: opacity 0.28s ease;
    pointer-events: none;
  }

  .frame.instant {
    transition: opacity 0.04s linear;
  }

  .frame.visible {
    opacity: 1;
  }

  .ground-shadow {
    width: 78px;
    height: 12px;
    background: radial-gradient(ellipse, rgba(0, 0, 0, 0.26) 0%, rgba(0, 0, 0, 0) 72%);
    border-radius: 50%;
    margin-top: -5px;
    transition: all 0.3s ease;
  }

  .pulse-shadow {
    transform: scale(1.18);
    opacity: 0.85;
  }

  .fallback {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    font-size: 42px;
    gap: 6px;
  }

  .fallback span {
    font-size: 10px;
    color: #a08a8a;
    text-align: center;
    padding: 0 18px;
  }

  /* Listening rings */
  .sound-wave {
    position: absolute;
    width: 160px;
    height: 160px;
    border-radius: 50%;
    border: 2px solid rgba(59, 130, 246, 0.55);
    pointer-events: none;
  }
  .wave-1 { animation: wavePulse 1.6s ease-out infinite; }
  .wave-2 { animation: wavePulse 1.6s ease-out infinite 0.8s; }

  .accessory {
    position: absolute;
    font-size: 22px;
    pointer-events: none;
  }
  .zzz { top: 4px; right: 6px; animation: zzzFloat 2.4s ease-in-out infinite; }
  .food { bottom: 10px; right: 4px; animation: foodBounce 1.8s ease-in-out infinite; }
  .sparkle { top: 2px; left: 6px; animation: zzzFloat 1.4s ease-in-out infinite; }

  .floating-heart {
    position: absolute;
    font-size: 20px;
    pointer-events: none;
    animation: heartFly 1.2s forwards cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .mini-badge {
    margin-top: 6px;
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
  .badge-stat { color: #ff5a79; font-weight: 600; margin-left: 2px; }

  @keyframes floaty {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-5px); }
  }
  @keyframes breathe {
    0%, 100% { transform: scale(1, 1); }
    50% { transform: scale(1.012, 1.022); }
  }
  @keyframes sway {
    0%, 100% { rotate: 0deg; }
    30% { rotate: -1.2deg; }
    70% { rotate: 1deg; }
  }
  @keyframes wavePulse {
    0% { transform: scale(0.95); opacity: 0.9; }
    100% { transform: scale(1.3); opacity: 0; }
  }
  @keyframes heartFly {
    0% { transform: translate(-50%, -50%) scale(0.5); opacity: 1; }
    100% { transform: translate(-50%, -80px) scale(1.3); opacity: 0; }
  }
  @keyframes zzzFloat {
    0%, 100% { transform: translate(0, 0) scale(0.9); opacity: 0.6; }
    50% { transform: translate(4px, -6px) scale(1.1); opacity: 1; }
  }
  @keyframes foodBounce {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }
  @keyframes blink {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }

  /* --- Keyframes for Headpat Squash & Body Spring --- */
  @keyframes squashBounce {
    0% { transform: scale(1, 1); }
    30% { transform: scale(1.04, 0.93) translateY(6px); }
    70% { transform: scale(0.97, 1.05) translateY(-8px); }
    100% { transform: scale(1, 1) translateY(0); }
  }

  /* --- Keyframes for Foot Tapping and Stepping --- */
  @keyframes rightFootTap {
    0%, 15%, 38%, 100% {
      transform: rotate(0deg) translateY(0);
    }
    5% {
      transform: rotate(-3.5deg) translateY(-3px);
    }
    10% {
      transform: rotate(-0.5deg) translateY(0);
    }
    20% {
      transform: rotate(-4deg) translateY(-3.5px);
    }
    26% {
      transform: rotate(-0.5deg) translateY(0);
    }
    32% {
      transform: rotate(-3deg) translateY(-2.5px);
    }
  }

  @keyframes rightFootTapFast {
    0%, 40%, 100% {
      transform: rotate(0deg) translateY(0);
    }
    10% {
      transform: rotate(-4.5deg) translateY(-4px);
    }
    18% {
      transform: rotate(-0.5deg) translateY(0);
    }
    26% {
      transform: rotate(-4.5deg) translateY(-4px);
    }
    34% {
      transform: rotate(0deg) translateY(0);
    }
  }

  @keyframes leftFootIdle {
    0%, 100% {
      transform: rotate(0deg) translateY(0);
    }
    45% {
      transform: rotate(1.2deg) translateY(-1px);
    }
    55% {
      transform: rotate(0deg) translateY(0);
    }
  }

  @keyframes leftFootHappyStep {
    0% {
      transform: translateY(0) rotate(0deg);
    }
    100% {
      transform: translateY(-4px) rotate(2deg);
    }
  }

  @keyframes rightFootHappyStep {
    0% {
      transform: translateY(-4px) rotate(-2deg);
    }
    100% {
      transform: translateY(0) rotate(0deg);
    }
  }

  /* --- Keyframes for Arm & Hand Gesturing --- */
  @keyframes armsBreathe {
    0%, 100% {
      transform: translateY(0) scale(1, 1);
    }
    50% {
      transform: translateY(-2px) scale(1.012, 1.018);
    }
  }

  @keyframes armsSpeakingGesture {
    0% {
      transform: translateY(0) rotate(-1.5deg) scale(1, 1);
    }
    50% {
      transform: translateY(-5px) rotate(0.8deg) scale(1.025, 1.02);
    }
    100% {
      transform: translateY(-1.5px) rotate(1.8deg) scale(1.01, 1.01);
    }
  }

  @keyframes armsListening {
    0%, 100% {
      transform: translateY(-1px) scale(1, 1);
    }
    50% {
      transform: translateY(-3.5px) scale(1.015, 1.02);
    }
  }

  @keyframes armsExcited {
    0% {
      transform: translateY(0) scale(1, 1);
    }
    100% {
      transform: translateY(-6px) scale(1.03, 1.03);
    }
  }
</style>
