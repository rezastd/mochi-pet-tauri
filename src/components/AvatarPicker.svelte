<script lang="ts">
  /** Character picker: Cute 2D pets, 2.5D anime girl, photoreal human, Mina 3D, or Qiqi 3D companion. */
  import { createEventDispatcher } from 'svelte';
  import { profileStore, type AvatarType } from '../lib/profile';

  export let value: AvatarType = $profileStore.avatar || 'mochi';

  const dispatch = createEventDispatcher<{ change: AvatarType }>();

  let fileInput: HTMLInputElement;

  $: options = [
    { id: 'mochi' as AvatarType, label: 'Mochi', desc: 'Squishy dumpling buddy' },
    { id: 'cat' as AvatarType, label: 'Kiki Neko', desc: 'Fluffy playful kitty' },
    { id: 'shiba' as AvatarType, label: 'Mame Shiba', desc: 'Joyful loyal puppy' },
    { id: 'bunny' as AvatarType, label: 'Usagi Bunny', desc: 'Sweet hopping bunny' },
    { id: 'penguin' as AvatarType, label: 'Pip Penguin', desc: 'Chubby waddling buddy' },
    { id: 'dino' as AvatarType, label: 'Yuki Dino', desc: 'Tiny pastel dinosaur' },
    { id: 'anime' as AvatarType, label: 'Anime Girl', desc: '2.5D anime companion' },
    { id: 'realistic' as AvatarType, label: 'Real Human', desc: 'Photoreal video companion' },
    { id: 'vrm' as AvatarType, label: 'Mina 3D', desc: 'Full 3D, turns & follows' },
    { id: 'qiqi' as AvatarType, label: 'Qiqi 3D', desc: 'Adorable 3D companion' },
    ...($profileStore.customVrmUrl
      ? [
          {
            id: 'custom_vrm' as AvatarType,
            label: $profileStore.customVrmName || 'Custom 3D',
            desc: 'Custom loaded .vrm model',
          },
        ]
      : []),
  ];

  $: if ($profileStore.avatar && $profileStore.avatar !== value) {
    value = $profileStore.avatar;
  }

  function choose(id: AvatarType) {
    value = id;
    profileStore.updateProfile({ avatar: id });
    dispatch('change', id);
  }

  function removeCustomModel() {
    profileStore.removeCustomAvatar();
    value = 'vrm';
    dispatch('change', 'vrm');
  }

  function hideBrokenThumb(e: Event) {
    const img = e.currentTarget as HTMLImageElement | null;
    if (img) img.style.display = 'none';
  }

  function handleFileSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    const blobUrl = URL.createObjectURL(file);
    const customName = file.name.replace(/\.vrm$/i, '');

    profileStore.updateProfile({
      avatar: 'custom_vrm',
      customVrmUrl: blobUrl,
      customVrmName: customName,
    });
    value = 'custom_vrm';
    dispatch('change', 'custom_vrm');
    input.value = '';
  }
</script>

<div class="avatar-picker" role="radiogroup" aria-label="Choose companion character">
  {#each options as opt (opt.id)}
    <button
      type="button"
      class="avatar-card"
      class:selected={value === opt.id}
      role="radio"
      aria-checked={value === opt.id}
      on:click={() => choose(opt.id)}
      on:keydown={(e) => (e.key === 'Enter' || e.key === ' ') && choose(opt.id)}
    >
      <div class="thumb-wrap">
        <div class="thumb">
          {#if opt.id === 'anime'}
            <img src="/avatars/anime/idle.png" alt="Anime girl" draggable="false" />
          {:else if opt.id === 'realistic'}
            <div class="real-thumb-wrap">
              <span class="custom-vrm-thumb" aria-hidden="true">🧑</span>
              <img
                src="/avatars/real/thumbnail.png"
                alt="Real human"
                draggable="false"
                class="vrm-thumb real-thumb-img"
                on:error={hideBrokenThumb}
              />
            </div>
          {:else if opt.id === 'vrm'}
            <img src="/avatars/vrm/thumbnail.jpg" alt="3D companion" draggable="false" class="vrm-thumb" />
          {:else if opt.id === 'qiqi'}
            <img src="/avatars/qiqi/thumbnail.png" alt="Qiqi 3D" draggable="false" class="vrm-thumb qiqi-thumb" />
          {:else if opt.id === 'custom_vrm'}
            <div class="custom-vrm-thumb">✨</div>
          {:else if opt.id === 'cat'}
            <!-- Cat Thumbnail SVG -->
            <svg viewBox="0 0 160 140" xmlns="http://www.w3.org/2000/svg">
              <path d="M 42,48 L 24,15 C 40,20 54,28 60,38 Z" fill="#fff8f2" stroke="#ebd0bc" stroke-width="2.5" />
              <path d="M 40,44 L 28,21 C 39,24 49,29 53,37 Z" fill="#ffb4c2" />
              <path d="M 118,48 L 136,15 C 120,20 106,28 100,38 Z" fill="#fff8f2" stroke="#ebd0bc" stroke-width="2.5" />
              <path d="M 120,44 L 132,21 C 121,24 111,29 107,37 Z" fill="#ffb4c2" />
              <path d="M 32,85 C 22,46 54,26 80,26 C 106,26 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z" fill="#fff9f4" stroke="#ebd0bc" stroke-width="2.5" />
              <ellipse cx="46" cy="85" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />
              <ellipse cx="114" cy="85" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />
              <circle cx="58" cy="72" r="4.5" fill="#3d302f" />
              <circle cx="102" cy="72" r="4.5" fill="#3d302f" />
              <polygon points="77,78 83,78 80,82" fill="#ff8ba7" />
              <path d="M 75,83 Q 77.5,86 80,83 Q 82.5,86 85,83" fill="none" stroke="#3d302f" stroke-width="2" stroke-linecap="round" />
            </svg>
          {:else if opt.id === 'shiba'}
            <!-- Shiba Thumbnail SVG -->
            <svg viewBox="0 0 160 140" xmlns="http://www.w3.org/2000/svg">
              <path d="M 40,46 L 22,18 C 38,22 52,30 58,40 Z" fill="#e77c38" />
              <path d="M 120,46 L 138,18 C 122,22 108,30 102,40 Z" fill="#e77c38" />
              <path d="M 32,85 C 22,46 54,26 80,26 C 106,26 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z" fill="#e77c38" />
              <path d="M 42,86 C 42,66 60,60 80,60 C 100,60 118,66 118,86 C 114,115 100,124 80,124 C 60,124 46,115 42,86 Z" fill="#fff8f0" />
              <ellipse cx="58" cy="62" rx="4" ry="2.5" fill="#ffffff" />
              <ellipse cx="102" cy="62" rx="4" ry="2.5" fill="#ffffff" />
              <circle cx="58" cy="72" r="4.5" fill="#3d302f" />
              <circle cx="102" cy="72" r="4.5" fill="#3d302f" />
              <ellipse cx="80" cy="79" rx="4" ry="3" fill="#2d201c" />
              <polygon points="66,114 94,114 80,126" fill="#10b981" />
            </svg>
          {:else if opt.id === 'bunny'}
            <!-- Bunny Thumbnail SVG -->
            <svg viewBox="0 0 160 140" xmlns="http://www.w3.org/2000/svg">
              <path d="M 52,38 C 36,-6 62,-10 64,32 Z" fill="#ffffff" stroke="#fbcfe8" stroke-width="2.5" />
              <path d="M 52,34 C 42,4 58,2 60,30 Z" fill="#f472b6" opacity="0.6" />
              <path d="M 108,38 C 124,-6 98,-10 96,32 Z" fill="#ffffff" stroke="#fbcfe8" stroke-width="2.5" />
              <path d="M 108,34 C 118,4 102,2 100,30 Z" fill="#f472b6" opacity="0.6" />
              <path d="M 34,85 C 24,46 54,26 80,26 C 106,26 136,46 126,85 C 122,116 104,126 80,126 C 56,126 38,116 34,85 Z" fill="#ffffff" stroke="#fbcfe8" stroke-width="2.5" />
              <ellipse cx="46" cy="84" rx="8" ry="5.5" fill="#f472b6" opacity="0.55" />
              <ellipse cx="114" cy="84" rx="8" ry="5.5" fill="#f472b6" opacity="0.55" />
              <circle cx="58" cy="72" r="4.5" fill="#3d302f" />
              <circle cx="102" cy="72" r="4.5" fill="#3d302f" />
              <polygon points="77,77 83,77 80,81" fill="#ec4899" />
              <path d="M 76,82 Q 78,85 80,82 Q 82,85 84,82" fill="none" stroke="#3d302f" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          {:else if opt.id === 'penguin'}
            <!-- Penguin Thumbnail SVG -->
            <svg viewBox="0 0 160 140" xmlns="http://www.w3.org/2000/svg">
              <path d="M 32,85 C 22,46 54,24 80,24 C 106,24 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z" fill="#1e293b" />
              <path d="M 46,84 C 44,56 60,44 80,44 C 100,44 116,56 114,84 C 112,112 100,122 80,122 C 60,122 48,112 46,84 Z" fill="#ffffff" />
              <ellipse cx="44" cy="58" rx="6" ry="8" fill="#fde047" />
              <ellipse cx="116" cy="58" rx="6" ry="8" fill="#fde047" />
              <circle cx="60" cy="72" r="4.5" fill="#0f172a" />
              <circle cx="100" cy="72" r="4.5" fill="#0f172a" />
              <polygon points="73,76 87,76 80,85" fill="#f97316" />
              <ellipse cx="64" cy="126" rx="8" ry="4" fill="#f97316" />
              <ellipse cx="96" cy="126" rx="8" ry="4" fill="#f97316" />
            </svg>
          {:else if opt.id === 'dino'}
            <!-- Dino Thumbnail SVG -->
            <svg viewBox="0 0 160 140" xmlns="http://www.w3.org/2000/svg">
              <path d="M 46,30 Q 36,16 52,24 Z" fill="#f472b6" />
              <path d="M 64,22 Q 62,6 74,18 Z" fill="#f472b6" />
              <path d="M 86,20 Q 94,6 98,22 Z" fill="#f472b6" />
              <path d="M 106,26 Q 118,16 114,32 Z" fill="#f472b6" />
              <path d="M 32,85 C 22,46 54,26 80,26 C 106,26 138,46 128,85 C 123,116 105,126 80,126 C 55,126 37,116 32,85 Z" fill="#86efac" stroke="#22c55e" stroke-width="2" />
              <path d="M 52,86 C 52,66 64,58 80,58 C 96,58 108,66 108,86 C 106,112 96,122 80,122 C 64,122 54,112 52,86 Z" fill="#fef08a" />
              <circle cx="58" cy="72" r="4.5" fill="#14532d" />
              <circle cx="102" cy="72" r="4.5" fill="#14532d" />
              <path d="M 75,82 Q 77.5,85 80,82 Q 82.5,85 85,82" fill="none" stroke="#14532d" stroke-width="2" stroke-linecap="round" />
            </svg>
          {:else}
            <!-- Mochi Dumpling -->
            <svg viewBox="0 0 160 140" xmlns="http://www.w3.org/2000/svg">
              <path d="M 30,85 C 20,45 55,20 80,20 C 105,20 140,45 130,85 C 125,115 105,125 80,125 C 55,125 35,115 30,85 Z" fill="#fff5ed" stroke="#f0d5c0" stroke-width="3" />
              <ellipse cx="46" cy="84" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />
              <ellipse cx="114" cy="84" rx="8" ry="5.5" fill="#ffb4a2" opacity="0.75" />
              <path d="M 52,73 Q 58,66 64,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
              <path d="M 96,73 Q 102,66 108,73" fill="none" stroke="#3d302f" stroke-width="3.2" stroke-linecap="round" />
              <path d="M 75,81 Q 77.5,84 80,81 Q 82.5,84 85,81" fill="none" stroke="#3d302f" stroke-width="2" stroke-linecap="round" />
            </svg>
          {/if}
        </div>
        {#if opt.id === 'vrm' || opt.id === 'qiqi' || opt.id === 'custom_vrm'}
          <span class="badge-3d">3D</span>
        {:else if opt.id === 'realistic'}
          <span class="badge-3d">REAL</span>
        {:else if opt.id !== 'mochi' && opt.id !== 'anime'}
          <span class="badge-pet">PET</span>
        {/if}
      </div>
      {#if opt.id === 'custom_vrm'}
        <button
          type="button"
          class="remove-custom-btn"
          title="Remove custom model"
          aria-label="Remove custom model"
          on:click|stopPropagation|preventDefault={removeCustomModel}
        >✕</button>
      {/if}
      <span class="label">{opt.label}</span>
      <span class="desc">{opt.desc}</span>
    </button>
  {/each}
</div>

<div class="custom-upload-box">
  <input
    type="file"
    accept=".vrm"
    bind:this={fileInput}
    on:change={handleFileSelected}
    style="display: none;"
  />
  <button
    type="button"
    class="upload-btn"
    on:click={() => fileInput?.click()}
  >
    📁 Load Custom .VRM Model
  </button>
  <span class="upload-tip">or drag & drop any .vrm file onto companion!</span>
</div>

<style>
  .avatar-picker {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
    width: 100%;
    max-height: 290px;
    overflow-y: auto;
    padding: 2px 4px 4px 2px;
    -webkit-app-region: no-drag;
    scrollbar-width: thin;
    scrollbar-color: rgba(0, 0, 0, 0.15) transparent;
  }

  .avatar-picker::-webkit-scrollbar {
    width: 4px;
  }

  .avatar-picker::-webkit-scrollbar-thumb {
    background: rgba(0, 0, 0, 0.15);
    border-radius: 4px;
  }

  .avatar-card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 9px 4px 8px;
    border-radius: 14px;
    border: 2px solid rgba(0, 0, 0, 0.08);
    background: rgba(255, 255, 255, 0.85);
    cursor: pointer;
    transition: all 0.18s ease;
    font-family: inherit;
    text-align: center;
    -webkit-app-region: no-drag;
  }

  .remove-custom-btn {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: rgba(239, 68, 68, 0.9);
    color: #fff;
    border: none;
    font-size: 11px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: transform 0.15s ease, background 0.15s ease;
    z-index: 5;
    padding: 0;
    line-height: 1;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.2);
  }

  .remove-custom-btn:hover {
    background: rgb(220, 38, 38);
    transform: scale(1.15);
  }

  .avatar-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 6px 14px rgba(0, 0, 0, 0.08);
  }

  .avatar-card.selected {
    border-color: #ff7aa8;
    background: #fff4f8;
    box-shadow: 0 6px 16px rgba(255, 122, 168, 0.25);
  }

  .thumb-wrap {
    position: relative;
    display: inline-flex;
  }

  .thumb {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    overflow: hidden;
    background: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px solid #ffe1ec;
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 6%;
    transform: scale(2.2);
    transform-origin: 50% 12%;
  }

  .thumb img.vrm-thumb {
    object-position: 50% 10%;
    transform: scale(1.65);
    transform-origin: 50% 22%;
  }

  .thumb img.qiqi-thumb {
    object-position: 50% 12%;
    transform: scale(1.4);
    transform-origin: 50% 20%;
  }

  .badge-3d {
    position: absolute;
    bottom: 2px;
    right: 2px;
    font-size: 8.5px;
    font-weight: 800;
    letter-spacing: 0.3px;
    color: #fff;
    background: linear-gradient(135deg, #ff7aa8, #8b5cf6);
    padding: 1px 4px;
    border-radius: 999px;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
    line-height: 1.2;
  }

  .badge-pet {
    position: absolute;
    bottom: 2px;
    right: 2px;
    font-size: 7.5px;
    font-weight: 800;
    letter-spacing: 0.3px;
    color: #fff;
    background: linear-gradient(135deg, #10b981, #06b6d4);
    padding: 1px 4px;
    border-radius: 999px;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
    line-height: 1.2;
  }

  .thumb svg {
    width: 90%;
    height: 90%;
  }

  .custom-vrm-thumb {
    font-size: 26px;
  }

  .real-thumb-wrap {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .thumb img.real-thumb-img {
    position: absolute;
    inset: 0;
    object-position: 50% 18%;
    transform: scale(1.22);
    transform-origin: 50% 25%;
  }

  .label {
    font-size: 12px;
    font-weight: 700;
    color: #333;
    margin-top: 2px;
  }

  .desc {
    font-size: 9.5px;
    color: #777;
    line-height: 1.2;
    padding: 0 4px;
  }

  .custom-upload-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 8px;
    border-top: 1px dashed rgba(0, 0, 0, 0.1);
    -webkit-app-region: no-drag;
  }

  .upload-btn {
    background: rgba(255, 255, 255, 0.9);
    border: 1px solid rgba(0, 0, 0, 0.15);
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 11px;
    font-weight: 600;
    color: #444;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .upload-btn:hover {
    background: #ff7aa8;
    color: #fff;
    border-color: #ff7aa8;
  }

  .upload-tip {
    font-size: 9px;
    color: #999;
  }
</style>
