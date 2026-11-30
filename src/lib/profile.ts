import { writable, get } from 'svelte/store';

/** Which companion character is rendered on the desktop. */
export type AvatarType =
  | 'mochi'
  | 'cat'
  | 'shiba'
  | 'bunny'
  | 'penguin'
  | 'dino'
  | 'anime'
  | 'realistic'
  | 'vrm'
  | 'qiqi'
  | 'custom_vrm';
export type ModelMode = 'local' | 'api';
export type ApiPreset = 'openai' | 'groq' | 'openrouter' | 'custom';
export type SttEngine = 'auto' | 'whisper' | 'webspeech';

export interface UserProfile {
  petName: string;
  userName: string;
  onboardingCompleted: boolean;
  waterReminderMinutes: number;
  stretchReminderMinutes: number;
  remindersEnabled: boolean;
  theme: 'cozy' | 'matcha' | 'sakura';
  avatar: AvatarType;
  customVrmUrl?: string;
  customVrmName?: string;
  userCity: string;
  // Speech & LLM Brain Model Configuration:
  modelMode: ModelMode;
  localUrl: string;
  localModel: string;
  apiPreset: ApiPreset;
  apiBaseUrl: string;
  apiKey: string;
  apiModel: string;
  // Internet Access & Web Search:
  webSearchEnabled: boolean;
  defaultSearchEngine: 'auto' | 'news' | 'wikipedia' | 'bing';
  tavilyApiKey: string;
  // Voice Listening & Wake-word:
  wakeWordEnabled: boolean;
  wakeWordTimeoutSeconds: number;
  sttEngine: SttEngine;
}

const STORAGE_KEY = 'mochi_user_profile_v1';

/**
 * Strips emoji, variation selectors (e.g. U+FE0F from "❄️"), and zero-width
 * joiners/spaces from companion or user names so wake-word matching never breaks.
 */
export function sanitizeCompanionName(name: string, fallback = 'Mochi'): string {
  const cleaned = (name || '')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
    .replace(/[\u2600-\u27BF\uFE0E\uFE0F\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

const defaultProfile: UserProfile = {
  petName: 'Mochi',
  userName: 'Friend',
  onboardingCompleted: false,
  waterReminderMinutes: 45,
  stretchReminderMinutes: 60,
  remindersEnabled: true,
  theme: 'cozy',
  avatar: 'mochi',
  userCity: '',
  modelMode: 'local',
  localUrl: 'http://localhost:1234/v1',
  localModel: 'lfm3-audio-2b',
  apiPreset: 'openai',
  apiBaseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  apiModel: 'gpt-4o-mini',
  webSearchEnabled: true,
  defaultSearchEngine: 'auto',
  tavilyApiKey: '',
  wakeWordEnabled: true,
  wakeWordTimeoutSeconds: 10,
  sttEngine: 'auto',
};

let legacySecretsSnapshot: { apiKey: string; tavilyApiKey: string } | null = null;

function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const legacyApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
      const legacyTavilyKey = typeof parsed.tavilyApiKey === 'string' ? parsed.tavilyApiKey.trim() : '';
      if (legacyApiKey || legacyTavilyKey) {
        legacySecretsSnapshot = { apiKey: legacyApiKey, tavilyApiKey: legacyTavilyKey };
      }
      const cleanPetName = sanitizeCompanionName(parsed.petName, defaultProfile.petName);
      const cleanUserName = sanitizeCompanionName(parsed.userName, defaultProfile.userName);
      const loaded: UserProfile = {
        ...defaultProfile,
        ...parsed,
        petName: cleanPetName,
        userName: cleanUserName,
        apiKey: legacyApiKey,
        tavilyApiKey: legacyTavilyKey,
      };
      if (cleanPetName !== parsed.petName || cleanUserName !== parsed.userName) {
        saveProfileToStorage(loaded);
      }
      return loaded;
    }
  } catch (err) {
    console.warn('Failed to load user profile:', err);
  }
  return defaultProfile;
}

function saveProfileToStorage(profile: UserProfile) {
  try {
    // Strip secrets so API keys are never persisted in plaintext localStorage
    const sanitized: UserProfile = {
      ...profile,
      apiKey: '',
      tavilyApiKey: '',
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch (err) {
    console.warn('Failed to save user profile:', err);
  }
}

async function persistSecureKeysToOS(apiKey?: string, tavilyApiKey?: string) {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_secure_keys', {
      apiKey: apiKey !== undefined ? apiKey : null,
      tavilyApiKey: tavilyApiKey !== undefined ? tavilyApiKey : null,
    });
  } catch (err) {
    console.warn('Secure credential save skipped (non-Tauri or error):', err);
  }
}

function createProfileStore() {
  const { subscribe, update } = writable<UserProfile>(loadProfile());

  async function initSecureKeys() {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const existing = await invoke<{ api_key: string; tavily_api_key: string }>('get_secure_keys');

      let resolvedApiKey = existing?.api_key || '';
      let resolvedTavilyKey = existing?.tavily_api_key || '';

      // Migrate any legacy plaintext keys from localStorage into OS Keychain / DPAPI Vault
      if (legacySecretsSnapshot) {
        const migApi = !resolvedApiKey && legacySecretsSnapshot.apiKey ? legacySecretsSnapshot.apiKey : undefined;
        const migTavily = !resolvedTavilyKey && legacySecretsSnapshot.tavilyApiKey ? legacySecretsSnapshot.tavilyApiKey : undefined;
        if (migApi !== undefined || migTavily !== undefined) {
          await invoke('set_secure_keys', {
            apiKey: migApi ?? null,
            tavilyApiKey: migTavily ?? null,
          });
          if (migApi !== undefined) resolvedApiKey = migApi;
          if (migTavily !== undefined) resolvedTavilyKey = migTavily;
        }
        legacySecretsSnapshot = null;
      }

      update((prev) => {
        const next: UserProfile = {
          ...prev,
          apiKey: resolvedApiKey || prev.apiKey,
          tavilyApiKey: resolvedTavilyKey || prev.tavilyApiKey,
        };
        // Scrub plaintext keys from localStorage now that OS vault holds them
        saveProfileToStorage(next);
        return next;
      });
    } catch {
      // Non-Tauri browser preview: keep in-memory / default values
    }
  }

  if (typeof window !== 'undefined') {
    void initSecureKeys();
  }

  return {
    subscribe,
    completeOnboarding: (petName: string, userName: string, avatar?: AvatarType) => {
      update((prev) => {
        const next: UserProfile = {
          ...prev,
          petName: sanitizeCompanionName(petName, 'Mochi'),
          userName: sanitizeCompanionName(userName, 'Friend'),
          avatar: avatar ?? prev.avatar,
          onboardingCompleted: true,
        };
        saveProfileToStorage(next);
        return next;
      });
    },
    updateProfile: (partial: Partial<UserProfile>) => {
      if (partial.apiKey !== undefined || partial.tavilyApiKey !== undefined) {
        void persistSecureKeysToOS(partial.apiKey, partial.tavilyApiKey);
      }
      const sanitizedPartial: Partial<UserProfile> = { ...partial };
      if (sanitizedPartial.petName !== undefined) {
        sanitizedPartial.petName = sanitizeCompanionName(sanitizedPartial.petName, 'Mochi');
      }
      if (sanitizedPartial.userName !== undefined) {
        sanitizedPartial.userName = sanitizeCompanionName(sanitizedPartial.userName, 'Friend');
      }
      update((prev) => {
        const next: UserProfile = { ...prev, ...sanitizedPartial };
        saveProfileToStorage(next);
        return next;
      });
    },
    removeCustomAvatar: () => {
      update((prev) => {
        const next: UserProfile = {
          ...prev,
          avatar: prev.avatar === 'custom_vrm' ? 'vrm' : prev.avatar,
        };
        delete next.customVrmUrl;
        delete next.customVrmName;
        saveProfileToStorage(next);
        return next;
      });
    },
    resetOnboarding: () => {
      update((prev) => {
        const next: UserProfile = { ...prev, onboardingCompleted: false };
        saveProfileToStorage(next);
        return next;
      });
    },
    getSnapshot: () => get({ subscribe }),
  };
}

export const profileStore = createProfileStore();
