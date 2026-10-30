import { writable, get } from 'svelte/store';
import { invoke } from '@tauri-apps/api/core';
import { queryLMStudioBackend } from './lmStudio';
import { profileStore } from './profile';

export interface ClipboardItem {
  text: string;
  length: number;
  lastUpdated: number;
  snippet: string;
}

const initialClipboard: ClipboardItem = {
  text: '',
  length: 0,
  lastUpdated: Date.now(),
  snippet: '',
};

function createClipboardStore() {
  const { subscribe, set } = writable<ClipboardItem>(initialClipboard);

  async function refresh(): Promise<ClipboardItem> {
    try {
      const res = await invoke<{ text: string; length: number }>('read_clipboard');
      const text = res.text || '';
      const snippet = text.trim().substring(0, 100) + (text.length > 100 ? '...' : '');
      const item: ClipboardItem = {
        text,
        length: res.length,
        lastUpdated: Date.now(),
        snippet,
      };
      set(item);
      return item;
    } catch (e) {
      const fallback: ClipboardItem = {
        text: '',
        length: 0,
        lastUpdated: Date.now(),
        snippet: '',
      };
      set(fallback);
      return fallback;
    }
  }

  return {
    subscribe,
    refresh,
    getSnapshot: () => get({ subscribe }),
  };
}

export const clipboardStore = createClipboardStore();

export async function readSystemClipboard(): Promise<string> {
  const item = await clipboardStore.refresh();
  return item.text;
}

export async function writeSystemClipboard(text: string): Promise<boolean> {
  try {
    const success = await invoke<boolean>('write_clipboard', { text });
    await clipboardStore.refresh();
    return success;
  } catch (e) {
    console.warn('Failed to write clipboard:', e);
    return false;
  }
}

export async function analyzeClipboardWithAI(
  mode: 'explain' | 'fix' | 'summarize' | 'translate',
  customInstruction?: string
): Promise<{ text: string; actionDescription: string }> {
  const clip = await readSystemClipboard();
  if (!clip || clip.trim().length === 0) {
    return {
      text: "Your clipboard is currently empty! Copy some text or code first. 📋",
      actionDescription: "Clipboard was empty",
    };
  }

  let prompt = '';
  let actionDescription = '';

  if (mode === 'explain') {
    actionDescription = 'Explaining clipboard code';
    prompt = `Analyze and concisely explain this snippet from the user's clipboard in 2-3 friendly, clear sentences:\n\n\`\`\`\n${clip.substring(0, 3000)}\n\`\`\``;
  } else if (mode === 'fix') {
    actionDescription = 'Fixing error on clipboard';
    prompt = `The user copied this error or code on their clipboard. Diagnose the root cause and provide a concise, direct fix:\n\n\`\`\`\n${clip.substring(0, 3000)}\n\`\`\``;
  } else if (mode === 'summarize') {
    actionDescription = 'Summarizing clipboard';
    prompt = `Provide a concise 3-bullet summary of the key takeaways from this clipboard text:\n\n${clip.substring(0, 3500)}`;
  } else if (mode === 'translate') {
    const target = customInstruction || 'English';
    actionDescription = `Translating clipboard to ${target}`;
    prompt = `Translate the following clipboard text accurately to ${target}. Output only the translation:\n\n${clip.substring(0, 3000)}`;
  }

  const profile = profileStore.getSnapshot();
  const response = await queryLMStudioBackend(
    prompt,
    profile?.petName || 'Mochi',
    profile?.userName || 'Friend'
  );
  return {
    text: response.text,
    actionDescription,
  };
}
