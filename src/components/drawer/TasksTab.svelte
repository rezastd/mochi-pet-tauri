<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { tasksStore } from '../../lib/assistant';
  import { mood } from '../../lib/mood';

  const dispatch = createEventDispatcher();
  let taskInput = '';

  function handleAddTask() {
    if (!taskInput.trim()) return;
    tasksStore.addTask(taskInput);
    taskInput = '';
    mood.setHappy();
  }

  $: completedTasks = $tasksStore.filter((t) => t.completed).length;
</script>

<div class="tab-pane">
  <div class="task-summary-row">
    <span>{completedTasks} of {$tasksStore.length} completed</span>
    <div style="display: flex; gap: 6px; align-items: center;">
      <button class="briefing-pill-btn" on:click={() => dispatch('openMorningBriefing')} title="Open Morning Briefing">
        🌅 Briefing
      </button>
      {#if completedTasks > 0}
        <button class="link-btn" on:click={tasksStore.clearCompleted}>Clear completed</button>
      {/if}
    </div>
  </div>

  <div class="input-card">
    <input
      type="text"
      bind:value={taskInput}
      placeholder="Add task or say 'Add task ...'..."
      class="clean-input"
      on:keydown={(e) => e.key === 'Enter' && handleAddTask()}
    />
    <button class="btn-sm" on:click={handleAddTask}>+ Add</button>
  </div>

  <div class="items-list">
    {#if $tasksStore.length === 0}
      <div class="empty-state">All caught up! Nothing on your to-do list 🎉</div>
    {:else}
      {#each $tasksStore as task (task.id)}
        <div class="task-card" class:done={task.completed}>
          <label class="task-checkbox-label">
            <input
              type="checkbox"
              checked={task.completed}
              on:change={() => tasksStore.toggleTask(task.id)}
            />
            <span class="task-text">{task.text}</span>
          </label>
          <button class="del-btn" on:click={() => tasksStore.deleteTask(task.id)}>✕</button>
        </div>
      {/each}
    {/if}
  </div>
</div>
