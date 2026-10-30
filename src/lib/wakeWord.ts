/**
 * Wake Word Evaluator & Conversational Turn Classifier
 * Detects wake phrases (e.g. "Hey Matcha", "Matcha", "Hi Mochi"), extracts user intent,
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
  const strippedPunct = text.replace(/^[,\s.!?:;\-]+|[,\s.!?:;\-]+$/g, '');
  if (DISMISSAL_REGEX.test(strippedPunct)) {
    return { hasWakeWord: false, isOnlyWakeWord: false, isDismissal: true, cleanQuery: '' };
  }

  // 2. Build collection of acceptable companion name variants
  // Always include both 'Mochi' and 'Matcha' (the primary companion names)
  // as well as any configured custom name and its phonetic variations.
  const rawName = (petName || 'Mochi').trim();
  const nameVariants = new Set<string>();

  // Add configured pet name
  nameVariants.add(rawName.toLowerCase());
  if (rawName.includes(' ')) {
    nameVariants.add(rawName.replace(/\s+/g, '').toLowerCase());
  }

  // Always support Mochi & phonetic STT variants (Whisper/WebSpeech)
  nameVariants.add('mochi');
  nameVariants.add('mo chi');
  nameVariants.add('moshi');
  nameVariants.add('motchi');
  nameVariants.add('moti');
  nameVariants.add('mochee');
  nameVariants.add('moche');
  nameVariants.add('moji');

  // Always support Matcha & phonetic STT variants
  nameVariants.add('matcha');
  nameVariants.add('macha');
  nameVariants.add('mat cha');
  nameVariants.add('match');
  nameVariants.add('mocha');
  nameVariants.add('matsu');
  nameVariants.add('maca');

  for (const alias of aliases) {
    if (alias && alias.trim()) {
      const a = alias.trim().toLowerCase();
      nameVariants.add(a);
      if (a.includes(' ')) {
        nameVariants.add(a.replace(/\s+/g, ''));
      }
    }
  }

  // Escape regex special chars and sort longest first so compound words match cleanly
  const pattern = Array.from(nameVariants)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

  // Common greetings/prefixes: "hey", "hi", "hello", "ok", "okay", "yo", "dear", "sup", "ay", "oi", "halo"
  // Allows punctuation immediately following prefix (e.g. "Hey, Matcha" -> "Hey," is matched cleanly)
  const prefixGroup = `(?:(?:hey|hi|hello|ok|okay|yo|dear|sup|ay|oi|halo|hallo)[\\s,.:;!?-]+)?`;

  // Pattern A: Start of sentence: "Hey Matcha, what's up?", "Hey, Matcha.", "Matcha: what time is it?"
  const startRegex = new RegExp(`^${prefixGroup}(?:${pattern})\\b[\\s,.:;!?-]*(.*)$`, 'i');
  const startMatch = text.match(startRegex);
  if (startMatch) {
    const remaining = (startMatch[1] || '').replace(/^[,\s.!?:;\-]+|[,\s.!?:;\-]+$/g, '').trim();
    return {
      hasWakeWord: true,
      isOnlyWakeWord: remaining.length === 0,
      isDismissal: false,
      cleanQuery: remaining,
    };
  }

  // Pattern B: End of sentence: "What's the weather today, Matcha?", "Add a task to call mom, Hey Matcha."
  const endRegex = new RegExp(`^(.*?)[\\s,.:;!?-]+${prefixGroup}(?:${pattern})[\\s,.:;!?-]*$`, 'i');
  const endMatch = text.match(endRegex);
  if (endMatch) {
    const remaining = (endMatch[1] || '').replace(/^[,\s.!?:;\-]+|[,\s.!?:;\-]+$/g, '').trim();
    return {
      hasWakeWord: true,
      isOnlyWakeWord: remaining.length === 0,
      isDismissal: false,
      cleanQuery: remaining,
    };
  }

  // Pattern C: Anywhere in sentence: "Can you tell me, Matcha, what's 5 plus 5?"
  const middleRegex = new RegExp(`\\b${prefixGroup}(?:${pattern})\\b`, 'i');
  if (middleRegex.test(text)) {
    const cleaned = text
      .replace(new RegExp(`\\b${prefixGroup}(?:${pattern})\\b[\\s,.:;!?-]*`, 'gi'), ' ')
      .replace(/^[,\s.!?:;\-]+|[,\s.!?:;\-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      hasWakeWord: true,
      isOnlyWakeWord: cleaned.length === 0,
      isDismissal: false,
      cleanQuery: cleaned,
    };
  }

  // No wake word matched
  return {
    hasWakeWord: false,
    isOnlyWakeWord: false,
    isDismissal: false,
    cleanQuery: text,
  };
}
