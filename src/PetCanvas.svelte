<script lang="ts">
  import { createEventDispatcher, onDestroy } from 'svelte';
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
  export let petSignal = 0;
  export let feedSignal = 0;

  const dispatch = createEventDispatcher();

  let hearts: Array<{ id: number; x: number; y: number }> = [];
  let snacks: Array<{ id: number; x: number; y: number; symbol: string }> = [];
  let danceNotes: Array<{ id: number; symbol: string; x: number; y: number }> = [];
  let dreamBubbles: Array<{ id: number; symbol: string; x: number; y: number }> = [];
  let fxId = 0;
  let danceInterval: number | undefined;
  let dreamInterval: number | undefined;

  function spawnHeart(x = 70, y = 55) {
    const id = fxId++;
    hearts = [...hearts, { id, x, y }];
    setTimeout(() => (hearts = hearts.filter((h) => h.id !== id)), 1200);
  }

  function spawnSnack() {
    const symbols = ['🍙', '🍡', '🍓', '🍪', '🍰'];
    const id = fxId++;
    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    snacks = [...snacks, { id, x: 52 + Math.random() * 36, y: 65, symbol }];
    setTimeout(() => (snacks = snacks.filter((s) => s.id !== id)), 1800);
  }

  let lastPetSignal = petSignal;
  let lastFeedSignal = feedSignal;
  $: if (petSignal !== lastPetSignal) {
    lastPetSignal = petSignal;
    spawnHeart();
  }
  $: if (feedSignal !== lastFeedSignal) {
    lastFeedSignal = feedSignal;
    spawnSnack();
  }

  $: if (isDancing) {
    if (!danceInterval) {
      spawnDanceNote();
      danceInterval = window.setInterval(spawnDanceNote, 550);
    }
  } else {
    if (danceInterval) {
      clearInterval(danceInterval);
      danceInterval = undefined;
    }
    danceNotes = [];
  }

  function spawnDanceNote() {
    const symbols = ['🎶', '🎵', '✨', '💖', '⭐'];
    const id = fxId++;
    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    danceNotes = [...danceNotes.slice(-6), { id, symbol, x: 18 + Math.random() * 100, y: 45 + Math.random() * 55 }];
    setTimeout(() => (danceNotes = danceNotes.filter((n) => n.id !== id)), 1500);
  }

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
    const symbols = ['💭', '✨', '🌸', '🍵', '💕'];
    const id = fxId++;
    const symbol = symbols[Math.floor(Math.random() * symbols.length)];
    dreamBubbles = [...dreamBubbles.slice(-4), { id, symbol, x: 85 + Math.random() * 30, y: 20 + Math.random() * 25 }];
    setTimeout(() => (dreamBubbles = dreamBubbles.filter((b) => b.id !== id)), 2200);
  }

  function handlePetClick(e?: MouseEvent) {
    const target = e?.currentTarget as HTMLElement | undefined;
    const rect = target?.getBoundingClientRect();
    const x = e && rect ? e.clientX - rect.left : 70;
    const y = e && rect ? e.clientY - rect.top : 60;
    spawnHeart(x, y);
    dispatch('pet');
  }

  function handleKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      handlePetClick();
    }
  }

  $: moodLabel = (() => {
    if (isDancing) return 'dancing 🎶';
    if (isHeadOnPalm) return 'daydreaming 💭';
    if (isListening) return 'listening...';
    if (isSpeaking) return 'talking...';
    return mood;
  })();

  onDestroy(() => {
    if (danceInterval) clearInterval(danceInterval);
    if (dreamInterval) clearInterval(dreamInterval);
  });
</script>

<div class="pet-container" class:compact>
  <!-- Interactive Floating Pet Character -->
  <div
    class="pet-avatar"
    class:listening={isListening}
    class:speaking={isSpeaking}
    class:dancing={isDancing}
    class:daydreaming={isHeadOnPalm}
    class:excited={mood === 'excited'}
    class:sleepy={mood === 'sleepy'}
    class:bored={mood === 'bored'}
    class:hungry={mood === 'hungry'}
    on:click={handlePetClick}
    on:keydown={handleKey}
    role="button"
    tabindex="0"
    title="Click to pet {name}! Drag to move. Hunger: {Math.round(hunger)}%, Energy: {Math.round(energy)}%"
  >
    <!-- Outer Glow Wave Ring when listening -->
    {#if isListening}
      <div class="sound-wave wave-1"></div>
      <div class="sound-wave wave-2"></div>
    {/if}

    <!-- Dumpling SVG Body -->
    <div class="mochi-body">
      <!-- Main Soft Dumpling Shape -->
      <svg viewBox="0 0 160 140" class="mochi-svg" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="mochiGrad" cx="45%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#ffffff" />
            <stop offset="60%" stop-color="#fff5ed" />
            <stop offset="100%" stop-color="#f8e7d8" />
          </radialGradient>
          <filter id="softGlow" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="rgba(255, 122, 46, 0.2)" />
          </filter>
        </defs>

        <!-- Base Dumpling Path -->
        <path
          d="M 30,85 C 20,45 55,20 80,20 C 105,20 140,45 130,85 C 125,115 105,125 80,125 C 55,125 35,115 30,85 Z"
          fill="url(#mochiGrad)"
          stroke="#f0d5c0"
          stroke-width="2.5"
          filter="url(#softGlow)"
        />

        <!-- Cheeks / Blush -->
        <ellipse cx="46" cy="84" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />
        <ellipse cx="114" cy="84" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />

        <!-- Eyes based on state -->
        {#if mood === 'sleepy'}
          <!-- Sleeping eyes -->
          <path d="M 52,72 Q 58,78 64,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
          <path d="M 96,72 Q 102,78 108,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
        {:else if mood === 'excited' || mood === 'happy'}
          <!-- Happy squinting arcs -->
          <path d="M 52,73 Q 58,66 64,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
          <path d="M 96,73 Q 102,66 108,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
        {:else if mood === 'bored'}
          <!-- Wide questioning eyes -->
          <ellipse cx="58" cy="72" rx="4.5" ry="5.5" fill="#3d302f" />
          <circle cx="56.5" cy="70" r="1.5" fill="#ffffff" />
          <ellipse cx="102" cy="72" rx="4.5" ry="5.5" fill="#3d302f" />
          <circle cx="100.5" cy="70" r="1.5" fill="#ffffff" />
        {:else}
          <!-- Regular cute eyes -->
          <circle cx="58" cy="72" r="4.5" fill="#3d302f" />
          <circle cx="56.5" cy="70.5" r="1.5" fill="#ffffff" />
          <circle cx="102" cy="72" r="4.5" fill="#3d302f" />
          <circle cx="100.5" cy="70.5" r="1.5" fill="#ffffff" />
        {/if}

        <!-- Mouth based on state -->
        {#if isSpeaking}
          <!-- Open talking mouth -->
          <ellipse cx="80" cy="83" rx="5" ry="7" fill="#ff7a2e" stroke="#3d302f" stroke-width="1.5" />
        {:else if mood === 'excited'}
          <!-- Big happy open smile -->
          <path d="M 73,81 Q 80,91 87,81 Z" fill="#ff7043" stroke="#3d302f" stroke-width="1.5" />
        {:else if mood === 'hungry'}
          <!-- Tiny open hungry mouth -->
          <circle cx="80" cy="82" r="3.5" fill="#e76f51" />
        {:else}
          <!-- Cute cat mouth :3 -->
          <path d="M 75,81 Q 77.5,84 80,81 Q 82.5,84 85,81" fill="none" stroke="#3d302f" stroke-width="2" stroke-linecap="round" />
        {/if}
      </svg>

      <!-- Emoji Accessory overlay -->
      {#if mood === 'sleepy'}
        <span class="bubble-accessory zzz">💤</span>
      {:else if mood === 'hungry'}
        <span class="bubble-accessory food">🍙</span>
      {:else if isListening}
        <span class="bubble-accessory listen-icon">👂</span>
      {/if}
    </div>

    <!-- Heart & Snack & Music/Dream particles -->
    {#each danceNotes as note (note.id)}
      <span class="floating-note" style="left: {note.x}px; top: {note.y}px;">{note.symbol}</span>
    {/each}
    {#each dreamBubbles as bubble (bubble.id)}
      <span class="floating-dream" style="left: {bubble.x}px; top: {bubble.y}px;">{bubble.symbol}</span>
    {/each}
    {#each snacks as snack (snack.id)}
      <span class="floating-snack" style="left: {snack.x}px; top: {snack.y}px;">{snack.symbol}</span>
    {/each}
    {#each hearts as heart (heart.id)}
      <span class="floating-heart" style="left: {heart.x}px; top: {heart.y}px;">❤️</span>
    {/each}
  </div>

  <!-- Soft Floor Shadow -->
  <div class="ground-shadow" class:pulse-shadow={isSpeaking || isListening || isDancing}></div>

  <!-- Mini Pet Status Badge -->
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
  .pet-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    position: relative;
    user-select: none;
    -webkit-user-select: none;
  }

  .pet-avatar {
    position: relative;
    width: 140px;
    height: 125px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), width 0.25s ease, height 0.25s ease;
    animation: floaty 3.2s ease-in-out infinite;
    -webkit-app-region: drag;
  }

  .pet-container.compact .pet-avatar {
    width: 185px;
    height: 168px;
  }

  .pet-avatar:active {
    cursor: grabbing;
    transform: scale(0.96);
  }

  .mochi-body {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .mochi-svg {
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 10px 20px rgba(0, 0, 0, 0.12));
  }

  /* Sound wave rings during VAD listening */
  .sound-wave {
    position: absolute;
    border-radius: 50%;
    border: 2px solid rgba(255, 122, 46, 0.6);
    pointer-events: none;
  }

  .wave-1 {
    width: 120px;
    height: 120px;
    animation: wavePulse 1.6s ease-out infinite;
  }

  .wave-2 {
    width: 120px;
    height: 120px;
    animation: wavePulse 1.6s ease-out infinite 0.8s;
  }

  @keyframes wavePulse {
    0% {
      transform: scale(0.85);
      opacity: 0.9;
    }
    100% {
      transform: scale(1.45);
      opacity: 0;
    }
  }

  /* Floating Accessory Icons */
  .bubble-accessory {
    position: absolute;
    font-size: 20px;
    pointer-events: none;
  }

  .zzz {
    top: -4px;
    right: 12px;
    animation: zzzFloat 2.4s ease-in-out infinite;
  }

  .food {
    bottom: 12px;
    right: 8px;
    animation: foodBounce 1.8s ease-in-out infinite;
  }

  .listen-icon {
    top: -2px;
    left: 10px;
    animation: pulseListen 1.2s ease-in-out infinite;
  }

  /* Ground Shadow */
  .ground-shadow {
    width: 90px;
    height: 14px;
    background: radial-gradient(ellipse, rgba(0, 0, 0, 0.18) 0%, rgba(0, 0, 0, 0) 70%);
    border-radius: 50%;
    margin-top: -6px;
    transition: all 0.3s ease;
  }

  .pulse-shadow {
    transform: scale(1.15);
    opacity: 0.8;
  }

  /* Mini Badge */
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

  .badge-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: #ff7a2e;
  }

  .dot-active {
    background-color: #3b82f6;
    animation: blink 0.8s ease-in-out infinite;
  }

  .dot-speaking {
    background-color: #10b981;
    animation: blink 0.4s ease-in-out infinite;
  }

  .dot-dancing {
    background-color: #f59e0b;
    animation: blink 0.5s ease-in-out infinite;
  }

  .dot-palm {
    background-color: #ec4899;
  }

  .badge-stat {
    color: #ff5a79;
    font-weight: 600;
    margin-left: 2px;
  }

  /* Hearts floating up when petted */
  .floating-heart {
    position: absolute;
    font-size: 20px;
    pointer-events: none;
    animation: heartFly 1.2s forwards cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  @keyframes floaty {
    0%, 100% {
      transform: translateY(0);
    }
    50% {
      transform: translateY(-8px);
    }
  }

  .speaking {
    animation: speakingBounce 0.35s ease infinite alternate !important;
  }

  .excited {
    animation: excitedBounce 0.5s ease-in-out infinite alternate !important;
  }

  .dancing {
    animation: mochiDance 0.9s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite !important;
  }

  .daydreaming {
    animation: mochiDream 3.4s ease-in-out infinite !important;
  }

  .floating-note {
    position: absolute;
    font-size: 19px;
    pointer-events: none;
    animation: heartFly 1.5s forwards cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .floating-dream {
    position: absolute;
    font-size: 18px;
    pointer-events: none;
    animation: heartFly 2.2s forwards cubic-bezier(0.2, 0.7, 0.3, 1);
  }

  .floating-snack {
    position: absolute;
    font-size: 22px;
    pointer-events: none;
    animation: snackPop 1.8s forwards ease-in-out;
  }

  @keyframes mochiDance {
    0%, 100% { transform: translateY(0) rotate(-7deg) scale(1.04, 0.96); }
    25% { transform: translateY(-10px) rotate(0deg) scale(0.97, 1.05); }
    50% { transform: translateY(0) rotate(7deg) scale(1.04, 0.96); }
    75% { transform: translateY(-10px) rotate(0deg) scale(0.97, 1.05); }
  }

  @keyframes mochiDream {
    0%, 100% { transform: translateY(0) rotate(-2.5deg); }
    50% { transform: translateY(-4px) rotate(2deg); }
  }

  @keyframes snackPop {
    0% { transform: translate(-50%, 18px) scale(0.4); opacity: 0; }
    30% { transform: translate(-50%, -6px) scale(1.15); opacity: 1; }
    70% { transform: translate(-50%, -10px) scale(0.9); opacity: 1; }
    100% { transform: translate(-50%, -14px) scale(0.1); opacity: 0; }
  }

  @keyframes speakingBounce {
    0% { transform: translateY(0) scale(1, 1); }
    100% { transform: translateY(-6px) scale(1.04, 0.96); }
  }

  @keyframes excitedBounce {
    0% { transform: translateY(0) rotate(-2deg); }
    100% { transform: translateY(-10px) rotate(2deg); }
  }

  @keyframes heartFly {
    0% {
      transform: translate(-50%, -50%) scale(0.5);
      opacity: 1;
    }
    100% {
      transform: translate(-50%, -80px) scale(1.3);
      opacity: 0;
    }
  }

  @keyframes zzzFloat {
    0%, 100% { transform: translate(0, 0) scale(0.9); opacity: 0.6; }
    50% { transform: translate(4px, -6px) scale(1.1); opacity: 1; }
  }

  @keyframes foodBounce {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }

  @keyframes pulseListen {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.25); }
  }

  @keyframes blink {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }
</style>
