export interface ModelAction {
  action: string;
  data: any;
}

export interface ParsedModelTurn {
  cleanText: string;
  actions: ModelAction[];
  mood: string;
}

/**
 * OpenAI-compatible JSON Schema tool definitions supported by OpenAI, Groq,
 * OpenRouter, Ollama, and modern LM Studio models.
 */
export const MOCHI_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'add_task',
      description: 'Add a personal to-do item or reminder to the user task list. Never use for web searches or questions.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'The task description' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'complete_task',
      description: 'Mark an existing task on the user to-do list as completed.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Task text or keywords to match' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_water',
      description: 'Log that the user drank a glass of water.',
      parameters: {
        type: 'object',
        properties: {
          amount: { type: 'number', description: 'Number of glasses (default 1)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_stretch',
      description: 'Log that the user took a posture or stretch break.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_idea',
      description: 'Save a creative idea or brainstorm spark to the Ideas list.',
      parameters: {
        type: 'object',
        properties: {
          content: { type: 'string', description: 'The idea text' },
        },
        required: ['content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_note',
      description: 'Save a quick note to the Notes list.',
      parameters: {
        type: 'object',
        properties: {
          content: { type: 'string', description: 'The note text' },
        },
        required: ['content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_mood',
      description: 'Log the user mood check-in or end-of-work reflection.',
      parameters: {
        type: 'object',
        properties: {
          mood: {
            type: 'string',
            enum: ['great', 'calm', 'tired', 'stressed', 'overwhelmed'],
          },
          note: { type: 'string', description: 'Optional reflection note' },
        },
        required: ['mood'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'start_focus',
      description: 'Start a Pomodoro focus sprint timer.',
      parameters: {
        type: 'object',
        properties: {
          duration: { type: 'number', description: 'Duration in minutes (default 25)' },
          task: { type: 'string', description: 'Optional goal or task name' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the live internet for facts, news, weather, places, restaurants, or current events.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_fetch',
      description: 'Fetch and read the text content of a specific webpage URL.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Full http/https URL' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'capture_screen',
      description: 'Capture and inspect what is currently on the user screen, desktop, code, or error.',
      parameters: {
        type: 'object',
        properties: {
          interactive: { type: 'boolean', description: 'True to let the user select an area' },
          autoAnalyze: { type: 'boolean', description: 'True to analyze immediately' },
          prompt: { type: 'string', description: 'Question or focus for the screen inspection' },
        },
      },
    },
  },
] as const;

const SEARCH_LIKE_TASK_RE = /^(?:find|search|look up|check|browse|recommend)\s+/i;

function normalizeAction(name: string, rawData: any): ModelAction {
  const actName = name.trim().toLowerCase();
  const data = rawData && typeof rawData === 'object' ? rawData : {};

  if (actName === 'add_task') {
    const taskText = typeof rawData === 'string' ? rawData : data.text || '';
    if (SEARCH_LIKE_TASK_RE.test(taskText)) {
      return { action: 'web_search', data: { query: taskText.trim() } };
    }
  }
  return { action: actName, data };
}

/**
 * Fallback parser for legacy [ACTION: name {...}] or [SEARCH ...] bracket tags
 * emitted by smaller local models that do not support structured tool calling.
 */
export function parseLegacyActionTags(content: string): ModelAction[] {
  if (!content) return [];
  const actions: ModelAction[] = [];

  const actionMatch = content.match(/\[ACTION:\s*([a-zA-Z0-9_]+)(?:\s+([\s\S]*?))?\]/i);
  if (actionMatch) {
    const actName = actionMatch[1];
    const rawJson = (actionMatch[2] || '').trim();
    let actData: any = {};
    if (rawJson) {
      try {
        actData = JSON.parse(rawJson);
      } catch {
        const moodMatch = rawJson.match(/["']?mood["']?\s*:\s*["']?([a-zA-Z]+)/);
        if (moodMatch) actData.mood = moodMatch[1];
        const queryMatch = rawJson.match(/["']?query["']?\s*:\s*["']([^"']+)["']/);
        if (queryMatch) actData.query = queryMatch[1];
      }
    }
    actions.push(normalizeAction(actName, actData));
    return actions;
  }

  const searchMatch = content.match(/\[(?:SEARCH|WEB_SEARCH):?\s*["']?([\s\S]*?)["']?\]/i);
  if (searchMatch && searchMatch[1]?.trim()) {
    actions.push({ action: 'web_search', data: { query: searchMatch[1].trim() } });
    return actions;
  }

  const taskMatch = content.match(/\[ADD_TASK:?\s*["']?([\s\S]*?)["']?\]/i);
  if (taskMatch && taskMatch[1]?.trim()) {
    actions.push(normalizeAction('add_task', { text: taskMatch[1].trim() }));
  }

  return actions;
}

function defaultReplyForAction(action: ModelAction, petName: string, targetUser: string): string {
  switch (action.action) {
    case 'log_mood':
      return `Logged your mood reflection, ${targetUser}! Rest well! 🌅`;
    case 'log_water':
      return `Logged your water glass, ${targetUser}! Stay hydrated! 💧`;
    case 'log_stretch':
      return `Awesome stretch break, ${targetUser}! 🧘`;
    case 'add_task':
      return `Added that to your to-dos, ${targetUser}! ✅`;
    case 'complete_task':
      return `Checked that task off for you, ${targetUser}! 🎉`;
    case 'save_idea':
      return `Loved that idea! Saved it to your Ideas list, ${targetUser}! 💡`;
    case 'save_note':
      return `Saved that note for you, ${targetUser}! 📝`;
    case 'start_focus':
      return `Starting your focus sprint, ${targetUser}! 🍅`;
    case 'web_search':
      return `Searching the web for you, ${targetUser}! 🌐`;
    case 'web_fetch':
      return `Reading that page for you, ${targetUser}! 🌐`;
    case 'capture_screen':
      return `Looking at your screen right now, ${targetUser}! 📸`;
    default:
      return `${petName} is right here with you, ${targetUser}! 🍡`;
  }
}

function inferMoodFromText(text: string): string {
  const lower = text.toLowerCase();
  if (/(?:yay|awesome|great|idea|spark|excited|!)/.test(lower)) return 'excited';
  if (/(?:tired|sleep|rest|night|unwind)/.test(lower)) return 'sleepy';
  if (/(?:tea|water|hydrate|relax|calm|steady)/.test(lower)) return 'chilling';
  return 'happy';
}

export function extractActionsFromMessage(
  message: any,
  petName: string,
  targetUser: string,
  fixSelfAddressingFn: (text: string, petName: string, userName: string) => string
): ParsedModelTurn {
  const actions: ModelAction[] = [];

  // 1. Structured OpenAI-compatible tool_calls
  const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
  for (const tc of toolCalls) {
    const fnName = tc?.function?.name;
    if (!fnName) continue;
    let parsedArgs: any = {};
    const rawArgs = tc.function.arguments;
    if (typeof rawArgs === 'string' && rawArgs.trim()) {
      try {
        parsedArgs = JSON.parse(rawArgs);
      } catch {
        parsedArgs = {};
      }
    } else if (rawArgs && typeof rawArgs === 'object') {
      parsedArgs = rawArgs;
    }
    actions.push(normalizeAction(fnName, parsedArgs));
  }

  const rawContent =
    typeof message?.content === 'string'
      ? message.content
          .replace(/<\|channel>thought[\s\S]*?<channel\|>/gi, '')
          .replace(/<(?:think|thought)>[\s\S]*?<\/(?:think|thought)>/gi, '')
          .replace(/<\|thought\|>[\s\S]*?<\|thought\|>/gi, '')
          .replace(/^\s*(?:<(?:think|thought)>|<\|channel>thought)[\s\S]*$/i, '')
      : '';

  // 2. Legacy bracket-tag fallback when model didn't emit tool_calls
  if (actions.length === 0 && rawContent) {
    actions.push(...parseLegacyActionTags(rawContent));
  }

  let cleanText = rawContent
    .replace(/\[(?:ACTION|[A-Z_]+):?[\s\S]*?\]/gi, '')
    .trim()
    .replace(/^[*_`~"'\s]+|[*_`~"'\s]+$/g, '');

  cleanText = fixSelfAddressingFn(cleanText, petName, targetUser);

  if (!cleanText && actions.length > 0) {
    cleanText = defaultReplyForAction(actions[0], petName, targetUser);
  }

  return {
    cleanText,
    actions,
    mood: inferMoodFromText(cleanText),
  };
}
