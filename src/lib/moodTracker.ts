import { writable, get } from 'svelte/store';
import { profileStore } from './profile';
import { mood } from './mood';
import { gamificationStore } from './gamification';

export type UserMoodRating = 'great' | 'calm' | 'tired' | 'stressed' | 'overwhelmed';

export interface UserMoodEntry {
  id: string;
  rating: UserMoodRating;
  emoji: string;
  label: string;
  note: string;
  timestamp: number;
  dateStr: string;
}

export const MOOD_CONFIG: Record<
  UserMoodRating,
  { emoji: string; label: string; color: string; empatheticResponse: string }
> = {
  great: {
    emoji: '🌟',
    label: 'Great',
    color: '#f59e0b',
    empatheticResponse: 'Awesome to hear you had such a high-energy, productive day! Keep that momentum going! ✨',
  },
  calm: {
    emoji: '🍵',
    label: 'Calm',
    color: '#10b981',
    empatheticResponse: 'A peaceful, steady day is such a blessing. Time to relax and enjoy your evening! 🌿',
  },
  tired: {
    emoji: '😴',
    label: 'Tired',
    color: '#6366f1',
    empatheticResponse: 'You worked so hard today! Please close your laptop, get cozy, and get a wonderful night of sleep. 💤',
  },
  stressed: {
    emoji: '😤',
    label: 'Stressed',
    color: '#f97316',
    empatheticResponse: "I know it felt overwhelming today, but you got through it. Let's leave work behind and take a deep breath. 🌸",
  },
  overwhelmed: {
    emoji: '🥺',
    label: 'Overwhelmed',
    color: '#ec4899',
    empatheticResponse: "I'm right here with you. Step away from the screen, grab a warm drink, and be gentle with yourself tonight. ❤️",
  },
};

const STORAGE_KEY = 'mochi_user_mood_journal_v1';

function loadMoodJournal(): UserMoodEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn('Failed loading mood journal:', e);
  }
  return [];
}

function saveMoodJournal(entries: UserMoodEntry[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (e) {
    console.warn('Failed saving mood journal:', e);
  }
}

function createMoodTrackerStore() {
  const { subscribe, update } = writable<UserMoodEntry[]>(loadMoodJournal());

  return {
    subscribe,
    logMood: (rating: UserMoodRating, note = ''): UserMoodEntry => {
      const now = new Date();
      const cfg = MOOD_CONFIG[rating] || MOOD_CONFIG.calm;
      const entry: UserMoodEntry = {
        id: 'mood_' + Date.now(),
        rating,
        emoji: cfg.emoji,
        label: cfg.label,
        note: note.trim(),
        timestamp: Date.now(),
        dateStr: now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
      };

      update((prev) => {
        const next = [entry, ...prev];
        saveMoodJournal(next);
        return next;
      });

      mood.addAffection(20);
      mood.setExcited();
      gamificationStore.awardExpAndCoins(30, 8, 'Mood reflection');
      return entry;
    },
    getTodayEntry: (): UserMoodEntry | undefined => {
      const entries = get({ subscribe });
      const todayStr = new Date().toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      return entries.find((e) => e.dateStr === todayStr);
    },
    deleteEntry: (id: string) => {
      update((prev) => {
        const next = prev.filter((e) => e.id !== id);
        saveMoodJournal(next);
        return next;
      });
    },
  };
}

export const moodTrackerStore = createMoodTrackerStore();
