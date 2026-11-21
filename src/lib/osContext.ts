import { writable, get } from 'svelte/store';
import { invoke } from '@tauri-apps/api/core';

export type AppCategory = 'code' | 'work' | 'distraction' | 'browser' | 'other';

export interface ActiveAppDetails {
  appName: string;
  windowTitle: string;
  category: AppCategory;
  lastChecked: number;
  timeInAppSeconds: number;
}

const DISTRACTION_NAMES = [
  'youtube',
  'twitter',
  'x.com',
  'reddit',
  'netflix',
  'twitch',
  'tiktok',
  'instagram',
  'facebook',
  'discord',
  'steam',
  'epic games',
];

const CODE_NAMES = [
  'code',
  'cursor',
  'xcode',
  'intellij',
  'webstorm',
  'pycharm',
  'sublime',
  'terminal',
  'iterm',
  'warp',
  'alacritty',
  'kitty',
  'rustrover',
  'android studio',
  'antigravity',
  'powershell',
  'pwsh',
  'windowsterminal',
  'cmd',
  'devenv',
];

const WORK_NAMES = [
  'slack',
  'teams',
  'notion',
  'linear',
  'figma',
  'jira',
  'confluence',
  'docs',
  'sheets',
  'slides',
  'pages',
  'keynote',
  'numbers',
  'zoom',
  'winword',
  'excel',
  'powerpnt',
  'outlook',
];

const BROWSER_NAMES = [
  'safari',
  'chrome',
  'edge',
  'arc',
  'firefox',
  'brave',
  'opera',
  'vivaldi',
];

export function categorizeApp(appName: string, windowTitle: string): AppCategory {
  const nameLower = (appName || '').toLowerCase();
  const titleLower = (windowTitle || '').toLowerCase();

  // 1. Check distraction first (e.g. YouTube in browser window title or app name)
  for (const d of DISTRACTION_NAMES) {
    if (nameLower.includes(d) || titleLower.includes(d)) {
      return 'distraction';
    }
  }

  // 2. Check code
  for (const c of CODE_NAMES) {
    if (nameLower.includes(c) || titleLower.includes(c)) {
      return 'code';
    }
  }

  // 3. Check work tools
  for (const w of WORK_NAMES) {
    if (nameLower.includes(w) || titleLower.includes(w)) {
      return 'work';
    }
  }

  // 4. Check general browsers
  for (const b of BROWSER_NAMES) {
    if (nameLower.includes(b)) {
      return 'browser';
    }
  }

  return 'other';
}

const initialApp: ActiveAppDetails = {
  appName: 'Desktop',
  windowTitle: '',
  category: 'other',
  lastChecked: Date.now(),
  timeInAppSeconds: 0,
};

function createActiveAppStore() {
  const { subscribe, set, update } = writable<ActiveAppDetails>(initialApp);

  let intervalId: number | null = null;
  let currentAppName = 'Desktop';
  let appEnteredTimestamp = Date.now();
  let distractionNudgeCooldown = 0;

  async function poll() {
    try {
      const res = await invoke<{ app_name: string; window_title: string }>('get_active_app');
      const appName = res.app_name || 'Desktop';
      const windowTitle = res.window_title || '';
      const category = categorizeApp(appName, windowTitle);

      const now = Date.now();
      if (appName !== currentAppName) {
        currentAppName = appName;
        appEnteredTimestamp = now;
      }

      const timeInAppSeconds = Math.floor((now - appEnteredTimestamp) / 1000);

      set({
        appName,
        windowTitle,
        category,
        lastChecked: now,
        timeInAppSeconds,
      });

      return { appName, windowTitle, category, timeInAppSeconds };
    } catch (e) {
      // In dev or non-tauri environment, keep fallback
      return null;
    }
  }

  return {
    subscribe,
    poll,
    startMonitoring: (intervalMs = 4000) => {
      if (intervalId) return;
      poll();
      intervalId = window.setInterval(poll, intervalMs);
    },
    stopMonitoring: () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    },
    getCurrentApp: () => get({ subscribe }),
    canTriggerDistractionNudge: () => {
      const now = Date.now();
      if (now > distractionNudgeCooldown) {
        distractionNudgeCooldown = now + 90000; // 90 seconds cooldown between spoken nudges
        return true;
      }
      return false;
    },
  };
}

export const activeAppStore = createActiveAppStore();
