import { writable, get } from 'svelte/store';

export type MoodType = 'happy' | 'excited' | 'sleepy' | 'hungry' | 'bored' | 'chilling';

export interface PetStats {
  hunger: number;    // 0 = starving, 100 = full
  energy: number;    // 0 = exhausted, 100 = wide awake
  affection: number; // 0 = neglected, 100 = loved
  lastFed: number;
  lastPet: number;
}

const STORAGE_KEY = 'mochi_pet_stats_v1';

function loadInitialStats(): PetStats {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (err) {
    console.warn('Failed to load pet stats from localStorage:', err);
  }
  return {
    hunger: 80,
    energy: 90,
    affection: 70,
    lastFed: Date.now(),
    lastPet: Date.now(),
  };
}

function saveStats(stats: PetStats) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch (err) {
    console.warn('Failed to save pet stats to localStorage:', err);
  }
}

function createMoodStore() {
  const currentMood = writable<MoodType>('happy');
  const petStats = writable<PetStats>(loadInitialStats());

  let decayInterval: number | null = null;
  let temporaryMoodTimer: number | null = null;

  function recalculateMoodFromStats(stats: PetStats): MoodType {
    if (stats.hunger < 25) return 'hungry';
    if (stats.energy < 25) return 'sleepy';
    if (stats.affection < 30) return 'bored';
    if (stats.affection > 75) return 'happy';
    return 'chilling';
  }

  function setTemporaryMood(tempMood: MoodType, durationMs = 6000) {
    if (temporaryMoodTimer) clearTimeout(temporaryMoodTimer);
    currentMood.set(tempMood);
    temporaryMoodTimer = window.setTimeout(() => {
      const stats = get(petStats);
      currentMood.set(recalculateMoodFromStats(stats));
      temporaryMoodTimer = null;
    }, durationMs);
  }

  return {
    subscribe: currentMood.subscribe,
    stats: {
      subscribe: petStats.subscribe,
    },
    set: (val: MoodType) => currentMood.set(val),
    setExcited: () => setTemporaryMood('excited', 5000),
    setHappy: () => setTemporaryMood('happy', 6000),
    setSleepy: () => currentMood.set('sleepy'),
    setBored: () => currentMood.set('bored'),
    setHungry: () => currentMood.set('hungry'),
    setChilling: () => currentMood.set('chilling'),

    feed: (amount = 30) => {
      petStats.update((prev) => {
        const next: PetStats = {
          ...prev,
          hunger: Math.min(100, prev.hunger + amount),
          affection: Math.min(100, prev.affection + 10),
          lastFed: Date.now(),
        };
        saveStats(next);
        return next;
      });
      setTemporaryMood('excited', 4000);
    },

    pet: () => {
      petStats.update((prev) => {
        const next: PetStats = {
          ...prev,
          affection: Math.min(100, prev.affection + 12),
          energy: Math.min(100, prev.energy + 5),
          lastPet: Date.now(),
        };
        saveStats(next);
        return next;
      });
      setTemporaryMood('excited', 4000);
    },

    addAffection: (amount = 15) => {
      petStats.update((prev) => {
        const next: PetStats = {
          ...prev,
          affection: Math.min(100, prev.affection + amount),
          lastPet: Date.now(),
        };
        saveStats(next);
        return next;
      });
    },

    startDecay: () => {
      if (decayInterval) return;
      // Decay stats every 20 seconds gently
      decayInterval = window.setInterval(() => {
        petStats.update((prev) => {
          const next: PetStats = {
            ...prev,
            hunger: Math.max(0, prev.hunger - 1),
            energy: Math.max(0, prev.energy - 0.8),
            affection: Math.max(0, prev.affection - 0.5),
          };
          saveStats(next);
          // If no temporary mood is locked in, refresh baseline mood
          if (!temporaryMoodTimer) {
            currentMood.set(recalculateMoodFromStats(next));
          }
          return next;
        });
      }, 20000);
    },

    stopDecay: () => {
      if (decayInterval) {
        clearInterval(decayInterval);
        decayInterval = null;
      }
      if (temporaryMoodTimer) {
        clearTimeout(temporaryMoodTimer);
        temporaryMoodTimer = null;
      }
    },
  };
}

export const mood = createMoodStore();
