import { writable, get } from 'svelte/store';
import { profileStore } from './profile';
import { mood } from './mood';
import { speakText } from './audio';
import { gamificationStore } from './gamification';

export type FocusMode = 'work' | 'shortBreak' | 'longBreak';

export interface FocusState {
  isActive: boolean;
  isPaused: boolean;
  mode: FocusMode;
  durationMinutes: number;
  timeLeftSeconds: number;
  taskName: string;
  completedPomodoros: number;
  totalFocusMinutesToday: number;
  lastCompletedTimestamp: number;
}

const STORAGE_KEY = 'mochi_focus_v1';

function getInitialState(): FocusState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Reset daily counts if new day
      const lastDate = new Date(parsed.lastCompletedTimestamp || 0).toDateString();
      const todayDate = new Date().toDateString();
      if (lastDate !== todayDate) {
        return {
          ...parsed,
          isActive: false,
          isPaused: false,
          mode: 'work',
          durationMinutes: 25,
          timeLeftSeconds: 25 * 60,
          completedPomodoros: 0,
          totalFocusMinutesToday: 0,
        };
      }
      return {
        ...parsed,
        isActive: false,
        isPaused: false,
      };
    }
  } catch (e) {
    console.warn('Failed loading focus state:', e);
  }

  return {
    isActive: false,
    isPaused: false,
    mode: 'work',
    durationMinutes: 25,
    timeLeftSeconds: 25 * 60,
    taskName: '',
    completedPomodoros: 0,
    totalFocusMinutesToday: 0,
    lastCompletedTimestamp: 0,
  };
}

function createFocusStore() {
  const { subscribe, update, set } = writable<FocusState>(getInitialState());
  let timerId: number | null = null;

  function persist(state: FocusState) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Failed saving focus state:', e);
    }
  }

  function clearTimer() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function handleComplete() {
    clearTimer();
    const current = get({ subscribe });
    const profile = profileStore.getSnapshot();

    if (current.mode === 'work') {
      const completedCount = current.completedPomodoros + 1;
      const addedMinutes = current.durationMinutes;
      const nextMode: FocusMode = completedCount % 4 === 0 ? 'longBreak' : 'shortBreak';
      const breakMinutes = nextMode === 'longBreak' ? 15 : 5;

      const nextState: FocusState = {
        ...current,
        isActive: false,
        isPaused: false,
        mode: nextMode,
        durationMinutes: breakMinutes,
        timeLeftSeconds: breakMinutes * 60,
        completedPomodoros: completedCount,
        totalFocusMinutesToday: current.totalFocusMinutesToday + addedMinutes,
        lastCompletedTimestamp: Date.now(),
      };

      set(nextState);
      persist(nextState);

      mood.addAffection(25);
      mood.setExcited();
      gamificationStore.awardExpAndCoins(50, 15, 'Focus session');

      const taskLabel = current.taskName ? ` on "${current.taskName}"` : '';
      const finishMsg = `Ding! 🍅 Fantastic job finishing your ${addedMinutes}-minute focus session${taskLabel}, ${profile.userName}! Time for a well-deserved ${breakMinutes}-minute break! ✨`;
      speakText(finishMsg);
    } else {
      // Break finished
      const nextState: FocusState = {
        ...current,
        isActive: false,
        isPaused: false,
        mode: 'work',
        durationMinutes: 25,
        timeLeftSeconds: 25 * 60,
        taskName: '',
      };

      set(nextState);
      persist(nextState);

      mood.setHappy();
      const breakOverMsg = `Break is over! Feeling recharged and ready to focus, ${profile.userName}? 🚀`;
      speakText(breakOverMsg);
    }
  }

  function startTick() {
    clearTimer();
    timerId = window.setInterval(() => {
      let shouldComplete = false;
      update((state) => {
        if (!state.isActive || state.isPaused) return state;
        if (state.timeLeftSeconds <= 1) {
          shouldComplete = true;
          return { ...state, timeLeftSeconds: 0 };
        }
        const next = { ...state, timeLeftSeconds: state.timeLeftSeconds - 1 };
        return next;
      });

      if (shouldComplete) {
        handleComplete();
      }
    }, 1000);
  }

  return {
    subscribe,

    start: (durationMinutes = 25, taskName = '', mode: FocusMode = 'work') => {
      const dur = Math.max(1, Math.min(180, durationMinutes));
      const next: FocusState = {
        ...get({ subscribe }),
        isActive: true,
        isPaused: false,
        mode,
        durationMinutes: dur,
        timeLeftSeconds: dur * 60,
        taskName: taskName.trim(),
      };
      set(next);
      persist(next);
      startTick();
      mood.setHappy();
      return next;
    },

    pause: () => {
      update((state) => {
        const next = { ...state, isPaused: true };
        persist(next);
        return next;
      });
      clearTimer();
    },

    resume: () => {
      update((state) => {
        const next = { ...state, isPaused: false, isActive: true };
        persist(next);
        return next;
      });
      startTick();
    },

    stop: () => {
      clearTimer();
      update((state) => {
        const next: FocusState = {
          ...state,
          isActive: false,
          isPaused: false,
          timeLeftSeconds: state.durationMinutes * 60,
        };
        persist(next);
        return next;
      });
    },

    reset: (durationMinutes = 25, mode: FocusMode = 'work') => {
      clearTimer();
      update((state) => {
        const next: FocusState = {
          ...state,
          isActive: false,
          isPaused: false,
          mode,
          durationMinutes,
          timeLeftSeconds: durationMinutes * 60,
          taskName: '',
        };
        persist(next);
        return next;
      });
    },

    skip: () => {
      handleComplete();
    },

    getState: () => get({ subscribe }),
  };
}

export const focusStore = createFocusStore();
