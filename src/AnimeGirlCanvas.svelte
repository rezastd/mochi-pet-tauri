<script lang="ts">
  /**
   * AnimeGirlCanvas — semi-realistic anime companion avatar.
   *
   * Drop-in alternative to PetCanvas (same props + `pet` event).
   * Uses pre-rendered expression frames in /public/avatars/anime/ and animates them with:
   *  - cross-faded expression switching (idle / happy / sleepy / listening / head_on_palm)
   *  - lip-sync flapping between idle & talking frames while speaking
   *  - natural random blinking
   *  - breathing + gentle head sway + mouse parallax tilt
   *  - 3D realistic volumetric specular sheen and dynamic lighting tracking cursor
   *  - realistic 3D dancing choreography & daydreaming head-on-palm gesture
   */
  import { createEventDispatcher, onDestroy, onMount } from 'svelte';
  import type { MoodType } from './lib/mood';

  export let mood: MoodType = 'happy';
  export let isListening = false;
  export let isSpeaking = false;
  export let isDancing = false;
  export let isHeadOnPalm = false;
  export let affection = 70;
  export let hunger = 80;
  export let energy = 90;
  export let name = 'Mochi';
  export let compact = false;
  export let fullHeight = false;
  export let petSignal = 0;
  export let feedSignal = 0;

  const dispatch = createEventDispatcher();

  type Frame = 'idle' | 'talking' | 'happy' | 'sleepy' | 'listening' | 'blink' | 'head_on_palm';
  const FRAMES: Frame[] = ['idle', 'talking', 'happy', 'sleepy', 'listening', 'blink', 'head_on_palm'];
  const BASE = '/avatars/anime';

  let loaded: Record<Frame, boolean> = {
    idle: false, talking: false, happy: false, sleepy: false, listening: false, blink: false, head_on_palm: false,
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
  let lightPercentX = 50;
  let lightPercentY = 35;
  let shadowOffsetX = 0;
  let shadowOffsetY = 0;

  let hearts: Array<{ id: number; x: number; y: number }> = [];
  let snacks: Array<{ id: number; x: number; y: number; symbol: string }> = [];
  let nextHeartId = 0;

  // Floating dance notes
  let danceNotes: Array<{ id: number; symbol: string; x: number; y: number; delay: number }> = [];
  let nextNoteId = 0;
  let danceNoteInterval: number | undefined;

  // Daydream bubbles
  let dreamBubbles: Array<{ id: number; symbol: string; x: number; y: number }> = [];
  let nextDreamId = 0;
  let dreamInterval: number | undefined;

  let blinkTimer: number | undefined;
  let lipTimer: number | undefined;
  let tickTimer: number | undefined;

  function has(frame: Frame) {
    return loaded[frame];
  }

  // Resolve which expression frame should be visible right now.
  $: baseFrame = ((): Frame => {
    if (isHeadOnPalm && has('head_on_palm')) return 'head_on_palm';
    if (isDancing && has('happy')) return 'happy';
    if (now < petBoostUntil && has('happy')) return 'happy';
    if (isListening && has('listening')) return 'listening';
    if (mood === 'sleepy' && has('sleepy')) return 'sleepy';
    if (mood === 'excited' && has('happy')) return 'happy';
    return 'idle';
  })();

  $: activeFrame = ((): Frame => {
    if (isSpeaking) {
      if (isHeadOnPalm) return has('head_on_palm') ? 'head_on_palm' : 'idle';
      return mouthOpen && has('talking') ? 'talking' : 'idle';
    }
    if (blinking && has('blink') && (baseFrame === 'idle' || baseFrame === 'listening' || baseFrame === 'happy')) return 'blink';
    return baseFrame;
  })();

  $: moodLabel = isDancing
    ? 'dancing 🎶'
    : isHeadOnPalm
    ? 'daydreaming 💭'
    : isListening
    ? 'listening...'
    : isSpeaking
    ? 'talking...'
    : mood;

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

  // Dance music particles lifecycle
  $: if (isDancing) {
    if (!danceNoteInterval) {
      spawnDanceNote();
      danceNoteInterval = window.setInterval(spawnDanceNote, 550);
    }
  } else {
    if (danceNoteInterval) {
      clearInterval(danceNoteInterval);
      danceNoteInterval = undefined;
    }
    danceNotes = [];
  }

  function spawnDanceNote() {
    const symbols = ['🎶', '🎵', '✨', '💖', '💃', '⭐'];
    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    const id = nextNoteId++;
    const x = 20 + Math.random() * 105;
    const y = 80 + Math.random() * 70;
    danceNotes = [...danceNotes.slice(-7), { id, symbol, x, y, delay: Math.random() * 0.15 }];
    setTimeout(() => {
      danceNotes = danceNotes.filter((n) => n.id !== id);
    }, 1500);
  }

  // Daydream bubbles lifecycle
  $: if (isHeadOnPalm) {
    if (!dreamInterval) {
      spawnDreamBubble();
      dreamInterval = window.setInterval(spawnDreamBubble, 1300);
    }
  } else {
    if (dreamInterval) {
      clearInterval(dreamInterval);
      dreamInterval = undefined;
    }
    dreamBubbles = [];
  }

  function spawnDreamBubble() {
    const symbols = ['💭', '✨', '🌸', '☕', '💕'];
    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    const id = nextDreamId++;
    const x = 75 + (Math.random() * 35 - 10);
    const y = 30 + Math.random() * 25;
    dreamBubbles = [...dreamBubbles.slice(-4), { id, symbol, x, y }];
    setTimeout(() => {
      dreamBubbles = dreamBubbles.filter((b) => b.id !== id);
    }, 2200);
  }

  function triggerPetFx(x = 72, y = 52) {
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
  }

  function triggerFeedFx() {
    const symbols = ['🍙', '🍡', '🍓', '🍪', '🍰'];
    const id = nextHeartId++;
    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    snacks = [...snacks, { id, x: 58 + Math.random() * 26, y: 78, symbol }];
    setTimeout(() => {
      snacks = snacks.filter((s) => s.id !== id);
    }, 1800);
    petBoostUntil = Date.now() + 2000;
    now = Date.now();
  }

  let lastPetSignal = petSignal;
  let lastFeedSignal = feedSignal;
  $: if (petSignal !== lastPetSignal) {
    lastPetSignal = petSignal;
    triggerPetFx();
  }
  $: if (feedSignal !== lastFeedSignal) {
    lastFeedSignal = feedSignal;
    triggerFeedFx();
  }

  function handlePetClick(e?: MouseEvent) {
    const target = e?.currentTarget as HTMLElement | undefined;
    const rect = target?.getBoundingClientRect();
    const x = e && rect ? e.clientX - rect.left : 85;
    const y = e && rect ? e.clientY - rect.top : 70;
    triggerPetFx(x, y);
    dispatch('pet');
  }

  function handleKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') handlePetClick();
  }

  function handleMouseMove(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width;
    const ny = (e.clientY - r.top) / r.height;
    tiltY = (nx - 0.5) * 12;
    tiltX = -(ny - 0.5) * 9;
    lightPercentX = Math.round(nx * 100);
    lightPercentY = Math.round(ny * 100);
    shadowOffsetX = -tiltY * 0.7;
    shadowOffsetY = tiltX * 0.4;
  }

  function handleMouseLeave() {
    tiltX = 0;
    tiltY = 0;
    lightPercentX = 50;
    lightPercentY = 35;
    shadowOffsetX = 0;
    shadowOffsetY = 0;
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
    if (danceNoteInterval) clearInterval(danceNoteInterval);
    if (dreamInterval) clearInterval(dreamInterval);
  });
</script>

<div
  class="anime-container"
  class:compact
  class:full-height={fullHeight}
  style="--light-x: {lightPercentX}%; --light-y: {lightPercentY}%; --shadow-dx: {shadowOffsetX}px; --shadow-dy: {shadowOffsetY}px; --tilt-x: {tiltX}deg; --tilt-y: {tiltY}deg;"
>
  <div
    class="anime-avatar"
    title="{name} • Hunger: {hunger}% • Energy: {energy}%"
    aria-label="{name} • Hunger: {hunger}% • Energy: {energy}%"
    class:listening={isListening}
    class:speaking={isSpeaking}
    class:excited={mood === 'excited'}
    class:sleepy={mood === 'sleepy'}
    class:dancing={isDancing}
    class:head-on-palm={isHeadOnPalm}
    on:click={handlePetClick}
    on:keydown={handleKey}
    on:mousemove={handleMouseMove}
    on:mouseleave={handleMouseLeave}
    role="button"
    tabindex="0"
  >
    {#if isListening}
      <div class="sound-wave wave-1"></div>
      <div class="sound-wave wave-2"></div>
    {/if}

    <div
      class="figure-stage"
      class:squashing={isSquashing}
      style="transform: perspective(750px) rotateX({tiltX * 0.6}deg) rotateY({tiltY * 0.75}deg) translateZ(8px);"
    >
      {#if failed}
        <div class="fallback">🌸<span>Anime avatar images missing</span></div>
      {:else}
        <!-- Unified, seamless full-body figure with living natural puppet physics -->
        <div
          class="character-figure"
          class:breathe={!isSpeaking && mood !== 'excited' && !isDancing && !isHeadOnPalm}
          class:dancing={isDancing}
          class:head-on-palm={isHeadOnPalm}
        >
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

          <!-- 3D Specular Volumetric Sheen: pixel-masked directly to the current sprite frame -->
          <div
            class="specular-3d-sheen"
            style="-webkit-mask-image: url({BASE}/{activeFrame}.png); mask-image: url({BASE}/{activeFrame}.png); background: radial-gradient(circle at {lightPercentX}% {lightPercentY}%, rgba(255, 255, 255, 0.42) 0%, rgba(255, 248, 238, 0.16) 35%, rgba(255, 255, 255, 0) 70%);"
          ></div>

          <!-- Dynamic 3D Rim Light Glint -->
          <div
            class="specular-rim-sheen"
            style="-webkit-mask-image: url({BASE}/{activeFrame}.png); mask-image: url({BASE}/{activeFrame}.png);"
          ></div>
        </div>
      {/if}
    </div>

    {#if isDancing}
      {#each danceNotes as note (note.id)}
        <span
          class="dance-music-note"
          style="left: {note.x}px; top: {note.y}px; animation-delay: {note.delay}s;"
        >{note.symbol}</span>
      {/each}
    {/if}

    {#if isHeadOnPalm}
      {#each dreamBubbles as bubble (bubble.id)}
        <span
          class="dream-bubble"
          style="left: {bubble.x}px; top: {bubble.y}px;"
        >{bubble.symbol}</span>
      {/each}
    {/if}

    {#if mood === 'sleepy' && !isSpeaking && !isDancing && !isHeadOnPalm}
      <span class="accessory zzz">💤</span>
    {:else if mood === 'hungry' && !isSpeaking && !isDancing}
      <span class="accessory food">🍙</span>
    {:else if mood === 'excited' && !isDancing}
      <span class="accessory sparkle">✨</span>
    {/if}

    {#each snacks as snack (snack.id)}
      <span class="floating-snack" style="left: {snack.x}px; top: {snack.y}px;">{snack.symbol}</span>
    {/each}

    {#each hearts as heart (heart.id)}
      <span class="floating-heart" style="left: {heart.x}px; top: {heart.y}px;">💗</span>
    {/each}
  </div>

  <!-- Soft 3D ground shadow beneath shoes with dynamic perspective cast -->
  <div
    class="ground-shadow"
    class:pulse-shadow={isSpeaking || isListening}
    class:step-shadow={mood === 'excited' && !isDancing}
    class:dance-shadow={isDancing}
  ></div>

  <div class="mini-badge">
    <span
      class="badge-dot"
      class:dot-active={isListening}
      class:dot-speaking={isSpeaking}
      class:dot-dancing={isDancing}
      class:dot-palm={isHeadOnPalm}
    ></span>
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

  .anime-container.full-height .anime-avatar {
    width: 290px;
    height: calc(100vh - 130px);
    max-height: 820px;
  }

  .anime-container.full-height.compact .anime-avatar {
    width: 320px;
    height: calc(100vh - 50px);
    max-height: 920px;
  }

  .anime-avatar:active {
    cursor: grabbing;
  }

  .figure-stage {
    position: relative;
    width: 100%;
    height: 100%;
    transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), filter 0.3s ease;
    transform-style: preserve-3d;
    filter:
      drop-shadow(calc(var(--shadow-dx, 0px) * 0.5) calc(7px + var(--shadow-dy, 0px) * 0.3) 14px rgba(0, 0, 0, 0.22))
      drop-shadow(0 2px 4px rgba(0, 0, 0, 0.12));
  }

  .figure-stage.squashing {
    animation: squashBounce 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) !important;
  }

  .speaking .figure-stage {
    filter:
      drop-shadow(0 0 12px rgba(16, 185, 129, 0.55))
      drop-shadow(calc(var(--shadow-dx, 0px) * 0.5) calc(7px + var(--shadow-dy, 0px) * 0.3) 14px rgba(0, 0, 0, 0.22));
  }

  .listening .figure-stage {
    filter:
      drop-shadow(0 0 14px rgba(59, 130, 246, 0.6))
      drop-shadow(calc(var(--shadow-dx, 0px) * 0.5) calc(7px + var(--shadow-dy, 0px) * 0.3) 14px rgba(0, 0, 0, 0.22));
  }

  /* --- Unified Character Figure (Zero Seams, Zero Glitches, True 3D Depth) --- */
  .character-figure {
    position: absolute;
    inset: 0;
    transform-origin: 50% 96%;
    will-change: transform;
    transform-style: preserve-3d;
  }

  /* 3D Realistic Specular Sheen Layer — dynamically masked to current sprite */
  .specular-3d-sheen {
    position: absolute;
    inset: 0;
    pointer-events: none;
    -webkit-mask-size: contain;
    mask-size: contain;
    -webkit-mask-position: 50% 100%;
    mask-position: 50% 100%;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    mix-blend-mode: soft-light;
    opacity: 0.92;
    transition: background 0.08s ease-out;
    z-index: 5;
  }

  /* 3D Realistic Rim Light Layer */
  .specular-rim-sheen {
    position: absolute;
    inset: 0;
    pointer-events: none;
    -webkit-mask-size: contain;
    mask-size: contain;
    -webkit-mask-position: 50% 100%;
    mask-position: 50% 100%;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    mix-blend-mode: color-dodge;
    background: linear-gradient(
      calc(var(--tilt-y, 0deg) * 3 + 135deg),
      rgba(255, 255, 255, 0.26) 0%,
      rgba(255, 255, 255, 0.04) 40%,
      rgba(255, 255, 255, 0) 70%
    );
    opacity: 0.55;
    z-index: 6;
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

  /* 3D Dancing Choreography */
  .character-figure.dancing {
    animation: realistic3dDance 1.25s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite !important;
  }

  /* Daydream Head on Palm Sway */
  .character-figure.head-on-palm {
    animation: headOnPalmSway 3.6s ease-in-out infinite !important;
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
    width: 86px;
    height: 14px;
    background: radial-gradient(
      ellipse at 50% 50%,
      rgba(28, 25, 23, 0.42) 0%,
      rgba(28, 25, 23, 0.22) 40%,
      rgba(28, 25, 23, 0.06) 68%,
      rgba(0, 0, 0, 0) 78%
    );
    border-radius: 50%;
    margin-top: -6px;
    transform: perspective(400px) rotateX(60deg) translateX(calc(var(--shadow-dx, 0px) * 0.7));
    transition: transform 0.2s ease-out, opacity 0.3s ease;
    filter: blur(1.5px);
    pointer-events: none;
  }

  .pulse-shadow {
    animation: shadowPulse 0.85s ease-in-out infinite alternate;
  }

  .step-shadow {
    animation: shadowStep 0.65s ease-in-out infinite alternate;
  }

  .dance-shadow {
    animation: shadowDance 1.25s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite !important;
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

  .floating-snack {
    position: absolute;
    font-size: 22px;
    pointer-events: none;
    z-index: 12;
    animation: snackRise 1.8s forwards ease-in-out;
  }

  @keyframes snackRise {
    0% { transform: translate(-50%, 20px) scale(0.4); opacity: 0; }
    30% { transform: translate(-50%, -6px) scale(1.15); opacity: 1; }
    70% { transform: translate(-50%, -14px) scale(0.9); opacity: 1; }
    100% { transform: translate(-50%, -20px) scale(0.1); opacity: 0; }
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
  .dot-dancing { background-color: #f59e0b; animation: blink 0.5s ease-in-out infinite; }
  .dot-palm { background-color: #ec4899; }
  .badge-stat { color: #ff5a79; font-weight: 600; margin-left: 2px; }

  /* Floating dance music notes */
  .dance-music-note {
    position: absolute;
    font-size: 20px;
    pointer-events: none;
    animation: musicFloat 1.5s cubic-bezier(0.2, 0.8, 0.3, 1) forwards;
    z-index: 12;
    filter: drop-shadow(0 2px 6px rgba(255, 122, 46, 0.45));
  }

  /* Floating daydream bubbles */
  .dream-bubble {
    position: absolute;
    font-size: 19px;
    pointer-events: none;
    animation: dreamFloat 2.2s cubic-bezier(0.2, 0.7, 0.3, 1) forwards;
    z-index: 12;
    filter: drop-shadow(0 2px 6px rgba(236, 72, 153, 0.4));
  }

  @keyframes musicFloat {
    0% {
      transform: translate(0, 0) scale(0.6) rotate(-14deg);
      opacity: 0;
    }
    20% {
      opacity: 1;
      transform: translate(-6px, -18px) scale(1.15) rotate(10deg);
    }
    60% {
      opacity: 0.9;
      transform: translate(8px, -45px) scale(1.2) rotate(-8deg);
    }
    100% {
      opacity: 0;
      transform: translate(2px, -70px) scale(0.8) rotate(14deg);
    }
  }

  @keyframes dreamFloat {
    0% {
      transform: translate(0, 0) scale(0.5);
      opacity: 0;
    }
    30% {
      opacity: 0.95;
      transform: translate(6px, -16px) scale(1.1);
    }
    80% {
      opacity: 0.85;
      transform: translate(14px, -36px) scale(1.2);
    }
    100% {
      opacity: 0;
      transform: translate(18px, -52px) scale(1.28);
    }
  }

  /* 3D Dancing Choreography */
  @keyframes realistic3dDance {
    0% {
      transform: translateY(0) rotateY(-9deg) rotateZ(-3.5deg) scale(1, 1);
    }
    25% {
      transform: translateY(-9px) rotateY(-3deg) rotateZ(-1deg) scale(1.025, 1.035);
    }
    50% {
      transform: translateY(0) rotateY(9deg) rotateZ(3.5deg) scale(1, 1);
    }
    75% {
      transform: translateY(-9px) rotateY(3deg) rotateZ(1deg) scale(1.025, 1.035);
    }
    100% {
      transform: translateY(0) rotateY(-9deg) rotateZ(-3.5deg) scale(1, 1);
    }
  }

  /* Relaxed daydreaming sway */
  @keyframes headOnPalmSway {
    0%, 100% {
      transform: translateY(0) rotate(-1.5deg) scale(1, 1);
    }
    50% {
      transform: translateY(-3.5px) rotate(1deg) scale(1.012, 1.02);
    }
  }

  /* Synchronized 3D dance shadow */
  @keyframes shadowDance {
    0% {
      transform: perspective(400px) rotateX(60deg) scale(1.15, 1) translateX(-5px);
      opacity: 0.82;
    }
    25% {
      transform: perspective(400px) rotateX(60deg) scale(0.85, 0.85) translateY(2px) translateX(0);
      opacity: 0.5;
    }
    50% {
      transform: perspective(400px) rotateX(60deg) scale(1.15, 1) translateX(5px);
      opacity: 0.82;
    }
    75% {
      transform: perspective(400px) rotateX(60deg) scale(0.85, 0.85) translateY(2px) translateX(0);
      opacity: 0.5;
    }
    100% {
      transform: perspective(400px) rotateX(60deg) scale(1.15, 1) translateX(-5px);
      opacity: 0.82;
    }
  }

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
