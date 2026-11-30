<script lang="ts">
  /**
   * RealisticHumanCanvas — photoreal human companion avatar.
   *
   * Plays transparent VP9 WebM video loops (with PNG still fallback) from
   * /avatars/real/ and switches between states (idle, talking, listening,
   * thinking, happy, sleepy, dance, head_on_palm, wave) driven by assistant
   * state and live TTS audio level (`speechLevel`).
   */
  import { createEventDispatcher, onDestroy, onMount, tick } from 'svelte';
  import type { MoodType } from './lib/mood';
  import { speechLevel, speechLevelLive } from './lib/audio';

  export let mood: MoodType = 'happy';
  export let isListening = false;
  export let isSpeaking = false;
  export let isThinking = false;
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

  type Clip =
    | 'idle'
    | 'talking'
    | 'listening'
    | 'thinking'
    | 'happy'
    | 'sleepy'
    | 'dance'
    | 'head_on_palm'
    | 'wave';

  interface MediaEntry {
    kind: 'video' | 'image';
    src: string;
  }

  const CLIPS: Clip[] = [
    'idle',
    'talking',
    'listening',
    'thinking',
    'happy',
    'sleepy',
    'dance',
    'head_on_palm',
    'wave',
  ];
  const BASE = '/avatars/real';

  let media: Partial<Record<Clip, MediaEntry>> = {};
  let videoEls: Partial<Record<Clip, HTMLVideoElement>> = {};
  let idleMissing = false;
  let destroyed = false;

  // --- Interaction & timing state ---
  let petBoostUntil = 0;
  let now = Date.now();
  let isNudging = false;
  let tiltX = 0;
  let tiltY = 0;
  let shadowOffsetX = 0;

  // Talking hysteresis driven by speechLevel
  let mouthActive = false;
  let belowSince = 0;
  let prevClip: Clip = 'idle';
  let lastSyncedClip: Clip | null = null;

  let hearts: Array<{ id: number; x: number; y: number }> = [];
  let snacks: Array<{ id: number; x: number; y: number; symbol: string }> = [];
  let nextHeartId = 0;

  let danceNotes: Array<{ id: number; symbol: string; x: number; y: number; delay: number }> = [];
  let nextNoteId = 0;
  let danceNoteInterval: number | undefined;

  let dreamBubbles: Array<{ id: number; symbol: string; x: number; y: number }> = [];
  let nextDreamId = 0;
  let dreamInterval: number | undefined;

  let tickTimer: number | undefined;

  function resolveBaseClip(
    m: Partial<Record<Clip, MediaEntry>>,
    headOnPalm: boolean,
    dancing: boolean,
    petBoosted: boolean,
    listening: boolean,
    thinking: boolean,
    currentMood: MoodType
  ): Clip {
    if (headOnPalm && m.head_on_palm) return 'head_on_palm';
    if (dancing && m.dance) return 'dance';
    if (petBoosted) {
      if (m.wave) return 'wave';
      if (m.happy) return 'happy';
    }
    if (listening && m.listening) return 'listening';
    if (thinking && m.thinking) return 'thinking';
    if (currentMood === 'sleepy' && m.sleepy) return 'sleepy';
    if (currentMood === 'excited' && m.happy) return 'happy';
    return 'idle';
  }

  $: baseClip = resolveBaseClip(
    media,
    isHeadOnPalm,
    isDancing,
    now < petBoostUntil,
    isListening,
    isThinking,
    mood
  );

  // Update talking hysteresis whenever speaking state, audio level, or tick changes
  $: {
    if (!isSpeaking) {
      mouthActive = false;
      belowSince = 0;
    } else if (!$speechLevelLive) {
      mouthActive = true;
      belowSince = 0;
    } else if ($speechLevel > 0.08) {
      mouthActive = true;
      belowSince = 0;
    } else if ($speechLevel < 0.04) {
      if (belowSince === 0) {
        belowSince = now;
      } else if (now - belowSince > 280) {
        mouthActive = false;
      }
    } else {
      belowSince = 0;
    }
  }

  $: activeClip = (
    isSpeaking && !isHeadOnPalm && !isDancing
      ? mouthActive && media.talking
        ? 'talking'
        : baseClip
      : baseClip
  ) as Clip;

  $: activeEntry = media[activeClip];
  $: activeIsImage = activeEntry?.kind === 'image';
  $: isTalkingIdleSwap =
    (activeClip === 'talking' && prevClip === 'idle') ||
    (activeClip === 'idle' && prevClip === 'talking');
  $: effectiveLvl = $speechLevelLive ? $speechLevel : 0.5;

  $: syncVideoPlayback(activeClip, media);

  async function syncVideoPlayback(clip: Clip, _m: Partial<Record<Clip, MediaEntry>>) {
    await tick();
    if (destroyed) return;
    if (lastSyncedClip !== null && lastSyncedClip !== clip) {
      prevClip = lastSyncedClip;
    }
    const isNewClip = lastSyncedClip !== clip;
    lastSyncedClip = clip;

    for (const c of CLIPS) {
      const el = videoEls[c];
      if (!el) continue;
      if (c === clip && media[c]?.kind === 'video') {
        if (isNewClip && c !== 'idle' && c !== 'talking') {
          try {
            el.currentTime = 0;
          } catch {}
        }
        el.play().catch(() => {});
      } else if (!el.paused) {
        el.pause();
      }
    }
  }

  $: moodLabel = isDancing
    ? 'dancing 🎶'
    : isHeadOnPalm
    ? 'daydreaming 💭'
    : isListening
    ? 'listening...'
    : isThinking
    ? 'thinking...'
    : isSpeaking
    ? 'talking...'
    : mood;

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

    isNudging = true;
    setTimeout(() => {
      isNudging = false;
    }, 400);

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
    tiltY = (nx - 0.5) * 6;
    tiltX = -(ny - 0.5) * 4;
    shadowOffsetX = -tiltY * 0.7;
  }

  function handleMouseLeave() {
    tiltX = 0;
    tiltY = 0;
    shadowOffsetX = 0;
  }

  function probeClip(clip: Clip) {
    const webmSrc = `${BASE}/${clip}.webm`;
    const pngSrc = `${BASE}/${clip}.png`;

    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    let settled = false;

    const cleanupVideo = () => {
      video.onloadeddata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    };

    video.onloadeddata = () => {
      if (settled || destroyed) return;
      settled = true;
      cleanupVideo();
      media = { ...media, [clip]: { kind: 'video', src: webmSrc } };
      if (clip === 'idle') idleMissing = false;
    };

    video.onerror = () => {
      if (settled || destroyed) return;
      settled = true;
      cleanupVideo();

      const img = new Image();
      img.onload = () => {
        if (destroyed) return;
        media = { ...media, [clip]: { kind: 'image', src: pngSrc } };
        if (clip === 'idle') idleMissing = false;
      };
      img.onerror = () => {
        if (destroyed) return;
        if (clip === 'idle') idleMissing = true;
      };
      img.src = pngSrc;
    };

    video.src = webmSrc;
  }

  onMount(() => {
    CLIPS.forEach(probeClip);
    tickTimer = window.setInterval(() => (now = Date.now()), 100);
  });

  onDestroy(() => {
    destroyed = true;
    if (tickTimer) clearInterval(tickTimer);
    if (danceNoteInterval) clearInterval(danceNoteInterval);
    if (dreamInterval) clearInterval(dreamInterval);

    for (const c of CLIPS) {
      const el = videoEls[c];
      if (!el) continue;
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {}
    }
  });
</script>

<div
  class="real-container"
  class:compact
  class:full-height={fullHeight}
  style="--shadow-dx: {shadowOffsetX}px; --lvl: {effectiveLvl};"
>
  <div
    class="real-avatar"
    title="{name} • Hunger: {hunger}% • Energy: {energy}%"
    aria-label="{name} • Hunger: {hunger}% • Energy: {energy}%"
    class:listening={isListening}
    class:speaking={isSpeaking}
    class:thinking={isThinking}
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
      class:nudging={isNudging}
      style="transform: perspective(900px) rotateX({tiltX}deg) rotateY({tiltY}deg);"
    >
      {#if idleMissing}
        <div class="fallback">
          🧑
          <span>Add /avatars/real/idle.webm or idle.png (see README in public/avatars/real)</span>
        </div>
      {:else}
        <div
          class="figure"
          class:breathe-img={activeIsImage && !isDancing && !isSpeaking}
          class:speak-img={activeIsImage && isSpeaking}
          class:speak-unmetered={activeIsImage && isSpeaking && !$speechLevelLive}
          class:sway-dance={isDancing && media.dance?.kind !== 'video'}
        >
          {#each CLIPS as c (c)}
            {#if media[c]?.kind === 'video'}
              <video
                src={media[c]?.src}
                muted
                playsinline
                loop
                preload="auto"
                bind:this={videoEls[c]}
                class="layer"
                class:visible={activeClip === c}
                class:quick-fade={(c === 'talking' || c === 'idle') && isTalkingIdleSwap}
                draggable="false"
              ></video>
            {:else if media[c]?.kind === 'image'}
              <img
                src={media[c]?.src}
                alt="{name} ({c})"
                class="layer"
                class:visible={activeClip === c}
                class:quick-fade={(c === 'talking' || c === 'idle') && isTalkingIdleSwap}
                draggable="false"
              />
            {/if}
          {/each}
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

  <div
    class="ground-shadow"
    class:pulse-shadow={isSpeaking || isListening}
    class:dance-shadow={isDancing}
  ></div>

  <div class="mini-badge">
    <span
      class="badge-dot"
      class:dot-active={isListening}
      class:dot-thinking={isThinking}
      class:dot-speaking={isSpeaking}
      class:dot-dancing={isDancing}
      class:dot-palm={isHeadOnPalm}
    ></span>
    <span class="badge-text">{moodLabel}</span>
    <span class="badge-stat" title="Affection">❤️ {Math.round(affection)}%</span>
  </div>
</div>

<style>
  .real-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    position: relative;
    user-select: none;
    -webkit-user-select: none;
  }

  .real-avatar {
    position: relative;
    width: 145px;
    height: 225px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    transition: width 0.25s ease, height 0.25s ease;
    -webkit-app-region: drag;
  }

  .real-container.compact .real-avatar {
    width: 200px;
    height: 345px;
  }

  .real-container.full-height .real-avatar {
    width: 290px;
    height: calc(100vh - 130px);
    max-height: 820px;
  }

  .real-container.full-height.compact .real-avatar {
    width: 320px;
    height: calc(100vh - 50px);
    max-height: 920px;
  }

  .real-avatar:active {
    cursor: grabbing;
  }

  .figure-stage {
    position: relative;
    width: 100%;
    height: 100%;
    transition: transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1), filter 0.3s ease;
    filter:
      drop-shadow(calc(var(--shadow-dx, 0px) * 0.5) 7px 14px rgba(0, 0, 0, 0.22))
      drop-shadow(0 2px 4px rgba(0, 0, 0, 0.12));
  }

  .figure-stage.nudging {
    animation: gentleNudge 0.4s ease-in-out !important;
  }

  .speaking .figure-stage {
    filter:
      drop-shadow(0 0 10px rgba(16, 185, 129, 0.45))
      drop-shadow(calc(var(--shadow-dx, 0px) * 0.5) 7px 14px rgba(0, 0, 0, 0.22));
  }

  .listening .figure-stage {
    filter:
      drop-shadow(0 0 12px rgba(59, 130, 246, 0.5))
      drop-shadow(calc(var(--shadow-dx, 0px) * 0.5) 7px 14px rgba(0, 0, 0, 0.22));
  }

  .figure {
    position: absolute;
    inset: 0;
    transform-origin: 50% 100%;
    will-change: transform;
  }

  .figure.breathe-img {
    animation: subtleBreathe 4.8s ease-in-out infinite;
  }

  .figure.speak-img {
    transform:
      translateY(calc(var(--lvl, 0.5) * -2.5px))
      rotate(calc((var(--lvl, 0.5) - 0.3) * 1.2deg))
      scale(1, calc(1 + var(--lvl, 0.5) * 0.008));
    transition: transform 0.08s ease-out;
  }

  .figure.speak-img.speak-unmetered {
    animation: gentleTalkSway 0.9s ease-in-out infinite alternate;
  }

  .figure.sway-dance {
    animation: gentleDanceSway 1.4s ease-in-out infinite !important;
  }

  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: 50% 100%;
    opacity: 0;
    transition: opacity 0.35s ease;
    pointer-events: none;
  }

  .layer.quick-fade {
    transition: opacity 0.2s ease;
  }

  .layer.visible {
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

  .dance-shadow {
    animation: shadowDance 1.4s ease-in-out infinite !important;
  }

  .fallback {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    font-size: 38px;
    gap: 8px;
    padding: 10px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.78);
    border: 1px dashed rgba(0, 0, 0, 0.16);
  }

  .fallback span {
    font-size: 10px;
    line-height: 1.35;
    color: #57534e;
    text-align: center;
    padding: 0 8px;
  }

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

  .dance-music-note {
    position: absolute;
    font-size: 20px;
    pointer-events: none;
    animation: musicFloat 1.5s cubic-bezier(0.2, 0.8, 0.3, 1) forwards;
    z-index: 12;
    filter: drop-shadow(0 2px 6px rgba(255, 122, 46, 0.45));
  }

  .dream-bubble {
    position: absolute;
    font-size: 19px;
    pointer-events: none;
    animation: dreamFloat 2.2s cubic-bezier(0.2, 0.7, 0.3, 1) forwards;
    z-index: 12;
    filter: drop-shadow(0 2px 6px rgba(236, 72, 153, 0.4));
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
  .dot-thinking { background-color: #8b5cf6; animation: blink 0.65s ease-in-out infinite; }
  .dot-speaking { background-color: #10b981; animation: blink 0.4s ease-in-out infinite; }
  .dot-dancing { background-color: #f59e0b; animation: blink 0.5s ease-in-out infinite; }
  .dot-palm { background-color: #ec4899; }
  .badge-stat { color: #ff5a79; font-weight: 600; margin-left: 2px; }

  @keyframes subtleBreathe {
    0%, 100% { transform: scale(1, 1); }
    50% { transform: scale(1, 1.006); }
  }

  @keyframes gentleTalkSway {
    0% { transform: translateY(0) rotate(-0.4deg) scale(1, 1); }
    100% { transform: translateY(-2px) rotate(0.5deg) scale(1, 1.007); }
  }

  @keyframes gentleDanceSway {
    0%, 100% { transform: translateY(0) rotate(-3deg); }
    50% { transform: translateY(-5px) rotate(3deg); }
  }

  @keyframes gentleNudge {
    0%, 100% { transform: translateX(0); }
    25% { transform: translateX(-3px); }
    65% { transform: translateX(3px); }
  }

  @keyframes shadowPulse {
    0% { transform: perspective(400px) rotateX(60deg) scale(1); opacity: 0.85; }
    100% { transform: perspective(400px) rotateX(60deg) scale(1.12); opacity: 0.65; }
  }

  @keyframes shadowDance {
    0%, 100% { transform: perspective(400px) rotateX(60deg) scale(1.06, 1) translateX(-3px); opacity: 0.8; }
    50% { transform: perspective(400px) rotateX(60deg) scale(1.06, 1) translateX(3px); opacity: 0.8; }
  }

  @keyframes wavePulse {
    0% { transform: scale(0.95); opacity: 0.9; }
    100% { transform: scale(1.3); opacity: 0; }
  }

  @keyframes heartFly {
    0% { transform: translate(-50%, -50%) scale(0.5); opacity: 1; }
    100% { transform: translate(-50%, -80px) scale(1.3); opacity: 0; }
  }

  @keyframes snackRise {
    0% { transform: translate(-50%, 20px) scale(0.4); opacity: 0; }
    30% { transform: translate(-50%, -6px) scale(1.15); opacity: 1; }
    70% { transform: translate(-50%, -14px) scale(0.9); opacity: 1; }
    100% { transform: translate(-50%, -20px) scale(0.1); opacity: 0; }
  }

  @keyframes musicFloat {
    0% { transform: translate(0, 0) scale(0.6) rotate(-14deg); opacity: 0; }
    20% { opacity: 1; transform: translate(-6px, -18px) scale(1.15) rotate(10deg); }
    60% { opacity: 0.9; transform: translate(8px, -45px) scale(1.2) rotate(-8deg); }
    100% { opacity: 0; transform: translate(2px, -70px) scale(0.8) rotate(14deg); }
  }

  @keyframes dreamFloat {
    0% { transform: translate(0, 0) scale(0.5); opacity: 0; }
    30% { opacity: 0.95; transform: translate(6px, -16px) scale(1.1); }
    80% { opacity: 0.85; transform: translate(14px, -36px) scale(1.2); }
    100% { opacity: 0; transform: translate(18px, -52px) scale(1.28); }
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
</style>
