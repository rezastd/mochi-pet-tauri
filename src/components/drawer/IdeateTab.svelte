<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { notesStore } from '../../lib/assistant';
  import { profileStore } from '../../lib/profile';
  import { mood } from '../../lib/mood';
  import { speakText } from '../../lib/audio';
  import { queryLMStudioBackend, safeUserName } from '../../lib/lmStudio';

  const dispatch = createEventDispatcher();

  let ideationInput = '';
  let brainstormResult = '';
  let isGeneratingIdea = false;

  const brainstormPrompts = [
    'How can we make this experience 10x more delightful?',
    'What if this was zero-UI or voice-first?',
    'Can we turn this chore into a fun mini-game?',
    'What would a calm, cozy version of this look like?',
    'How would a Tamagotchi handle this problem?',
  ];

  async function handleGenerateIdea(customPrompt?: string) {
    if (isGeneratingIdea) return;
    const topic = (customPrompt || ideationInput).trim() || 'a creative desktop pet feature';
    isGeneratingIdea = true;
    brainstormResult = `Brainstorming with ${$profileStore.petName}... 💡`;
    mood.setExcited();

    const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
    const sysPrompt = `Your name is ${$profileStore.petName}, a cute, creative personal companion for ${targetUser}. Give 2 brief, delightfully clever, actionable ideas for ${targetUser}'s prompt. Keep it concise, inspiring, and lovable!`;

    const res = await queryLMStudioBackend(
      `Brainstorm creative ideas for: ${topic}`,
      $profileStore.petName,
      targetUser,
      sysPrompt,
      120
    );

    if (res.ok && res.text) {
      brainstormResult = res.text;
      speakText(`Here's an idea brainstormed for you!`);
      isGeneratingIdea = false;
      return;
    }

    const sparks = [
      `How about a micro-habit tracker that rewards you with dumpling stickers?`,
      `What if "${topic}" had an ambient audio mode with rain & lo-fi chimes?`,
      `Could we simplify "${topic}" to just one physical button or voice shortcut?`,
      `Imagine if "${topic}" synchronized with your calendar to protect your focus blocks!`,
      `What if you collaborated with a friend or pet buddy on "${topic}"?`,
    ];
    brainstormResult = sparks[Math.floor(Math.random() * sparks.length)];
    isGeneratingIdea = false;
  }

  function saveBrainstormAsIdea() {
    if (!brainstormResult) return;
    notesStore.addNote(brainstormResult, 'idea');
    brainstormResult = '';
    mood.setExcited();
    dispatch('savedToIdeas');
  }
</script>

<div class="tab-pane">
  <div class="ideate-hero">
    <div class="ideate-icon">💡</div>
    <p class="ideate-desc">Brainstorm creative sparks with {$profileStore.petName}!</p>
  </div>

  <div class="input-card">
    <input
      type="text"
      bind:value={ideationInput}
      placeholder="Topic (e.g. coffee shop app, portfolio)..."
      class="clean-input"
      on:keydown={(e) => e.key === 'Enter' && handleGenerateIdea()}
    />
    <button class="btn-sm" on:click={() => handleGenerateIdea()}>Spark ✨</button>
  </div>

  {#if brainstormResult}
    <div class="spark-result-card">
      <div class="spark-label">✨ {$profileStore.petName}'s Spark:</div>
      <p class="spark-text">{brainstormResult}</p>
      <div class="spark-actions">
        <button class="btn-sm primary" on:click={saveBrainstormAsIdea}>Save to Ideas 💡</button>
        <button class="btn-sm" on:click={() => handleGenerateIdea()}>Another Spark 🔄</button>
      </div>
    </div>
  {:else}
    <div class="prompt-chips">
      <span class="chip-label">Try asking:</span>
      {#each brainstormPrompts as prompt}
        <button class="prompt-chip" on:click={() => { ideationInput = prompt; handleGenerateIdea(); }}>
          {prompt}
        </button>
      {/each}
    </div>
  {/if}
</div>
