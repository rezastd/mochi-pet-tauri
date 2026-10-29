const MOCHI_SERVER_HTTP = 'http://localhost:8765';

export function safeUserName(userName: string, petName: string): string {
  const u = (userName || 'Friend').trim();
  const p = (petName || 'Mochi').trim();
  if (!u || u.toLowerCase() === p.toLowerCase()) {
    return 'Friend';
  }
  return u;
}

/**
 * Prevents small 2B models from greeting the user with the pet's own name
 * (e.g. "Hi Matcha!" -> "Hi <userName>!").
 */
export function fixSelfAddressing(text: string, petName: string, userName: string): string {
  if (!text || !petName) return text;
  const targetUser = safeUserName(userName, petName);
  const escapedPet = petName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 1. "Hi Matcha", "Hello, Matcha", "Hey there Matcha", "Good morning Matcha"
  const greetRegex = new RegExp(
    `\\b(hi|hello|hey|yo|hiya|howdy|morning|afternoon|evening|there|dear|welcome|greetings|thanks|thank you)(\\s+there)?,?\\s+${escapedPet}\\b`,
    'gi'
  );
  let cleaned = text.replace(greetRegex, (_match, g1, g2) => `${g1}${g2 || ''} ${targetUser}`);

  // 2. Trailing ", Matcha!" or ", Matcha?"
  const tailRegex = new RegExp(`,\\s*${escapedPet}(?=[!?.\\s]|$)`, 'gi');
  cleaned = cleaned.replace(tailRegex, `, ${targetUser}`);

  return cleaned;
}

export async function checkLMStudioStatus(): Promise<{
  connected: boolean;
  model: string;
  models: string[];
}> {
  // 1. Try via Mochi Python Server (http://localhost:8765/health) - CORS enabled
  try {
    const resp = await fetch(`${MOCHI_SERVER_HTTP}/health`);
    if (resp.ok) {
      const data = await resp.json();
      if (data.lm_studio_connected) {
        const models: string[] = data.models || [];
        const model = models.includes('lfm3-audio-2b')
          ? 'lfm3-audio-2b'
          : data.model || models[0] || 'lfm3-audio-2b';
        return { connected: true, model, models };
      }
    }
  } catch {}

  // 2. Try via Tauri Rust backend (zero CORS, no OPTIONS preflight)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<string>('lm_studio_models', {});
    const data = JSON.parse(raw);
    const models: string[] = (data.data || []).map((m: any) => m.id).filter(Boolean);
    if (models.length > 0) {
      const model = models.includes('lfm3-audio-2b') ? 'lfm3-audio-2b' : models[0];
      return { connected: true, model, models };
    }
  } catch {}

  return { connected: false, model: 'lfm3-audio-2b', models: [] };
}

export async function pingLMStudioInference(
  petName: string,
  userName: string,
  model = 'lfm3-audio-2b'
): Promise<{
  ok: boolean;
  elapsedSec: string;
  model: string;
  reply: string;
  error?: string;
}> {
  const targetUser = safeUserName(userName, petName);
  const start = Date.now();

  // 1. Try via Mochi Python Server (/api/ping)
  try {
    const resp = await fetch(`${MOCHI_SERVER_HTTP}/api/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_name: targetUser, pet_name: petName }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.ok) {
        const reply = fixSelfAddressing(data.reply || '', petName, targetUser);
        return {
          ok: true,
          elapsedSec: String(data.elapsed_sec ?? ((Date.now() - start) / 1000).toFixed(2)),
          model: data.model || model,
          reply,
        };
      }
    }
  } catch {}

  // 2. Try via Tauri Rust backend (curl POST, zero CORS preflight)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = {
      model,
      messages: [
        {
          role: 'system',
          content: `Your name is ${petName}. You are a cute desktop companion for ${targetUser}. Always address the human as ${targetUser}, never as ${petName}. Reply in 1 short, cute sentence.`,
        },
        { role: 'user', content: `Hey ${petName}!` },
        {
          role: 'assistant',
          content: `Hi ${targetUser}! I'm ${petName}, and I'm running live on LM Studio for you!`,
        },
        { role: 'user', content: 'Ping! Confirm you are running live from LM Studio!' },
      ],
      max_tokens: 45,
      temperature: 0.7,
    };
    const raw = await invoke<string>('lm_studio_chat', {
      payloadJson: JSON.stringify(payload),
    });
    const elapsedSec = ((Date.now() - start) / 1000).toFixed(2);
    const data = JSON.parse(raw);
    if (data.error) {
      return {
        ok: false,
        elapsedSec,
        model,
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
      model: data.model || model,
      reply: cleanReply,
    };
  } catch (err: any) {
    return {
      ok: false,
      elapsedSec: ((Date.now() - start) / 1000).toFixed(2),
      model,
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
  maxTokens = 90
): Promise<{ ok: boolean; text: string; model: string }> {
  const targetUser = safeUserName(userName, petName);

  // 1. Try Mochi Python Server (/api/chat) if no custom systemOverride
  if (!systemOverride) {
    try {
      const resp = await fetch(`${MOCHI_SERVER_HTTP}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          pet_name: petName,
          user_name: targetUser,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.text && data.source !== 'fallback') {
          return {
            ok: true,
            text: fixSelfAddressing(data.text, petName, targetUser),
            model: data.source || 'LM Studio (lfm3-audio-2b)',
          };
        }
      }
    } catch {}
  }

  // 2. Try Tauri Rust backend (lm_studio_chat)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const sysPrompt =
      systemOverride ||
      `Your name is ${petName}. You are a sweet, cute desktop pet companion for ${targetUser}. CRITICAL: Your name is ${petName}, and the human's name is ${targetUser}. When ${targetUser} says 'Hey ${petName}', greet them back as 'Hi ${targetUser}!' — NEVER call the human ${petName}! Reply in 1 short, cheerful sentence.`;

    const payload = {
      model: 'lfm3-audio-2b',
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: `Hey ${petName}!` },
        {
          role: 'assistant',
          content: `Hi ${targetUser}! I'm ${petName}, so happy to be here with you!`,
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: maxTokens,
      temperature: 0.7,
    };

    const raw = await invoke<string>('lm_studio_chat', {
      payloadJson: JSON.stringify(payload),
    });
    const data = JSON.parse(raw);
    const content = data.choices?.[0]?.message?.content?.trim() || '';
    if (content) {
      const cleaned = fixSelfAddressing(
        content.replace(/\[ACTION:[\s\S]*?\]/gi, '').trim(),
        petName,
        targetUser
      );
      return {
        ok: true,
        text: cleaned,
        model: `LM Studio (${data.model || 'lfm3-audio-2b'})`,
      };
    }
  } catch (e) {
    console.warn('LM Studio backend query error:', e);
  }

  return {
    ok: false,
    text: '',
    model: 'offline',
  };
}
