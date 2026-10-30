<script lang="ts">
  /** Character picker: Mochi dumpling, 2.5D anime girl, Mina 3D, or Qiqi 3D companion. */
  import { createEventDispatcher } from 'svelte';
  import { profileStore, type AvatarType } from '../lib/profile';

  export let value: AvatarType = $profileStore.avatar || 'mochi';

  const dispatch = createEventDispatcher<{ change: AvatarType }>();

  const OPTIONS: Array<{ id: AvatarType; label: string; desc: string }> = [
    { id: 'mochi', label: 'Mochi', desc: 'Squishy dumpling buddy' },
    { id: 'anime', label: 'Anime Girl', desc: '2.5D anime companion' },
    { id: 'vrm', label: 'Mina 3D', desc: 'Full 3D, turns & follows' },
    { id: 'qiqi', label: 'Qiqi 3D', desc: 'Adorable 3D companion' },
  ];

  $: if ($profileStore.avatar && $profileStore.avatar !== value) {
    value = $profileStore.avatar;
  }

  function choose(id: AvatarType) {
    value = id;
    profileStore.updateProfile({ avatar: id });
    dispatch('change', id);
  }
</script>

<div class="avatar-picker" role="radiogroup" aria-label="Choose companion character">
  {#each OPTIONS as opt (opt.id)}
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
          {:else if opt.id === 'vrm'}
            <img src="/avatars/vrm/thumbnail.jpg" alt="3D companion" draggable="false" class="vrm-thumb" />
          {:else if opt.id === 'qiqi'}
            <img src="/avatars/qiqi/thumbnail.png" alt="Qiqi 3D" draggable="false" class="vrm-thumb qiqi-thumb" />
          {:else}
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
        {#if opt.id === 'vrm' || opt.id === 'qiqi'}
          <span class="badge-3d">3D</span>
        {/if}
      </div>
      <span class="label">{opt.label}</span>
      <span class="desc">{opt.desc}</span>
    </button>
  {/each}
</div>

<style>
  .avatar-picker {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
    width: 100%;
    -webkit-app-region: no-drag;
  }

  .avatar-card {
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

  .thumb svg {
    width: 90%;
    height: 90%;
  }

  .label {
    font-size: 12px;
    font-weight: 700;
    color: #3d302f;
  }

  .desc {
    font-size: 9.5px;
    line-height: 1.2;
    color: #8a7d78;
  }
</style>
