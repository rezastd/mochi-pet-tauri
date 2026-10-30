import { writable, get } from 'svelte/store';
import { profileStore } from './profile';
import { mood } from './mood';
import { speakText } from './audio';

export interface CosmeticItem {
  id: string;
  name: string;
  description: string;
  icon: string;
  bone: 'head' | 'rightHand' | 'chest';
  cost: number;
}

export const COSMETICS_CATALOG: CosmeticItem[] = [
  {
    id: 'glasses',
    name: 'Study Glasses',
    description: 'Chic rounded frames for deep focus sessions.',
    icon: '👓',
    bone: 'head',
    cost: 0, // Free starter
  },
  {
    id: 'catEars',
    name: 'Neko Cat Ears',
    description: 'Adorable pastel cat ears with soft inner fluff.',
    icon: '🐱',
    bone: 'head',
    cost: 25,
  },
  {
    id: 'crown',
    name: 'Mini Gold Crown',
    description: 'A tiny floating golden crown fit for royalty.',
    icon: '👑',
    bone: 'head',
    cost: 50,
  },
  {
    id: 'coffeeMug',
    name: 'Warm Coffee Mug',
    description: 'A cozy ceramic mug with warm morning steam.',
    icon: '☕',
    bone: 'rightHand',
    cost: 35,
  },
  {
    id: 'headphones',
    name: 'DJ Headphones',
    description: 'Sleek silver over-ear headphones for study beats.',
    icon: '🎧',
    bone: 'head',
    cost: 40,
  },
  {
    id: 'sakuraPin',
    name: 'Sakura Hairpin',
    description: 'A blooming pink cherry blossom hair ornament.',
    icon: '🌸',
    bone: 'head',
    cost: 20,
  },
];

const LEVEL_TIERS: Array<{ minExp: number; title: string }> = [
  { minExp: 0, title: '🌱 Novice Sprout' },
  { minExp: 80, title: '🍡 Cheerful Mochi' },
  { minExp: 200, title: '📚 Diligent Scholar' },
  { minExp: 400, title: '⚡ Flow State Master' },
  { minExp: 700, title: '🌸 Zen Companion' },
  { minExp: 1100, title: '👑 Productivity Legend' },
  { minExp: 1600, title: '🌟 Cosmic Luminary' },
];

export interface GamificationState {
  exp: number;
  level: number;
  levelTitle: string;
  currentLevelExp: number;
  nextLevelExp: number;
  coins: number;
  streakDays: number;
  lastActiveDate: string;
  unlockedCosmetics: string[];
  equippedCosmetics: string[];
  recentGain: { amount: number; reason: string; coins?: number; timestamp: number } | null;
}

const STORAGE_KEY = 'mochi_gamification_v1';

function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeLevelInfo(exp: number): {
  level: number;
  levelTitle: string;
  currentLevelExp: number;
  nextLevelExp: number;
} {
  let tierIdx = 0;
  for (let i = 0; i < LEVEL_TIERS.length; i++) {
    if (exp >= LEVEL_TIERS[i].minExp) {
      tierIdx = i;
    } else {
      break;
    }
  }

  const level = tierIdx + 1;
  const levelTitle = LEVEL_TIERS[tierIdx].title;
  const baseExp = LEVEL_TIERS[tierIdx].minExp;
  const nextExp = tierIdx < LEVEL_TIERS.length - 1 ? LEVEL_TIERS[tierIdx + 1].minExp : baseExp + 500;

  return {
    level,
    levelTitle,
    currentLevelExp: exp - baseExp,
    nextLevelExp: nextExp - baseExp,
  };
}

function loadInitialState(): GamificationState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      const levelInfo = computeLevelInfo(data.exp || 0);
      return {
        exp: data.exp || 0,
        level: levelInfo.level,
        levelTitle: levelInfo.levelTitle,
        currentLevelExp: levelInfo.currentLevelExp,
        nextLevelExp: levelInfo.nextLevelExp,
        coins: data.coins !== undefined ? data.coins : 20, // 20 bonus welcome coins!
        streakDays: data.streakDays || 1,
        lastActiveDate: data.lastActiveDate || getTodayStr(),
        unlockedCosmetics: data.unlockedCosmetics || ['glasses'],
        equippedCosmetics: data.equippedCosmetics || [],
        recentGain: null,
      };
    }
  } catch (err) {
    console.warn('Failed loading gamification state:', err);
  }

  const levelInfo = computeLevelInfo(0);
  return {
    exp: 0,
    level: levelInfo.level,
    levelTitle: levelInfo.levelTitle,
    currentLevelExp: levelInfo.currentLevelExp,
    nextLevelExp: levelInfo.nextLevelExp,
    coins: 20, // 20 starter coins
    streakDays: 1,
    lastActiveDate: getTodayStr(),
    unlockedCosmetics: ['glasses'],
    equippedCosmetics: [],
    recentGain: null,
  };
}

function createGamificationStore() {
  const { subscribe, set, update } = writable<GamificationState>(loadInitialState());

  function persist(state: GamificationState) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('Failed saving gamification state:', err);
    }
  }

  return {
    subscribe,

    awardExpAndCoins: (expGain: number, coinGain: number, reason: string) => {
      let didLevelUp = false;
      let newLevel = 1;
      let newTitle = '';

      update((state) => {
        const prevLevel = state.level;
        const nextExp = state.exp + expGain;
        const nextCoins = state.coins + coinGain;
        const levelInfo = computeLevelInfo(nextExp);

        if (levelInfo.level > prevLevel) {
          didLevelUp = true;
          newLevel = levelInfo.level;
          newTitle = levelInfo.levelTitle;
        }

        // Daily streak calculation
        const today = getTodayStr();
        let nextStreak = state.streakDays;
        if (state.lastActiveDate !== today) {
          const lastDate = new Date(state.lastActiveDate).getTime();
          const todayDate = new Date(today).getTime();
          const diffDays = Math.round((todayDate - lastDate) / (1000 * 60 * 60 * 24));
          if (diffDays === 1) {
            nextStreak += 1;
          } else if (diffDays > 1) {
            nextStreak = 1;
          }
        }

        const nextState: GamificationState = {
          ...state,
          exp: nextExp,
          coins: nextCoins,
          level: levelInfo.level,
          levelTitle: levelInfo.levelTitle,
          currentLevelExp: levelInfo.currentLevelExp,
          nextLevelExp: levelInfo.nextLevelExp,
          streakDays: nextStreak,
          lastActiveDate: today,
          recentGain: {
            amount: expGain,
            coins: coinGain,
            reason,
            timestamp: Date.now(),
          },
        };

        persist(nextState);
        return nextState;
      });

      if (didLevelUp) {
        mood.addAffection(30);
        mood.setExcited();
        const profile = profileStore.getSnapshot();
        const cheers = `Woohoo! Level Up! 🎉 ${profile.userName} and ${profile.petName} reached Level ${newLevel}: ${newTitle}!`;
        speakText(cheers);
      }
    },

    buyCosmetic: (id: string): boolean => {
      const item = COSMETICS_CATALOG.find((c) => c.id === id);
      if (!item) return false;

      let success = false;
      update((state) => {
        if (state.unlockedCosmetics.includes(id)) return state;
        if (state.coins < item.cost) return state;

        success = true;
        const nextState: GamificationState = {
          ...state,
          coins: state.coins - item.cost,
          unlockedCosmetics: [...state.unlockedCosmetics, id],
          equippedCosmetics: [...state.equippedCosmetics, id], // auto-equip upon purchase!
        };
        persist(nextState);
        return nextState;
      });

      if (success) {
        mood.addAffection(15);
        mood.setExcited();
      }
      return success;
    },

    toggleEquipCosmetic: (id: string) => {
      update((state) => {
        if (!state.unlockedCosmetics.includes(id)) return state;

        const isEquipped = state.equippedCosmetics.includes(id);
        const nextEquipped = isEquipped
          ? state.equippedCosmetics.filter((item) => item !== id)
          : [...state.equippedCosmetics, id];

        const nextState: GamificationState = {
          ...state,
          equippedCosmetics: nextEquipped,
        };
        persist(nextState);
        return nextState;
      });
      mood.setHappy();
    },

    getState: () => get({ subscribe }),
  };
}

export const gamificationStore = createGamificationStore();
