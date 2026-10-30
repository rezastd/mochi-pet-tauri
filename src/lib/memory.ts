import { writable, get } from 'svelte/store';
import { profileStore } from './profile';

export type MemoryCategory = 'preference' | 'project' | 'fact' | 'habit' | 'achievement' | 'emotion';

export interface EpisodicMemory {
  id: string;
  category: MemoryCategory;
  content: string;
  tags: string[];
  importance: number; // 1 (minor) to 5 (critical core fact)
  createdAt: number;
  lastRecalledAt?: number;
  recallCount: number;
  source: 'user_stated' | 'inferred' | 'manual';
}

const MEMORY_STORAGE_KEY = 'mochi_episodic_memory_v1';

function loadMemories(): EpisodicMemory[] {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Failed to parse episodic memory store:', e);
  }

  const profile = profileStore.getSnapshot();
  const userName = profile?.userName || 'Friend';
  const petName = profile?.petName || 'Mochi';

  // Starter seed memories
  return [
    {
      id: 'seed-1',
      category: 'fact',
      content: `User's name is ${userName}.`,
      tags: ['name', 'identity', 'user'],
      importance: 5,
      createdAt: Date.now(),
      recallCount: 1,
      source: 'manual',
    },
    {
      id: 'seed-2',
      category: 'fact',
      content: `I am ${petName}, a supportive desktop companion and productivity partner.`,
      tags: ['identity', 'pet', 'companion'],
      importance: 5,
      createdAt: Date.now(),
      recallCount: 1,
      source: 'manual',
    },
    {
      id: 'seed-3',
      category: 'habit',
      content: `${userName} values focus sprints, daily hydration, and mindful stretch breaks.`,
      tags: ['wellness', 'focus', 'routine'],
      importance: 4,
      createdAt: Date.now(),
      recallCount: 0,
      source: 'inferred',
    },
  ];
}

function persistMemories(list: EpisodicMemory[]) {
  try {
    localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(list));
  } catch (e) {
    console.warn('Failed to persist episodic memory store:', e);
  }
}

function createMemoryStore() {
  const { subscribe, set, update } = writable<EpisodicMemory[]>(loadMemories());

  return {
    subscribe,
    addMemory: (
      content: string,
      category: MemoryCategory = 'fact',
      tags: string[] = [],
      importance = 3,
      source: 'user_stated' | 'inferred' | 'manual' = 'manual'
    ): EpisodicMemory => {
      const trimmed = content.trim();
      const existing = get({ subscribe });

      // Avoid duplicates
      const dup = existing.find(
        (m) => m.content.toLowerCase() === trimmed.toLowerCase()
      );
      if (dup) {
        // Boost importance / recall
        update((list) => {
          const next = list.map((item) =>
            item.id === dup.id
              ? { ...item, recallCount: item.recallCount + 1, lastRecalledAt: Date.now() }
              : item
          );
          persistMemories(next);
          return next;
        });
        return dup;
      }

      const newMemory: EpisodicMemory = {
        id: 'mem_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        category,
        content: trimmed,
        tags: tags.map((t) => t.toLowerCase().trim()).filter(Boolean),
        importance: Math.min(5, Math.max(1, importance)),
        createdAt: Date.now(),
        recallCount: 0,
        source,
      };

      update((list) => {
        const next = [newMemory, ...list];
        persistMemories(next);
        return next;
      });

      return newMemory;
    },

    removeMemory: (id: string) => {
      update((list) => {
        const next = list.filter((m) => m.id !== id);
        persistMemories(next);
        return next;
      });
    },

    updateMemory: (id: string, updates: Partial<EpisodicMemory>) => {
      update((list) => {
        const next = list.map((m) => (m.id === id ? { ...m, ...updates } : m));
        persistMemories(next);
        return next;
      });
    },

    clearAll: () => {
      set([]);
      persistMemories([]);
    },

    getSnapshot: () => get({ subscribe }),

    /**
     * Retrieve the most contextually relevant memories for a query or current topic.
     * Marks matched memories as recalled and bumps their recall count.
     */
    getRelevantMemories: (queryText: string, maxItems = 4): EpisodicMemory[] => {
      const memories = get({ subscribe });
      if (memories.length === 0) return [];

      const queryTokens = queryText
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3);

      if (queryTokens.length === 0) {
        // Return most important & recently recalled memories
        return [...memories]
          .sort((a, b) => b.importance - a.importance)
          .slice(0, maxItems);
      }

      const scored = memories.map((mem) => {
        let score = mem.importance * 0.5;
        const contentLower = mem.content.toLowerCase();

        for (const token of queryTokens) {
          if (contentLower.includes(token)) score += 3.0;
          for (const tag of mem.tags) {
            if (tag.includes(token)) score += 2.0;
          }
        }
        return { mem, score };
      });

      // Filter memories with positive relevance scores
      const matched = scored
        .filter((s) => s.score > 2.0)
        .sort((a, b) => b.score - a.score)
        .slice(0, maxItems)
        .map((s) => s.mem);

      if (matched.length > 0) {
        const matchedIds = new Set(matched.map((m) => m.id));
        update((list) => {
          const next = list.map((m) =>
            matchedIds.has(m.id)
              ? { ...m, recallCount: m.recallCount + 1, lastRecalledAt: Date.now() }
              : m
          );
          persistMemories(next);
          return next;
        });
      }

      return matched;
    },
  };
}

export const memoryStore = createMemoryStore();

/**
 * Format retrieved episodic memories into a prompt block for LLMs
 */
export function formatMemoriesForPrompt(memories: EpisodicMemory[]): string {
  if (!memories || memories.length === 0) return '';
  const lines = memories.map((m) => `• [${m.category.toUpperCase()}] ${m.content}`);
  return `### LONG-TERM EPISODIC MEMORIES (Things you know about the user):\n${lines.join('\n')}\n(Use these facts naturally when relevant, without awkwardly listing them.)\n`;
}

/**
 * Rule-based heuristic to extract personal facts from user speech or chat turns.
 * Runs locally with 0 latency.
 */
export function extractMemoryHeuristic(rawText: string): EpisodicMemory | null {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  // "Remember that / Please remember that / note that..."
  const rememberMatch = text.match(/(?:please\s+)?remember\s+(?:that\s+)?(.+)/i);
  if (rememberMatch && rememberMatch[1]) {
    const fact = rememberMatch[1].trim();
    if (fact.length > 4) {
      return memoryStore.addMemory(
        `User noted: ${fact}`,
        'fact',
        ['note', 'user_preference'],
        4,
        'user_stated'
      );
    }
  }

  // "My favorite <x> is <y>"
  const favMatch = text.match(/my favorite\s+([a-zA-Z\s]+?)\s+is\s+([^.]+)/i);
  if (favMatch && favMatch[1] && favMatch[2]) {
    const categoryName = favMatch[1].trim();
    const item = favMatch[2].trim();
    return memoryStore.addMemory(
      `User's favorite ${categoryName} is ${item}.`,
      'preference',
      [categoryName, 'preference', 'favorite'],
      4,
      'user_stated'
    );
  }

  // "I love / I like / I prefer <x>"
  const prefMatch = text.match(/I\s+(?:really\s+)?(?:prefer|love|enjoy)\s+([^.,!?]+)/i);
  if (prefMatch && prefMatch[1] && prefMatch[1].length > 3 && prefMatch[1].length < 60) {
    const item = prefMatch[1].trim();
    return memoryStore.addMemory(
      `User enjoys/prefers ${item}.`,
      'preference',
      ['preference', 'interest'],
      3,
      'user_stated'
    );
  }

  // "I am working on / I'm building <x>"
  const projectMatch = text.match(/I(?:'m|\s+am)\s+(?:currently\s+)?(?:working on|building|developing|creating)\s+([^.,!?]+)/i);
  if (projectMatch && projectMatch[1] && projectMatch[1].length > 3 && projectMatch[1].length < 80) {
    const project = projectMatch[1].trim();
    return memoryStore.addMemory(
      `User is working on: ${project}.`,
      'project',
      ['project', 'work', 'code'],
      4,
      'user_stated'
    );
  }

  return null;
}
