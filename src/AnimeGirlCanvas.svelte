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
        <!-- Unified, seamless full-body figure with living natural puppet physics -->
        <div class="character-figure" class:breathe={!isSpeaking && mood !== 'excited'}>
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
  <div
    class="ground-shadow"
    class:pulse-shadow={isSpeaking || isListening}
    class:step-shadow={mood === 'excited'}
  ></div>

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

  /* --- Unified Character Figure (Zero Seams, Zero Glitches) --- */
  .character-figure {
    position: absolute;
    inset: 0;
    transform-origin: 50% 96%;
    will-change: transform;
  }

  /* Default idle breathing & standing weight sway */
  .character-figure.breathe {
    animation: livingBreathe 4.8s ease-in-out infinite, standingSway 9.5s ease-in-out infinite;
  }

  .sleepy .character-figure.breathe {
    animation: livingBreathe 6.8s ease-in-out infinite, standingSway 13s ease-in-out infinite;
  }

  /* Conversational upper body & arm gesturing when speaking */
  .speaking .character-figure {
    animation: speakingGesture 0.85s ease-in-out infinite alternate !important;
  }

  /* Attentive listening tilt & rhythmic toe-tap bounce when user speaks */
  .listening .character-figure {
    animation: listeningTap 1.4s ease-in-out infinite alternate !important;
  }

  /* Happy alternating stepping bounce when excited */
  .excited .character-figure {
    animation: happyStepBounce 0.65s ease-in-out infinite alternate !important;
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
    width: 82px;
    height: 12px;
    background: radial-gradient(ellipse, rgba(0, 0, 0, 0.28) 0%, rgba(0, 0, 0, 0) 72%);
    border-radius: 50%;
    margin-top: -5px;
    transition: all 0.3s ease;
  }

  .pulse-shadow {
    animation: shadowPulse 0.85s ease-in-out infinite alternate;
  }

  .step-shadow {
    animation: shadowStep 0.65s ease-in-out infinite alternate;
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

  /* --- Seamless Puppet Physics (Zero Cuts, Natural Living Motion) --- */

  /* Organic breathing: anchored at feet (50% 96%), chest & clasped hands rise and expand */
  @keyframes livingBreathe {
    0%, 100% {
      transform: scale(1, 1) translateY(0);
    }
    50% {
      transform: scale(1.008, 1.02) translateY(-2px);
    }
  }

  /* Standing weight shift: gentle relaxed sway between left and right foot */
  @keyframes standingSway {
    0%, 100% {
      rotate: 0deg;
      transform: skewX(0deg);
    }
    30% {
      rotate: -1.3deg;
      transform: skewX(0.6deg);
    }
    70% {
      rotate: 1.3deg;
      transform: skewX(-0.6deg);
    }
  }

  /* Conversational speaking gestures: upper body & clasped hands lift, sway, and gesture */
  @keyframes speakingGesture {
    0% {
      transform: translateY(0) rotate(-1.2deg) scale(1, 1);
    }
    50% {
      transform: translateY(-5px) rotate(0.4deg) scale(1.018, 1.025);
    }
    100% {
      transform: translateY(-2px) rotate(1.2deg) scale(1.01, 1.015);
    }
  }

  /* Attentive listening toe-tap & forward lean */
  @keyframes listeningTap {
    0% {
      transform: translateY(0) rotate(-0.8deg) scale(1, 1);
    }
    60% {
      transform: translateY(-3.5px) rotate(0.6deg) scale(1.012, 1.018);
    }
    100% {
      transform: translateY(-1px) rotate(1.0deg) scale(1.008, 1.01);
    }
  }

  /* Happy stepping bounce: alternating foot steps with lively vertical bounce */
  @keyframes happyStepBounce {
    0% {
      transform: translateY(0) rotate(-2deg) scale(1, 1);
    }
    50% {
      transform: translateY(-8px) rotate(0deg) scale(0.985, 1.035);
    }
    100% {
      transform: translateY(0) rotate(2deg) scale(1, 1);
    }
  }

  /* Headpat squash & spring */
  @keyframes squashBounce {
    0% {
      transform: scale(1, 1) translateY(0);
    }
    28% {
      transform: scale(1.05, 0.92) translateY(8px);
    }
    68% {
      transform: scale(0.97, 1.06) translateY(-9px);
    }
    100% {
      transform: scale(1, 1) translateY(0);
    }
  }

  @keyframes shadowPulse {
    0% {
      transform: scale(1);
      opacity: 0.85;
    }
    100% {
      transform: scale(1.16);
      opacity: 0.65;
    }
  }

  @keyframes shadowStep {
    0% {
      transform: scale(1.12, 1) translateX(-3px);
      opacity: 0.8;
    }
    50% {
      transform: scale(0.85, 0.85) translateX(0);
      opacity: 0.55;
    }
    100% {
      transform: scale(1.12, 1) translateX(3px);
      opacity: 0.8;
    }
  }
</style>
