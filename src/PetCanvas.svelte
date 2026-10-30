<script lang="ts">
  import { createEventDispatcher, onDestroy } from 'svelte';
  import type { MoodType } from './lib/mood';
  import type { AvatarType } from './lib/profile';

  export let petType: AvatarType = 'mochi';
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

  const dispatch = createEventDispatcher<{ pet: { petType: AvatarType } }>();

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

  function getSnackSymbols(type: AvatarType): string[] {
    switch (type) {
      case 'cat':
        return ['🐟', '🍣', '🍤', '🥛', '🍪'];
      case 'shiba':
        return ['🍖', '🥩', '🦴', '🥓', '🍪'];
      case 'bunny':
        return ['🥕', '🍓', '🥬', '🍎', '🌸'];
      case 'penguin':
        return ['🐟', '🦐', '🧊', '🦑', '🍙'];
      case 'dino':
        return ['🌿', '🍇', '🍉', '🍓', '🥭'];
      case 'mochi':
      default:
        return ['🍙', '🍡', '🍓', '🍪', '🍰'];
    }
  }

  function spawnSnack() {
    const symbols = getSnackSymbols(petType);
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
    dispatch('pet', { petType });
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

<div class="pet-container" class:compact class:full-height={fullHeight}>
  <!-- Interactive Floating Pet Character -->
  <div
    class="pet-avatar pet-kind-{petType}"
    title="{name} • Hunger: {hunger}% • Energy: {energy}%"
    aria-label="{name} • Hunger: {hunger}% • Energy: {energy}%"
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
  >
    <!-- Outer Glow Wave Ring when listening -->
    {#if isListening}
      <div class="sound-wave wave-1"></div>
      <div class="sound-wave wave-2"></div>
    {/if}

    <!-- SVG Character Body based on petType -->
    <div class="pet-body-wrapper">
      {#if petType === 'cat'}
        <!-- 🐱 Kiki the Neko Cat -->
        <svg viewBox="0 0 160 140" class="pet-svg" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="catGrad" cx="45%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#ffffff" />
              <stop offset="60%" stop-color="#fff8f2" />
              <stop offset="100%" stop-color="#fceddb" />
            </radialGradient>
            <filter id="catGlow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="rgba(255, 140, 105, 0.25)" />
            </filter>
          </defs>

          <!-- Swaying Cat Tail -->
          <path
            class="pet-tail cat-tail"
            d="M 124,96 C 146,92 152,70 144,56 C 140,48 146,44 148,46"
            fill="none"
            stroke="#f5d6be"
            stroke-width="8"
            stroke-linecap="round"
          />

          <!-- Left Kitty Ear -->
          <path d="M 42,48 L 24,15 C 40,20 54,28 60,38 Z" fill="#fff8f2" stroke="#ebd0bc" stroke-width="2.5" />
          <path d="M 40,44 L 28,21 C 39,24 49,29 53,37 Z" fill="#ffb4c2" opacity="0.85" />

          <!-- Right Kitty Ear -->
          <path d="M 118,48 L 136,15 C 120,20 106,28 100,38 Z" fill="#fff8f2" stroke="#ebd0bc" stroke-width="2.5" />
          <path d="M 120,44 L 132,21 C 121,24 111,29 107,37 Z" fill="#ffb4c2" opacity="0.85" />

          <!-- Main Kitty Body -->
          <path
            d="M 32,85 C 22,46 54,26 80,26 C 106,26 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z"
            fill="url(#catGrad)"
            stroke="#ebd0bc"
            stroke-width="2.5"
            filter="url(#catGlow)"
          />

          <!-- Cheeks / Blush -->
          <ellipse cx="46" cy="85" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />
          <ellipse cx="114" cy="85" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />

          <!-- Whiskers -->
          <g stroke="#8d6e63" stroke-width="1.8" stroke-linecap="round" opacity="0.85">
            <line x1="28" y1="78" x2="12" y2="75" />
            <line x1="28" y1="83" x2="10" y2="84" />
            <line x1="28" y1="88" x2="14" y2="92" />
            <line x1="132" y1="78" x2="148" y2="75" />
            <line x1="132" y1="83" x2="150" y2="84" />
            <line x1="132" y1="88" x2="146" y2="92" />
          </g>

          <!-- Eyes -->
          {#if mood === 'sleepy'}
            <path d="M 52,72 Q 58,78 64,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
            <path d="M 96,72 Q 102,78 108,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
          {:else if mood === 'excited' || mood === 'happy'}
            <path d="M 52,73 Q 58,66 64,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
            <path d="M 96,73 Q 102,66 108,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
          {:else if mood === 'bored'}
            <ellipse cx="58" cy="72" rx="4.5" ry="5.5" fill="#3d302f" />
            <circle cx="56.5" cy="70" r="1.5" fill="#ffffff" />
            <ellipse cx="102" cy="72" rx="4.5" ry="5.5" fill="#3d302f" />
            <circle cx="100.5" cy="70" r="1.5" fill="#ffffff" />
          {:else}
            <circle cx="58" cy="72" r="4.8" fill="#3d302f" />
            <circle cx="56" cy="70.5" r="1.6" fill="#ffffff" />
            <circle cx="102" cy="72" r="4.8" fill="#3d302f" />
            <circle cx="100" cy="70.5" r="1.6" fill="#ffffff" />
          {/if}

          <!-- Pink Kitty Nose -->
          <polygon points="77,78 83,78 80,82" fill="#ff8ba7" />

          <!-- Mouth -->
          {#if isSpeaking}
            <ellipse cx="80" cy="88" rx="5" ry="7" fill="#ff7043" stroke="#3d302f" stroke-width="1.5" />
          {:else if mood === 'excited'}
            <path d="M 73,83 Q 80,93 87,83 Z" fill="#ff7043" stroke="#3d302f" stroke-width="1.5" />
          {:else if mood === 'hungry'}
            <circle cx="80" cy="85" r="3.5" fill="#e76f51" />
          {:else}
            <!-- Kitty :3 mouth -->
            <path d="M 75,83 Q 77.5,86 80,83 Q 82.5,86 85,83" fill="none" stroke="#3d302f" stroke-width="2" stroke-linecap="round" />
          {/if}

          <!-- Collar & Golden Bell -->
          <path d="M 62,112 Q 80,118 98,112" fill="none" stroke="#ef4444" stroke-width="3.5" stroke-linecap="round" />
          <circle cx="80" cy="118" r="4.5" fill="#fbbf24" stroke="#d97706" stroke-width="1.2" />

          <!-- Tiny Kitty Paws -->
          <ellipse cx="64" cy="122" rx="5.5" ry="3.5" fill="#ffffff" stroke="#ebd0bc" stroke-width="1.5" />
          <ellipse cx="96" cy="122" rx="5.5" ry="3.5" fill="#ffffff" stroke="#ebd0bc" stroke-width="1.5" />
        </svg>

      {:else if petType === 'shiba'}
        <!-- 🐶 Mame the Shiba Inu -->
        <svg viewBox="0 0 160 140" class="pet-svg" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="shibaGrad" cx="45%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#f8a155" />
              <stop offset="70%" stop-color="#e77c38" />
              <stop offset="100%" stop-color="#c96426" />
            </radialGradient>
            <filter id="shibaGlow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="rgba(231, 124, 56, 0.3)" />
            </filter>
          </defs>

          <!-- Curled Shiba Tail -->
          <path
            class="pet-tail shiba-tail"
            d="M 124,94 C 146,88 150,66 138,55 C 130,48 122,58 126,64"
            fill="none"
            stroke="#e77c38"
            stroke-width="8.5"
            stroke-linecap="round"
          />

          <!-- Left Shiba Ear -->
          <path d="M 40,46 L 22,18 C 38,22 52,30 58,40 Z" fill="#e77c38" stroke="#c96426" stroke-width="2.5" />
          <path d="M 38,42 L 27,24 C 37,27 46,32 50,39 Z" fill="#fff5ea" />

          <!-- Right Shiba Ear -->
          <path d="M 120,46 L 138,18 C 122,22 108,30 102,40 Z" fill="#e77c38" stroke="#c96426" stroke-width="2.5" />
          <path d="M 122,42 L 133,24 C 123,27 114,32 110,39 Z" fill="#fff5ea" />

          <!-- Main Shiba Body -->
          <path
            d="M 32,85 C 22,46 54,26 80,26 C 106,26 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z"
            fill="url(#shibaGrad)"
            stroke="#c96426"
            stroke-width="2.5"
            filter="url(#shibaGlow)"
          />

          <!-- Cream White Cheeks & Chest (Urajiro) -->
          <path
            d="M 42,86 C 42,66 60,60 80,60 C 100,60 118,66 118,86 C 114,115 100,124 80,124 C 60,124 46,115 42,86 Z"
            fill="#fff8f0"
          />

          <!-- Shiba Eyebrow Spots (Maro-mayu) -->
          <ellipse cx="58" cy="62" rx="4.5" ry="3" fill="#ffffff" />
          <ellipse cx="102" cy="62" rx="4.5" ry="3" fill="#ffffff" />

          <!-- Cheeks / Blush -->
          <ellipse cx="48" cy="86" rx="7.5" ry="5" fill="#fca5a5" opacity="0.8" />
          <ellipse cx="112" cy="86" rx="7.5" ry="5" fill="#fca5a5" opacity="0.8" />

          <!-- Eyes -->
          {#if mood === 'sleepy'}
            <path d="M 52,72 Q 58,78 64,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
            <path d="M 96,72 Q 102,78 108,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
          {:else if mood === 'excited' || mood === 'happy'}
            <path d="M 52,73 Q 58,66 64,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
            <path d="M 96,73 Q 102,66 108,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
          {:else}
            <circle cx="58" cy="72" r="4.8" fill="#3d302f" />
            <circle cx="56" cy="70.5" r="1.6" fill="#ffffff" />
            <circle cx="102" cy="72" r="4.8" fill="#3d302f" />
            <circle cx="100" cy="70.5" r="1.6" fill="#ffffff" />
          {/if}

          <!-- Black Shiba Nose -->
          <ellipse cx="80" cy="79" rx="4.5" ry="3.5" fill="#2d201c" />

          <!-- Mouth / Tongue Blep -->
          {#if isSpeaking}
            <ellipse cx="80" cy="88" rx="5" ry="7" fill="#ff7043" stroke="#3d302f" stroke-width="1.5" />
          {:else if mood === 'excited'}
            <!-- Happy dog panting with pink tongue blep! -->
            <path d="M 74,83 Q 80,92 86,83 Z" fill="#ff7043" stroke="#3d302f" stroke-width="1.5" />
            <path d="M 77,88 Q 80,97 83,88 Z" fill="#ff8ba7" />
          {:else}
            <path d="M 75,83 Q 77.5,86 80,83 Q 82.5,86 85,83" fill="none" stroke="#3d302f" stroke-width="2" stroke-linecap="round" />
          {/if}

          <!-- Japanese Green Bandana with white polka dots -->
          <polygon points="60,110 100,110 80,126" fill="#10b981" />
          <circle cx="72" cy="114" r="1.5" fill="#ffffff" />
          <circle cx="88" cy="114" r="1.5" fill="#ffffff" />
          <circle cx="80" cy="120" r="1.5" fill="#ffffff" />
        </svg>

      {:else if petType === 'bunny'}
        <!-- 🐰 Usagi the Bunny -->
        <svg viewBox="0 0 160 140" class="pet-svg" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="bunnyGrad" cx="45%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#ffffff" />
              <stop offset="65%" stop-color="#fff5f8" />
              <stop offset="100%" stop-color="#fed7e2" />
            </radialGradient>
            <filter id="bunnyGlow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="rgba(244, 114, 182, 0.25)" />
            </filter>
          </defs>

          <!-- Left Long Bunny Ear (slightly tilted) -->
          <path
            class="bunny-ear-left"
            d="M 52,38 C 36,-6 62,-10 64,32 Z"
            fill="#ffffff"
            stroke="#fbcfe8"
            stroke-width="2.5"
          />
          <path d="M 52,34 C 42,4 58,2 60,30 Z" fill="#f472b6" opacity="0.6" />

          <!-- Right Floppy Bunny Ear -->
          <path
            class="bunny-ear-right"
            d="M 108,38 C 124,-6 98,-10 96,32 Z"
            fill="#ffffff"
            stroke="#fbcfe8"
            stroke-width="2.5"
          />
          <path d="M 108,34 C 118,4 102,2 100,30 Z" fill="#f472b6" opacity="0.6" />

          <!-- Fluffy Round Bunny Tail on side -->
          <circle cx="28" cy="98" r="11" fill="#ffffff" stroke="#fbcfe8" stroke-width="2" />

          <!-- Main Bunny Body -->
          <path
            d="M 34,85 C 24,46 54,26 80,26 C 106,26 136,46 126,85 C 122,116 104,126 80,126 C 56,126 38,116 34,85 Z"
            fill="url(#bunnyGrad)"
            stroke="#fbcfe8"
            stroke-width="2.5"
            filter="url(#bunnyGlow)"
          />

          <!-- Cheeks / Blush -->
          <ellipse cx="46" cy="84" rx="8" ry="5.5" fill="#f472b6" opacity="0.55" />
          <ellipse cx="114" cy="84" rx="8" ry="5.5" fill="#f472b6" opacity="0.55" />

          <!-- Whisker lines -->
          <line x1="30" y1="81" x2="16" y2="80" stroke="#f472b6" stroke-width="1.4" stroke-linecap="round" />
          <line x1="30" y1="85" x2="18" y2="87" stroke="#f472b6" stroke-width="1.4" stroke-linecap="round" />
          <line x1="130" y1="81" x2="144" y2="80" stroke="#f472b6" stroke-width="1.4" stroke-linecap="round" />
          <line x1="130" y1="85" x2="142" y2="87" stroke="#f472b6" stroke-width="1.4" stroke-linecap="round" />

          <!-- Eyes -->
          {#if mood === 'sleepy'}
            <path d="M 52,72 Q 58,78 64,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
            <path d="M 96,72 Q 102,78 108,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
          {:else if mood === 'excited' || mood === 'happy'}
            <path d="M 52,73 Q 58,66 64,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
            <path d="M 96,73 Q 102,66 108,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
          {:else}
            <circle cx="58" cy="72" r="4.6" fill="#3d302f" />
            <circle cx="56" cy="70.5" r="1.6" fill="#ffffff" />
            <circle cx="102" cy="72" r="4.6" fill="#3d302f" />
            <circle cx="100" cy="70.5" r="1.6" fill="#ffffff" />
          {/if}

          <!-- Pink Bunny Heart Nose -->
          <polygon points="77,77 83,77 80,81" fill="#ec4899" />

          <!-- Mouth -->
          {#if isSpeaking}
            <ellipse cx="80" cy="87" rx="4.5" ry="6.5" fill="#f43f5e" stroke="#3d302f" stroke-width="1.4" />
          {:else if mood === 'excited'}
            <path d="M 74,82 Q 80,90 86,82 Z" fill="#f43f5e" stroke="#3d302f" stroke-width="1.4" />
          {:else}
            <path d="M 76,82 Q 78,85 80,82 Q 82,85 84,82" fill="none" stroke="#3d302f" stroke-width="1.8" stroke-linecap="round" />
          {/if}

          <!-- Front Paws holding a cute strawberry -->
          <text x="73" y="118" font-size="16">🍓</text>
          <ellipse cx="68" cy="115" rx="4.5" ry="3.5" fill="#ffffff" stroke="#fbcfe8" stroke-width="1.2" />
          <ellipse cx="92" cy="115" rx="4.5" ry="3.5" fill="#ffffff" stroke="#fbcfe8" stroke-width="1.2" />
        </svg>

      {:else if petType === 'penguin'}
        <!-- 🐧 Pip the Penguin -->
        <svg viewBox="0 0 160 140" class="pet-svg" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="penguinGrad" cx="45%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#334155" />
              <stop offset="60%" stop-color="#1e293b" />
              <stop offset="100%" stop-color="#0f172a" />
            </radialGradient>
            <filter id="penguinGlow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="rgba(30, 41, 59, 0.35)" />
            </filter>
          </defs>

          <!-- Left Flipper Wing -->
          <path
            class="pet-flipper left-flipper"
            d="M 33,68 C 16,74 15,96 28,100 C 34,96 36,82 34,68 Z"
            fill="#1e293b"
            stroke="#0f172a"
            stroke-width="1.5"
          />

          <!-- Right Flipper Wing -->
          <path
            class="pet-flipper right-flipper"
            d="M 127,68 C 144,74 145,96 132,100 C 126,96 124,82 126,68 Z"
            fill="#1e293b"
            stroke="#0f172a"
            stroke-width="1.5"
          />

          <!-- Main Navy Penguin Body -->
          <path
            d="M 32,85 C 22,46 54,24 80,24 C 106,24 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z"
            fill="url(#penguinGrad)"
            stroke="#0f172a"
            stroke-width="2.5"
            filter="url(#penguinGlow)"
          />

          <!-- White Snowball Tummy -->
          <path
            d="M 46,84 C 44,56 60,44 80,44 C 100,44 116,56 114,84 C 112,112 100,122 80,122 C 60,122 48,112 46,84 Z"
            fill="#ffffff"
          />

          <!-- Yellow Cheek Patches -->
          <ellipse cx="44" cy="58" rx="6.5" ry="9" fill="#fde047" opacity="0.85" />
          <ellipse cx="116" cy="58" rx="6.5" ry="9" fill="#fde047" opacity="0.85" />

          <!-- Soft Blush -->
          <ellipse cx="52" cy="85" rx="6" ry="4.5" fill="#fca5a5" opacity="0.7" />
          <ellipse cx="108" cy="85" rx="6" ry="4.5" fill="#fca5a5" opacity="0.7" />

          <!-- Eyes -->
          {#if mood === 'sleepy'}
            <path d="M 54,72 Q 60,78 66,72" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round" />
            <path d="M 94,72 Q 100,78 106,72" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round" />
          {:else if mood === 'excited' || mood === 'happy'}
            <path d="M 54,73 Q 60,66 66,73" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" />
            <path d="M 94,73 Q 100,66 106,73" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" />
          {:else}
            <circle cx="60" cy="72" r="4.8" fill="#0f172a" />
            <circle cx="58" cy="70.5" r="1.6" fill="#ffffff" />
            <circle cx="100" cy="72" r="4.8" fill="#0f172a" />
            <circle cx="98" cy="70.5" r="1.6" fill="#ffffff" />
          {/if}

          <!-- Orange Beak -->
          {#if isSpeaking}
            <polygon points="72,76 88,76 80,89" fill="#f97316" stroke="#c2410c" stroke-width="1.5" />
          {:else if mood === 'excited'}
            <polygon points="72,76 88,76 80,88" fill="#f97316" stroke="#c2410c" stroke-width="1.5" />
          {:else}
            <polygon points="73,76 87,76 80,85" fill="#f97316" stroke="#c2410c" stroke-width="1.5" />
          {/if}

          <!-- Orange Webbed Feet -->
          <ellipse cx="64" cy="126" rx="9" ry="4.5" fill="#f97316" />
          <ellipse cx="96" cy="126" rx="9" ry="4.5" fill="#f97316" />
        </svg>

      {:else if petType === 'dino'}
        <!-- 🦕 Yuki the Chibi Dino -->
        <svg viewBox="0 0 160 140" class="pet-svg" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="dinoGrad" cx="45%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#bbf7d0" />
              <stop offset="65%" stop-color="#86efac" />
              <stop offset="100%" stop-color="#4ade80" />
            </radialGradient>
            <filter id="dinoGlow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="rgba(74, 222, 128, 0.3)" />
            </filter>
          </defs>

          <!-- Pink Dorsal Spine Plates -->
          <path d="M 46,30 Q 36,16 52,24 Z" fill="#f472b6" />
          <path d="M 64,22 Q 62,6 74,18 Z" fill="#f472b6" />
          <path d="M 86,20 Q 94,6 98,22 Z" fill="#f472b6" />
          <path d="M 106,26 Q 118,16 114,32 Z" fill="#f472b6" />

          <!-- Cute Chubby Dino Tail -->
          <path
            class="pet-tail dino-tail"
            d="M 124,96 C 146,104 152,86 142,76 C 134,70 128,82 124,90"
            fill="#86efac"
            stroke="#22c55e"
            stroke-width="2"
          />

          <!-- Main Mint Dino Body -->
          <path
            d="M 32,85 C 22,46 54,26 80,26 C 106,26 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z"
            fill="url(#dinoGrad)"
            stroke="#22c55e"
            stroke-width="2.5"
            filter="url(#dinoGlow)"
          />

          <!-- Sunny Yellow Tummy -->
          <path
            d="M 52,86 C 52,66 64,58 80,58 C 96,58 108,66 108,86 C 106,112 96,122 80,122 C 64,122 54,112 52,86 Z"
            fill="#fef08a"
          />
          <path d="M 64,80 Q 80,84 96,80" stroke="#fde047" stroke-width="2" stroke-linecap="round" />
          <path d="M 66,92 Q 80,96 94,92" stroke="#fde047" stroke-width="2" stroke-linecap="round" />

          <!-- Cheeks / Blush -->
          <ellipse cx="46" cy="85" rx="7.5" ry="5" fill="#fca5a5" opacity="0.8" />
          <ellipse cx="114" cy="85" rx="7.5" ry="5" fill="#fca5a5" opacity="0.8" />

          <!-- Eyes -->
          {#if mood === 'sleepy'}
            <path d="M 52,72 Q 58,78 64,72" fill="none" stroke="#14532d" stroke-width="3" stroke-linecap="round" />
            <path d="M 96,72 Q 102,78 108,72" fill="none" stroke="#14532d" stroke-width="3" stroke-linecap="round" />
          {:else if mood === 'excited' || mood === 'happy'}
            <path d="M 52,73 Q 58,66 64,73" fill="none" stroke="#14532d" stroke-width="3.2" stroke-linecap="round" />
            <path d="M 96,73 Q 102,66 108,73" fill="none" stroke="#14532d" stroke-width="3.2" stroke-linecap="round" />
          {:else}
            <circle cx="58" cy="72" r="4.8" fill="#14532d" />
            <circle cx="56" cy="70.5" r="1.6" fill="#ffffff" />
            <circle cx="102" cy="72" r="4.8" fill="#14532d" />
            <circle cx="100" cy="70.5" r="1.6" fill="#ffffff" />
          {/if}

          <!-- Snout & Mouth -->
          {#if isSpeaking}
            <ellipse cx="80" cy="86" rx="5" ry="7" fill="#f43f5e" stroke="#14532d" stroke-width="1.5" />
          {:else if mood === 'excited'}
            <path d="M 73,82 Q 80,91 87,82 Z" fill="#f43f5e" stroke="#14532d" stroke-width="1.5" />
          {:else}
            <path d="M 75,82 Q 77.5,85 80,82 Q 82.5,85 85,82" fill="none" stroke="#14532d" stroke-width="2" stroke-linecap="round" />
          {/if}

          <!-- Tiny Dino Hands -->
          <ellipse cx="60" cy="100" rx="5" ry="3.5" fill="#86efac" stroke="#22c55e" stroke-width="1.5" />
          <ellipse cx="100" cy="100" rx="5" ry="3.5" fill="#86efac" stroke="#22c55e" stroke-width="1.5" />
        </svg>

      {:else}
        <!-- 🍡 Classic Mochi Dumpling -->
        <svg viewBox="0 0 160 140" class="pet-svg" xmlns="http://www.w3.org/2000/svg">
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
            <path d="M 52,72 Q 58,78 64,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
            <path d="M 96,72 Q 102,78 108,72" fill="none" stroke="#4a3e3d" stroke-width="3" stroke-linecap="round" />
          {:else if mood === 'excited' || mood === 'happy'}
            <path d="M 52,73 Q 58,66 64,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
            <path d="M 96,73 Q 102,66 108,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
          {:else if mood === 'bored'}
            <ellipse cx="58" cy="72" rx="4.5" ry="5.5" fill="#3d302f" />
            <circle cx="56.5" cy="70" r="1.5" fill="#ffffff" />
            <ellipse cx="102" cy="72" rx="4.5" ry="5.5" fill="#3d302f" />
            <circle cx="100.5" cy="70" r="1.5" fill="#ffffff" />
          {:else}
            <circle cx="58" cy="72" r="4.5" fill="#3d302f" />
            <circle cx="56.5" cy="70.5" r="1.5" fill="#ffffff" />
            <circle cx="102" cy="72" r="4.5" fill="#3d302f" />
            <circle cx="100.5" cy="70.5" r="1.5" fill="#ffffff" />
          {/if}

          <!-- Mouth based on state -->
          {#if isSpeaking}
            <ellipse cx="80" cy="83" rx="5" ry="7" fill="#ff7a2e" stroke="#3d302f" stroke-width="1.5" />
          {:else if mood === 'excited'}
            <path d="M 73,81 Q 80,91 87,81 Z" fill="#ff7043" stroke="#3d302f" stroke-width="1.5" />
          {:else if mood === 'hungry'}
            <circle cx="80" cy="82" r="3.5" fill="#e76f51" />
          {:else}
            <path d="M 75,81 Q 77.5,84 80,81 Q 82.5,84 85,81" fill="none" stroke="#3d302f" stroke-width="2" stroke-linecap="round" />
          {/if}
        </svg>
      {/if}

      <!-- Emoji Accessory overlay -->
      {#if mood === 'sleepy'}
        <span class="bubble-accessory zzz">💤</span>
      {:else if mood === 'hungry'}
        <span class="bubble-accessory food">
          {#if petType === 'cat'}🐟{:else if petType === 'shiba'}🍖{:else if petType === 'bunny'}🥕{:else}🍙{/if}
        </span>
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
    transition: all 0.3s ease;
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

  /* Full Screen Height Mode styling */
  .pet-container.full-height .pet-avatar {
    width: 250px;
    height: 220px;
  }

  .pet-container.full-height.compact .pet-avatar {
    width: 320px;
    height: 280px;
  }

  .pet-avatar:active {
    cursor: grabbing;
    transform: scale(0.96);
  }

  .pet-body-wrapper {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .pet-svg {
    width: 100%;
    height: 100%;
    overflow: visible;
    filter: drop-shadow(0 6px 12px rgba(0, 0, 0, 0.08));
    transition: transform 0.2s ease;
  }

  /* Animal Ears & Tails animations */
  .cat-tail {
    transform-origin: 124px 96px;
    animation: catTailSway 2.6s ease-in-out infinite;
  }

  .shiba-tail {
    transform-origin: 124px 94px;
    animation: shibaTailWag 1.3s ease-in-out infinite;
  }

  .dino-tail {
    transform-origin: 124px 96px;
    animation: dinoTailSway 2.4s ease-in-out infinite;
  }

  .pet-flipper.left-flipper {
    transform-origin: 33px 68px;
    animation: flipperLeft 2.2s ease-in-out infinite;
  }

  .pet-flipper.right-flipper {
    transform-origin: 127px 68px;
    animation: flipperRight 2.2s ease-in-out infinite;
  }

  .speaking .pet-flipper.left-flipper,
  .dancing .pet-flipper.left-flipper {
    animation: flipperLeftFlap 0.4s ease-in-out infinite;
  }

  .speaking .pet-flipper.right-flipper,
  .dancing .pet-flipper.right-flipper {
    animation: flipperRightFlap 0.4s ease-in-out infinite;
  }

  .dancing .cat-tail,
  .dancing .shiba-tail,
  .dancing .dino-tail {
    animation-duration: 0.5s !important;
  }

  @keyframes catTailSway {
    0%, 100% { transform: rotate(0deg); }
    50% { transform: rotate(12deg); }
  }

  @keyframes shibaTailWag {
    0%, 100% { transform: rotate(-8deg); }
    50% { transform: rotate(14deg); }
  }

  @keyframes dinoTailSway {
    0%, 100% { transform: rotate(0deg); }
    50% { transform: rotate(-10deg); }
  }

  @keyframes flipperLeft {
    0%, 100% { transform: rotate(0deg); }
    50% { transform: rotate(-10deg); }
  }

  @keyframes flipperRight {
    0%, 100% { transform: rotate(0deg); }
    50% { transform: rotate(10deg); }
  }

  @keyframes flipperLeftFlap {
    0%, 100% { transform: rotate(-5deg); }
    50% { transform: rotate(-32deg); }
  }

  @keyframes flipperRightFlap {
    0%, 100% { transform: rotate(5deg); }
    50% { transform: rotate(32deg); }
  }

  /* Cute floaty hover animation */
  @keyframes floaty {
    0% { transform: translateY(0px) rotate(0deg); }
    50% { transform: translateY(-7px) rotate(0.8deg); }
    100% { transform: translateY(0px) rotate(0deg); }
  }

  /* Dynamic behavioral classes */
  .pet-avatar.speaking {
    animation: talkBounce 0.45s ease-in-out infinite alternate;
  }

  .pet-avatar.listening {
    animation: listenPerk 1.8s ease-in-out infinite alternate;
  }

  .pet-avatar.dancing {
    animation: danceWiggle 0.55s ease-in-out infinite alternate;
  }

  .pet-avatar.daydreaming {
    animation: dreamSway 2.4s ease-in-out infinite;
  }

  .pet-avatar.excited {
    animation: excitedHop 0.5s cubic-bezier(0.28, 0.84, 0.42, 1) infinite alternate;
  }

  .pet-avatar.sleepy {
    animation: sleepBreathe 4s ease-in-out infinite;
    opacity: 0.95;
  }

  .pet-avatar.hungry {
    animation: hungryWiggle 1.4s ease-in-out infinite;
  }

  @keyframes talkBounce {
    0% { transform: scale(1) translateY(0); }
    100% { transform: scale(1.04, 0.97) translateY(-5px); }
  }

  @keyframes listenPerk {
    0% { transform: scale(1.02) rotate(-1.5deg) translateY(-2px); }
    100% { transform: scale(1.03) rotate(1.5deg) translateY(-4px); }
  }

  @keyframes danceWiggle {
    0% { transform: translateY(-4px) rotate(-5deg) scale(1.02); }
    100% { transform: translateY(-10px) rotate(5deg) scale(0.98); }
  }

  @keyframes dreamSway {
    0% { transform: rotate(0deg) translateY(0px); }
    50% { transform: rotate(4deg) translateY(-4px); }
    100% { transform: rotate(0deg) translateY(0px); }
  }

  @keyframes excitedHop {
    0% { transform: translateY(0) scale(1, 1); }
    40% { transform: translateY(-10px) scale(0.97, 1.04); }
    100% { transform: translateY(-14px) scale(1.03, 0.96); }
  }

  @keyframes sleepBreathe {
    0%, 100% { transform: scale(1) translateY(0); }
    50% { transform: scale(1.02, 0.98) translateY(2px); }
  }

  @keyframes hungryWiggle {
    0%, 100% { transform: rotate(0deg); }
    25% { transform: rotate(-3deg); }
    75% { transform: rotate(3deg); }
  }

  /* Listening Soundwave Rings */
  .sound-wave {
    position: absolute;
    border-radius: 50%;
    border: 2px solid rgba(255, 122, 46, 0.45);
    pointer-events: none;
    inset: -6px;
    animation: wavePulse 1.6s cubic-bezier(0, 0.2, 0.8, 1) infinite;
  }

  .wave-2 {
    animation-delay: 0.8s;
  }

  @keyframes wavePulse {
    0% { transform: scale(0.85); opacity: 0.85; }
    100% { transform: scale(1.35); opacity: 0; }
  }

  /* Emoji Accessory badge (ZZZ, food, ear) */
  .bubble-accessory {
    position: absolute;
    font-size: 20px;
    pointer-events: none;
    z-index: 5;
  }

  .bubble-accessory.zzz {
    top: -4px;
    right: 4px;
    animation: floatZzz 2.2s ease-in-out infinite;
  }

  .bubble-accessory.food {
    top: 0px;
    left: 8px;
    animation: floatSnack 1.6s ease-in-out infinite alternate;
  }

  .bubble-accessory.listen-icon {
    top: -2px;
    right: 6px;
    animation: popEar 0.4s ease-out;
  }

  @keyframes floatZzz {
    0% { transform: translate(0, 0) scale(0.8); opacity: 0.4; }
    50% { transform: translate(5px, -8px) scale(1.1); opacity: 1; }
    100% { transform: translate(10px, -16px) scale(0.9); opacity: 0; }
  }

  @keyframes floatSnack {
    0% { transform: translateY(0); }
    100% { transform: translateY(-5px) rotate(6deg); }
  }

  @keyframes popEar {
    0% { transform: scale(0.4); opacity: 0; }
    100% { transform: scale(1); opacity: 1; }
  }

  /* Floor Shadow */
  .ground-shadow {
    width: 105px;
    height: 10px;
    background: radial-gradient(ellipse at center, rgba(61, 48, 47, 0.2) 0%, rgba(61, 48, 47, 0) 70%);
    border-radius: 50%;
    margin-top: 8px;
    transition: all 0.25s ease;
  }

  .pet-container.compact .ground-shadow {
    width: 140px;
    height: 12px;
  }

  .pet-container.full-height .ground-shadow {
    width: 180px;
    height: 14px;
    margin-top: 14px;
  }

  .pulse-shadow {
    animation: shadowPulse 1.8s ease-in-out infinite alternate;
  }

  @keyframes shadowPulse {
    0% { transform: scale(1); opacity: 0.8; }
    100% { transform: scale(0.88); opacity: 0.45; }
  }

  /* Floating Hearts / Snacks / Particles */
  .floating-heart,
  .floating-snack,
  .floating-note,
  .floating-dream {
    position: absolute;
    pointer-events: none;
    z-index: 10;
    user-select: none;
  }

  .floating-heart {
    font-size: 18px;
    animation: floatUpHeart 1.2s cubic-bezier(0.2, 0.8, 0.3, 1) forwards;
  }

  @keyframes floatUpHeart {
    0% { opacity: 0; transform: translateY(0) scale(0.5); }
    20% { opacity: 1; transform: translateY(-8px) scale(1.2); }
    100% { opacity: 0; transform: translateY(-40px) scale(0.9); }
  }

  .floating-snack {
    font-size: 22px;
    animation: floatUpSnack 1.8s cubic-bezier(0.2, 0.8, 0.3, 1) forwards;
  }

  @keyframes floatUpSnack {
    0% { opacity: 0; transform: translateY(0) scale(0.6) rotate(0deg); }
    20% { opacity: 1; transform: translateY(-10px) scale(1.2) rotate(10deg); }
    100% { opacity: 0; transform: translateY(-50px) scale(0.8) rotate(-15deg); }
  }

  .floating-note {
    font-size: 16px;
    animation: floatDanceNote 1.5s cubic-bezier(0.2, 0.8, 0.3, 1) forwards;
  }

  @keyframes floatDanceNote {
    0% { opacity: 0; transform: translateY(0) scale(0.5) rotate(0deg); }
    25% { opacity: 1; transform: translateY(-12px) scale(1.2) rotate(-10deg); }
    100% { opacity: 0; transform: translateY(-45px) scale(0.9) rotate(20deg); }
  }

  .floating-dream {
    font-size: 18px;
    animation: floatDream 2.2s cubic-bezier(0.25, 0.8, 0.25, 1) forwards;
  }

  @keyframes floatDream {
    0% { opacity: 0; transform: translateY(0) scale(0.4); }
    30% { opacity: 1; transform: translateY(-15px) scale(1.15); }
    100% { opacity: 0; transform: translateY(-55px) scale(0.85); }
  }

  /* Mini Pet Status Badge */
  .mini-badge {
    margin-top: 6px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    background: rgba(255, 255, 255, 0.85);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    border: 1px solid rgba(255, 255, 255, 0.95);
    border-radius: 999px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
    font-size: 11px;
    color: #4a3e3d;
    font-weight: 500;
  }

  .badge-dot {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: #10b981;
    transition: background 0.2s ease;
  }

  .badge-dot.dot-active {
    background: #ff7a2e;
    box-shadow: 0 0 6px rgba(255, 122, 46, 0.7);
  }

  .badge-dot.dot-speaking {
    background: #ec4899;
    box-shadow: 0 0 6px rgba(236, 72, 153, 0.7);
  }

  .badge-dot.dot-dancing {
    background: #8b5cf6;
    box-shadow: 0 0 6px rgba(139, 92, 246, 0.7);
  }

  .badge-dot.dot-palm {
    background: #3b82f6;
    box-shadow: 0 0 6px rgba(59, 130, 246, 0.7);
  }

  .badge-text {
    text-transform: capitalize;
  }

  .badge-stat {
    font-size: 10px;
    color: #8c7b79;
    margin-left: 2px;
  }
</style>
