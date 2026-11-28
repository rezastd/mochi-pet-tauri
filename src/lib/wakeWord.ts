/**
 * Wake Word Evaluator & Conversational Turn Classifier
 * Detects wake phrases (e.g. "Hey Matcha", "Hey Yuki", "Yuki"), extracts user intent,
 * and handles dismissals ("go to sleep", "nevermind", "bye").
 */

export interface WakeWordResult {
  /** True if the utterance addresses the companion by name or wake phrase */
  hasWakeWord: boolean;
  /** True if the utterance ONLY consisted of the wake phrase (e.g. "Hey Matcha!") */
  isOnlyWakeWord: boolean;
  /** True if the user asked to sleep or dismiss the conversation */
  isDismissal: boolean;
  /** The clean query with wake words and companion names stripped out */
  cleanQuery: string;
}

const DISMISSAL_REGEX =
  /^(?:go\s+to\s+sleep|sleep|goodbye|bye\s+bye|bye|never\s*mind|nevermind|dismissed|stop\s+listening|quiet|cancel)(?:[.,!?\s]|$)/i;

const GREETING_PREFIX_WORDS = '(?:hey|hi|hello|ok|okay|yo|dear|sup|ay|oi|halo|hallo)';
const PREFIX_GROUP = `(?:${GREETING_PREFIX_WORDS}[\\s,.:;!?-]+)?`;

const PRESET_PHONETIC_VARIANTS: Record<string, string[]> = {
  mochi: ['mochi', 'mo chi', 'moshi', 'motchi', 'moti', 'mochee', 'moche', 'moji'],
  matcha: ['matcha', 'macha', 'mat cha', 'mocha', 'matsu', 'maca'],
  yuki: [
    'yuki',
    'yukie',
    'yuky',
    'youki',
    'you key',
    'you ki',
    'yookie',
    'yooky',
    'yucky',
    'uki',
    'ukey',
    'yugi',
    'euki',
    'juki',
    'yu ki',
  ],
  boba: ['boba', 'bo ba', 'bobba', 'bobo', 'buba', 'bova'],
  koko: ['koko', 'ko ko', 'coco', 'cocoa', 'kokoa'],
  qiqi: ['qiqi', 'qi qi', 'chichi', 'chi chi', 'cheechee', 'kiki', 'ki ki'],
  mina: ['mina', 'mi na', 'meena', 'mena'],
};

const FUZZY_STOPWORDS = new Set([
  'you',
  'your',
  'yes',
  'yeah',
  'yep',
  'hey',
  'hi',
  'hello',
  'ok',
  'okay',
  'there',
  'lucky',
  'cookie',
  'good',
  'morning',
  'night',
  'thanks',
  'thank',
  'please',
  'sorry',
  'buddy',
  'friend',
  'guys',
  'man',
  'bro',
  'dude',
  'everyone',
  'what',
  'that',
  'this',
  'with',
  'from',
  'have',
  'just',
  'like',
  'well',
  'here',
  'they',
  'them',
  'then',
  'when',
  'wait',
  'stop',
  'done',
  'help',
  'open',
  'show',
  'tell',
  'read',
  'play',
  'work',
  'test',
  'name',
  'call',
  'talk',
  'chat',
  'wake',
  'note',
  'task',
  'idea',
  'mood',
  'code',
  'find',
  'home',
  'page',
  'news',
  'cool',
  'nice',
  'fine',
  'sure',
  'nope',
]);

function sanitizeWakeName(name: string): string {
  return (name || '')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
    .replace(/[\u2600-\u27BF\uFE0E\uFE0F\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function addNameAndVariants(target: Set<string>, raw: string, includeMatchVariant: boolean) {
  const clean = sanitizeWakeName(raw).toLowerCase();
  if (!clean) return;
  target.add(clean);
  if (clean.includes(' ')) {
    target.add(clean.replace(/\s+/g, ''));
  }
  const preset = PRESET_PHONETIC_VARIANTS[clean];
  if (preset) {
    for (const v of preset) {
      target.add(v);
    }
  }
  if (clean === 'matcha' && includeMatchVariant) {
    target.add('match');
  }
}

function phoneticKey(word: string): string {
  const ascii = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!ascii) return '';
  return ascii
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/c(?![eiy])/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/ou|oo|ew|ue/g, 'u')
    .replace(/ee|ie|ey|ea/g, 'i')
    .replace(/y$/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function matchesFuzzyTarget(
  candidateLetters: string,
  targetKey: string,
  hasGreetingPrefix: boolean,
  isStandalone: boolean
): boolean {
  if (!candidateLetters || FUZZY_STOPWORDS.has(candidateLetters)) {
    return false;
  }
  const candKey = phoneticKey(candidateLetters);
  if (candKey.length < 3) return false;
  if (candKey === targetKey) return true;

  if (
    (hasGreetingPrefix || isStandalone) &&
    targetKey.length >= 4 &&
    Math.abs(candKey.length - targetKey.length) <= 1
  ) {
    const maxDist = targetKey.length >= 6 ? 2 : 1;
    if (levenshtein(candKey, targetKey) <= maxDist) {
      return true;
    }
  }
  return false;
}

function trimEdgePunct(s: string): string {
  return s.replace(/^[,\s.!?:;\-]+|[,\s.!?:;\-]+$/g, '').trim();
}

function tryFuzzyWakeMatch(text: string, rawName: string): WakeWordResult | null {
  const targetLetters = rawName.toLowerCase().replace(/[^a-z]/g, '');
  const targetKey = phoneticKey(targetLetters);
  if (targetKey.length < 3) return null;

  // 1. Start of utterance (with optional greeting prefix)
  const startPrefixRe = new RegExp(`^(?:(${GREETING_PREFIX_WORDS})[\\s,.:;!?-]+)?(.+)$`, 'i');
  const sp = text.match(startPrefixRe);
  if (sp) {
    const hasPrefix = Boolean(sp[1]);
    const rest = (sp[2] || '').trim();

    // 2-token merged candidate at start (e.g. "you key")
    const twoTok = rest.match(/^([^\s,.:;!?-]+)[\s,.:;!?-]+([^\s,.:;!?-]+)([\s\S]*)$/);
    if (twoTok) {
      const w1 = twoTok[1].toLowerCase().replace(/[^a-z]/g, '');
      const w2 = twoTok[2].toLowerCase().replace(/[^a-z]/g, '');
      const combined = w1 + w2;
      const remaining = trimEdgePunct(twoTok[3] || '');
      if (
        w1.length >= 2 &&
        w2.length >= 2 &&
        combined.length >= 3 &&
        matchesFuzzyTarget(combined, targetKey, hasPrefix, remaining.length === 0)
      ) {
        return {
          hasWakeWord: true,
          isOnlyWakeWord: remaining.length === 0,
          isDismissal: false,
          cleanQuery: remaining,
        };
      }
    }

    // 1-token candidate at start (e.g. "Hey Luma, open notes")
    const oneTok = rest.match(/^([^\s,.:;!?-]+)([\s\S]*)$/);
    if (oneTok) {
      const w1 = oneTok[1].toLowerCase().replace(/[^a-z]/g, '');
      const remaining = trimEdgePunct(oneTok[2] || '');
      if (matchesFuzzyTarget(w1, targetKey, hasPrefix, remaining.length === 0)) {
        return {
          hasWakeWord: true,
          isOnlyWakeWord: remaining.length === 0,
          isDismissal: false,
          cleanQuery: remaining,
        };
      }
    }
  }

  // 2. End of utterance (2-token and 1-token)
  const endTwoRe = new RegExp(
    `^(.*?)[\\s,.:;!?-]+(?:(${GREETING_PREFIX_WORDS})[\\s,.:;!?-]+)?([^\\s,.:;!?-]+)[\\s,.:;!?-]+([^\\s,.:;!?-]+)[\\s,.:;!?-]*$`,
    'i'
  );
  const et = text.match(endTwoRe);
  if (et) {
    const remaining = trimEdgePunct(et[1] || '');
    const hasPrefix = Boolean(et[2]);
    const w1 = et[3].toLowerCase().replace(/[^a-z]/g, '');
    const w2 = et[4].toLowerCase().replace(/[^a-z]/g, '');
    const combined = w1 + w2;
    if (
      w1.length >= 2 &&
      w2.length >= 2 &&
      combined.length >= 3 &&
      matchesFuzzyTarget(combined, targetKey, hasPrefix, remaining.length === 0)
    ) {
      return {
        hasWakeWord: true,
        isOnlyWakeWord: remaining.length === 0,
        isDismissal: false,
        cleanQuery: remaining,
      };
    }
  }

  const endOneRe = new RegExp(
    `^(.*?)[\\s,.:;!?-]+(?:(${GREETING_PREFIX_WORDS})[\\s,.:;!?-]+)?([^\\s,.:;!?-]+)[\\s,.:;!?-]*$`,
    'i'
  );
  const eo = text.match(endOneRe);
  if (eo) {
    const remaining = trimEdgePunct(eo[1] || '');
    const hasPrefix = Boolean(eo[2]);
    const w1 = eo[3].toLowerCase().replace(/[^a-z]/g, '');
    if (matchesFuzzyTarget(w1, targetKey, hasPrefix, remaining.length === 0)) {
      return {
        hasWakeWord: true,
        isOnlyWakeWord: remaining.length === 0,
        isDismissal: false,
        cleanQuery: remaining,
      };
    }
  }

  return null;
}

export function evaluateWakeWord(
  transcript: string,
  petName: string,
  aliases: string[] = []
): WakeWordResult {
  const text = transcript.trim();
  if (!text) {
    return { hasWakeWord: false, isOnlyWakeWord: false, isDismissal: false, cleanQuery: '' };
  }

  // 1. Check for dismissal commands ("go to sleep", "nevermind", "bye")
  const strippedPunct = trimEdgePunct(text);
  if (DISMISSAL_REGEX.test(strippedPunct)) {
    return { hasWakeWord: false, isOnlyWakeWord: false, isDismissal: true, cleanQuery: '' };
  }

  // 2. Build collection of acceptable companion name variants
  const rawName = sanitizeWakeName(petName) || 'Mochi';
  const isMatchaPrimary = rawName.toLowerCase() === 'matcha';
  const nameVariants = new Set<string>();

  addNameAndVariants(nameVariants, rawName, isMatchaPrimary);
  addNameAndVariants(nameVariants, 'mochi', false);
  addNameAndVariants(nameVariants, 'matcha', isMatchaPrimary);

  for (const alias of aliases) {
    if (alias && alias.trim()) {
      addNameAndVariants(nameVariants, alias, isMatchaPrimary);
    }
  }

  // Escape regex special chars and sort longest first so compound words match cleanly
  const pattern = Array.from(nameVariants)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

  // Pattern A: Start of sentence: "Hey Yuki, what's up?", "Hey, Yuki.", "Yuki: what time is it?"
  const startRegex = new RegExp(
    `^${PREFIX_GROUP}(?:${pattern})(?=$|[\\s,.:;!?-])[\\s,.:;!?-]*(.*)$`,
    'i'
  );
  const startMatch = text.match(startRegex);
  if (startMatch) {
    const remaining = trimEdgePunct(startMatch[1] || '');
    return {
      hasWakeWord: true,
      isOnlyWakeWord: remaining.length === 0,
      isDismissal: false,
      cleanQuery: remaining,
    };
  }

  // Pattern B: End of sentence: "What's the weather today, Yuki?", "Add a task to call mom, Hey Yuki."
  const endRegex = new RegExp(
    `^(.*?)[\\s,.:;!?-]+${PREFIX_GROUP}(?:${pattern})[\\s,.:;!?-]*$`,
    'i'
  );
  const endMatch = text.match(endRegex);
  if (endMatch) {
    const remaining = trimEdgePunct(endMatch[1] || '');
    return {
      hasWakeWord: true,
      isOnlyWakeWord: remaining.length === 0,
      isDismissal: false,
      cleanQuery: remaining,
    };
  }

  // Pattern C: Anywhere in sentence: "Can you tell me, Yuki, what's 5 plus 5?"
  const middleRegex = new RegExp(
    `(?:^|[\\s,.:;!?-])${PREFIX_GROUP}(?:${pattern})(?=$|[\\s,.:;!?-])`,
    'i'
  );
  if (middleRegex.test(text)) {
    const cleaned = trimEdgePunct(
      text
        .replace(
          new RegExp(
            `(?:^|[\\s,.:;!?-]+)${PREFIX_GROUP}(?:${pattern})(?=$|[\\s,.:;!?-])[\\s,.:;!?-]*`,
            'gi'
          ),
          ' '
        )
        .replace(/\s+/g, ' ')
    );
    return {
      hasWakeWord: true,
      isOnlyWakeWord: cleaned.length === 0,
      isDismissal: false,
      cleanQuery: cleaned,
    };
  }

  // Pattern D: Safe phonetic/fuzzy fallback for custom Latin names (e.g. "Hey Luma" -> "Luna")
  const fuzzyMatch = tryFuzzyWakeMatch(text, rawName);
  if (fuzzyMatch) {
    return fuzzyMatch;
  }

  // No wake word matched
  return {
    hasWakeWord: false,
    isOnlyWakeWord: false,
    isDismissal: false,
    cleanQuery: text,
  };
}
