import { profileStore } from './profile';
import { tasksStore, wellnessStore } from './assistant';
import { mood } from './mood';
import { performWebSearch } from './webSearch';
import { gamificationStore } from './gamification';

export interface MorningBriefingData {
  dateStr: string;
  dayOfWeek: string;
  weatherSummary: string;
  temperature: string;
  city: string;
  pendingTasks: string[];
  totalTasksCount: number;
  waterCount: number;
  quote: string;
  spokenText: string;
}

const BRIEFING_KEY = 'mochi_last_briefing_date';

const DAILY_QUOTES = [
  'Small daily efforts compound into extraordinary results. Take it one step at a time! 🌟',
  'Take a deep breath and start gently. You are more capable than you know! ✨',
  'Focus on progress over perfection. Today is full of fresh possibilities! 🌸',
  'Celebrate every tiny win today, and remember to pause for water and fresh air! 🍵',
  'Your calm mind is the ultimate weapon against your challenges. You got this! 💫',
  'Plant seeds of curiosity today and watch your ideas bloom! 🍡',
  'Productivity is about rhythm, not rushing. Pace yourself with kindness! 🌈',
];

export function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shouldOfferMorningBriefing(): boolean {
  try {
    const today = getTodayKey();
    const lastDate = localStorage.getItem(BRIEFING_KEY);
    if (lastDate === today) return false;

    const hour = new Date().getHours();
    // Offer morning briefing between 5:00 AM and 12:30 PM
    return hour >= 5 && hour <= 12;
  } catch {
    return false;
  }
}

export function markBriefingCompleted(): void {
  try {
    localStorage.setItem(BRIEFING_KEY, getTodayKey());
  } catch (e) {
    console.warn('Failed marking briefing completed:', e);
  }
}

export async function fetchMorningBriefing(customCity?: string): Promise<MorningBriefingData> {
  const profile = profileStore.getSnapshot();
  const userName = profile.userName || 'Friend';
  const city = (customCity || profile.userCity || 'Jakarta').trim();

  // Date formatting
  const now = new Date();
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const dayOfWeek = dayNames[now.getDay()];
  const dateStr = `${dayOfWeek}, ${monthNames[now.getMonth()]} ${now.getDate()}`;

  // Tasks
  const allTasks = tasksStore.getTasks();
  const pending = allTasks.filter((t) => !t.completed).map((t) => t.text);

  // Wellness
  const wellness = wellnessStore.getState();

  // Pick quote
  const dayOfYear = Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 0).getTime()) / 86400000);
  const quote = DAILY_QUOTES[dayOfYear % DAILY_QUOTES.length];

  // Weather lookup
  let weatherSummary = 'Clear & Pleasant';
  let temperature = '26°C';

  try {
    const searchRes = await performWebSearch(`weather in ${city}`, { maxResults: 1 });
    if (searchRes && searchRes.results && searchRes.results.length > 0) {
      const snip = searchRes.results[0].snippet;
      weatherSummary = snip;
      const tempMatch = snip.match(/([+-]?\d+°?[CF])/i);
      if (tempMatch) {
        temperature = tempMatch[1];
      }
    }
  } catch (err) {
    console.warn('Morning weather fetch skipped:', err);
  }

  // Construct short, warm spoken message (2-3 sentences for TTS)
  let tasksSentence = '';
  if (pending.length === 0) {
    tasksSentence = 'Your to-do list is clean and open!';
  } else if (pending.length === 1) {
    tasksSentence = `You have 1 task queued: "${pending[0]}".`;
  } else {
    tasksSentence = `You have ${pending.length} tasks lined up, starting with "${pending[0]}".`;
  }

  const spokenText = `Good morning ${userName}! ⛅ Today is ${dayOfWeek}. ${city} is around ${temperature}. ${tasksSentence} Let's have a hydrated, productive day! 💧✨`;

  mood.addAffection(15);
  mood.setExcited();
  gamificationStore.awardExpAndCoins(20, 5, 'Morning briefing');
  markBriefingCompleted();

  return {
    dateStr,
    dayOfWeek,
    weatherSummary,
    temperature,
    city,
    pendingTasks: pending,
    totalTasksCount: pending.length,
    waterCount: wellness.waterCount,
    quote,
    spokenText,
  };
}
