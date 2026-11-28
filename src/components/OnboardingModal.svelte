<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { profileStore, sanitizeCompanionName, type AvatarType } from '../lib/profile';
  import { mood } from '../lib/mood';
  import AvatarPicker from './AvatarPicker.svelte';

  const dispatch = createEventDispatcher();

  let step = 1;
  let avatarChoice: AvatarType = $profileStore.avatar || 'mochi';
  let petNameInput = $profileStore.petName || 'Mochi';
  let userNameInput = $profileStore.userName === 'Friend' ? '' : $profileStore.userName;

  const petNameSuggestions = [
    { label: 'Mochi 🍡', name: 'Mochi' },
    { label: 'Boba 🧋', name: 'Boba' },
    { label: 'Matcha 🍵', name: 'Matcha' },
    { label: 'Koko 🐾', name: 'Koko' },
    { label: 'Yuki ❄️', name: 'Yuki' },
  ];

  function handleSelectSuggestion(name: string) {
    petNameInput = name;
  }

  function nextStep() {
    if (step === 1) {
      petNameInput = sanitizeCompanionName(petNameInput, 'Mochi');
      step = 2;
    } else if (step === 2) {
      userNameInput = sanitizeCompanionName(userNameInput, 'Friend');
      step = 3;
    } else {
      finish();
    }
  }

  function finish() {
    const cleanPet = sanitizeCompanionName(petNameInput, 'Mochi');
    const cleanUser = sanitizeCompanionName(userNameInput, 'Friend');
    petNameInput = cleanPet;
    userNameInput = cleanUser;
    profileStore.completeOnboarding(cleanPet, cleanUser, avatarChoice);
    mood.setExcited();
    mood.addAffection(25);
    dispatch('completed', { petName: cleanPet, userName: cleanUser });
  }
</script>

<div class="onboarding-overlay">
  <div class="onboarding-card">
    <!-- Dumpling Logo / Header -->
    <div class="card-badge">✨ Welcome</div>

    {#if step === 1}
      <div class="step-content">
        <h2 class="title">Choose & Name Your Companion</h2>
        <p class="subtitle">Pick a look, then give your desktop buddy a name.</p>

        <AvatarPicker bind:value={avatarChoice} />

        <div class="input-wrapper">
          <input
            type="text"
            bind:value={petNameInput}
            placeholder="Mochi"
            maxlength="20"
            class="text-input"
            on:keydown={(e) => e.key === 'Enter' && nextStep()}
          />
        </div>

        <div class="suggestions-row">
          {#each petNameSuggestions as sug}
            <button
              type="button"
              class="sug-pill"
              class:selected={petNameInput.trim().toLowerCase() === sug.name.toLowerCase()}
              on:click={() => handleSelectSuggestion(sug.name)}
            >
              {sug.label}
            </button>
          {/each}
        </div>
      </div>
    {:else if step === 2}
      <div class="step-content">
        <div class="emoji-hero">👋</div>
        <h2 class="title">What's Your Name?</h2>
        <p class="subtitle">So {petNameInput} knows what to call their favorite human!</p>

        <div class="input-wrapper">
          <input
            type="text"
            bind:value={userNameInput}
            placeholder="Your name or nickname"
            maxlength="24"
            class="text-input"
            on:keydown={(e) => e.key === 'Enter' && nextStep()}
          />
        </div>
      </div>
    {:else}
      <div class="step-content">
        <div class="emoji-hero">🎉</div>
        <h2 class="title">Nice to meet you, {userNameInput}!</h2>
        <p class="subtitle">{petNameInput} is ready to be your cozy assistant:</p>

        <div class="features-list">
          <div class="feat-item">
            <span class="feat-icon">📝</span>
            <div class="feat-text">
              <strong>Quick Notes & Ideas</strong>
              <span>Capture thoughts via voice or typing anytime.</span>
            </div>
          </div>
          <div class="feat-item">
            <span class="feat-icon">💧</span>
            <div class="feat-text">
              <strong>Drink & Stretch Reminders</strong>
              <span>Gentle prompts to keep you energized.</span>
            </div>
          </div>
          <div class="feat-item">
            <span class="feat-icon">💡</span>
            <div class="feat-text">
              <strong>Ideation & Brainstorming</strong>
              <span>A friendly creative sounding board on your desk.</span>
            </div>
          </div>
        </div>
      </div>
    {/if}

    <!-- Footer navigation -->
    <div class="footer-nav">
      <div class="dots-indicator">
        <span class="dot" class:active={step === 1}></span>
        <span class="dot" class:active={step === 2}></span>
        <span class="dot" class:active={step === 3}></span>
      </div>

      <button type="button" class="btn-primary" on:click={nextStep}>
        {step === 3 ? "Let's Go! 🍡" : 'Next →'}
      </button>
    </div>
  </div>
</div>

<style>
  .onboarding-overlay {
    position: absolute;
    inset: 0;
    z-index: 100;
    background: rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px;
    -webkit-app-region: no-drag;
  }

  .onboarding-card {
    width: 100%;
    max-width: 320px;
    background: rgba(255, 255, 255, 0.98);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 20px;
    padding: 18px 16px 14px 16px;
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.2);
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    animation: popIn 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  @keyframes popIn {
    0% { transform: scale(0.92); opacity: 0; }
    100% { transform: scale(1); opacity: 1; }
  }

  .card-badge {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #ff7a2e;
    background: #fff0e6;
    padding: 2px 10px;
    border-radius: 999px;
    margin-bottom: 8px;
  }

  .step-content {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .emoji-hero {
    font-size: 40px;
    line-height: 1;
    margin-bottom: 6px;
    filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.12));
  }

  .title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    color: #292524;
  }

  .subtitle {
    margin: 4px 0 12px 0;
    font-size: 12px;
    color: #78716c;
    line-height: 1.35;
  }

  .input-wrapper {
    width: 100%;
    margin-bottom: 10px;
  }

  .text-input {
    width: 100%;
    box-sizing: border-box;
    border: 1.5px solid #e7e5e4;
    background: #fafaf9;
    border-radius: 12px;
    padding: 8px 12px;
    font-size: 14px;
    font-weight: 600;
    color: #292524;
    text-align: center;
    outline: none;
    transition: all 0.2s ease;
  }

  .text-input:focus {
    border-color: #ff7a2e;
    background: #ffffff;
    box-shadow: 0 0 0 3px rgba(255, 122, 46, 0.15);
  }

  .suggestions-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-bottom: 10px;
  }

  .sug-pill {
    border: 1px solid #e7e5e4;
    background: #f5f5f4;
    border-radius: 999px;
    padding: 3px 8px;
    font-size: 11px;
    cursor: pointer;
    transition: all 0.15s ease;
    color: #44403c;
  }

  .sug-pill:hover,
  .sug-pill.selected {
    border-color: #ff7a2e;
    background: #fff0e6;
    color: #ea580c;
  }

  .features-list {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 12px;
    text-align: left;
  }

  .feat-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    background: #fdfaf7;
    border: 1px solid #f2ece4;
    padding: 6px 10px;
    border-radius: 12px;
  }

  .feat-icon {
    font-size: 16px;
  }

  .feat-text {
    display: flex;
    flex-direction: column;
  }

  .feat-text strong {
    font-size: 11.5px;
    color: #292524;
  }

  .feat-text span {
    font-size: 10.5px;
    color: #78716c;
  }

  .footer-nav {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 4px;
  }

  .dots-indicator {
    display: flex;
    gap: 5px;
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #e7e5e4;
    transition: all 0.2s ease;
  }

  .dot.active {
    width: 16px;
    border-radius: 999px;
    background: #ff7a2e;
  }

  .btn-primary {
    border: none;
    background: #ff7a2e;
    color: #ffffff;
    font-size: 12px;
    font-weight: 700;
    padding: 6px 16px;
    border-radius: 999px;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(255, 122, 46, 0.3);
    transition: all 0.15s ease;
  }

  .btn-primary:hover {
    background: #ea580c;
    transform: translateY(-1px);
  }
</style>
