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
  | 'vrm'
  | 'qiqi'
  | 'custom_vrm';
export type ModelMode = 'local' | 'api';
export type ApiPreset = 'openai' | 'groq' | 'openrouter' | 'custom';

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
}

const STORAGE_KEY = 'mochi_user_profile_v1';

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
};

function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return { ...defaultProfile, ...JSON.parse(raw) };
    }
  } catch (err) {
    console.warn('Failed to load user profile:', err);
  }
  return defaultProfile;
}

function saveProfileToStorage(profile: UserProfile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch (err) {
    console.warn('Failed to save user profile:', err);
  }
}

function createProfileStore() {
  const { subscribe, set, update } = writable<UserProfile>(loadProfile());

  return {
    subscribe,
    completeOnboarding: (petName: string, userName: string, avatar?: AvatarType) => {
      update((prev) => {
        const next: UserProfile = {
          ...prev,
          petName: petName.trim() || 'Mochi',
          userName: userName.trim() || 'Friend',
          avatar: avatar ?? prev.avatar,
          onboardingCompleted: true,
        };
        saveProfileToStorage(next);
        return next;
      });
    },
    updateProfile: (partial: Partial<UserProfile>) => {
      update((prev) => {
        const next: UserProfile = { ...prev, ...partial };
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
