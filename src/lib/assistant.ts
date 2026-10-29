import { writable, get } from 'svelte/store';
import { profileStore } from './profile';
import { mood } from './mood';
import { feedReaction, petReaction } from './reactions';
import { speakText } from './audio';
import { moodTrackerStore, MOOD_CONFIG, type UserMoodRating } from './moodTracker';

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
      update((list) => {
        const next = list.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t));
        saveToStorage(TASKS_KEY, next);
        return next;
      });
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
      return {
        action,
        success: true,
        message: `Yum! ${profile.petName} loved the snack! 🍙`,
      };
    }

    case 'pet_companion': {
      mood.pet();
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
      return {
        action,
        success: true,
        message: `✨`,
        data: { gesture },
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

  // 0. End of work wrap-up & mood check-in:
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
