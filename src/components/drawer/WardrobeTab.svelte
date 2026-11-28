<script lang="ts">
  import AvatarPicker from '../AvatarPicker.svelte';
  import { gamificationStore, COSMETICS_CATALOG } from '../../lib/gamification';
</script>

<div class="tab-pane wardrobe-pane">
  <div class="level-card">
    <div class="level-card-top">
      <div class="level-title-group">
        <span class="level-pill">LVL {$gamificationStore.level}</span>
        <span class="level-title-text">{$gamificationStore.levelTitle}</span>
      </div>
      <div class="coins-badge" title="Mochi Coins earned by completing tasks & focus">
        <span class="coin-icon">🪙</span>
        <span class="coin-count">{$gamificationStore.coins}</span>
      </div>
    </div>

    <div class="exp-bar-wrapper">
      <div
        class="exp-bar-fill"
        style="width: {Math.min(100, Math.round(($gamificationStore.currentLevelExp / Math.max(1, $gamificationStore.nextLevelExp)) * 100))}%"
      ></div>
    </div>
    <div class="exp-labels">
      <span>EXP</span>
      <span>{$gamificationStore.currentLevelExp} / {$gamificationStore.nextLevelExp}</span>
    </div>

    <div class="streak-row">
      <span>🔥 <strong>{$gamificationStore.streakDays} Day</strong> Streak!</span>
      {#if $gamificationStore.recentGain}
        <span class="recent-gain">+{$gamificationStore.recentGain.amount} EXP ({$gamificationStore.recentGain.reason})</span>
      {/if}
    </div>
  </div>

  <div class="accessories-section-header" style="margin-top: 6px;">
    <span class="section-title">🎭 Companion Character</span>
    <span class="section-subtitle">Choose your companion: 3D VRM models, Anime Girl, or Mochi!</span>
  </div>
  <div style="margin-bottom: 12px;">
    <AvatarPicker />
  </div>

  <div class="accessories-section-header">
    <span class="section-title">✨ 3D Companion Accessories</span>
    <span class="section-subtitle">Real-time attachments for Mina 3D & Qiqi 3D</span>
  </div>

  <div class="accessories-grid">
    {#each COSMETICS_CATALOG as item (item.id)}
      {@const isUnlocked = $gamificationStore.unlockedCosmetics.includes(item.id)}
      {@const isEquipped = $gamificationStore.equippedCosmetics.includes(item.id)}
      <div class="accessory-card" class:equipped={isEquipped} class:locked={!isUnlocked}>
        <div class="accessory-icon-wrap">
          <span class="accessory-icon">{item.icon}</span>
          {#if isEquipped}
            <span class="equipped-tag">ON</span>
          {/if}
        </div>

        <div class="accessory-info">
          <div class="accessory-name-row">
            <span class="accessory-name">{item.name}</span>
            {#if !isUnlocked}
              <span class="accessory-price">🪙 {item.cost}</span>
            {/if}
          </div>
          <p class="accessory-desc">{item.description}</p>
        </div>

        <div class="accessory-action">
          {#if isUnlocked}
            <button
              type="button"
              class="cosmetic-btn"
              class:equipped-btn={isEquipped}
              on:click={() => gamificationStore.toggleEquipCosmetic(item.id)}
            >
              {isEquipped ? '✓ Worn' : 'Equip'}
            </button>
          {:else}
            <button
              type="button"
              class="cosmetic-btn unlock-btn"
              disabled={$gamificationStore.coins < item.cost}
              on:click={() => gamificationStore.buyCosmetic(item.id)}
            >
              {$gamificationStore.coins >= item.cost ? 'Unlock' : 'Need Coins'}
            </button>
          {/if}
        </div>
      </div>
    {/each}
  </div>
</div>
