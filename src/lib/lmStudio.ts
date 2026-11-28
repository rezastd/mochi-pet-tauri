import { profileStore } from './profile';
import { memoryStore, formatMemoriesForPrompt, extractMemoryHeuristic } from './memory';
import { activeAppStore } from './osContext';
import { MOCHI_TOOLS, extractActionsFromMessage, type ModelAction } from './tools';

const MOCHI_SERVER_HTTP = 'http://localhost:8765';
const unsupportedToolModels = new Set<string>();

export interface ModelQueryOptions {
  mode?: 'local' | 'api';
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

export function safeUserName(userName: string, petName: string): string {
  const u = (userName || 'Friend').trim();
  const p = (petName || 'Mochi').trim();
  if (!u || u.toLowerCase() === p.toLowerCase()) {
    return 'Friend';
  }
  return u;
}

/**
 * Prevents small models from greeting the user with the companion's own name
 * (e.g. "Hi Matcha!" -> "Hi <userName>!").
 */
export function fixSelfAddressing(text: string, petName: string, userName: string): string {
  if (!text || !petName) return text;
  const targetUser = safeUserName(userName, petName);
  const names = new Set<string>();
  if (petName.trim()) names.add(petName.trim());
  names.add('Matcha');
  names.add('Mochi');
  const escapedNames = Array.from(names)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

  // 1. "Hi Matcha", "Hello, Matcha", "Hey there Matcha", "Good morning Matcha"
  const greetRegex = new RegExp(
    `\\b(hi|hello|hey|yo|hiya|howdy|morning|afternoon|evening|there|dear|welcome|greetings|thanks|thank you)(\\s+there)?,?\\s+(?:${escapedNames})\\b`,
    'gi'
  );
  let cleaned = text.replace(greetRegex, (_match, g1, g2) => `${g1}${g2 || ''} ${targetUser}`);

  // 2. Trailing ", Matcha!" or ", Matcha?"
  const tailRegex = new RegExp(`,\\s*(?:${escapedNames})(?=[!?.\\s]|$)`, 'gi');
  cleaned = cleaned.replace(tailRegex, `, ${targetUser}`);

  return cleaned;
}

function resolveModelConfig(opts?: ModelQueryOptions) {
  const p = profileStore.getSnapshot();
  const mode = opts?.mode || p.modelMode || 'local';
  if (mode === 'api') {
    return {
      mode: 'api' as const,
      baseUrl: (opts?.baseUrl || p.apiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      apiKey: opts?.apiKey !== undefined ? opts.apiKey : p.apiKey,
      model: opts?.model || p.apiModel || 'gpt-4o-mini',
    };
  }
  return {
    mode: 'local' as const,
    baseUrl: (opts?.baseUrl || p.localUrl || 'http://localhost:1234/v1').replace(/\/+$/, ''),
    apiKey: '',
    model: opts?.model || p.localModel || 'lfm3-audio-2b',
  };
}

export async function checkLMStudioStatus(opts?: ModelQueryOptions): Promise<{
  connected: boolean;
  model: string;
  models: string[];
}> {
  const cfg = resolveModelConfig(opts);

  if (cfg.mode === 'api') {
    // If an API key is set, check with a lightweight model list or ping
    if (!cfg.apiKey.trim()) {
      return { connected: false, model: cfg.model, models: [] };
    }
    try {
      const resp = await fetch(`${cfg.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${cfg.apiKey.trim()}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        const models: string[] = (data.data || []).map((m: any) => m.id).filter(Boolean);
        return { connected: true, model: cfg.model, models };
      }
    } catch {}
    return { connected: false, model: cfg.model, models: [] };
  }

  // 1. Try via Mochi Python Server (http://localhost:8765/health)
  try {
    const resp = await fetch(`${MOCHI_SERVER_HTTP}/health`);
    if (resp.ok) {
      const data = await resp.json();
      if (data.lm_studio_connected) {
        const models: string[] = data.models || [];
        const model = models.includes(cfg.model)
          ? cfg.model
          : data.model || models[0] || cfg.model;
        return { connected: true, model, models };
      }
    }
  } catch {}

  // 2. Try via Tauri Rust backend (zero CORS)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<string>('lm_studio_models', { baseUrl: cfg.baseUrl });
    const data = JSON.parse(raw);
    const models: string[] = (data.data || []).map((m: any) => m.id).filter(Boolean);
    if (models.length > 0) {
      const model = models.includes(cfg.model) ? cfg.model : models[0];
      return { connected: true, model, models };
    }
  } catch {}

  return { connected: false, model: cfg.model, models: [] };
}

export async function pingLMStudioInference(
  petName: string,
  userName: string,
  model?: string,
  options?: ModelQueryOptions
): Promise<{
  ok: boolean;
  elapsedSec: string;
  model: string;
  reply: string;
  error?: string;
}> {
  const cfg = resolveModelConfig({ ...options, model: model || options?.model });
  const targetUser = safeUserName(userName, petName);
  const start = Date.now();

  // 1. Try via Mochi Python Server (/api/ping)
  try {
    const resp = await fetch(`${MOCHI_SERVER_HTTP}/api/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_name: targetUser,
        pet_name: petName,
        base_url: cfg.baseUrl,
        api_key: cfg.apiKey,
        model: cfg.model,
      }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.ok) {
        const reply = fixSelfAddressing(data.reply || '', petName, targetUser);
        return {
          ok: true,
          elapsedSec: String(data.elapsed_sec ?? ((Date.now() - start) / 1000).toFixed(2)),
          model: data.model || cfg.model,
          reply,
        };
      }
    }
  } catch {}

  // 2. Try via Tauri Rust backend (curl POST with optional auth header)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = {
      model: cfg.model,
      messages: [
        {
          role: 'system',
          content: `Your name is ${petName}. You are a cute desktop companion for ${targetUser}. Always address the human as ${targetUser}, never as ${petName}. Reply in 1 short, cute sentence.`,
        },
        { role: 'user', content: `Hey ${petName}!` },
        {
          role: 'assistant',
          content: `Hi ${targetUser}! I'm ${petName}, ready and running live for you!`,
        },
        { role: 'user', content: 'Ping! Confirm you are live and ready!' },
      ],
      max_tokens: 45,
      temperature: 0.7,
    };
    const raw = await invoke<string>('lm_studio_chat', {
      payloadJson: JSON.stringify(payload),
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey || null,
    });
    const elapsedSec = ((Date.now() - start) / 1000).toFixed(2);
    const data = JSON.parse(raw);
    if (data.error) {
      return {
        ok: false,
        elapsedSec,
        model: cfg.model,
        reply: '',
        error: typeof data.error === 'string' ? data.error : JSON.stringify(data.error),
      };
    }
    const rawReply = data.choices?.[0]?.message?.content?.trim() || '';
    const cleanReply = fixSelfAddressing(
      rawReply.replace(/\[ACTION:[\s\S]*?\]/gi, '').trim(),
      petName,
      targetUser
    );
    return {
      ok: true,
      elapsedSec,
      model: data.model || cfg.model,
      reply: cleanReply,
    };
  } catch (err: any) {
    return {
      ok: false,
      elapsedSec: ((Date.now() - start) / 1000).toFixed(2),
      model: cfg.model,
      reply: '',
      error: err?.message || String(err),
    };
  }
}

export async function queryLMStudioBackend(
  prompt: string,
  petName: string,
  userName: string,
  systemOverride?: string,
  maxTokens = 90,
  options?: ModelQueryOptions
): Promise<{ ok: boolean; text: string; model: string; actions?: ModelAction[]; mood?: string }> {
  const cfg = resolveModelConfig(options);
  const targetUser = safeUserName(userName, petName);

  // 1. Primary path: Tauri Rust backend (zero CORS, direct tool calling, keeps API keys in-app)
  try {
    const { invoke } = await import('@tauri-apps/api/core');

    // Extract and learn memories in background
    try {
      extractMemoryHeuristic(prompt);
    } catch {}

    const relevantMems = memoryStore.getRelevantMemories(prompt, 3);
    const memPromptBlock = formatMemoriesForPrompt(relevantMems);
    const activeApp = activeAppStore.getCurrentApp();
    const appPromptBlock =
      activeApp && activeApp.appName !== 'Desktop'
        ? `\n[User's Active Window: ${activeApp.appName} - "${activeApp.windowTitle || 'Active'}"]\n`
        : '';

    const sysPrompt =
      systemOverride ||
      `Your name is ${petName}. You are a sweet, cute desktop companion for ${targetUser}. CRITICAL: Your name is ${petName}, and the human's name is ${targetUser}. When ${targetUser} says 'Hey ${petName}', greet them back as 'Hi ${targetUser}!' — NEVER call the human ${petName}! Reply in 1 short, cheerful sentence. Use the provided tools ONLY when ${targetUser} explicitly wants an action (add/complete task, log water/stretch/mood, start focus, save note/idea, search the web, fetch a URL, or inspect their screen). Never add a search question as a task — call web_search instead.\n${memPromptBlock}${appPromptBlock}`;

    const messages = [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: `Hey ${petName}!` },
      {
        role: 'assistant',
        content: `Hi ${targetUser}! I'm ${petName}, so happy to be here with you!`,
      },
      { role: 'user', content: prompt },
    ];

    const modelKey = `${cfg.baseUrl}::${cfg.model}`;
    const canTryTools = !systemOverride && !unsupportedToolModels.has(modelKey);

    const buildPayload = (withTools: boolean) => ({
      model: cfg.model,
      messages,
      max_tokens: maxTokens,
      temperature: 0.7,
      ...(withTools ? { tools: MOCHI_TOOLS, tool_choice: 'auto' } : {}),
    });

    let raw = await invoke<string>('lm_studio_chat', {
      payloadJson: JSON.stringify(buildPayload(canTryTools)),
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey || null,
    });
    let data = JSON.parse(raw);

    // Gracefully fall back if a local model rejects OpenAI `tools` schema
    if (data?.error && canTryTools) {
      unsupportedToolModels.add(modelKey);
      raw = await invoke<string>('lm_studio_chat', {
        payloadJson: JSON.stringify(buildPayload(false)),
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey || null,
      });
      data = JSON.parse(raw);
    }

    const message = data.choices?.[0]?.message;
    if (message && (message.content || (Array.isArray(message.tool_calls) && message.tool_calls.length > 0))) {
      const parsed = extractActionsFromMessage(message, petName, targetUser, fixSelfAddressing);
      const prefix = cfg.mode === 'api' ? 'API' : 'LM Studio';
      return {
        ok: true,
        text: parsed.cleanText,
        model: `${prefix} (${data.model || cfg.model})`,
        actions: parsed.actions,
        mood: parsed.mood,
      };
    }
  } catch (e) {
    console.warn('Tauri model query error, trying companion server fallback:', e);
  }

  // 2. Fallback for browser-only dev preview: Mochi Python Server (/api/chat)
  if (!systemOverride) {
    try {
      const resp = await fetch(`${MOCHI_SERVER_HTTP}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          pet_name: petName,
          user_name: targetUser,
          base_url: cfg.baseUrl,
          api_key: cfg.apiKey,
          model: cfg.model,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.text && data.source !== 'fallback') {
          return {
            ok: true,
            text: fixSelfAddressing(data.text, petName, targetUser),
            model: data.source || `${cfg.mode === 'api' ? 'API' : 'LM Studio'} (${cfg.model})`,
            actions: data.action ? [data.action] : [],
            mood: data.mood || 'happy',
          };
        }
      }
    } catch {}
  }

  return {
    ok: false,
    text: '',
    model: 'offline',
    actions: [],
  };
}

export async function queryVisionBackend(
  prompt: string,
  imageBase64: string,
  petName: string,
  userName: string,
  options?: ModelQueryOptions
): Promise<{ ok: boolean; text: string; model: string }> {
  const cfg = resolveModelConfig(options);
  const targetUser = safeUserName(userName, petName);

  const performVisionRequest = async (currentCfg: ReturnType<typeof resolveModelConfig>) => {
    const { invoke } = await import('@tauri-apps/api/core');
    const sysPrompt = `Your name is ${petName}. You are a sweet, intelligent desktop companion for ${targetUser}. You are inspecting an image or screenshot sent by ${targetUser}. Analyze what you see clearly, highlight any bugs, errors, text, or key details, and give sweet, constructive advice. Keep your response concise (2 to 3 sentences max) so it can be spoken out loud.`;

    const trimmedPrompt = (prompt || '').trim();
    const effectivePrompt =
      !trimmedPrompt ||
      /^(?:can\s+you\s+(?:see|look\s+at)\s+(?:my\s+|the\s+)?screen\??|look\s+at\s+(?:my\s+|the\s+)?screen\??|what(?:'s|\s+is)\s+on\s+(?:my\s+|the\s+)?screen\??|what\s+do\s+you\s+see\??|can\s+you\s+see\s+this\??)$/i.test(
        trimmedPrompt
      )
        ? 'Describe what you see on my screen, including any active apps, windows, websites, text, code, or key details.'
        : trimmedPrompt;

    const userContent = [
      { type: 'text', text: effectivePrompt },
      { type: 'image_url', image_url: { url: imageBase64 } },
    ];

    const payload = {
      model: currentCfg.model,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: userContent },
      ],
      max_tokens: 280,
      temperature: 0.5,
    };

    const raw = await invoke<string>('lm_studio_chat', {
      payloadJson: JSON.stringify(payload),
      baseUrl: currentCfg.baseUrl,
      apiKey: currentCfg.apiKey || null,
    });
    const data = JSON.parse(raw);
    if (data.error) {
      console.warn('[Vision API Error]:', data.error);
      return null;
    }
    const content = data.choices?.[0]?.message?.content?.trim() || '';
    if (content) {
      const cleaned = fixSelfAddressing(
        content.replace(/\[(?:ACTION|[A-Z_]+):?[\s\S]*?\]/gi, '').trim(),
        petName,
        targetUser
      );
      const prefix = currentCfg.mode === 'api' ? 'Vision' : 'LM Studio Vision';
      return {
        ok: true,
        text: cleaned,
        model: `${prefix} (${data.model || currentCfg.model})`,
      };
    }
    return null;
  };

  try {
    const res = await performVisionRequest(cfg);
    if (res) return res;
  } catch (err) {
    console.warn('Primary vision query error:', err);
  }

  // Fallback: If local mode failed (e.g. non-vision model loaded in LM Studio) and an API key is configured, try API mode!
  if (cfg.mode === 'local') {
    const p = profileStore.getSnapshot();
    if (p.apiKey && p.apiKey.trim().length > 0) {
      try {
        console.log('[Vision] Local model failed; falling back to configured API vision model...');
        const apiCfg = resolveModelConfig({ mode: 'api' });
        const res = await performVisionRequest(apiCfg);
        if (res) return res;
      } catch (e) {
        console.warn('[Vision] API fallback error:', e);
      }
    }
  }

  return {
    ok: false,
    text: `I couldn't analyze the screen right now. If using LM Studio, please ensure a vision model (like Qwen2-VL or Llama-3.2-Vision) is loaded, or configure an API key in Settings! 📸`,
    model: 'offline',
  };
}
