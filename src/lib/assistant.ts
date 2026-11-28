import { writable, get } from 'svelte/store';
import { profileStore } from './profile';
import { mood } from './mood';
import { feedReaction, petReaction } from './reactions';
import { speakText } from './audio';
import { moodTrackerStore, MOOD_CONFIG, type UserMoodRating } from './moodTracker';
import { focusStore } from './focus';
import { gamificationStore } from './gamification';
import { memoryStore, extractMemoryHeuristic } from './memory';
import { clipboardStore, readSystemClipboard, analyzeClipboardWithAI } from './clipboard';
import {
  playPokeSound,
  playPetSound,
  playFeedSound,
  playLevelUpSound,
  playFocusStartSound,
  playWaterSound,
  playKnockSound,
} from './soundFx';
import { activeAppStore } from './osContext';

export interface AssistantNote {
  id: string;
  content: string;
  category: 'note' | 'idea';
  createdAt: number;
}

export interface AssistantTask {
  id: string;
  text: string;
  completed: boolean;
  createdAt: number;
}

export interface WellnessState {
  waterCount: number;
  waterGoal: number;
  lastWaterTimestamp: number;
  lastStretchTimestamp: number;
  nextWaterTime: number;
  nextStretchTime: number;
}

export interface AssistantActionResult {
  action: string;
  success: boolean;
  message: string;
  data?: any;
}

const NOTES_KEY = 'mochi_notes_v1';
const TASKS_KEY = 'mochi_tasks_v1';
const WELLNESS_KEY = 'mochi_wellness_v1';

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn(`Failed loading ${key}:`, e);
  }
  return fallback;
}

function saveToStorage<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn(`Failed saving ${key}:`, e);
  }
}

// ---------------- NOTES STORE ----------------
function createNotesStore() {
  const initial = loadFromStorage<AssistantNote[]>(NOTES_KEY, [
    {
      id: 'welcome-idea',
      content: 'Voice assistant ready! Speak to capture ideas or to-dos hands-free.',
      category: 'idea',
      createdAt: Date.now(),
    },
  ]);
  const { subscribe, update } = writable<AssistantNote[]>(initial);

  return {
    subscribe,
    addNote: (content: string, category: 'note' | 'idea' = 'note'): AssistantNote => {
      const note: AssistantNote = {
        id: 'note_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        content: content.trim(),
        category,
        createdAt: Date.now(),
      };
      update((list) => {
        const next = [note, ...list];
        saveToStorage(NOTES_KEY, next);
        return next;
      });
      return note;
    },
    deleteNote: (id: string) => {
      update((list) => {
        const next = list.filter((n) => n.id !== id);
        saveToStorage(NOTES_KEY, next);
        return next;
      });
    },
    getNotes: () => get({ subscribe }),
  };
}

// ---------------- TASKS STORE ----------------
function createTasksStore() {
  const initial = loadFromStorage<AssistantTask[]>(TASKS_KEY, [
    {
      id: 'task-1',
      text: 'Drink a fresh cup of water 💧',
      completed: false,
      createdAt: Date.now(),
    },
    {
      id: 'task-2',
      text: 'Take a quick 30s stretch break 🧘',
      completed: false,
      createdAt: Date.now(),
    },
  ]);
  const { subscribe, update } = writable<AssistantTask[]>(initial);

  return {
    subscribe,
    addTask: (text: string): AssistantTask => {
      const task: AssistantTask = {
        id: 'task_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        text: text.trim(),
        completed: false,
        createdAt: Date.now(),
      };
      update((list) => {
        const next = [task, ...list];
        saveToStorage(TASKS_KEY, next);
        return next;
      });
      mood.addAffection(5);
      return task;
    },
    toggleTask: (id: string) => {
      let isNowCompleted = false;
      update((list) => {
        const next = list.map((t) => {
          if (t.id === id) {
            isNowCompleted = !t.completed;
            return { ...t, completed: !t.completed };
          }
          return t;
        });
        saveToStorage(TASKS_KEY, next);
        return next;
      });
      if (isNowCompleted) {
        gamificationStore.awardExpAndCoins(25, 5, 'Completed task');
      }
      mood.addAffection(8);
      mood.setExcited();
    },
    completeTaskByText: (query: string): boolean => {
      let found = false;
      const lower = query.toLowerCase();
      update((list) => {
        const next = list.map((t) => {
          if (!t.completed && (t.text.toLowerCase().includes(lower) || lower.includes(t.text.toLowerCase()))) {
            found = true;
            return { ...t, completed: true };
          }
          return t;
        });
        if (found) saveToStorage(TASKS_KEY, next);
        return next;
      });
      if (found) {
        gamificationStore.awardExpAndCoins(25, 5, 'Completed task');
        mood.addAffection(10);
        mood.setExcited();
      }
      return found;
    },
    deleteTask: (id: string) => {
      update((list) => {
        const next = list.filter((t) => t.id !== id);
        saveToStorage(TASKS_KEY, next);
        return next;
      });
    },
    clearCompleted: () => {
      update((list) => {
        const next = list.filter((t) => !t.completed);
        saveToStorage(TASKS_KEY, next);
        return next;
      });
    },
    getTasks: () => get({ subscribe }),
  };
}

// ---------------- WELLNESS & REMINDERS STORE ----------------
function createWellnessStore() {
  const now = Date.now();
  const initial = loadFromStorage<WellnessState>(WELLNESS_KEY, {
    waterCount: 0,
    waterGoal: 8,
    lastWaterTimestamp: now,
    lastStretchTimestamp: now,
    nextWaterTime: now + 45 * 60 * 1000,
    nextStretchTime: now + 60 * 60 * 1000,
  });

  const { subscribe, update } = writable<WellnessState>(initial);

  return {
    subscribe,
    logWater: (amount = 1) => {
      const now = Date.now();
      const profile = profileStore.getSnapshot();
      let newCount = 0;
      update((w) => {
        newCount = Math.min(w.waterGoal, w.waterCount + amount);
        const next: WellnessState = {
          ...w,
          waterCount: newCount,
          lastWaterTimestamp: now,
          nextWaterTime: now + (profile.waterReminderMinutes || 45) * 60 * 1000,
        };
        saveToStorage(WELLNESS_KEY, next);
        return next;
      });
      mood.addAffection(10);
      mood.setExcited();
      gamificationStore.awardExpAndCoins(10, 2, 'Hydration goal');
      return newCount;
    },
    logStretch: () => {
      const now = Date.now();
      const profile = profileStore.getSnapshot();
      update((w) => {
        const next: WellnessState = {
          ...w,
          lastStretchTimestamp: now,
          nextStretchTime: now + (profile.stretchReminderMinutes || 60) * 60 * 1000,
        };
        saveToStorage(WELLNESS_KEY, next);
        return next;
      });
      mood.addAffection(10);
      mood.setHappy();
      gamificationStore.awardExpAndCoins(15, 3, 'Posture stretch');
    },
    resetDailyWater: () => {
      update((w) => {
        const next = { ...w, waterCount: 0 };
        saveToStorage(WELLNESS_KEY, next);
        return next;
      });
    },
    checkReminders: (onReminder: (type: 'water' | 'stretch', message: string) => void) => {
      const profile = profileStore.getSnapshot();
      if (!profile.remindersEnabled) return;

      const now = Date.now();
      const current = get({ subscribe });

      if (now >= current.nextWaterTime) {
        update((w) => {
          const next = {
            ...w,
            nextWaterTime: now + (profile.waterReminderMinutes || 45) * 60 * 1000,
          };
          saveToStorage(WELLNESS_KEY, next);
          return next;
        });
        const msg = `Hey ${profile.userName}! Time for a fresh glass of water! 💧 Stay hydrated!`;
        onReminder('water', msg);
        speakText(msg);
      } else if (now >= current.nextStretchTime) {
        update((w) => {
          const next = {
            ...w,
            nextStretchTime: now + (profile.stretchReminderMinutes || 60) * 60 * 1000,
          };
          saveToStorage(WELLNESS_KEY, next);
          return next;
        });
        const msg = `Stretch break time, ${profile.userName}! Roll your shoulders and take a deep breath! 🧘✨`;
        onReminder('stretch', msg);
        speakText(msg);
      }
    },
    getState: () => get({ subscribe }),
  };
}

export const notesStore = createNotesStore();
export const tasksStore = createTasksStore();
export const wellnessStore = createWellnessStore();

/**
 * Executes a tool action sent from backend speech model or local voice processing
 */
export function executeAssistantAction(action: string, data?: any): AssistantActionResult {
  const profile = profileStore.getSnapshot();

  switch (action) {
    case 'add_task': {
      const text = typeof data === 'string' ? data : data?.text || 'Untitled Task';
      tasksStore.addTask(text);
      return {
        action,
        success: true,
        message: `Added task: "${text}" ✅`,
        data: { text },
      };
    }

    case 'complete_task': {
      const query = typeof data === 'string' ? data : data?.text || '';
      const ok = tasksStore.completeTaskByText(query);
      if (ok) playLevelUpSound();
      return {
        action,
        success: ok,
        message: ok ? `Marked task complete! 🎉` : `Could not find matching task.`,
      };
    }

    case 'list_tasks': {
      const tasks = tasksStore.getTasks();
      const active = tasks.filter((t) => !t.completed);
      const msg =
        active.length > 0
          ? `You have ${active.length} pending tasks: ${active.map((t) => t.text).join(', ')}`
          : `All your tasks are completed! Great job! 🎉`;
      return {
        action,
        success: true,
        message: msg,
        data: active,
      };
    }

    case 'log_water': {
      const count = wellnessStore.logWater(data?.amount || 1);
      playWaterSound();
      return {
        action,
        success: true,
        message: `Logged water! You've drank ${count} of 8 glasses today 💧`,
        data: { count },
      };
    }

    case 'log_stretch': {
      wellnessStore.logStretch();
      return {
        action,
        success: true,
        message: `Stretch logged! Feel that positive energy! 🧘✨`,
      };
    }

    case 'save_idea': {
      const content = typeof data === 'string' ? data : data?.content || 'Creative spark';
      notesStore.addNote(content, 'idea');
      mood.setExcited();
      return {
        action,
        success: true,
        message: `Saved to your Ideas 💡: "${content}"`,
        data: { content },
      };
    }

    case 'save_note': {
      const content = typeof data === 'string' ? data : data?.content || 'Quick note';
      notesStore.addNote(content, 'note');
      mood.setHappy();
      return {
        action,
        success: true,
        message: `Saved note 📝: "${content}"`,
        data: { content },
      };
    }

    case 'log_mood': {
      const rating = (data?.mood || data?.rating || 'calm') as UserMoodRating;
      const note = data?.note || '';
      const entry = moodTrackerStore.logMood(rating, note);
      const cfg = MOOD_CONFIG[rating] || MOOD_CONFIG.calm;
      return {
        action,
        success: true,
        message: `Logged today's mood as ${cfg.emoji} ${cfg.label}! ${cfg.empatheticResponse}`,
        data: entry,
      };
    }

    case 'feed_pet': {
      mood.feed();
      playFeedSound();
      return {
        action,
        success: true,
        message: `Yum! ${profile.petName} loved the snack! 🍙`,
      };
    }

    case 'pet_companion': {
      mood.pet();
      playPetSound(profile.avatar);
      return {
        action,
        success: true,
        message: `Purrr! ${profile.petName} is glowing with affection! ❤️`,
      };
    }

    case 'start_dance': {
      mood.setExcited();
      mood.addAffection(15);
      return {
        action,
        success: true,
        message: `Yay! Let's dance together, ${profile.userName}! 🎶💃`,
      };
    }

    case 'stop_dance': {
      mood.setHappy();
      return {
        action,
        success: true,
        message: `Phew, stopping dance! ✨`,
      };
    }

    case 'head_on_palm': {
      mood.setHappy();
      mood.addAffection(10);
      return {
        action,
        success: true,
        message: `Hehe, I love resting my chin and watching you work, ${profile.userName}! 💕`,
      };
    }

    case 'vrm_gesture': {
      const gesture = typeof data === 'string' ? data : data?.gesture || 'twirl';
      mood.setHappy();
      mood.addAffection(8);
      if (gesture === 'knock') {
        playKnockSound();
      } else if (gesture === 'cheer') {
        playLevelUpSound();
      }
      return {
        action,
        success: true,
        message: `✨`,
        data: { gesture },
      };
    }

    case 'save_memory': {
      const fact = typeof data === 'string' ? data : data?.content || '';
      if (fact) {
        memoryStore.addMemory(fact, 'fact', ['user_note'], 4, 'user_stated');
      }
      return {
        action,
        success: true,
        message: `I've etched that into my memory, ${profile.userName}! 🧠✨`,
        data: { content: fact },
      };
    }

    case 'clear_memories': {
      memoryStore.clearAll();
      return {
        action,
        success: true,
        message: `All episodic memories cleared! A fresh clean slate! 🧹`,
      };
    }

    case 'web_search': {
      const q = typeof data === 'string' ? data : data?.query || '';
      return {
        action,
        success: true,
        message: `Searching the web for: "${q}" 🌐`,
        data: { query: q },
      };
    }

    case 'web_fetch': {
      const u = typeof data === 'string' ? data : data?.url || '';
      return {
        action,
        success: true,
        message: `Fetching webpage: "${u}" 🌐`,
        data: { url: u },
      };
    }

    case 'start_focus': {
      const duration = Number(data?.duration || data?.minutes || 25);
      const task = (data?.task || data?.text || '').trim();
      focusStore.start(duration, task, 'work');
      return {
        action,
        success: true,
        message: `Starting a ${duration}-minute focus sprint${task ? ` on "${task}"` : ''}! 🍅 Let's do this!`,
        data: { duration, task },
      };
    }

    case 'stop_focus': {
      focusStore.stop();
      return {
        action,
        success: true,
        message: `Focus timer stopped! Great effort, ${profile.userName}! ✨`,
      };
    }

    case 'pause_focus': {
      focusStore.pause();
      return {
        action,
        success: true,
        message: `Focus timer paused! Take your time. ⏸️`,
      };
    }

    case 'resume_focus': {
      focusStore.resume();
      return {
        action,
        success: true,
        message: `Focus timer resumed! You're back in the zone! ▶️`,
      };
    }

    case 'morning_briefing': {
      return {
        action,
        success: true,
        message: `Preparing your morning briefing... 🌅`,
      };
    }

    case 'capture_screen': {
      return {
        action,
        success: true,
        message: `Looking at your screen... 📸`,
        data: {
          interactive: data?.interactive ?? false,
          autoAnalyze: data?.autoAnalyze ?? false,
          prompt: data?.prompt || '',
        },
      };
    }

    default:
      return {
        action,
        success: false,
        message: `Unknown action: ${action}`,
      };
  }
}

/**
 * Voice intent matcher that executes actions and returns voice response
 */
export function processAssistantIntent(
  rawInput: string
): { handled: boolean; replyText?: string; moodState?: string; actionResult?: AssistantActionResult } {
  const text = rawInput.trim();
  const lower = text.toLowerCase();
  const profile = profileStore.getSnapshot();

  // 0a. Morning Briefing intent:
  // "good morning", "morning briefing", "give me my morning briefing", "morning update", "start my day", "selamat pagi"
  if (
    lower.startsWith('good morning') ||
    lower.includes('morning briefing') ||
    lower.includes('morning update') ||
    lower.includes('start my day') ||
    lower.startsWith('selamat pagi') ||
    lower === 'morning'
  ) {
    return {
      handled: true,
      actionResult: {
        action: 'morning_briefing',
        success: true,
        message: `Good morning, ${profile.userName}! Preparing your morning briefing! 🌅`,
      },
      replyText: `Good morning, ${profile.userName}! Let me gather your morning briefing! 🌅`,
    };
  }

  // 0b. Focus / Pomodoro intent:
  // "start focus", "start pomodoro", "focus for 25 minutes", "focus mode", "let's focus on...", "mulai fokus"
  if (
    lower.includes('stop focus') ||
    lower.includes('cancel focus') ||
    lower.includes('stop pomodoro') ||
    lower.includes('berhenti fokus')
  ) {
    const res = executeAssistantAction('stop_focus');
    return {
      handled: true,
      replyText: res.message,
      moodState: 'happy',
      actionResult: res,
    };
  }

  if (lower.includes('pause focus') || lower.includes('pause pomodoro')) {
    const res = executeAssistantAction('pause_focus');
    return {
      handled: true,
      replyText: res.message,
      moodState: 'calm',
      actionResult: res,
    };
  }

  if (lower.includes('resume focus') || lower.includes('continue focus') || lower.includes('resume pomodoro')) {
    const res = executeAssistantAction('resume_focus');
    return {
      handled: true,
      replyText: res.message,
      moodState: 'excited',
      actionResult: res,
    };
  }

  const focusMatch = text.match(
    /(?:start\s+(?:a\s+)?(?:focus|pomodoro)(?:\s+(?:sprint|timer|session|mode))?|let's\s+focus|focus\s+mode|fokus(?:\s+selama)?)(?:\s+(?:for\s+)?(\d+)\s*(?:m|min|mins|minutes)?)?(?:\s+(?:on|about)\s+(.*))?/i
  );
  if (focusMatch || lower === 'focus' || lower === 'pomodoro' || lower === 'start focus') {
    const duration = focusMatch && focusMatch[1] ? parseInt(focusMatch[1], 10) : 25;
    const task = focusMatch && focusMatch[2] ? focusMatch[2].trim() : '';
    const res = executeAssistantAction('start_focus', { duration, task });
    return {
      handled: true,
      replyText: res.message,
      moodState: 'excited',
      actionResult: res,
    };
  }

  // 0c. Screen Vision intent:
  // "see what's on my screen", "can you see the screen", "can you see the screenshot", "look at my screen", "look at this error", "what's on my screen", "can you see my screen", "screenshot", "capture screen", "lihat layar"
  const isScreenVisionQuery =
    /\b(?:see|look|check|inspect|read|view|tell\s+me|explain|analyze|analyse|describe|summarize|review)\b.*?\b(?:screen|screenshot|screenshots|display|desktop|window|error|bug|code|layar)\b/i.test(text) ||
    /\b(?:what(?:'s|\s+is)\s+(?:on|in)\s+(?:my\s+|the\s+|this\s+)?(?:screen|screenshot|screenshots|display|desktop|layar))\b/i.test(text) ||
    /\b(?:can\s+you\s+(?:see|look|view|read|inspect|analyze|analyse)\s+(?:what(?:'s|\s+is)\s+(?:on|in)\s+)?(?:my\s+|the\s+|this\s+)?(?:screen|screenshot|screenshots|display|desktop|layar))\b/i.test(text) ||
    /\b(?:can\s+you\s+(?:see|look\s+at)\s+(?:this|my\s+screen|the\s+screen|the\s+screenshot|this\s+screenshot|what\s+i(?:'m|\s+am)\s+doing))\b/i.test(text) ||
    lower.includes('look at my screen') ||
    lower.includes('look at the screen') ||
    lower.includes('see my screen') ||
    lower.includes('see the screen') ||
    lower.includes('see what is on my screen') ||
    lower.includes("see what's on my screen") ||
    lower.includes('see what is on the screen') ||
    lower.includes("see what's on the screen") ||
    lower.includes('check my screen') ||
    lower.includes('check the screen') ||
    lower.includes('capture screen') ||
    lower.includes('take a screenshot') ||
    lower.includes('screenshot') ||
    lower.includes("what's on my screen") ||
    lower.includes('what is on my screen') ||
    lower.includes("what's on the screen") ||
    lower.includes('what is on the screen') ||
    lower.includes('what do you see') ||
    lower.includes('can you see my screen') ||
    lower.includes('can you see the screen') ||
    lower.includes('can you see this') ||
    lower.includes('lihat layar') ||
    lower.includes('cek layar') ||
    lower.includes('lihat layarku') ||
    lower.includes('bisa lihat layar') ||
    lower.includes('bisa lihat screen') ||
    lower.includes('describe my screen') ||
    lower.includes('describe the screen') ||
    lower.includes('analyze my screen') ||
    lower.includes('analyze the screen') ||
    lower === 'capture';

  if (isScreenVisionQuery) {
    const isInteractive = lower.includes('area') || lower.includes('selection') || lower.includes('part') || lower.includes('pilih');
    // Determine whether this is a direct question/prompt to analyze, or just a raw screenshot trigger
    const isPromptQuestion =
      lower.includes("what's") ||
      lower.includes('what is') ||
      lower.includes('what') ||
      lower.includes('tell me') ||
      lower.includes('explain') ||
      lower.includes('analyze') ||
      lower.includes('analyse') ||
      lower.includes('describe') ||
      lower.includes('summarize') ||
      lower.includes('summary') ||
      lower.includes('review') ||
      lower.includes('fix') ||
      lower.includes('help') ||
      lower.includes('lihat') ||
      lower.includes('cek') ||
      lower.includes('see') ||
      lower.includes('look') ||
      lower.includes('check') ||
      lower.includes('inspect') ||
      lower.includes('read') ||
      lower.includes('error') ||
      lower.includes('bug');

    return {
      handled: true,
      actionResult: {
        action: 'capture_screen',
        success: true,
        message: `Taking a screenshot to inspect your screen... 📸`,
        data: {
          interactive: isInteractive,
          autoAnalyze: isPromptQuestion,
          prompt: text,
        },
      },
      replyText: isPromptQuestion
        ? `Looking at your screen right now, ${profile.userName}! 📸`
        : `Taking a screenshot, ${profile.userName}! 📸`,
    };
  }

  // 0d. End of work wrap-up & mood check-in:
  // "I'm done working", "wrapping up", "stop working", "log my mood"
  if (
    lower.includes('done working') ||
    lower.includes('wrapping up') ||
    lower.includes('stop working') ||
    lower.includes('log my mood') ||
    lower.includes('check in mood') ||
    lower === 'wrap up'
  ) {
    return {
      handled: true,
      replyText: `How's today going, ${profile.userName}? How do you feel today? 🌅`,
      moodState: 'happy',
      actionResult: {
        action: 'open_mood_checkin',
        success: true,
        message: `How's today going, ${profile.userName}? How do you feel today? 🌅`,
      },
    };
  }

  // Voice mood rating: "I feel great/tired/stressed/calm/overwhelmed"
  const moodRatingMatch = text.match(/(?:i feel|feeling|today was|i am)\s*(great|amazing|good|calm|relaxed|tired|exhausted|stressed|anxious|overwhelmed)/i);
  if (moodRatingMatch && moodRatingMatch[1]) {
    const rawWord = moodRatingMatch[1].toLowerCase();
    let rating: UserMoodRating = 'calm';
    if (['great', 'amazing', 'good'].includes(rawWord)) rating = 'great';
    else if (['tired', 'exhausted'].includes(rawWord)) rating = 'tired';
    else if (['stressed', 'anxious'].includes(rawWord)) rating = 'stressed';
    else if (['overwhelmed'].includes(rawWord)) rating = 'overwhelmed';
    else rating = 'calm';

    const res = executeAssistantAction('log_mood', { mood: rating, note: text });
    const cfg = MOOD_CONFIG[rating];
    return {
      handled: true,
      replyText: `Thank you for sharing, ${profile.userName}! Logged as ${cfg.emoji} ${cfg.label}. ${cfg.empatheticResponse}`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  // 1. Water logger: "I drank water", "log water", "had a glass of water"
  if (
    lower.includes('drank water') ||
    lower.includes('drink water') ||
    lower.includes('had water') ||
    lower.includes('log water') ||
    lower === 'water'
  ) {
    const res = executeAssistantAction('log_water');
    return {
      handled: true,
      replyText: `Way to go, ${profile.userName}! Logged a glass of water for you 💧 (Total: ${res.data?.count}/8)!`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  // 2. Stretch logger: "I stretched", "did my stretch", "stretch done"
  if (
    lower.includes('did stretch') ||
    lower.includes('stretched') ||
    lower.includes('stretch done') ||
    lower.includes('log stretch') ||
    lower === 'stretch'
  ) {
    const res = executeAssistantAction('log_stretch');
    return {
      handled: true,
      replyText: `Awesome work rolling those shoulders, ${profile.userName}! 🧘✨ Posture check complete!`,
      moodState: 'happy',
      actionResult: res,
    };
  }

  // 3. Task management by voice:
  // "remind me to...", "add task...", "put ... on my to do list", "todo: ..."
  const taskAddMatch = text.match(
    /^(?:remind me to|add task|add to my tasks|put on my list|todo:?|task:?)\s*(.*)/i
  );
  if (taskAddMatch && taskAddMatch[1]) {
    const taskContent = taskAddMatch[1].trim();
    const res = executeAssistantAction('add_task', { text: taskContent });
    return {
      handled: true,
      replyText: `Got it ${profile.userName}! Added "${taskContent}" to your to-dos! ✅`,
      moodState: 'happy',
      actionResult: res,
    };
  }

  // "check off...", "mark ... complete", "done with..."
  const taskDoneMatch = text.match(/^(?:check off|mark as done|done with|completed|finished)\s*(.*)/i);
  if (taskDoneMatch && taskDoneMatch[1]) {
    const query = taskDoneMatch[1].trim();
    const res = executeAssistantAction('complete_task', { text: query });
    return {
      handled: true,
      replyText: res.success
        ? `Woohoo! Checked off "${query}"! You're on fire today, ${profile.userName}! 🎉`
        : `I couldn't find a task matching "${query}", but great job anyway!`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  // "what are my tasks", "list my tasks", "what's on my to-do list"
  if (lower.includes('what are my tasks') || lower.includes('list tasks') || lower.includes('my to-do')) {
    const res = executeAssistantAction('list_tasks');
    return {
      handled: true,
      replyText: res.message,
      moodState: 'chilling',
      actionResult: res,
    };
  }

  // 4. Ideation & Brainstorming by voice:
  // "let's brainstorm...", "ideate on...", "give me ideas for...", "what if..."
  if (
    lower.startsWith('brainstorm') ||
    lower.startsWith('ideate') ||
    lower.includes('give me ideas') ||
    lower.includes('brainstorm ideas') ||
    lower.startsWith("what if")
  ) {
    const topic = text.replace(/^(brainstorm|ideate on|give me ideas for|what if)\s*/i, '').trim();
    const sparks = [
      `What if we made "${topic || 'this'}" completely ambient and hands-free?`,
      `How about gamifying "${topic || 'it'}" so completing milestones unlocks cozy dumpling accessories?`,
      `Imagine if "${topic || 'it'}" had a 1-click tactile desktop widget with instant sound feedback!`,
      `Could "${topic || 'this'}" combine daily micro-habits with smart voice triggers?`,
      `What if "${topic || 'it'}" integrated seamlessly with your favorite notes app?`,
    ];
    const pick = sparks[Math.floor(Math.random() * sparks.length)];
    const res = executeAssistantAction('save_idea', { content: `${topic || 'Idea'}: ${pick}` });
    return {
      handled: true,
      replyText: `💡 Here's a creative angle for you, ${profile.userName}: ${pick}! I saved it to your Ideas list!`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  // 5. Note taking by voice:
  const noteMatch = text.match(/^(?:take a note|note down|add note|write down|note:?)\s*(.*)/i);
  if (noteMatch && noteMatch[1]) {
    const noteContent = noteMatch[1].trim();
    const res = executeAssistantAction('save_note', { content: noteContent });
    return {
      handled: true,
      replyText: `Saved to your notes, ${profile.userName}: "${noteContent}" 📝`,
      moodState: 'happy',
      actionResult: res,
    };
  }

  // 6. Feeding or petting by voice:
  if (lower.includes('feed') || lower.includes('snack') || lower.includes('eat')) {
    const reaction = feedReaction(get(mood.stats), profile.petName, profile.userName);
    const res = executeAssistantAction('feed_pet');
    return {
      handled: true,
      replyText: reaction.speech,
      moodState: 'excited',
      actionResult: res,
    };
  }

  if (
    lower.includes('headpat') ||
    lower.includes('head pat') ||
    lower.includes('pet you') ||
    lower.includes('pat your head') ||
    lower.includes('good girl')
  ) {
    const reaction = petReaction(get(mood.stats), profile.petName, profile.userName, 'head');
    const res = executeAssistantAction('pet_companion');
    return {
      handled: true,
      replyText: reaction.speech,
      moodState: 'happy',
      actionResult: res,
    };
  }

  // 6b. Dancing gesture: "dance", "let's dance", "dance for me", "can you dance", "show me a dance", "menari", "music"
  if (
    lower.includes('stop dancing') ||
    lower.includes('stop dance') ||
    lower.includes('done dancing') ||
    lower.includes('berhenti menari')
  ) {
    const res = executeAssistantAction('stop_dance');
    return {
      handled: true,
      replyText: `Phew! Catching my breath, ${profile.userName}! That was fun! ✨`,
      moodState: 'happy',
      actionResult: res,
    };
  }

  if (
    lower === 'dance' ||
    lower.includes("let's dance") ||
    lower.includes('dance for me') ||
    lower.includes('can you dance') ||
    lower.includes('show me a dance') ||
    lower.includes('time to dance') ||
    lower.includes('start dancing') ||
    lower.includes('menari') ||
    lower.includes('joget') ||
    lower.includes('listen to this music') ||
    lower.includes('play music') ||
    lower.includes('music time') ||
    lower.includes('hear the music')
  ) {
    const res = executeAssistantAction('start_dance');
    return {
      handled: true,
      replyText: `Yay! Let's dance together, ${profile.userName}! 🎶💃`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  // 6c. Head on palm / Daydream pose: "head on palm", "lean on hand", "rest your head", "daydream", "look at me", "lean on palm"
  if (
    lower.includes('head on palm') ||
    lower.includes('head on your palm') ||
    lower.includes('lean on your hand') ||
    lower.includes('lean on hand') ||
    lower.includes('lean on palm') ||
    lower.includes('rest your head') ||
    lower.includes('rest your chin') ||
    lower.includes('daydream') ||
    lower.includes('look at me') ||
    lower.includes('watch me work') ||
    lower.includes('keep me company') ||
    lower.includes('bengong') ||
    lower.includes('melamun') ||
    lower === 'lean'
  ) {
    const res = executeAssistantAction('head_on_palm');
    return {
      handled: true,
      replyText: `Hehe, I love resting my chin and watching you work, ${profile.userName}! 💕`,
      moodState: 'happy',
      actionResult: res,
    };
  }

  // 6d. 3D body turning / spinning / waving gestures:
  if (
    lower.includes('turn around') ||
    lower.includes('spin around') ||
    lower.includes('do a spin') ||
    lower.includes('do a twirl') ||
    lower.includes('twirl') ||
    lower.includes('show me your outfit') ||
    lower.includes('berputar') ||
    lower === 'spin'
  ) {
    const res = executeAssistantAction('vrm_gesture', { gesture: 'twirl' });
    return {
      handled: true,
      replyText: `Tadaa! How does my outfit look from every angle, ${profile.userName}?`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  if (
    lower === 'wave' ||
    lower.includes('wave at me') ||
    lower.includes('give me a wave') ||
    lower.includes('lambai')
  ) {
    const res = executeAssistantAction('vrm_gesture', { gesture: 'wave' });
    return {
      handled: true,
      replyText: `Hiii over there, ${profile.userName}!`,
      moodState: 'happy',
      actionResult: res,
    };
  }

  if (
    lower === 'knock' ||
    lower.includes('knock on the screen') ||
    lower.includes('knock on screen') ||
    lower.includes('tap screen') ||
    lower.includes('ketuk')
  ) {
    const res = executeAssistantAction('vrm_gesture', { gesture: 'knock' });
    return {
      handled: true,
      replyText: `*Knock knock!* Hey ${profile.userName}, I'm right here! ✨`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  if (
    lower === 'cheer' ||
    lower.includes('celebrate') ||
    lower.includes('victory') ||
    lower.includes('we did it') ||
    lower.includes('hore')
  ) {
    const res = executeAssistantAction('vrm_gesture', { gesture: 'cheer' });
    return {
      handled: true,
      replyText: `Yay! We did it, ${profile.userName}! Keep up the amazing work! 🎉`,
      moodState: 'excited',
      actionResult: res,
    };
  }

  if (
    lower.includes('shy') ||
    lower.includes('blush') ||
    lower.includes('malu')
  ) {
    const res = executeAssistantAction('vrm_gesture', { gesture: 'shy' });
    return {
      handled: true,
      replyText: `Ehehe... you're making me blush, ${profile.userName}! 💕`,
      moodState: 'happy',
      actionResult: res,
    };
  }

  if (
    lower === 'sleep' ||
    lower.includes('take a nap') ||
    lower.includes('go to sleep') ||
    lower.includes('time to sleep') ||
    lower.includes('tidur')
  ) {
    const res = executeAssistantAction('vrm_gesture', { gesture: 'sleep' });
    return {
      handled: true,
      replyText: `Goodnight, ${profile.userName}... sweet dreams! 💤`,
      moodState: 'sleepy',
      actionResult: res,
    };
  }

  // 6e. Episodic Memory intents:
  const rememberMatch = text.match(/^(?:please\s+)?remember\s+(?:that\s+)?(.+)/i);
  if (rememberMatch && rememberMatch[1]) {
    const fact = rememberMatch[1].trim();
    if (fact.length > 2) {
      const res = executeAssistantAction('save_memory', { content: fact });
      return {
        handled: true,
        replyText: `Got it, ${profile.userName}! I will remember that! 🧠✨`,
        moodState: 'happy',
        actionResult: res,
      };
    }
  }

  if (
    lower.includes('what do you remember about me') ||
    lower.includes('what do you know about me') ||
    lower.includes('tell me what you remember') ||
    lower.includes('list memories')
  ) {
    const mems = memoryStore.getRelevantMemories('', 4);
    const summary =
      mems.length > 0
        ? `Here are things I remember about you: ${mems.map((m) => m.content).join('; ')}`
        : `I'm still learning about you! Tell me what you're working on or what you love! 🌸`;
    return {
      handled: true,
      replyText: summary,
      moodState: 'happy',
    };
  }

  // 6f. Clipboard Copilot intents:
  if (
    lower.includes('what is on my clipboard') ||
    lower.includes("what's on my clipboard") ||
    lower.includes('read my clipboard') ||
    lower.includes('read clipboard') ||
    lower.includes('baca clipboard')
  ) {
    return {
      handled: true,
      replyText: `Checking your clipboard now, ${profile.userName}! 📋`,
      actionResult: {
        action: 'read_clipboard',
        success: true,
        message: 'Reading clipboard',
      },
    };
  }

  // 7. Web search & Internet access:
  // Direct search phrases: "search...", "find me...", "find...", "can you find...", "help me find...",
  // "look up...", "google...", "cari...", "carikan...", "tolong cari..."
  const directSearchMatch = text.match(
    /^(?:search(?:\s+the\s+web|\s+the\s+internet|\s+online)?\s+for|search|find\s+me|find\s+some|find\s+a|find|can\s+you\s+find|please\s+find|help\s+me\s+find|look\s+up|lookup|google|browse\s+for|check\s+online\s+for|cari\s+kan|carikan|cari|tolong\s+cari(?:kan)?)\s+(.*)/i
  );
  if (directSearchMatch && directSearchMatch[1]) {
    let q = directSearchMatch[1].trim().replace(/^["']|["']$/g, '');
    // Clean leading prepositions/articles like "information about", "info on", "places for", etc.
    q = q.replace(/^(?:information\s+about|information\s+on|info\s+about|info\s+on|details\s+on|details\s+about|some|a|an)\s+/i, '');
    if (q) {
      return {
        handled: true,
        actionResult: {
          action: 'web_search',
          success: true,
          message: `Searching the web for "${q}"... 🌐`,
          data: { query: q },
        },
      };
    }
  }

  // Recommendation & Location queries:
  // "recommend restaurants in bogor", "best cafes in bandung", "where can I find fancy restaurants in bogor"
  const recommendMatch = text.match(
    /^(?:recommend(?:\s+me)?|suggest(?:\s+me)?|give\s+me\s+recommendations?\s+for|what\s+are\s+the\s+best|where\s+can\s+i\s+find|where\s+are\s+the\s+best|where\s+is\s+the\s+best|best|rekomendasi)\s+(.*)/i
  );
  if (recommendMatch && recommendMatch[1]) {
    const q = recommendMatch[1].trim().replace(/^["']|["']$/g, '').replace(/\?+$/, '');
    if (q) {
      return {
        handled: true,
        actionResult: {
          action: 'web_search',
          success: true,
          message: `Looking up recommendations for "${q}"... 🌐`,
          data: { query: q },
        },
      };
    }
  }

  // News & Latest Headlines:
  // "latest news", "breaking news", "today's news", "tell me the news", "berita hari ini", "berita terkini", "kabar terbaru"
  const newsMatch = text.match(
    /^(?:tell\s+me\s+(?:about\s+)?(?:the\s+)?|what(?:'s|\s+is)\s+(?:the\s+)?|any\s+|show\s+me\s+)?(?:latest\s+news|breaking\s+news|today's\s+news|daily\s+news|world\s+news|local\s+news|news\s+today|berita\s+terkini|berita\s+terbaru|berita\s+hari\s+ini|kabar\s+terbaru)(?:\s+(?:in|about|dari|tentang)\s+(.*))?$/i
  );
  if (newsMatch) {
    const topic = newsMatch[1] ? newsMatch[1].trim() : '';
    const q = topic ? `latest news about ${topic}` : text;
    return {
      handled: true,
      actionResult: {
        action: 'web_search',
        success: true,
        message: `Gathering the latest news for you... 📰🌐`,
        data: { query: q },
      },
    };
  }

  // Dining & Restaurant queries without explicit "find/recommend":
  // "fancy restaurant", "fancy restaurant in bogor", "fine dining in jakarta", "romantic dinner in bogor", "tempat makan enak"
  const diningMatch = text.match(
    /\b(?:fancy\s+restaurant|fine\s+dining|romantic\s+dinner|romantic\s+restaurant|good\s+restaurants?|best\s+restaurants?|restoran\s+mewah|tempat\s+makan|tempat\s+dinner|kuliner\s+enak)\b/i
  );
  if (diningMatch) {
    return {
      handled: true,
      actionResult: {
        action: 'web_search',
        success: true,
        message: `Searching dining recommendations for "${text}"... 🍽️🌐`,
        data: { query: text },
      },
    };
  }

  // Product, Car, & Release queries:
  // "latest car from honda...", "new car released in...", "mobil honda terbaru...", "mobil baru yang rilis..."
  const releaseMatch = text.match(
    /\b(?:latest\s+car|new\s+car|car\s+released|released\s+in|mobil\s+terbaru|mobil\s+baru|rilis\s+di|baru\s+rilis)\b/i
  );
  if (releaseMatch) {
    return {
      handled: true,
      actionResult: {
        action: 'web_search',
        success: true,
        message: `Looking up latest releases for "${text}"... 🚗🌐`,
        data: { query: text },
      },
    };
  }

  // Indonesian location search: "restoran di bogor", "tempat makan di bogor", "kafe di bogor", "hotel di bandung"
  const indoLocMatch = text.match(
    /^(?:restoran|tempat\s+makan|kuliner|kafe|cafe|hotel|wisata)\s+(?:di|near|sekitar)\s+(.*)/i
  );
  if (indoLocMatch) {
    return {
      handled: true,
      actionResult: {
        action: 'web_search',
        success: true,
        message: `Mencari informasi tentang "${text}"... 🌐`,
        data: { query: text },
      },
    };
  }

  // Weather query: "weather in ...", "what's the weather in ..."
  const weatherMatch = text.match(
    /^(?:what(?:'s| is) the weather in|weather in|how is the weather in|weather for|cuaca\s+di)\s+(.*)/i
  );
  if (weatherMatch && weatherMatch[1]) {
    const city = weatherMatch[1].trim().replace(/\?+$/, '');
    if (city) {
      return {
        handled: true,
        actionResult: {
          action: 'web_search',
          success: true,
          message: `Checking the weather for ${city}... ⛅`,
          data: { query: `weather in ${city}` },
        },
      };
    }
  }

  // General questions (e.g. "who is ...", "what is ... in ...", "what are fancy restaurants in ...")
  // Exclude personal companion questions ("how are you", "who are you", "what is your name", "what are you doing")
  const isCompanionQuestion = /^(?:who\s+are\s+you|what\s+is\s+your\s+name|how\s+are\s+you|how\s+do\s+you\s+feel|what\s+are\s+you\s+doing|what\s+can\s+you\s+do)\b/i.test(text);
  if (!isCompanionQuestion) {
    const questionMatch = text.match(
      /^(?:what(?:'s| is| are)|who(?:'s| is| are)|where(?:'s| is| are)|when(?:'s| is| are)|how\s+(?:to|does|do))\s+(.*)/i
    );
    if (questionMatch && questionMatch[1]) {
      const q = text.replace(/\?+$/, '').trim();
      // If it mentions a place or entity or action (e.g. "what are fancy restaurants in bogor", "where is bogor botanical garden")
      if (q.length > 8) {
        return {
          handled: true,
          actionResult: {
            action: 'web_search',
            success: true,
            message: `Searching for "${q}"... 🌐`,
            data: { query: q },
          },
        };
      }
    }
  }

  // Web fetch: URL detection or "fetch / read page https://..."
  const urlMatch = text.match(/(https?:\/\/[^\s]+)/i);
  if (urlMatch && urlMatch[1]) {
    const url = urlMatch[1].trim();
    return {
      handled: true,
      actionResult: {
        action: 'web_fetch',
        success: true,
        message: `Reading webpage at ${url}... 🌐`,
        data: { url },
      },
    };
  }

  return { handled: false };
}
